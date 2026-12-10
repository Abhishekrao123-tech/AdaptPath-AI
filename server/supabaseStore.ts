import {
  Concept,
  IngestedFileManifest,
  IngestionStats,
  ResourceChunk,
  ReviewRating,
  TimeConstraints,
  TrainingSchedule,
  WorkspaceState,
} from '../shared/types.js';
import { generateEmbedding } from './llm.js';

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
  );
}

function getSupabaseHeaders(): Record<string, string> {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();
  return {
    'Content-Type': 'application/json',
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };
}

function getRestBase(): string {
  return `${process.env.SUPABASE_URL!.trim().replace(/\/$/, '')}/rest/v1`;
}

async function supabaseFetch(
  path: string,
  init: RequestInit = {},
  timeoutMs = 6000,
): Promise<Response | null> {
  if (!isSupabaseConfigured()) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${getRestBase()}${path}`, {
      ...init,
      headers: {
        ...getSupabaseHeaders(),
        ...(init.headers || {}),
      },
      signal: controller.signal,
    });
    return resp;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function loadLatestWorkspaceFromSupabase(
  ownerId: string,
): Promise<WorkspaceState | null> {
  if (!isSupabaseConfigured()) return null;

  const wsResp = await supabaseFetch(
    `/workspaces?owner_id=eq.${encodeURIComponent(ownerId)}&order=last_updated.desc&limit=1`,
  );
  if (!wsResp || !wsResp.ok) return null;

  const rows = (await wsResp.json()) as Array<{
    id: string;
    owner_id: string;
    dataset_name: string;
    dataset_description: string;
    preset_id: string | null;
    current_date: string;
    last_updated: string;
    constraints: TimeConstraints;
    schedule: TrainingSchedule;
    ingestion_stats: IngestionStats;
    completed_week_numbers: number[];
  }>;

  if (!Array.isArray(rows) || rows.length === 0) return null;
  const row = rows[0];
  const wsId = encodeURIComponent(row.id);

  const [filesResp, conceptsResp, edgesResp, chunksResp] = await Promise.all([
    supabaseFetch(`/ingested_files?workspace_id=eq.${wsId}`),
    supabaseFetch(`/concepts?workspace_id=eq.${wsId}`),
    supabaseFetch(`/concept_prerequisites?workspace_id=eq.${wsId}`),
    supabaseFetch(
      `/resource_chunks?workspace_id=eq.${wsId}&select=id,file_name,reference,heading,content`,
    ),
  ]);

  if (!filesResp?.ok || !conceptsResp?.ok || !edgesResp?.ok) return null;

  const fileRows = (await filesResp.json()) as Array<{
    id: string;
    file_name: string;
    extension: string;
    size_bytes: number;
    extracted_chars: number;
    section_count: number;
    raw_estimated_minutes: number;
    status: IngestedFileManifest['status'];
    status_message: string;
    preview: string;
  }>;

  const conceptRows = (await conceptsResp.json()) as Array<{
    id: string;
    title: string;
    summary: string;
    category: Concept['category'];
    estimated_minutes: number;
    tags: string[];
    source_citations: Concept['sourceCitations'];
    hands_on_exercise: Concept['handsOnExercise'];
    quiz_questions: Concept['quizQuestions'];
    spaced_repetition: Concept['spacedRepetition'];
  }>;

  const edgeRows = (await edgesResp.json()) as Array<{
    concept_id: string;
    prerequisite_id: string;
  }>;

  const prereqMap = new Map<string, string[]>();
  for (const e of edgeRows) {
    if (!prereqMap.has(e.concept_id)) prereqMap.set(e.concept_id, []);
    prereqMap.get(e.concept_id)!.push(e.prerequisite_id);
  }

  const chunkRows = chunksResp?.ok
    ? ((await chunksResp.json()) as Array<{
        id: string;
        file_name: string;
        reference: string;
        heading: string;
        content: string;
      }>)
    : [];

  return {
    id: row.id,
    ownerId: row.owner_id,
    datasetName: row.dataset_name,
    datasetDescription: row.dataset_description,
    presetId: row.preset_id,
    currentDate: row.current_date,
    lastUpdated: row.last_updated,
    files: fileRows.map((f) => ({
      id: f.id,
      fileName: f.file_name,
      extension: f.extension,
      sizeBytes: f.size_bytes,
      extractedChars: f.extracted_chars,
      sectionCount: f.section_count,
      rawEstimatedMinutes: f.raw_estimated_minutes,
      status: f.status,
      statusMessage: f.status_message,
      preview: f.preview,
    })),
    ingestionStats: row.ingestion_stats,
    concepts: conceptRows.map((c) => ({
      id: c.id,
      title: c.title,
      summary: c.summary,
      category: c.category,
      estimatedMinutes: c.estimated_minutes,
      prerequisites: prereqMap.get(c.id) || [],
      sourceCitations: c.source_citations,
      tags: c.tags || [],
      handsOnExercise: c.hands_on_exercise,
      quizQuestions: c.quiz_questions,
      spacedRepetition: c.spaced_repetition,
    })),
    resourceChunks: chunkRows.map((ch) => ({
      id: ch.id,
      fileName: ch.file_name,
      reference: ch.reference,
      heading: ch.heading,
      content: ch.content,
    })),
    constraints: row.constraints,
    schedule: row.schedule,
    completedWeekNumbers: row.completed_week_numbers || [],
    persistenceMode: 'supabase',
  };
}

export async function saveWorkspaceToSupabase(
  ws: WorkspaceState,
  ownerId: string,
): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;

  const wsResp = await supabaseFetch('/workspaces', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({
      id: ws.id,
      owner_id: ownerId,
      dataset_name: ws.datasetName,
      dataset_description: ws.datasetDescription,
      preset_id: ws.presetId,
      current_date: ws.currentDate,
      last_updated: ws.lastUpdated,
      constraints: ws.constraints,
      schedule: ws.schedule,
      ingestion_stats: ws.ingestionStats,
      completed_week_numbers: ws.completedWeekNumbers,
    }),
  });

  if (!wsResp || !wsResp.ok) return false;

  const wsId = encodeURIComponent(ws.id);

  // Replace child records cleanly
  await Promise.all([
    supabaseFetch(`/ingested_files?workspace_id=eq.${wsId}`, {
      method: 'DELETE',
    }),
    supabaseFetch(`/concepts?workspace_id=eq.${wsId}`, { method: 'DELETE' }),
    supabaseFetch(`/concept_prerequisites?workspace_id=eq.${wsId}`, {
      method: 'DELETE',
    }),
    supabaseFetch(`/resource_chunks?workspace_id=eq.${wsId}`, {
      method: 'DELETE',
    }),
  ]);

  if (ws.files.length > 0) {
    await supabaseFetch('/ingested_files', {
      method: 'POST',
      body: JSON.stringify(
        ws.files.map((f) => ({
          id: f.id,
          workspace_id: ws.id,
          file_name: f.fileName,
          extension: f.extension,
          size_bytes: f.sizeBytes,
          extracted_chars: f.extractedChars,
          section_count: f.sectionCount,
          raw_estimated_minutes: f.rawEstimatedMinutes,
          status: f.status,
          status_message: f.statusMessage,
          preview: f.preview,
        })),
      ),
    });
  }

  if (ws.concepts.length > 0) {
    await supabaseFetch('/concepts', {
      method: 'POST',
      body: JSON.stringify(
        ws.concepts.map((c) => ({
          id: c.id,
          workspace_id: ws.id,
          title: c.title,
          summary: c.summary,
          category: c.category,
          estimated_minutes: c.estimatedMinutes,
          tags: c.tags,
          source_citations: c.sourceCitations,
          hands_on_exercise: c.handsOnExercise,
          quiz_questions: c.quizQuestions,
          spaced_repetition: c.spacedRepetition,
        })),
      ),
    });

    const edges = ws.concepts.flatMap((c) =>
      c.prerequisites.map((pId) => ({
        workspace_id: ws.id,
        concept_id: c.id,
        prerequisite_id: pId,
      })),
    );
    if (edges.length > 0) {
      await supabaseFetch('/concept_prerequisites', {
        method: 'POST',
        body: JSON.stringify(edges),
      });
    }
  }

  const chunks = ws.resourceChunks || [];
  if (chunks.length > 0) {
    const chunkRows = await Promise.all(
      chunks.slice(0, 60).map(async (ch) => {
        const embedding = await generateEmbedding(
          `${ch.heading}\n${ch.content}`,
        );
        return {
          id: ch.id,
          workspace_id: ws.id,
          file_name: ch.fileName,
          reference: ch.reference,
          heading: ch.heading,
          content: ch.content,
          embedding: embedding ? `[${embedding.join(',')}]` : null,
        };
      }),
    );

    await supabaseFetch('/resource_chunks', {
      method: 'POST',
      body: JSON.stringify(chunkRows),
    });
  }

  return true;
}

export async function recordQuizAttemptInSupabase(params: {
  workspaceId: string;
  conceptId: string;
  ownerId: string;
  scorePercent: number;
  ratingApplied: ReviewRating;
  answers: number[];
}): Promise<void> {
  if (!isSupabaseConfigured()) return;
  await supabaseFetch('/quiz_attempts', {
    method: 'POST',
    body: JSON.stringify({
      workspace_id: params.workspaceId,
      concept_id: params.conceptId,
      owner_id: params.ownerId,
      score_percent: params.scorePercent,
      rating_applied: params.ratingApplied,
      answers: params.answers,
    }),
  });
}

export async function searchPgvectorChunks(
  workspaceId: string,
  question: string,
  matchCount = 4,
): Promise<ResourceChunk[]> {
  if (!isSupabaseConfigured()) return [];
  const embedding = await generateEmbedding(question);
  if (!embedding) return [];

  const resp = await supabaseFetch('/rpc/match_resource_chunks', {
    method: 'POST',
    body: JSON.stringify({
      query_embedding: `[${embedding.join(',')}]`,
      match_workspace_id: workspaceId,
      match_count: matchCount,
    }),
  });

  if (!resp || !resp.ok) return [];
  const rows = (await resp.json()) as Array<{
    id: string;
    file_name: string;
    reference: string;
    heading: string;
    content: string;
  }>;
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => ({
    id: r.id,
    fileName: r.file_name,
    reference: r.reference,
    heading: r.heading,
    content: r.content,
  }));
}
