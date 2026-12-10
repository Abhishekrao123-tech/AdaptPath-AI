import fs from 'node:fs/promises';
import path from 'node:path';
import { TimeConstraints, WorkspaceState } from '../shared/types.js';
import { buildTrainingSchedule } from './scheduler.js';
import {
  isSupabaseConfigured,
  loadLatestWorkspaceFromSupabase,
  saveWorkspaceToSupabase,
} from './supabaseStore.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');

function getLocalStorePath(ownerId: string): string {
  if (ownerId === 'guest') {
    return path.join(DATA_DIR, 'workspace.json');
  }
  const safe = ownerId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(DATA_DIR, `workspace.${safe}.json`);
}

export const DEFAULT_CONSTRAINTS: TimeConstraints = {
  initialWeeks: 3,
  initialHoursPerWeek: 12,
  ojtHoursPerWeek: 3,
  weekCapacityOverrides: {},
  pinnedConceptIds: [],
};

const cachedWorkspaces = new Map<string, WorkspaceState>();

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function createEmptyWorkspace(
  ownerId = 'guest',
  constraints: TimeConstraints = {
    ...DEFAULT_CONSTRAINTS,
    weekCapacityOverrides: {},
    pinnedConceptIds: [],
  },
): WorkspaceState {
  const currentDate = todayIso();
  const schedule = buildTrainingSchedule([], constraints, []);

  return {
    id: `ws_empty_${Date.now().toString(36)}`,
    ownerId,
    datasetName: 'No Archive Loaded',
    datasetDescription:
      'Upload .pdf, .docx, .pptx, .txt, .md, .vtt, or source code files to extract concepts, build your prerequisite DAG, and generate an adaptive training schedule.',
    presetId: null,
    currentDate,
    lastUpdated: new Date().toISOString(),
    files: [],
    ingestionStats: {
      rawFilesIngested: 0,
      totalRawChunks: 0,
      redundantChunksMerged: 0,
      deduplicationPercent: 0,
      totalRawEstimatedHours: 0,
      structuredEstimatedHours: 0,
      timeSavedHours: 0,
      timeSavedPercent: 0,
      uniqueConceptsExtracted: 0,
      extractionEngine: 'deterministic-nlp',
      llmProvider: 'deterministic',
      cycleBrokenCount: 0,
      merges: [],
    },
    concepts: [],
    resourceChunks: [],
    constraints: { ...constraints },
    schedule,
    completedWeekNumbers: [],
    persistenceMode: isSupabaseConfigured() ? 'supabase' : 'local-file',
  };
}

export async function getWorkspace(ownerId = 'guest'): Promise<WorkspaceState> {
  const cached = cachedWorkspaces.get(ownerId);
  if (cached) return cached;

  // 1. Try Supabase if configured
  if (isSupabaseConfigured()) {
    const remote = await loadLatestWorkspaceFromSupabase(ownerId);
    if (remote) {
      cachedWorkspaces.set(ownerId, remote);
      return remote;
    }
  }

  // 2. Try local JSON persistence fallback (only real user-ingested workspaces)
  try {
    const raw = await fs.readFile(getLocalStorePath(ownerId), 'utf8');
    const parsed = JSON.parse(raw) as WorkspaceState;
    if (parsed && Array.isArray(parsed.concepts)) {
      parsed.ownerId = ownerId;
      parsed.persistenceMode = 'local-file';
      cachedWorkspaces.set(ownerId, parsed);
      return parsed;
    }
  } catch {
    // No persisted workspace yet; start clean with an empty upload-ready workspace
  }

  const empty = createEmptyWorkspace(ownerId);
  cachedWorkspaces.set(ownerId, empty);
  return empty;
}

export async function saveWorkspace(
  ws: WorkspaceState,
  ownerId = ws.ownerId || 'guest',
): Promise<WorkspaceState> {
  ws.lastUpdated = new Date().toISOString();
  ws.ownerId = ownerId;

  let persistedToSupabase = false;
  if (isSupabaseConfigured()) {
    persistedToSupabase = await saveWorkspaceToSupabase(ws, ownerId);
  }
  ws.persistenceMode = persistedToSupabase ? 'supabase' : 'local-file';
  cachedWorkspaces.set(ownerId, ws);

  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(
      getLocalStorePath(ownerId),
      JSON.stringify(ws, null, 2),
      'utf8',
    );
  } catch {
    // Non-fatal in read-only test environments
  }
  return ws;
}

export async function resetWorkspaceToDefault(
  ownerId = 'guest',
): Promise<WorkspaceState> {
  const empty = createEmptyWorkspace(ownerId);
  return saveWorkspace(empty, ownerId);
}
