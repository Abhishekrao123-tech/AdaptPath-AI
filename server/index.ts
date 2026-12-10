import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import multer, { MulterError } from 'multer';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ReviewRating, TimeConstraints, WorkspaceState } from '../shared/types.js';
import { resolveUserFromRequest, signInUser, signUpUser } from './auth.js';
import { loadEnvFile } from './env.js';
import { extractConceptsAndDeduplicate } from './extractor.js';
import { getAiProviderStatus } from './llm.js';
import { ParsedDocument, parseUploadedFileFromPath } from './parsers.js';
import { answerGroundedQuestion } from './qa.js';
import { buildTrainingSchedule } from './scheduler.js';
import {
  addDays,
  applySm2Review,
  quizScoreToRating,
  refreshDueStatuses,
} from './spacedRepetition.js';
import {
  getWorkspace,
  resetWorkspaceToDefault,
  saveWorkspace,
} from './store.js';
import {
  recordQuizAttemptInSupabase,
  searchPgvectorChunks,
} from './supabaseStore.js';

loadEnvFile();

const UPLOAD_TMP_DIR = path.join(os.tmpdir(), 'adaptpath-uploads');
fs.mkdirSync(UPLOAD_TMP_DIR, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      fs.mkdirSync(UPLOAD_TMP_DIR, { recursive: true });
      cb(null, UPLOAD_TMP_DIR);
    },
    filename: (_req, file, cb) => {
      const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      cb(
        null,
        `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`,
      );
    },
  }),
  limits: {
    fileSize: 600 * 1024 * 1024, // 600 MB per file (streamed to disk)
    files: 30,
  },
});

async function getOwnerId(req: Request): Promise<string> {
  const user = await resolveUserFromRequest(req);
  return user?.id || 'guest';
}

function formatWorkspaceAsMarkdown(ws: WorkspaceState): string {
  const lines: string[] = [];
  lines.push(`# AdaptPath AI — Training Plan: ${ws.datasetName}`);
  lines.push(`- **Generated:** ${ws.lastUpdated}`);
  lines.push(`- **Simulated Clock Date:** ${ws.currentDate}`);
  lines.push(
    `- **Ingestion:** ${ws.ingestionStats.rawFilesIngested} files | ${ws.ingestionStats.uniqueConceptsExtracted} unique concepts | ${ws.ingestionStats.deduplicationPercent}% redundant chunks merged | ${ws.ingestionStats.timeSavedHours}h saved`,
  );
  lines.push(
    `- **Budget:** ${ws.constraints.initialWeeks} initial weeks @ ${ws.constraints.initialHoursPerWeek}h/wk | OJT @ ${ws.constraints.ojtHoursPerWeek}h/wk | Phase 1 Readiness: ${ws.schedule.readinessScore}%`,
  );
  lines.push('');

  if (ws.schedule.warnings.length > 0) {
    lines.push('## Schedule Warnings');
    for (const w of ws.schedule.warnings) {
      lines.push(`- **[${w.severity.toUpperCase()}] ${w.title}:** ${w.message}`);
    }
    lines.push('');
  }

  lines.push('## Phase 1: Initial Onboarding Schedule');
  for (const wk of ws.schedule.initialWeeks) {
    lines.push(
      `### ${wk.label} (${(wk.allocatedMinutes / 60).toFixed(1)}h / ${(wk.capacityMinutes / 60).toFixed(1)}h — ${wk.utilizationPercent}%)${wk.completed ? ' [COMPLETED]' : ''}`,
    );
    if (wk.items.length === 0) {
      lines.push('- _No concepts scheduled_');
    } else {
      for (const item of wk.items) {
        lines.push(
          `- **${item.title}** [${item.category}] — ${item.estimatedMinutes} min`,
        );
      }
    }
    lines.push('');
  }

  lines.push('## Phase 2: Ongoing On-the-Job (OJT) Schedule');
  for (const wk of ws.schedule.ojtWeeks) {
    lines.push(
      `### ${wk.label} (${(wk.allocatedMinutes / 60).toFixed(1)}h / ${(wk.capacityMinutes / 60).toFixed(1)}h)`,
    );
    for (const item of wk.items) {
      lines.push(
        `- **${item.title}** [${item.category}] — ${item.estimatedMinutes} min (${item.deferralReason || 'OJT'})`,
      );
    }
    lines.push('');
  }

  lines.push('## Extracted Concepts & Sources');
  for (const c of ws.concepts) {
    lines.push(`### ${c.title} (\`${c.category}\`, ${c.estimatedMinutes} min)`);
    lines.push(`${c.summary}`);
    lines.push(
      `- **Sources:** ${c.sourceCitations.map((s) => `${s.fileName} (${s.reference})`).join('; ')}`,
    );
    lines.push(
      `- **Mastery:** ${c.spacedRepetition.masteryStatus} (Interval: ${c.spacedRepetition.intervalDays}d, Next Review: ${c.spacedRepetition.nextReviewDate})`,
    );
    lines.push('');
  }

  return lines.join('\n');
}

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const status = getAiProviderStatus();
    res.json({
      ok: true,
      service: 'adaptpath-ai-api',
      llmConfigured: status.geminiConfigured || status.groqConfigured,
      ...status,
    });
  });

  // Optional Auth Routes (works with Supabase Auth or local fallback + Guest Mode)
  app.get('/api/auth/me', async (req: Request, res: Response) => {
    const user = await resolveUserFromRequest(req);
    res.json({
      user,
      guestMode: !user,
      supabaseConfigured: getAiProviderStatus().supabaseConfigured,
    });
  });

  app.post('/api/auth/signup', async (req: Request, res: Response) => {
    try {
      const email = String(req.body?.email || '').trim();
      const password = String(req.body?.password || '');
      const name = typeof req.body?.name === 'string' ? req.body.name : undefined;
      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Valid email is required.' });
        return;
      }
      if (password.length < 6) {
        res
          .status(400)
          .json({ error: 'Password must be at least 6 characters.' });
        return;
      }
      const result = await signUpUser(email, password, name);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Sign up failed',
      });
    }
  });

  app.post('/api/auth/signin', async (req: Request, res: Response) => {
    try {
      const email = String(req.body?.email || '').trim();
      const password = String(req.body?.password || '');
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }
      const result = await signInUser(email, password);
      res.json(result);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Sign in failed',
      });
    }
  });

  app.post('/api/auth/signout', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/workspace', async (req: Request, res: Response) => {
    try {
      const ownerId = await getOwnerId(req);
      const ws = await getWorkspace(ownerId);
      res.json(ws);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load workspace',
      });
    }
  });

  app.post(
    '/api/ingest',
    upload.array('files', 30),
    async (req: Request, res: Response) => {
      const uploadedFiles = (req.files as Express.Multer.File[]) || [];
      try {
        if (uploadedFiles.length === 0) {
          res.status(400).json({ error: 'No files uploaded' });
          return;
        }

        const ownerId = await getOwnerId(req);
        const current = await getWorkspace(ownerId);
        const datasetName =
          typeof req.body?.datasetName === 'string' &&
          req.body.datasetName.trim()
            ? req.body.datasetName.trim()
            : `Custom Archive (${uploadedFiles.length} file${uploadedFiles.length > 1 ? 's' : ''})`;

        const parsedDocs: ParsedDocument[] = [];
        for (const f of uploadedFiles) {
          parsedDocs.push(
            await parseUploadedFileFromPath(f.originalname, f.path, f.size),
          );
        }

        const readableCount = parsedDocs.filter(
          (d) => d.rawText.trim().length > 0,
        ).length;

        if (readableCount === 0) {
          const detail = parsedDocs
            .map((d) => `${d.manifest.fileName}: ${d.manifest.statusMessage}`)
            .join(' | ');
          res.status(422).json({
            error: `No readable text layer extracted (${detail}). Include at least one text-based .pdf, .docx, .pptx, .txt, .md, or source code file.`,
            files: parsedDocs.map((d) => d.manifest),
          });
          return;
        }

        const currentDate = new Date().toISOString().slice(0, 10);
        const { concepts, resourceChunks, stats } =
          await extractConceptsAndDeduplicate(parsedDocs, currentDate);

        const refreshed = refreshDueStatuses(concepts, currentDate);
        const resetConstraints: TimeConstraints = {
          ...current.constraints,
          pinnedConceptIds: [],
        };
        const schedule = buildTrainingSchedule(refreshed, resetConstraints, []);

        const nextWs: WorkspaceState = {
          id: `ws_custom_${Date.now().toString(36)}`,
          ownerId,
          datasetName,
          datasetDescription: `Uploaded ${uploadedFiles.length} raw file(s): ${parsedDocs.map((d) => d.manifest.fileName).join(', ')}`,
          presetId: null,
          currentDate,
          lastUpdated: new Date().toISOString(),
          files: parsedDocs.map((d) => d.manifest),
          ingestionStats: stats,
          concepts: refreshed,
          resourceChunks,
          constraints: resetConstraints,
          schedule,
          completedWeekNumbers: [],
        };

        await saveWorkspace(nextWs, ownerId);
        res.json(nextWs);
      } catch (err) {
        res.status(500).json({
          error:
            err instanceof Error ? err.message : 'Ingestion pipeline failed',
        });
      } finally {
        for (const f of uploadedFiles) {
          if (f.path) {
            fs.promises.unlink(f.path).catch(() => {});
          }
        }
      }
    },
  );

  // Grounded Resource Q&A
  app.post('/api/qa', async (req: Request, res: Response) => {
    try {
      const ownerId = await getOwnerId(req);
      const ws = await getWorkspace(ownerId);
      const question = String(req.body?.question || '');
      const pgvectorHits = await searchPgvectorChunks(ws.id, question, 4);
      const qaResponse = await answerGroundedQuestion(
        ws,
        question,
        pgvectorHits,
      );
      res.json(qaResponse);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Resource Q&A failed',
      });
    }
  });

  app.patch('/api/constraints', async (req: Request, res: Response) => {
    try {
      const ownerId = await getOwnerId(req);
      const ws = await getWorkspace(ownerId);
      const body = req.body as Partial<TimeConstraints>;

      const nextConstraints: TimeConstraints = {
        initialWeeks:
          body.initialWeeks !== undefined
            ? Math.max(1, Math.min(8, Math.round(Number(body.initialWeeks))))
            : ws.constraints.initialWeeks,
        initialHoursPerWeek:
          body.initialHoursPerWeek !== undefined
            ? Math.max(3, Math.min(40, Number(body.initialHoursPerWeek)))
            : ws.constraints.initialHoursPerWeek,
        ojtHoursPerWeek:
          body.ojtHoursPerWeek !== undefined
            ? Math.max(1, Math.min(15, Number(body.ojtHoursPerWeek)))
            : ws.constraints.ojtHoursPerWeek,
        weekCapacityOverrides:
          body.weekCapacityOverrides !== undefined
            ? body.weekCapacityOverrides
            : ws.constraints.weekCapacityOverrides,
        pinnedConceptIds:
          body.pinnedConceptIds !== undefined
            ? body.pinnedConceptIds
            : ws.constraints.pinnedConceptIds,
      };

      const cleanOverrides: Record<number, number> = {};
      for (const [k, v] of Object.entries(nextConstraints.weekCapacityOverrides)) {
        const wk = Number(k);
        if (wk >= 1 && wk <= nextConstraints.initialWeeks && Number.isFinite(v)) {
          cleanOverrides[wk] = Math.max(0, Math.min(40, Number(v)));
        }
      }
      nextConstraints.weekCapacityOverrides = cleanOverrides;

      ws.constraints = nextConstraints;
      ws.completedWeekNumbers = ws.completedWeekNumbers.filter(
        (w) => w <= nextConstraints.initialWeeks,
      );
      ws.schedule = buildTrainingSchedule(
        ws.concepts,
        nextConstraints,
        ws.completedWeekNumbers,
      );

      await saveWorkspace(ws, ownerId);
      res.json(ws);
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error ? err.message : 'Failed to update constraints',
      });
    }
  });

  app.post('/api/concepts/:id/exercise', async (req: Request, res: Response) => {
    try {
      const ownerId = await getOwnerId(req);
      const ws = await getWorkspace(ownerId);
      const concept = ws.concepts.find((c) => c.id === req.params.id);
      if (!concept) {
        res.status(404).json({ error: 'Concept not found' });
        return;
      }

      const completed =
        typeof req.body?.completed === 'boolean' ? req.body.completed : true;
      const notes =
        typeof req.body?.notes === 'string'
          ? req.body.notes
          : concept.spacedRepetition.exerciseNotes;

      concept.spacedRepetition = {
        ...concept.spacedRepetition,
        exerciseCompleted: completed,
        exerciseNotes: notes,
        masteryStatus:
          completed && concept.spacedRepetition.masteryStatus === 'Not Started'
            ? 'In Progress'
            : concept.spacedRepetition.masteryStatus,
      };

      ws.concepts = refreshDueStatuses(ws.concepts, ws.currentDate);
      await saveWorkspace(ws, ownerId);
      res.json(ws);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to update exercise',
      });
    }
  });

  app.post('/api/concepts/:id/quiz', async (req: Request, res: Response) => {
    try {
      const ownerId = await getOwnerId(req);
      const ws = await getWorkspace(ownerId);
      const concept = ws.concepts.find((c) => c.id === req.params.id);
      if (!concept) {
        res.status(404).json({ error: 'Concept not found' });
        return;
      }

      const answers = Array.isArray(req.body?.answers)
        ? (req.body.answers as number[])
        : [];
      const total = concept.quizQuestions.length;
      let correct = 0;
      const results = concept.quizQuestions.map((q, idx) => {
        const selectedIndex =
          typeof answers[idx] === 'number' ? answers[idx] : -1;
        const isCorrect = selectedIndex === q.correctIndex;
        if (isCorrect) correct += 1;
        return {
          questionId: q.id,
          selectedIndex,
          correctIndex: q.correctIndex,
          isCorrect,
          explanation: q.explanation,
        };
      });

      const scorePercent =
        total > 0 ? Math.round((correct / total) * 100) : 100;
      const rating = quizScoreToRating(scorePercent);

      concept.spacedRepetition = applySm2Review(
        concept.spacedRepetition,
        rating,
        ws.currentDate,
        'quiz',
        scorePercent,
      );

      ws.concepts = refreshDueStatuses(ws.concepts, ws.currentDate);
      await saveWorkspace(ws, ownerId);
      await recordQuizAttemptInSupabase({
        workspaceId: ws.id,
        conceptId: concept.id,
        ownerId,
        scorePercent,
        ratingApplied: rating,
        answers,
      });

      res.json({
        workspace: ws,
        quizResult: {
          scorePercent,
          correct,
          total,
          ratingApplied: rating,
          results,
        },
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to grade quiz',
      });
    }
  });

  app.post('/api/concepts/:id/review', async (req: Request, res: Response) => {
    try {
      const ownerId = await getOwnerId(req);
      const ws = await getWorkspace(ownerId);
      const concept = ws.concepts.find((c) => c.id === req.params.id);
      if (!concept) {
        res.status(404).json({ error: 'Concept not found' });
        return;
      }

      const rating = req.body?.rating as ReviewRating;
      if (!['again', 'hard', 'good', 'easy'].includes(rating)) {
        res.status(400).json({ error: 'Invalid rating' });
        return;
      }

      concept.spacedRepetition = applySm2Review(
        concept.spacedRepetition,
        rating,
        ws.currentDate,
        'review',
      );
      ws.concepts = refreshDueStatuses(ws.concepts, ws.currentDate);
      await saveWorkspace(ws, ownerId);
      res.json(ws);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to log review',
      });
    }
  });

  app.post('/api/simulate/advance', async (req: Request, res: Response) => {
    try {
      const ownerId = await getOwnerId(req);
      const ws = await getWorkspace(ownerId);
      const days = Number(req.body?.days || 0);
      const completeNextWeek = Boolean(req.body?.completeNextWeek);

      if (completeNextWeek) {
        const nextWeek = ws.schedule.initialWeeks.find(
          (w) => !ws.completedWeekNumbers.includes(w.weekNumber),
        );
        if (nextWeek) {
          ws.completedWeekNumbers.push(nextWeek.weekNumber);
          const conceptIds = new Set(nextWeek.items.map((i) => i.conceptId));
          ws.concepts = ws.concepts.map((c) => {
            if (!conceptIds.has(c.id)) return c;
            const updatedSr = applySm2Review(
              { ...c.spacedRepetition, exerciseCompleted: true },
              'good',
              ws.currentDate,
              'review',
            );
            return { ...c, spacedRepetition: updatedSr };
          });
        }
        ws.currentDate = addDays(ws.currentDate, days > 0 ? days : 7);
      } else if (days > 0) {
        ws.currentDate = addDays(ws.currentDate, Math.min(90, Math.round(days)));
      }

      ws.concepts = refreshDueStatuses(ws.concepts, ws.currentDate);
      ws.schedule = buildTrainingSchedule(
        ws.concepts,
        ws.constraints,
        ws.completedWeekNumbers,
      );

      await saveWorkspace(ws, ownerId);
      res.json(ws);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Simulation failed',
      });
    }
  });

  app.post('/api/workspace/reset', async (req: Request, res: Response) => {
    try {
      const ownerId = await getOwnerId(req);
      const ws = await resetWorkspaceToDefault(ownerId);
      res.json(ws);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to reset workspace',
      });
    }
  });

  app.get('/api/export', async (req: Request, res: Response) => {
    try {
      const ownerId = await getOwnerId(req);
      const ws = await getWorkspace(ownerId);
      const format = req.query.format === 'json' ? 'json' : 'markdown';
      if (format === 'json') {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="adaptpath-training-plan.json"',
        );
        res.send(JSON.stringify(ws, null, 2));
        return;
      }
      const md = formatWorkspaceAsMarkdown(ws);
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="adaptpath-training-plan.md"',
      );
      res.send(md);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Export failed',
      });
    }
  });

  // Serve built frontend in production if dist/ exists
  const distPath = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Always return JSON errors (including Multer upload limit errors) instead of Express HTML 500
  app.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof MulterError) {
        const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        const message =
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Uploaded file exceeds the 600 MB per-file limit.'
            : `Upload error (${err.code}): ${err.message}`;
        res.status(status).json({ error: message });
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Unexpected server error';
      res.status(500).json({ error: message });
    },
  );

  return app;
}

// Only bind a TCP port when executed directly as the entrypoint (never on import)
const currentFile = path.resolve(fileURLToPath(import.meta.url)).toLowerCase();
const entryFile = process.argv[1]
  ? path.resolve(process.argv[1]).toLowerCase()
  : '';
const isDirectRun = entryFile.length > 0 && entryFile === currentFile;

if (isDirectRun) {
  const port = Number(process.env.PORT || 3001);
  const app = createApp();
  let activeServer: ReturnType<typeof app.listen> | null = null;

  const startWithRetry = (attempt = 0) => {
    const server = app.listen(port);
    activeServer = server;

    server.once('listening', () => {
      console.log(`AdaptPath AI API running on http://localhost:${port}`);
    });

    server.once('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE' && attempt < 5) {
        console.warn(
          `Port ${port} busy during restart, retrying (${attempt + 1}/5)...`,
        );
        setTimeout(() => startWithRetry(attempt + 1), 450);
        return;
      }
      if (err.code === 'EADDRINUSE') {
        console.error(
          `Port ${port} is already in use by another process. Stop the existing server on port ${port} or set PORT=<port> before starting.`,
        );
        process.exit(1);
      }
      console.error('Server failed to start:', err);
      process.exit(1);
    });
  };

  const shutdown = () => {
    if (activeServer) {
      activeServer.closeAllConnections?.();
      activeServer.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 500).unref();
    } else {
      process.exit(0);
    }
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  startWithRetry();
}
