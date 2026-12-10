import {
  LlmProviderMode,
  QaCitation,
  QaResponse,
  ResourceChunk,
  WorkspaceState,
} from '../shared/types.js';
import { tokenize } from './extractor.js';
import { generateWithLlmFallback } from './llm.js';

interface ScoredChunk {
  chunk: ResourceChunk;
  score: number;
  matchedTerms: string[];
}

function getWorkspaceSearchableChunks(ws: WorkspaceState): ResourceChunk[] {
  if (ws.resourceChunks && ws.resourceChunks.length > 0) {
    return ws.resourceChunks;
  }
  const derived: ResourceChunk[] = [];
  for (const c of ws.concepts) {
    c.sourceCitations.forEach((cit, idx) => {
      derived.push({
        id: `${c.id}_cit_${idx}`,
        fileName: cit.fileName,
        reference: cit.reference,
        heading: c.title,
        content: `${c.title}: ${c.summary}\n${cit.snippet}`,
      });
    });
  }
  return derived;
}

export function retrieveTopChunks(
  chunks: ResourceChunk[],
  question: string,
  topK = 4,
): ScoredChunk[] {
  const qTokens = tokenize(question);
  if (qTokens.length === 0 || chunks.length === 0) return [];

  const qSet = new Set(qTokens);
  const qLower = question.toLowerCase();

  // Compute IDF across workspace chunks
  const df = new Map<string, number>();
  const chunkTokensList = chunks.map((ch) => {
    const toks = tokenize(`${ch.fileName} ${ch.heading} ${ch.content}`);
    for (const t of new Set(toks)) {
      df.set(t, (df.get(t) || 0) + 1);
    }
    return toks;
  });

  const N = Math.max(1, chunks.length);
  const idf = new Map<string, number>();
  for (const [term, count] of df.entries()) {
    idf.set(term, Math.log((N + 1) / (count + 1)) + 1);
  }

  const scored: ScoredChunk[] = chunks.map((chunk, idx) => {
    const chTokens = chunkTokensList[idx];
    const chSet = new Set(chTokens);
    const headingSet = new Set(tokenize(`${chunk.fileName} ${chunk.heading}`));

    let weightedMatch = 0;
    let totalQueryWeight = 0;
    const matchedTerms: string[] = [];

    for (const qt of qSet) {
      const w = idf.get(qt) || 1;
      totalQueryWeight += w;
      if (chSet.has(qt)) {
        weightedMatch += w;
        matchedTerms.push(qt);
        if (headingSet.has(qt)) {
          weightedMatch += w * 0.45;
        }
      }
    }

    // Exact substring boost for code symbols/filenames (e.g. idx_ledger_idempotency, batch_settlement.py)
    const contentLower = `${chunk.fileName} ${chunk.heading} ${chunk.content}`.toLowerCase();
    const rawWords = qLower
      .split(/[^a-z0-9_.-]+/)
      .filter((w) => w.length >= 4);
    let phraseBoost = 0;
    for (const rw of rawWords) {
      if (contentLower.includes(rw)) {
        phraseBoost += 0.22;
      }
    }

    const baseRatio =
      totalQueryWeight > 0 ? weightedMatch / totalQueryWeight : 0;
    const score = Math.min(1, baseRatio * 0.75 + Math.min(0.45, phraseBoost));

    return { chunk, score, matchedTerms };
  });

  return scored
    .filter((s) => s.score >= 0.14 && s.matchedTerms.length >= 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

function buildDeterministicGroundedAnswer(
  question: string,
  hits: ScoredChunk[],
): string {
  const bullets = hits.slice(0, 3).map((h) => {
    const cleanSnippet = h.chunk.content
      .split(/\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length > 10 && !l.startsWith('#'))
      .slice(0, 3)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    const excerpt =
      cleanSnippet.length > 260
        ? `${cleanSnippet.slice(0, 257)}...`
        : cleanSnippet || h.chunk.heading;
    return `- **${h.chunk.heading}** ([${h.chunk.fileName} · ${h.chunk.reference}]): ${excerpt}`;
  });

  return `Based on the active training archive for "${question}":\n\n${bullets.join('\n')}`;
}

export async function answerGroundedQuestion(
  workspace: WorkspaceState,
  question: string,
  extraChunks: ResourceChunk[] = [],
): Promise<QaResponse> {
  const cleanQuestion = question.trim();
  if (!cleanQuestion) {
    return {
      question: cleanQuestion,
      answer: 'Please enter a question about your uploaded or active archive.',
      mode: 'deterministic',
      grounded: false,
      citations: [],
    };
  }

  const baseChunks = getWorkspaceSearchableChunks(workspace);
  const seenIds = new Set(baseChunks.map((c) => c.id));
  const combinedChunks = [
    ...baseChunks,
    ...extraChunks.filter((c) => !seenIds.has(c.id)),
  ];

  const hits = retrieveTopChunks(combinedChunks, cleanQuestion, 4);

  if (hits.length === 0) {
    const sampleTopics = workspace.concepts
      .slice(0, 4)
      .map((c) => c.title)
      .join(', ');
    return {
      question: cleanQuestion,
      answer: `Not covered in the active archive ("${workspace.datasetName}"). No uploaded document or code module matched your query. Try asking about extracted topics such as: ${sampleTopics || 'your uploaded files'}.`,
      mode: 'deterministic',
      grounded: false,
      citations: [],
    };
  }

  const citations: QaCitation[] = hits.map((h) => ({
    fileName: h.chunk.fileName,
    reference: h.chunk.reference,
    heading: h.chunk.heading,
    snippet: h.chunk.content.slice(0, 260).trim(),
    score: Math.round(h.score * 100) / 100,
  }));

  const contextBlock = hits
    .map(
      (h, idx) =>
        `[Source ${idx + 1}: ${h.chunk.fileName} (${h.chunk.reference}) — ${h.chunk.heading}]\n${h.chunk.content.slice(0, 1200)}`,
    )
    .join('\n\n---\n\n');

  const systemPrompt =
    'You are AdaptPath AI Grounded Engineering Assistant. Answer the user question using ONLY the provided source excerpts. Cite sources inline as [FileName (Reference)]. If the excerpts do not fully answer part of the question, explicitly state what is not covered in the provided files. Never invent facts outside the excerpts.';
  const userPrompt = `Active Archive: ${workspace.datasetName}\n\nQuestion: ${cleanQuestion}\n\nSource Excerpts:\n${contextBlock}`;

  let mode: LlmProviderMode = 'deterministic';
  let answer = '';

  const llmRes = await generateWithLlmFallback(systemPrompt, userPrompt, 12000);
  if (llmRes) {
    mode = llmRes.provider;
    answer = llmRes.text;
  } else {
    answer = buildDeterministicGroundedAnswer(cleanQuestion, hits);
  }

  return {
    question: cleanQuestion,
    answer,
    mode,
    grounded: true,
    citations,
  };
}
