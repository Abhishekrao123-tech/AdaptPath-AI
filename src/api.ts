import {
  AuthUser,
  LlmProviderMode,
  QaResponse,
  ReviewRating,
  TimeConstraints,
  WorkspaceState,
} from '@shared/types';

const TOKEN_STORAGE_KEY = 'adaptpath_auth_token';

export function getStoredAuthToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredAuthToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = getStoredAuthToken();
  return token
    ? { ...extra, Authorization: `Bearer ${token}` }
    : { ...extra };
}

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    let parsedError = '';
    try {
      const json = JSON.parse(raw) as { error?: string };
      parsedError = json.error || '';
    } catch {
      parsedError = raw
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 180);
    }
    throw new Error(parsedError || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export interface HealthStatus {
  ok: boolean;
  llmConfigured: boolean;
  geminiConfigured: boolean;
  groqConfigured: boolean;
  supabaseConfigured: boolean;
  preferredMode: LlmProviderMode;
}

export const api = {
  async getHealth(): Promise<HealthStatus> {
    return handleJson<HealthStatus>(await fetch('/api/health'));
  },

  async getAuthMe(): Promise<{
    user: AuthUser | null;
    guestMode: boolean;
    supabaseConfigured: boolean;
  }> {
    return handleJson(
      await fetch('/api/auth/me', { headers: authHeaders() }),
    );
  },

  async signUp(
    email: string,
    password: string,
    name?: string,
  ): Promise<{ user: AuthUser; token: string }> {
    const res = await handleJson<{ user: AuthUser; token: string }>(
      await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, name }),
      }),
    );
    setStoredAuthToken(res.token);
    return res;
  },

  async signIn(
    email: string,
    password: string,
  ): Promise<{ user: AuthUser; token: string }> {
    const res = await handleJson<{ user: AuthUser; token: string }>(
      await fetch('/api/auth/signin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      }),
    );
    setStoredAuthToken(res.token);
    return res;
  },

  async signOut(): Promise<void> {
    await fetch('/api/auth/signout', {
      method: 'POST',
      headers: authHeaders(),
    }).catch(() => {});
    setStoredAuthToken(null);
  },

  async getWorkspace(): Promise<WorkspaceState> {
    return handleJson<WorkspaceState>(
      await fetch('/api/workspace', { headers: authHeaders() }),
    );
  },

  async ingestFiles(
    files: File[],
    datasetName?: string,
  ): Promise<WorkspaceState> {
    const form = new FormData();
    if (datasetName) {
      form.append('datasetName', datasetName);
    }
    for (const file of files) {
      form.append('files', file);
    }
    return handleJson<WorkspaceState>(
      await fetch('/api/ingest', {
        method: 'POST',
        headers: authHeaders(),
        body: form,
      }),
    );
  },

  async askResourceQa(question: string): Promise<QaResponse> {
    return handleJson<QaResponse>(
      await fetch('/api/qa', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ question }),
      }),
    );
  },

  async updateConstraints(
    patch: Partial<TimeConstraints>,
  ): Promise<WorkspaceState> {
    return handleJson<WorkspaceState>(
      await fetch('/api/constraints', {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(patch),
      }),
    );
  },

  async updateExercise(
    conceptId: string,
    completed: boolean,
    notes: string,
  ): Promise<WorkspaceState> {
    return handleJson<WorkspaceState>(
      await fetch(`/api/concepts/${encodeURIComponent(conceptId)}/exercise`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ completed, notes }),
      }),
    );
  },

  async submitQuiz(
    conceptId: string,
    answers: number[],
  ): Promise<{
    workspace: WorkspaceState;
    quizResult: {
      scorePercent: number;
      correct: number;
      total: number;
      ratingApplied: ReviewRating;
      results: Array<{
        questionId: string;
        selectedIndex: number;
        correctIndex: number;
        isCorrect: boolean;
        explanation: string;
      }>;
    };
  }> {
    return handleJson(
      await fetch(`/api/concepts/${encodeURIComponent(conceptId)}/quiz`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ answers }),
      }),
    );
  },

  async logReview(
    conceptId: string,
    rating: ReviewRating,
  ): Promise<WorkspaceState> {
    return handleJson<WorkspaceState>(
      await fetch(`/api/concepts/${encodeURIComponent(conceptId)}/review`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ rating }),
      }),
    );
  },

  async simulateAdvance(options: {
    days?: number;
    completeNextWeek?: boolean;
  }): Promise<WorkspaceState> {
    return handleJson<WorkspaceState>(
      await fetch('/api/simulate/advance', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(options),
      }),
    );
  },

  async resetWorkspace(): Promise<WorkspaceState> {
    return handleJson<WorkspaceState>(
      await fetch('/api/workspace/reset', {
        method: 'POST',
        headers: authHeaders(),
      }),
    );
  },

  async exportPlan(format: 'markdown' | 'json'): Promise<string> {
    const res = await fetch(`/api/export?format=${format}`, {
      headers: authHeaders(),
    });
    if (!res.ok) throw new Error('Export failed');
    return res.text();
  },
};
