import {
  Concept,
  ConceptCategory,
  DeduplicationMergeEntry,
  HandsOnExercise,
  IngestionStats,
  LlmProviderMode,
  QuizQuestion,
  ResourceChunk,
  SourceCitation,
} from '../shared/types.js';
import { generateWithLlmFallback } from './llm.js';
import { ParsedDocument, ParsedSection } from './parsers.js';
import { breakPrerequisiteCycles } from './scheduler.js';
import { createInitialSpacedRepetitionState } from './spacedRepetition.js';

interface RawChunk {
  id: string;
  sourceOrder: number;
  fileName: string;
  fileType: string;
  reference: string;
  heading: string;
  content: string;
  language?: string;
  tokens: string[];
  headingTokens: string[];
  isOutdatedHint: boolean;
  rawMinutes: number;
}

interface ConceptCluster {
  id: string;
  minSourceOrder: number;
  canonical: RawChunk;
  merged: Array<{ chunk: RawChunk; similarity: number; reason: string }>;
  allChunks: RawChunk[];
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'with', 'by', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should',
  'may', 'might', 'must', 'can', 'this', 'that', 'these', 'those', 'it', 'its',
  'we', 'you', 'they', 'our', 'your', 'their', 'if', 'then', 'else', 'when',
  'while', 'where', 'which', 'who', 'what', 'how', 'all', 'each', 'every',
  'some', 'any', 'no', 'not', 'only', 'also', 'into', 'over', 'after', 'before',
  'about', 'above', 'below', 'between', 'during', 'through', 'under', 'up',
  'down', 'out', 'off', 'so', 'than', 'too', 'very', 'just', 'now', 'here',
  'there', 'use', 'using', 'used', 'note', 'notes', 'doc', 'docs', 'file',
  'section', 'slide', 'overview', 'summary', 'system', 'service', 'data',
  'const', 'let', 'var', 'function', 'return', 'import', 'export', 'async',
  'await', 'true', 'false', 'null', 'undefined', 'def', 'class', 'self',
]);

export function tokenize(text: string): string[] {
  const expanded = text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_\-./\\:;,(){}[\]<>'"`=+*!?@#$%^&|~]/g, ' ')
    .toLowerCase();
  return expanded
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t) && !/^\d+$/.test(t));
}

function buildTfMap(tokens: string[]): Map<string, number> {
  const tf = new Map<string, number>();
  for (const t of tokens) {
    tf.set(t, (tf.get(t) || 0) + 1);
  }
  return tf;
}

function computeCosineSimilarity(
  tfA: Map<string, number>,
  tfB: Map<string, number>,
  idf: Map<string, number>,
): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (const [term, count] of tfA.entries()) {
    const w = count * (idf.get(term) || 1);
    normA += w * w;
    const countB = tfB.get(term);
    if (countB) {
      const wB = countB * (idf.get(term) || 1);
      dot += w * wB;
    }
  }
  for (const [term, count] of tfB.entries()) {
    const w = count * (idf.get(term) || 1);
    normB += w * w;
  }

  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function computeJaccard(a: string[], b: string[]): number {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const item of setA) {
    if (setB.has(item)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

function cleanHeading(heading: string): string {
  return heading
    .replace(/^(?:OUTDATED|OLD|LEGACY|DRAFT|V1|V2|ARCHIVE|DEPRECATED)\s*[:\-–]?\s*/i, '')
    .replace(/\s*\([^)]*\.(?:py|ts|js|sql|md|txt|java|cpp|go|yaml|json)\)$/i, '')
    .replace(/^#+\s*/, '')
    .trim();
}

const GENERIC_PREREQ_STOPWORDS = new Set([
  'method', 'methods', 'approach', 'problem', 'problems', 'solution',
  'process', 'concept', 'example', 'examples', 'model', 'models', 'type',
  'types', 'value', 'values', 'state', 'states', 'rule', 'rules', 'step',
  'steps', 'part', 'case', 'cases', 'work', 'works', 'make', 'makes',
  'well', 'based', 'given', 'different', 'various', 'common', 'simple',
]);

function classifyCategory(text: string, heading: string): ConceptCategory {
  const combined = `${heading} ${text}`.toLowerCase();
  const headingLower = heading.toLowerCase();

  // Software/SRE + CS/AI core algorithms & operational workflows
  const prodScore =
    (combined.match(
      /\b(algorithm|algorithms|heuristic|search|best[- ]?first|a\*|bfs|dfs|minimax|alpha[- ]?beta|inference|resolution|chaining|unification|modus ponens|backpropagation|gradient|pseudocode|protocol|implementation|incident|postmortem|outage|retry|idempotency|dead[- ]?letter|dlq|failover|circuit[- ]?breaker|alert|pager|runbook|rollback|reconcil|settlement|transaction|lock|mutex|security|auth|token|secret|sla|slo|latency|backpressure|throttle|production|hotfix|recovery|checkpoint|audit)\b/g,
    )?.length || 0) +
    (/(?:algorithm|search|inference|resolution|chaining|protocol|retry|idempotency|settlement|incident|recovery|security)/i.test(
      headingLower,
    )
      ? 2
      : 0);

  // Foundational definitions, representations, formulations, base models & architecture
  const foundationScore =
    (combined.match(
      /\b(architecture|overview|foundation|fundamental|fundamentals|core|schema|table|model|topology|setup|onboarding|basics|terminology|lifecycle|introduction|contract|interface|definition|defined|what is|representation|represent|syntax|semantics|knowledge[- ]?based|knowledge base|logical agent|intelligent agent|problem formulation|state space|principles|components|properties)\b/g,
    )?.length || 0) +
    (/(?:overview|introduction|agent|agents|representation|formulation|schema|architecture|basics|fundamentals|definition|syntax|semantics)/i.test(
      headingLower,
    )
      ? 2
      : 0);

  // Advanced optimizations, trade-offs, edge cases & deep-dives
  const ojtScore =
    (combined.match(
      /\b(deep[- ]?dive|optimization|optimize|tuning|benchmark|migration|sharding|partition|custom|advanced|capacity plan|retrospective|cleanup|refactor|edge case|rare|archival|cold storage|experimental|trade[- ]?off|tradeoff|limitations|pruning|partially observable|stochastic|adversarial|np[- ]?complete|complexity analysis|variant|variants|comparison)\b/g,
    )?.length || 0) +
    (/(?:deep[- ]?dive|optimization|tuning|advanced|trade[- ]?off|comparison|limitations|pruning|benchmark)/i.test(
      headingLower,
    )
      ? 2
      : 0);

  if (ojtScore >= 3 && ojtScore > prodScore && ojtScore > foundationScore) {
    return 'On-the-Job / Deep-Dive';
  }
  if (foundationScore > prodScore && foundationScore >= 2) {
    return 'Foundational';
  }
  if (prodScore >= 2) {
    return 'Production-Critical';
  }
  if (ojtScore >= 2) {
    return 'On-the-Job / Deep-Dive';
  }
  return 'Foundational';
}

function slugifyId(title: string, index: number): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  return `c-${base || 'concept'}-${index + 1}`;
}

function extractSummary(chunks: RawChunk[]): string {
  // Prefer non-outdated prose chunks for clean summary
  const sorted = [...chunks].sort((a, b) => {
    if (a.isOutdatedHint !== b.isOutdatedHint) {
      return a.isOutdatedHint ? 1 : -1;
    }
    if (Boolean(a.language) !== Boolean(b.language)) {
      return a.language ? 1 : -1;
    }
    return b.content.length - a.content.length;
  });

  const best = sorted[0];
  const lines = best.content
    .split('\n')
    .map((l) => l.trim())
    .filter(
      (l) =>
        l.length > 15 &&
        !l.startsWith('#') &&
        !l.startsWith('```') &&
        !/^\[?(?:Slide|Speaker|00:\d{2})/i.test(l),
    );

  const joined = lines.slice(0, 4).join(' ').replace(/\s+/g, ' ').trim();
  if (joined.length > 40) {
    return joined.length > 320 ? `${joined.slice(0, 317)}...` : joined;
  }
  const fallback = best.content.replace(/\s+/g, ' ').trim();
  return fallback.length > 320 ? `${fallback.slice(0, 317)}...` : fallback;
}

function estimateConceptMinutes(chunks: RawChunk[], category: ConceptCategory): number {
  const canonical = chunks.find((c) => !c.isOutdatedHint) || chunks[0];
  const uniqueWords = new Set(chunks.flatMap((c) => c.tokens)).size;
  const hasCode = chunks.some((c) => Boolean(c.language));

  let mins = 35 + Math.round(uniqueWords * 0.45);
  if (hasCode) mins += 25;
  if (category === 'Production-Critical') mins += 15;
  if (category === 'On-the-Job / Deep-Dive') mins += 10;
  if (canonical.content.length > 1200) mins += 15;

  // Snap to clean 15-min increments between 45 and 165 mins
  const snapped = Math.round(mins / 15) * 15;
  return Math.max(45, Math.min(165, snapped));
}

function extractKeyTerms(tokens: string[], idf: Map<string, number>, topN = 6): string[] {
  const tf = buildTfMap(tokens);
  return Array.from(tf.entries())
    .map(([term, count]) => ({
      term,
      score: count * (idf.get(term) || 1),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topN)
    .map((x) => x.term);
}

function buildGroundedExercise(
  title: string,
  category: ConceptCategory,
  chunks: RawChunk[],
  keyTerms: string[],
): HandsOnExercise {
  const codeChunk = chunks.find((c) => Boolean(c.language));
  const primaryChunk = chunks[0];
  const lang = codeChunk?.language || 'python';
  const combinedLower = chunks
    .map((c) => `${c.heading} ${c.content}`)
    .join(' ')
    .toLowerCase();

  const snippetLines = (codeChunk?.content || primaryChunk.content)
    .split('\n')
    .slice(0, 14)
    .join('\n');

  const focusTerms = keyTerms.slice(0, 3).join(', ') || title.toLowerCase();

  if (codeChunk) {
    return {
      title: `Lab: Trace & Harden ${title}`,
      language: lang,
      prompt: `Inspect the extracted ${lang.toUpperCase()} module for "${title}" (${codeChunk.fileName}, ${codeChunk.reference}). Trace how ${focusTerms} are handled and add guardrails for boundary or failure conditions.`,
      starterCode: `// Source: ${codeChunk.fileName} (${codeChunk.reference})\n${snippetLines}\n\n// TODO: Add boundary validation and edge-case handling for ${title}`,
      checklist: [
        `Trace input/output contracts across ${codeChunk.fileName} (${codeChunk.reference})`,
        `Verify boundary & failure handling for ${keyTerms[0] || 'primary path'}`,
        `Confirm behavior aligns with ${category} requirements`,
      ],
      expectedOutcome: `Module handles invalid inputs and edge conditions deterministically without corrupting ${keyTerms[0] || 'state'}.`,
      referenceSolution: `Ensure explicit input validation before side effects, deterministic handling of edge cases, and clear verification tests around ${focusTerms}.`,
    };
  }

  const isOpsDomain =
    /\b(pagerduty|rollback|kubernetes|k8s|incident|postmortem|sla|slo|dead[- ]?letter|dlq|deployment|terraform|docker|circuit[- ]?breaker|retry|idempotency|settlement|runbook|outage)\b/i.test(
      combinedLower,
    );

  if (isOpsDomain) {
    return {
      title: `Operational Drill: ${title}`,
      language: 'markdown',
      prompt: `Walk through the ${category} operational workflow for "${title}" using ${primaryChunk.fileName} (${primaryChunk.reference}). Map out preconditions, execution steps, and failure recovery for ${focusTerms}.`,
      starterCode: `# Operational Drill: ${title}\n# Source: ${primaryChunk.fileName} (${primaryChunk.reference})\n\n1. Verify preconditions for ${keyTerms[0] || 'system state'}: [ ]\n2. Execute primary workflow / dry-run: [ ]\n3. Confirm health checks & rollback trigger: [ ]`,
      checklist: [
        `Review ${primaryChunk.fileName} (${primaryChunk.reference}) and linked citations`,
        `Document preconditions and failure recovery steps for ${title}`,
        `Validate observability / health checks after execution`,
      ],
      expectedOutcome: `Repeatable operational checklist verified against source documentation for ${title}.`,
      referenceSolution: `Confirm invariants first, run dry-run checks where applicable, monitor ${focusTerms} metrics, and execute documented recovery if thresholds breach.`,
    };
  }

  const isAlgorithmOrTheory =
    /\b(algorithm|search|heuristic|best[- ]?first|a\*|bfs|dfs|minimax|pruning|logic|propositional|predicate|inference|resolution|chaining|unification|knowledge[- ]?base|agent|state space|graph|tree|probability|bayes|theorem|complexity|sort|dynamic programming|neural|gradient|automata|grammar)\b/i.test(
      combinedLower,
    );

  if (isAlgorithmOrTheory) {
    const fnName =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 28) || 'run_step';
    return {
      title: `Implementation & Trace Lab: ${title}`,
      language: 'python',
      prompt: `Implement a minimal Python prototype and step-by-step state trace for "${title}" based on ${primaryChunk.fileName} (${primaryChunk.reference}). Model ${focusTerms} explicitly and trace a concrete input case from start to termination.`,
      starterCode: `# Implementation & Trace Lab: ${title}\n# Source: ${primaryChunk.fileName} (${primaryChunk.reference})\n\ndef ${fnName}(initial_state, rules_or_goal):\n    \"\"\"Model ${title} (${focusTerms}) step-by-step.\"\"\"\n    frontier_or_kb = [initial_state]\n    visited = set()\n    # TODO: Implement transition / evaluation / inference step\n    return frontier_or_kb\n\n# Trace example input:\n# result = ${fnName}(initial_state="start", rules_or_goal="goal")`,
      checklist: [
        `Define the state representation, rules, or evaluation criteria for ${title}`,
        `Trace step-by-step execution on a concrete example (${keyTerms[0] || 'initial state'} → goal/conclusion)`,
        `Analyze completeness, optimality, or time/space trade-offs`,
      ],
      expectedOutcome: `Working trace or prototype demonstrating how ${title} processes ${focusTerms} from initial input to final output.`,
      referenceSolution: `Represent state transitions or inference rules explicitly, track visited/entailed states to prevent cycles, and verify termination conditions across ${focusTerms}.`,
    };
  }

  return {
    title: `Applied Modeling Exercise: ${title}`,
    language: 'markdown',
    prompt: `Synthesize "${title}" from ${primaryChunk.fileName} (${primaryChunk.reference}) into a concrete scenario walkthrough covering ${focusTerms}.`,
    starterCode: `# Applied Scenario: ${title}\n# Source: ${primaryChunk.fileName} (${primaryChunk.reference})\n\n- Core Definition / Purpose: \n- Key Components (${focusTerms}): \n- Worked Example Trace (Input -> Output): `,
    checklist: [
      `Summarize the core mechanics and invariants of ${title}`,
      `Walk through a concrete example demonstrating ${keyTerms[0] || 'the primary mechanism'}`,
      `Identify one boundary case or limitation noted in ${primaryChunk.fileName}`,
    ],
    expectedOutcome: `Clear conceptual model and worked example grounded in ${primaryChunk.fileName}.`,
    referenceSolution: `Define inputs, core transformation or rules around ${focusTerms}, and verify the worked example output matches the source material.`,
  };
}

function buildGroundedQuizzes(
  title: string,
  category: ConceptCategory,
  summary: string,
  chunks: RawChunk[],
  keyTerms: string[],
  allTitles: string[],
): QuizQuestion[] {
  const primaryFile = chunks[0].fileName;
  const primaryRef = chunks[0].reference;
  const mergedFiles = chunks
    .slice(1)
    .map((c) => c.fileName)
    .filter((f) => f !== primaryFile);

  const otherTitle =
    allTitles.find((t) => t !== title) || 'unrelated downstream topics';
  const focus = keyTerms.slice(0, 2).join(' & ') || title;

  const q1: QuizQuestion = {
    id: `q-${slugifyId(title, 0)}-1`,
    question: `According to ${primaryFile} (${primaryRef}), which statement accurately describes "${title}"?`,
    options: [
      summary.length > 140 ? `${summary.slice(0, 137)}...` : summary,
      `It eliminates the need to represent ${focus} and skips validation entirely`,
      `It only applies as a cosmetic formatting step unrelated to ${otherTitle}`,
      `It forbids any iterative updates or state evaluation once initialized`,
    ],
    correctIndex: 0,
    explanation: `Grounded in ${primaryFile} (${primaryRef}): ${summary}`,
  };

  const categoryRationale =
    category === 'Foundational'
      ? 'It establishes core definitions, representations, or base models needed before applying downstream techniques.'
      : category === 'Production-Critical'
        ? 'It covers core algorithms, inference/execution mechanics, or critical workflows directly needed to solve problems reliably.'
        : 'It covers advanced optimizations, edge-case trade-offs, or specialized extensions best explored after core mastery.';

  const q2: QuizQuestion = {
    id: `q-${slugifyId(title, 1)}-2`,
    question: `Why is "${title}" classified as "${category}" in the curriculum dependency plan?`,
    options: [
      `Because it has no conceptual relationship to ${otherTitle}`,
      categoryRationale,
      `Because ${mergedFiles[0] || primaryFile} treats it solely as optional historical trivia`,
      `Because it cannot be evaluated or practiced until all unrelated topics finish`,
    ],
    correctIndex: 1,
    explanation: `${title} is classified as ${category}. ${categoryRationale}`,
  };

  return [q1, q2];
}

async function tryLlmRefinement(
  concepts: Concept[],
): Promise<{
  concepts: Concept[];
  provider: Exclude<LlmProviderMode, 'deterministic'>;
} | null> {
  const validIds = new Set(concepts.map((c) => c.id));
  const compactPayload = concepts.slice(0, 16).map((c) => ({
    id: c.id,
    title: c.title,
    category: c.category,
    prerequisites: c.prerequisites,
    summary: c.summary,
    citations: c.sourceCitations.map((s) => ({
      source: `${s.fileName} (${s.reference})`,
      excerpt: s.snippet.slice(0, 180),
    })),
  }));

  const systemPrompt =
    'You are an expert technical curriculum architect. Return strictly valid JSON with no markdown prose outside the JSON array.';
  const userPrompt = `Refine these extracted curriculum concepts based on their source excerpts.
For each item, return an object with:
- "id": exact existing id
- "title": crisp, clear concept title
- "category": one of "Foundational" | "Production-Critical" | "On-the-Job / Deep-Dive" (Foundational = definitions/models/representations; Production-Critical = core algorithms/inference/critical workflows; On-the-Job / Deep-Dive = optimizations/trade-offs/advanced extensions)
- "prerequisites": array of 0 to 2 valid concept IDs from this exact list that must be learned BEFORE this concept (strictly acyclic)
- "summary": crisp 2-sentence explanation grounded in the excerpts
- "exercise": {"title": "...", "prompt": "...", "language": "python|typescript|sql|markdown", "starterCode": "...", "checklist": ["...","...","..."], "expectedOutcome": "...", "referenceSolution": "..."} (domain-specific: algorithms/trace for CS theory, code for code modules, ops drill only for ops/infra)
- "quizQuestions": array of 2 objects {"question":"...", "options":["...","...","...","..."], "correctIndex": 0..3, "explanation":"..."} with realistic domain distractors.

Return strictly a JSON array. Input:\n${JSON.stringify(compactPayload)}`;

  const llmRes = await generateWithLlmFallback(systemPrompt, userPrompt, 15000);
  if (!llmRes) return null;

  try {
    const match = llmRes.text.match(/\[[\s\S]*\]/);
    if (!match) return null;
    const refined = JSON.parse(match[0]) as Array<{
      id: string;
      title?: string;
      category?: ConceptCategory;
      prerequisites?: string[];
      summary?: string;
      exercise?: Partial<HandsOnExercise>;
      quizQuestions?: Array<Partial<QuizQuestion>>;
    }>;
    const byId = new Map(refined.map((r) => [r.id, r]));
    const validCategories = new Set<ConceptCategory>([
      'Foundational',
      'Production-Critical',
      'On-the-Job / Deep-Dive',
    ]);

    const merged = concepts.map((c) => {
      const hit = byId.get(c.id);
      if (!hit) return c;

      const nextPrereqs = Array.isArray(hit.prerequisites)
        ? Array.from(
            new Set(
              hit.prerequisites.filter((p) => validIds.has(p) && p !== c.id),
            ),
          ).slice(0, 2)
        : c.prerequisites;

      const nextExercise: HandsOnExercise =
        hit.exercise &&
        typeof hit.exercise.title === 'string' &&
        typeof hit.exercise.prompt === 'string' &&
        typeof hit.exercise.starterCode === 'string'
          ? {
              title: hit.exercise.title,
              prompt: hit.exercise.prompt,
              language: hit.exercise.language || c.handsOnExercise.language,
              starterCode: hit.exercise.starterCode,
              checklist:
                Array.isArray(hit.exercise.checklist) &&
                hit.exercise.checklist.length > 0
                  ? hit.exercise.checklist.slice(0, 4)
                  : c.handsOnExercise.checklist,
              expectedOutcome:
                hit.exercise.expectedOutcome ||
                c.handsOnExercise.expectedOutcome,
              referenceSolution:
                hit.exercise.referenceSolution ||
                c.handsOnExercise.referenceSolution,
            }
          : c.handsOnExercise;

      const nextQuizzes: QuizQuestion[] =
        Array.isArray(hit.quizQuestions) &&
        hit.quizQuestions.length > 0 &&
        hit.quizQuestions.every(
          (q) =>
            typeof q.question === 'string' &&
            Array.isArray(q.options) &&
            q.options.length >= 2 &&
            typeof q.correctIndex === 'number',
        )
          ? hit.quizQuestions.slice(0, 3).map((q, qIdx) => ({
              id: `${c.id}-q${qIdx + 1}`,
              question: q.question!,
              options: q.options!.slice(0, 4),
              correctIndex: Math.max(
                0,
                Math.min(q.options!.length - 1, q.correctIndex!),
              ),
              explanation:
                q.explanation || `Grounded in ${c.sourceCitations[0]?.fileName || 'source material'}.`,
            }))
          : c.quizQuestions;

      return {
        ...c,
        title: hit.title?.trim() || c.title,
        category:
          hit.category && validCategories.has(hit.category)
            ? hit.category
            : c.category,
        prerequisites: nextPrereqs,
        summary: hit.summary?.trim() || c.summary,
        handsOnExercise: nextExercise,
        quizQuestions: nextQuizzes,
      };
    });

    const cycleChecked = breakPrerequisiteCycles(merged);
    return {
      provider: llmRes.provider,
      concepts: cycleChecked.concepts,
    };
  } catch {
    return null;
  }
}

export interface ExtractionOutput {
  concepts: Concept[];
  resourceChunks: ResourceChunk[];
  stats: IngestionStats;
}

export async function extractConceptsAndDeduplicate(
  documents: ParsedDocument[],
  currentDate: string,
): Promise<ExtractionOutput> {
  const chunks: RawChunk[] = [];

  for (const doc of documents) {
    const ext = doc.manifest.extension;
    const docOutdated = /(?:outdated|legacy_v1|old_|draft|deprecated|archive_notes)/i.test(
      doc.manifest.fileName,
    );

    let sections: ParsedSection[] =
      doc.sections.length > 0
        ? doc.sections
        : doc.rawText.trim()
          ? [
              {
                reference: 'Full Document',
                heading: doc.manifest.fileName,
                content: doc.rawText,
              },
            ]
          : [];

    // Coalesce oversized documents (> 40 sections) into ~40 balanced chunks so clustering stays fast
    if (sections.length > 40) {
      const groupSize = Math.ceil(sections.length / 40);
      const coalesced: ParsedSection[] = [];
      for (let i = 0; i < sections.length; i += groupSize) {
        const group = sections.slice(i, i + groupSize);
        coalesced.push({
          reference:
            group.length > 1
              ? `${group[0].reference} .. ${group[group.length - 1].reference}`
              : group[0].reference,
          heading: group[0].heading,
          content: group.map((g) => g.content).join('\n\n').slice(0, 6000),
          language: group[0].language,
        });
      }
      sections = coalesced;
    }

    const perSectionMins =
      sections.length > 0
        ? Math.max(8, Math.round(doc.manifest.rawEstimatedMinutes / sections.length))
        : 0;

    for (let i = 0; i < sections.length; i++) {
      const sec = sections[i];
      const tokens = tokenize(`${sec.heading} ${sec.content}`);
      if (tokens.length < 4) continue;
      const isOutdatedHint =
        docOutdated ||
        /\b(outdated|deprecated|superseded|do not use|legacy draft|old version)\b/i.test(
          `${sec.heading} ${sec.content.slice(0, 200)}`,
        );

      chunks.push({
        id: `chunk_${chunks.length + 1}`,
        sourceOrder: chunks.length,
        fileName: doc.manifest.fileName,
        fileType: ext,
        reference: sec.reference,
        heading: cleanHeading(sec.heading) || doc.manifest.fileName,
        content: sec.content,
        language: sec.language,
        tokens,
        headingTokens: tokenize(cleanHeading(sec.heading)),
        isOutdatedHint,
        rawMinutes: perSectionMins,
      });
    }
  }

  // Compute IDF across chunks
  const df = new Map<string, number>();
  for (const ch of chunks) {
    for (const t of new Set(ch.tokens)) {
      df.set(t, (df.get(t) || 0) + 1);
    }
  }
  const idf = new Map<string, number>();
  const N = Math.max(1, chunks.length);
  for (const [term, count] of df.entries()) {
    idf.set(term, Math.log((N + 1) / (count + 1)) + 1);
  }

  // Sort chunks so canonical/newer prose & code lead clusters before outdated duplicates
  const sortedChunks = [...chunks].sort((a, b) => {
    if (a.isOutdatedHint !== b.isOutdatedHint) {
      return a.isOutdatedHint ? 1 : -1;
    }
    return b.tokens.length - a.tokens.length;
  });

  const clusters: ConceptCluster[] = [];
  const tfCache = new Map<string, Map<string, number>>();
  for (const ch of sortedChunks) {
    tfCache.set(ch.id, buildTfMap(ch.tokens));
  }

  for (const chunk of sortedChunks) {
    const chunkTf = tfCache.get(chunk.id)!;
    let bestCluster: ConceptCluster | null = null;
    let bestScore = 0;
    let bestReason = '';

    for (const cluster of clusters) {
      // Compare against canonical and cluster aggregate
      const canonTf = tfCache.get(cluster.canonical.id)!;
      const cosine = computeCosineSimilarity(chunkTf, canonTf, idf);
      const headingJaccard = computeJaccard(
        chunk.headingTokens,
        cluster.canonical.headingTokens,
      );
      const combinedScore = cosine * 0.65 + headingJaccard * 0.35;

      if (combinedScore > bestScore) {
        bestScore = combinedScore;
        bestCluster = cluster;
        if (headingJaccard >= 0.5 && cosine >= 0.25) {
          bestReason = `Overlapping topic heading & ${Math.round(cosine * 100)}% content overlap`;
        } else {
          bestReason = `${Math.round(combinedScore * 100)}% semantic & keyword similarity`;
        }
      }
    }

    const shouldMerge =
      bestCluster !== null &&
      (bestScore >= 0.36 ||
        (chunk.isOutdatedHint && bestScore >= 0.26) ||
        (clusters.length >= 14 && bestScore >= 0.24));

    if (shouldMerge && bestCluster) {
      bestCluster.minSourceOrder = Math.min(
        bestCluster.minSourceOrder,
        chunk.sourceOrder,
      );
      bestCluster.merged.push({
        chunk,
        similarity: Math.round(bestScore * 100) / 100,
        reason: chunk.isOutdatedHint
          ? `Merged outdated/legacy note (${bestReason})`
          : `Deduplicated overlapping source (${bestReason})`,
      });
      bestCluster.allChunks.push(chunk);
    } else {
      clusters.push({
        id: `cluster_${clusters.length + 1}`,
        minSourceOrder: chunk.sourceOrder,
        canonical: chunk,
        merged: [],
        allChunks: [chunk],
      });
    }
  }

  // Cap at max 16 clean concepts if huge upload by folding smallest tail clusters
  while (clusters.length > 16) {
    const smallest = clusters.pop()!;
    let target = clusters[0];
    let maxSim = -1;
    const sTf = tfCache.get(smallest.canonical.id)!;
    for (const c of clusters) {
      const sim = computeCosineSimilarity(sTf, tfCache.get(c.canonical.id)!, idf);
      if (sim > maxSim) {
        maxSim = sim;
        target = c;
      }
    }
    target.minSourceOrder = Math.min(
      target.minSourceOrder,
      smallest.minSourceOrder,
    );
    target.merged.push({
      chunk: smallest.canonical,
      similarity: Math.max(0.25, Math.round(maxSim * 100) / 100),
      reason: 'Consolidated related sub-topic into unified concept',
    });
    target.allChunks.push(...smallest.allChunks);
  }

  // Restore pedagogical / slide document order
  clusters.sort((a, b) => a.minSourceOrder - b.minSourceOrder);

  const allTitles = clusters.map((cl) => cl.canonical.heading);
  const merges: DeduplicationMergeEntry[] = [];

  let concepts: Concept[] = clusters.map((cl, idx) => {
    const title = cl.canonical.heading || `Module ${idx + 1}`;
    const id = slugifyId(title, idx);
    const combinedText = cl.allChunks.map((c) => c.content).join('\n');
    const category = classifyCategory(combinedText, title);
    const summary = extractSummary(cl.allChunks);
    const estimatedMinutes = estimateConceptMinutes(cl.allChunks, category);
    const allTokens = cl.allChunks.flatMap((c) => c.tokens);
    const keyTerms = extractKeyTerms(allTokens, idf, 6);

    const citations: SourceCitation[] = [
      {
        fileName: cl.canonical.fileName,
        fileType: cl.canonical.fileType,
        reference: cl.canonical.reference,
        snippet: cl.canonical.content.slice(0, 260).trim(),
        isDeduplicatedMerge: false,
      },
    ];

    for (const m of cl.merged) {
      merges.push({
        mergedChunkTitle: m.chunk.heading,
        sourceFile: m.chunk.fileName,
        targetConceptId: id,
        targetConceptTitle: title,
        similarityScore: m.similarity,
        reason: m.reason,
      });
      citations.push({
        fileName: m.chunk.fileName,
        fileType: m.chunk.fileType,
        reference: m.chunk.reference,
        snippet: m.chunk.content.slice(0, 220).trim(),
        isDeduplicatedMerge: true,
        mergedNote: m.reason,
      });
    }

    return {
      id,
      title,
      summary,
      category,
      estimatedMinutes,
      prerequisites: [],
      sourceCitations: citations,
      tags: keyTerms.slice(0, 4),
      handsOnExercise: buildGroundedExercise(
        title,
        category,
        cl.allChunks,
        keyTerms,
      ),
      quizQuestions: buildGroundedQuizzes(
        title,
        category,
        summary,
        cl.allChunks,
        keyTerms,
        allTitles,
      ),
      spacedRepetition: createInitialSpacedRepetitionState(currentDate, 1),
    };
  });

  // Infer meaningful, order-aware prerequisite edges
  const rank: Record<ConceptCategory, number> = {
    Foundational: 0,
    'Production-Critical': 1,
    'On-the-Job / Deep-Dive': 2,
  };

  const conceptTokenSets = new Map(
    concepts.map((c) => [
      c.id,
      new Set(
        tokenize(`${c.title} ${c.summary} ${c.tags.join(' ')}`).filter(
          (t) => !GENERIC_PREREQ_STOPWORDS.has(t),
        ),
      ),
    ]),
  );
  const conceptTitleTokens = new Map(
    concepts.map((c) => [
      c.id,
      tokenize(c.title).filter((t) => !GENERIC_PREREQ_STOPWORDS.has(t)),
    ]),
  );
  const outgoingCount = new Map<string, number>();

  for (let i = 0; i < concepts.length; i++) {
    const target = concepts[i];
    if (rank[target.category] === 0 && i === 0) continue; // First foundational concept is a root

    const candidates: Array<{ id: string; score: number }> = [];
    const targetTokens = conceptTokenSets.get(target.id)!;
    const targetTextLower = `${target.title} ${target.summary}`.toLowerCase();

    for (let j = 0; j < concepts.length; j++) {
      if (i === j) continue;
      const source = concepts[j];
      // Enforce pedagogical direction: lower category rank, or earlier slide/doc order when equal
      if (rank[source.category] > rank[target.category]) continue;
      if (rank[source.category] === rank[target.category] && j >= i) continue;

      const sourceTokens = conceptTokenSets.get(source.id)!;
      const sourceTitleToks = conceptTitleTokens.get(source.id) || [];

      let overlapCount = 0;
      let weightedOverlap = 0;
      for (const t of sourceTokens) {
        if (targetTokens.has(t)) {
          overlapCount += 1;
          weightedOverlap += idf.get(t) || 1;
        }
      }

      // Bonus if target explicitly references source's title terms
      let titleMentionHits = 0;
      for (const st of sourceTitleToks) {
        if (st.length >= 4 && targetTextLower.includes(st)) {
          titleMentionHits += 1;
        }
      }

      const isCrossTier = rank[source.category] < rank[target.category];
      const orderProximity = j < i ? Math.max(0, 0.5 - (i - j) * 0.05) : 0;
      const fanOutPenalty = (outgoingCount.get(source.id) || 0) >= 3 ? -1.2 : 0;

      const qualifies =
        overlapCount >= 2 ||
        weightedOverlap >= 2.4 ||
        titleMentionHits >= 1 ||
        (isCrossTier && overlapCount >= 1 && j < i);

      if (qualifies) {
        const score =
          weightedOverlap +
          titleMentionHits * 2.0 +
          (isCrossTier ? 1.2 : 0.2) +
          orderProximity +
          fanOutPenalty;
        candidates.push({ id: source.id, score });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const chosen = candidates.slice(0, 2).map((c) => c.id);

    if (chosen.length === 0 && rank[target.category] > 0) {
      // Connect to the nearest preceding Foundational (or earlier) concept so the DAG stays cohesive
      const precedingFoundational = concepts
        .slice(0, i)
        .reverse()
        .find((c) => c.category === 'Foundational' && c.id !== target.id);
      const fallbackFoundational =
        precedingFoundational ||
        concepts.find((c) => c.category === 'Foundational' && c.id !== target.id);
      if (fallbackFoundational) {
        chosen.push(fallbackFoundational.id);
      }
    }

    for (const pId of chosen) {
      outgoingCount.set(pId, (outgoingCount.get(pId) || 0) + 1);
    }
    target.prerequisites = chosen;
  }

  const cycleResult = breakPrerequisiteCycles(concepts);
  concepts = cycleResult.concepts;

  // Optional LLM refinement (Gemini primary -> Groq fallback)
  let extractionEngine: IngestionStats['extractionEngine'] = 'deterministic-nlp';
  let llmProvider: LlmProviderMode = 'deterministic';
  const llmRefined = await tryLlmRefinement(concepts);
  if (llmRefined) {
    concepts = llmRefined.concepts;
    extractionEngine = 'llm+deterministic';
    llmProvider = llmRefined.provider;
  }

  const totalRawChunks = chunks.length;
  const redundantChunksMerged = merges.length;
  const deduplicationPercent =
    totalRawChunks > 0
      ? Math.round((redundantChunksMerged / totalRawChunks) * 100)
      : 0;

  const totalRawMinutes = documents.reduce(
    (sum, d) => sum + d.manifest.rawEstimatedMinutes,
    0,
  );
  const structuredMinutes = concepts.reduce(
    (sum, c) => sum + c.estimatedMinutes,
    0,
  );
  const savedMinutes = Math.max(0, totalRawMinutes - structuredMinutes);

  const resourceChunks: ResourceChunk[] = chunks.slice(0, 120).map((ch) => ({
    id: ch.id,
    fileName: ch.fileName,
    reference: ch.reference,
    heading: ch.heading,
    content: ch.content.slice(0, 2400),
  }));

  return {
    concepts,
    resourceChunks,
    stats: {
      rawFilesIngested: documents.length,
      totalRawChunks,
      redundantChunksMerged,
      deduplicationPercent,
      totalRawEstimatedHours: Math.round((totalRawMinutes / 60) * 10) / 10,
      structuredEstimatedHours: Math.round((structuredMinutes / 60) * 10) / 10,
      timeSavedHours: Math.round((savedMinutes / 60) * 10) / 10,
      timeSavedPercent:
        totalRawMinutes > 0
          ? Math.round((savedMinutes / totalRawMinutes) * 100)
          : 0,
      uniqueConceptsExtracted: concepts.length,
      extractionEngine,
      llmProvider,
      cycleBrokenCount: cycleResult.cycleBrokenCount,
      merges,
    },
  };
}
