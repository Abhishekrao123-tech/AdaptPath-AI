import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import zlib from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { parseUploadedFile, parseUploadedFileFromPath } from '../server/parsers';
import { extractConceptsAndDeduplicate } from '../server/extractor';
import {
  breakPrerequisiteCycles,
  buildTrainingSchedule,
} from '../server/scheduler';
import {
  addDays,
  applySm2Review,
  createInitialSpacedRepetitionState,
  refreshDueStatuses,
} from '../server/spacedRepetition';
import { createApp } from '../server/index';
import { computeNextSm2Intervals } from '../shared/sm2';
import { Concept, QaResponse } from '../shared/types';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function makePptx(
  slides: Array<{ title: string; bullets: string[] }>,
): Promise<Buffer> {
  const zip = new JSZip();
  slides.forEach((s, idx) => {
    const texts = [s.title, ...s.bullets]
      .map((t) => `<a:p><a:r><a:t>${escapeXml(t)}</a:t></a:r></a:p>`)
      .join('');
    zip.file(
      `ppt/slides/slide${idx + 1}.xml`,
      `<p:sld xmlns:p="x" xmlns:a="y"><p:cSld><p:spTree><p:sp><p:txBody>${texts}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
    );
  });
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('AdaptPath AI Core Pipeline', () => {
  it('parses markdown, code, empty files, PPTX slides with noise/example filtering, and large PDF streams safely', async () => {
    const mdDoc = await parseUploadedFile(
      'notes.md',
      Buffer.from('# Architecture\nServices communicate via REST and Kafka.\n'),
    );
    expect(mdDoc.manifest.status).toBe('parsed');
    expect(mdDoc.sections.length).toBeGreaterThanOrEqual(1);

    const emptyDoc = await parseUploadedFile('empty.txt', Buffer.from(''));
    expect(emptyDoc.manifest.status).toBe('empty');

    const pyDoc = await parseUploadedFile(
      'worker.py',
      Buffer.from('def process_batch(items):\n    return len(items)\n'),
    );
    expect(pyDoc.manifest.status).toBe('parsed');
    expect(pyDoc.sections[0].language).toBe('py');

    // Real PPTX zip test with cover/noise slides and an Example slide attached to its concept
    const pptxBuf = await makePptx([
      { title: 'COURSE NAME', bullets: ['CS 401 Artificial Intelligence'] },
      { title: 'AGENDA', bullets: ['1. Agents', '2. Search'] },
      {
        title: 'Knowledge-Based Agents',
        bullets: [
          'A knowledge-based agent maintains an explicit knowledge base of sentences representing domain facts and rules.',
          'Its inference engine derives new conclusions from percepts and stored sentences using Tell and Ask operations over time.',
        ],
      },
      {
        title: 'Real-life analogy: Medical Diagnosis',
        bullets: [
          'A physician records patient symptoms into a chart and applies clinical rules to infer candidate conditions systematically.',
        ],
      },
      { title: 'THANK YOU', bullets: ['Questions?'] },
    ]);

    const pptxDoc = await parseUploadedFile('lecture1.pptx', pptxBuf);
    expect(pptxDoc.manifest.status).toBe('parsed');
    // Cover, Agenda, Thank You filtered; Example attached to Knowledge-Based Agents -> 1 clean conceptual section
    expect(pptxDoc.sections.length).toBe(1);
    expect(pptxDoc.sections[0].heading).toBe('Knowledge-Based Agents');
    expect(pptxDoc.sections[0].reference).toContain('Slide 3 + Slide 4 (Example)');
    expect(pptxDoc.sections[0].content).toContain('Medical Diagnosis');

    // Large PDF streaming path (> 35 MB)
    const tmpLargePdf = path.join(
      os.tmpdir(),
      `adaptpath-large-test-${Date.now()}.pdf`,
    );
    try {
      const textStream = zlib.deflateSync(
        Buffer.from(
          'BT /F1 12 Tf (Module 2 Distributed Systems Architecture and Fault Tolerance) Tj ET',
        ),
      );
      const header = Buffer.concat([
        Buffer.from('%PDF-1.4\n1 0 obj << /Length ' + textStream.length + ' >>\nstream\n'),
        textStream,
        Buffer.from('\nendstream\nendobj\n'),
      ]);
      const padding = Buffer.alloc(36 * 1024 * 1024, 0x20); // 36 MB padding
      await fs.writeFile(
        tmpLargePdf,
        Buffer.concat([header, padding, Buffer.from('\n%%EOF')]),
      );
      const stat = await fs.stat(tmpLargePdf);
      const largeParsed = await parseUploadedFileFromPath(
        'MODULE-2.pdf',
        tmpLargePdf,
        stat.size,
      );
      expect(largeParsed.rawText).toContain('Distributed Systems Architecture');
      expect(largeParsed.manifest.status).toBe('partial');
    } finally {
      await fs.unlink(tmpLargePdf).catch(() => {});
    }
  });

  it('classifies CS/engineering concepts, deduplicates overlaps, infers logical prerequisites, and avoids ops boilerplate on theory slides', async () => {
    const pptxBuf = await makePptx([
      { title: 'MODULE 1', bullets: ['Intelligent Agents & Search'] },
      {
        title: 'Logical Agents and Knowledge Representation',
        bullets: [
          'Logical agents store declarative sentences in a knowledge base using formal syntax and semantics.',
          'Knowledge representation defines valid models, entailment, and truth assignments across possible worlds.',
        ],
      },
      {
        title: 'Propositional Inference Rules and Resolution',
        bullets: [
          'Propositional inference rules such as Modus Ponens and Resolution derive new logical sentences from the knowledge base.',
          'The resolution algorithm proves entailment by refutation using conjunctive normal form clauses.',
        ],
      },
      {
        title: 'Greedy Best-First Search Algorithm',
        bullets: [
          'Greedy Best-First Search selects the frontier node with the lowest heuristic evaluation h(n) toward the goal state.',
          'Unlike uniform-cost search, the heuristic search algorithm prioritizes nodes estimated closest to the target.',
        ],
      },
      {
        title: 'Search Optimization and Pruning Trade-offs',
        bullets: [
          'Advanced optimization variants compare memory-bounded pruning, beam search trade-offs, and heuristic consistency limitations.',
          'Benchmarking reveals edge-case trade-offs in partially observable and adversarial state spaces.',
        ],
      },
    ]);

    const duplicateDraft = await parseUploadedFile(
      'old_logic_notes.md',
      Buffer.from(
        `# OUTDATED Logical Agents and Knowledge Representation\nLogical agents store declarative sentences in a knowledge base with formal syntax and semantics. Knowledge representation defines entailment and models across possible worlds.\n`,
      ),
    );
    const lectureDoc = await parseUploadedFile('ai_lecture.pptx', pptxBuf);

    const { concepts, stats } = await extractConceptsAndDeduplicate(
      [lectureDoc, duplicateDraft],
      '2026-12-10',
    );

    expect(concepts.length).toBe(4);
    expect(stats.redundantChunksMerged).toBeGreaterThanOrEqual(1);
    expect(stats.deduplicationPercent).toBeGreaterThan(0);

    const logicalAgents = concepts.find((c) =>
      c.title.includes('Logical Agents'),
    );
    const inference = concepts.find((c) => c.title.includes('Inference Rules'));
    const greedy = concepts.find((c) =>
      c.title.includes('Greedy Best-First Search'),
    );
    const optimization = concepts.find((c) =>
      c.title.includes('Optimization'),
    );

    expect(logicalAgents?.category).toBe('Foundational');
    expect(inference?.category).toBe('Production-Critical');
    expect(greedy?.category).toBe('Production-Critical');
    expect(optimization?.category).toBe('On-the-Job / Deep-Dive');

    // Logical Agents should be a root and precede inference
    expect(logicalAgents?.prerequisites).toEqual([]);
    expect(inference?.prerequisites).toContain(logicalAgents?.id);

    // Theory/algorithm exercise must NOT contain DevOps rollback boilerplate
    expect(greedy?.handsOnExercise.starterCode.toLowerCase()).not.toContain(
      'rollback trigger',
    );
    expect(greedy?.handsOnExercise.title.toLowerCase()).toContain('trace');
  });

  it('breaks circular prerequisite cycles and enforces topological ordering in schedules', () => {
    const baseSr = createInitialSpacedRepetitionState('2026-12-05');
    const makeConcept = (
      id: string,
      category: Concept['category'],
      minutes: number,
      prerequisites: string[],
    ): Concept => ({
      id,
      title: `Concept ${id}`,
      summary: `Summary for ${id}`,
      category,
      estimatedMinutes: minutes,
      prerequisites,
      sourceCitations: [],
      tags: [],
      handsOnExercise: {
        title: 'Ex',
        prompt: 'Prompt',
        language: 'ts',
        starterCode: '// code',
        checklist: ['step 1'],
        expectedOutcome: 'done',
        referenceSolution: 'sol',
      },
      quizQuestions: [],
      spacedRepetition: { ...baseSr },
    });

    const cyclic: Concept[] = [
      makeConcept('A', 'Foundational', 120, ['B']),
      makeConcept('B', 'Production-Critical', 120, ['A']),
      makeConcept('C', 'Production-Critical', 120, ['B']),
    ];

    const broken = breakPrerequisiteCycles(cyclic);
    expect(broken.cycleBrokenCount).toBeGreaterThanOrEqual(1);

    const chain: Concept[] = [
      makeConcept('F1', 'Foundational', 240, []),
      makeConcept('P1', 'Production-Critical', 240, ['F1']),
      makeConcept('P2', 'Production-Critical', 240, ['P1']),
    ];

    const schedule = buildTrainingSchedule(chain, {
      initialWeeks: 2,
      initialHoursPerWeek: 4,
      ojtHoursPerWeek: 4,
      weekCapacityOverrides: {},
      pinnedConceptIds: [],
    });

    const initialIds = schedule.initialWeeks.flatMap((w) =>
      w.items.map((i) => i.conceptId),
    );
    const ojtIds = schedule.ojtWeeks.flatMap((w) =>
      w.items.map((i) => i.conceptId),
    );
    expect(initialIds).toEqual(['F1', 'P1']);
    expect(ojtIds).toEqual(['P2']);
    expect(schedule.deferredCriticalCount).toBe(1);
    expect(schedule.warnings.some((w) => w.id === 'critical-deferred')).toBe(
      true,
    );
  });

  it('enforces monotonic SM-2 intervals, untouched non-due status, and surfaces due reviews over time', () => {
    const start = '2026-12-05';
    let sr = createInitialSpacedRepetitionState(start);
    expect(sr.masteryStatus).toBe('Not Started');

    for (const sampleState of [
      { repetitions: 0, intervalDays: 0, easeFactor: 2.5 },
      { repetitions: 1, intervalDays: 3, easeFactor: 2.5 },
      { repetitions: 3, intervalDays: 1, easeFactor: 1.3 },
      { repetitions: 4, intervalDays: 12, easeFactor: 2.6 },
    ]) {
      const iv = computeNextSm2Intervals(sampleState);
      expect(iv.again).toBeLessThan(iv.hard);
      expect(iv.hard).toBeLessThan(iv.good);
      expect(iv.good).toBeLessThan(iv.easy);
    }

    const untouchedConcept: Concept = {
      id: 'untouched',
      title: 'Untouched',
      summary: 'Untouched',
      category: 'Foundational',
      estimatedMinutes: 60,
      prerequisites: [],
      sourceCitations: [],
      tags: [],
      handsOnExercise: {
        title: 'Ex',
        prompt: 'P',
        language: 'ts',
        starterCode: '',
        checklist: [],
        expectedOutcome: '',
        referenceSolution: '',
      },
      quizQuestions: [],
      spacedRepetition: {
        ...createInitialSpacedRepetitionState(start, 0),
        nextReviewDate: start,
        exerciseCompleted: true,
      },
    };
    const refreshedUntouched = refreshDueStatuses([untouchedConcept], start);
    expect(refreshedUntouched[0].spacedRepetition.masteryStatus).toBe(
      'In Progress',
    );

    const expectedFirst = computeNextSm2Intervals(sr);
    sr = applySm2Review(sr, 'good', start, 'quiz', 85);
    expect(sr.intervalDays).toBe(expectedFirst.good);
    expect(sr.nextReviewDate).toBe(addDays(start, expectedFirst.good));

    const expectedSecond = computeNextSm2Intervals(sr);
    sr = applySm2Review(sr, 'good', addDays(start, expectedFirst.good), 'review');
    expect(sr.intervalDays).toBe(expectedSecond.good);
    expect(sr.masteryStatus).toBe('Mastered');

    const dummy: Concept = {
      ...untouchedConcept,
      id: 'c1',
      title: 'Test',
      summary: 'Test',
      spacedRepetition: sr,
    };

    const afterTenDays = refreshDueStatuses([dummy], addDays(start, 10));
    expect(afterTenDays[0].spacedRepetition.masteryStatus).toBe(
      'Due for Review',
    );
  });

  it('starts empty without synthetic data, ingests real files, supports constraints, quizzes, grounded Q&A, auth, export, and reset', async () => {
    const app = createApp();
    const server = app.listen(0);
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // Optional Auth Sign Up / Me — creates isolated workspace without touching guest data/workspace.json
      const testEmail = `eng_${Date.now()}@adaptpath.test`;
      const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: testEmail,
          password: 'password123',
          name: 'Test Engineer',
        }),
      });
      expect(signupRes.status).toBe(200);
      const signupData = (await signupRes.json()) as {
        token: string;
        user: { id: string; email: string };
      };
      expect(signupData.user.email).toBe(testEmail);
      const authHeader = { Authorization: `Bearer ${signupData.token}` };

      const meRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: authHeader,
      });
      expect(meRes.status).toBe(200);
      const meData = (await meRes.json()) as {
        guestMode: boolean;
        user: { email: string } | null;
      };
      expect(meData.guestMode).toBe(false);
      expect(meData.user?.email).toBe(testEmail);

      // Starts clean / empty with zero synthetic concepts
      const emptyRes = await fetch(`${baseUrl}/api/workspace`, {
        headers: authHeader,
      });
      expect(emptyRes.status).toBe(200);
      const emptyWs = (await emptyRes.json()) as {
        concepts: Concept[];
        files: unknown[];
        schedule: { readinessScore: number };
      };
      expect(emptyWs.files.length).toBe(0);
      expect(emptyWs.concepts.length).toBe(0);
      expect(emptyWs.schedule.readinessScore).toBe(0);

      // Upload real compressed PDF via /api/ingest
      const compressedStream = zlib.deflateSync(
        Buffer.from(
          'BT /F1 12 Tf 72 720 Td (Distributed Ledger Architecture and Retry Idempotency ensures safe double-entry writes under concurrent retries) Tj ET',
        ),
      );
      const syntheticPdf = Buffer.concat([
        Buffer.from(
          '%PDF-1.4\n1 0 obj << /Length ' + compressedStream.length + ' >>\nstream\n',
        ),
        compressedStream,
        Buffer.from('\nendstream\nendobj\n%%EOF'),
      ]);
      const form = new FormData();
      form.append(
        'files',
        new Blob([syntheticPdf], { type: 'application/pdf' }),
        'ledger-module.pdf',
      );
      const ingestRes = await fetch(`${baseUrl}/api/ingest`, {
        method: 'POST',
        headers: authHeader,
        body: form,
      });
      expect(ingestRes.status).toBe(200);
      const ingested = (await ingestRes.json()) as {
        concepts: Concept[];
        files: Array<{ fileName: string; extractedChars: number }>;
      };
      expect(ingested.files[0].fileName).toBe('ledger-module.pdf');
      expect(ingested.files[0].extractedChars).toBeGreaterThan(20);
      expect(ingested.concepts.length).toBeGreaterThanOrEqual(1);

      // Update constraints via PATCH
      const patchRes = await fetch(`${baseUrl}/api/constraints`, {
        method: 'PATCH',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          initialWeeks: 2,
          initialHoursPerWeek: 6,
          weekCapacityOverrides: { 2: 4 },
        }),
      });
      expect(patchRes.status).toBe(200);
      const patched = (await patchRes.json()) as {
        schedule: { initialWeeks: Array<{ capacityMinutes: number }> };
      };
      expect(patched.schedule.initialWeeks.length).toBe(2);
      expect(patched.schedule.initialWeeks[1].capacityMinutes).toBe(240);

      // Submit quiz
      const targetId = ingested.concepts[0].id;
      const quizRes = await fetch(`${baseUrl}/api/concepts/${targetId}/quiz`, {
        method: 'POST',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: [0, 1] }),
      });
      expect(quizRes.status).toBe(200);
      const quizData = (await quizRes.json()) as {
        quizResult: { scorePercent: number };
      };
      expect(quizData.quizResult.scorePercent).toBeGreaterThanOrEqual(0);

      // Grounded Resource Q&A (in-scope + out-of-scope)
      const qaInScopeRes = await fetch(`${baseUrl}/api/qa`, {
        method: 'POST',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question:
            'How does Distributed Ledger Architecture and Retry Idempotency work?',
        }),
      });
      expect(qaInScopeRes.status).toBe(200);
      const qaInScope = (await qaInScopeRes.json()) as QaResponse;
      expect(qaInScope.grounded).toBe(true);
      expect(qaInScope.citations.length).toBeGreaterThanOrEqual(1);
      expect(['gemini', 'groq', 'deterministic']).toContain(qaInScope.mode);

      const qaOutScopeRes = await fetch(`${baseUrl}/api/qa`, {
        method: 'POST',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: 'What is the Mars rover nuclear propulsion telemetry frequency?',
        }),
      });
      expect(qaOutScopeRes.status).toBe(200);
      const qaOutScope = (await qaOutScopeRes.json()) as QaResponse;
      expect(qaOutScope.grounded).toBe(false);
      expect(qaOutScope.citations.length).toBe(0);

      // Export markdown
      const exportRes = await fetch(`${baseUrl}/api/export?format=markdown`, {
        headers: authHeader,
      });
      expect(exportRes.status).toBe(200);
      const md = await exportRes.text();
      expect(md).toContain('AdaptPath AI — Training Plan');

      // Reset returns to clean empty workspace
      const resetRes = await fetch(`${baseUrl}/api/workspace/reset`, {
        method: 'POST',
        headers: authHeader,
      });
      expect(resetRes.status).toBe(200);
      const resetWs = (await resetRes.json()) as { concepts: Concept[] };
      expect(resetWs.concepts.length).toBe(0);

      // Clean up test-only user workspace file
      await fs
        .unlink(
          path.resolve(
            process.cwd(),
            'data',
            `workspace.${signupData.user.id}.json`,
          ),
        )
        .catch(() => {});
    } finally {
      server.closeAllConnections?.();
      server.close();
    }
  });
});
