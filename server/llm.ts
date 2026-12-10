import { LlmProviderMode } from '../shared/types.js';

export interface LlmGenerationResult {
  text: string;
  provider: Exclude<LlmProviderMode, 'deterministic'>;
  model: string;
}

export interface AiProviderStatus {
  geminiConfigured: boolean;
  groqConfigured: boolean;
  supabaseConfigured: boolean;
  preferredMode: LlmProviderMode;
}

export function getAiProviderStatus(): AiProviderStatus {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const groqConfigured = Boolean(process.env.GROQ_API_KEY?.trim());
  const supabaseConfigured = Boolean(
    process.env.SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
  );

  const preferredMode: LlmProviderMode = geminiConfigured
    ? 'gemini'
    : groqConfigured
      ? 'groq'
      : 'deterministic';

  return {
    geminiConfigured,
    groqConfigured,
    supabaseConfigured,
    preferredMode,
  };
}

async function callGemini(
  systemPrompt: string,
  userPrompt: string,
  timeoutMs: number,
): Promise<LlmGenerationResult | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-2.0-flash';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: userPrompt }],
            },
          ],
          generationConfig: {
            temperature: 0.2,
          },
        }),
        signal: controller.signal,
      },
    );

    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) return null;
    return { text, provider: 'gemini', model };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function callGroq(
  systemPrompt: string,
  userPrompt: string,
  timeoutMs: number,
): Promise<LlmGenerationResult | null> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;

  const model =
    process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetch(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal: controller.signal,
      },
    );

    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) return null;
    return { text, provider: 'groq', model };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls Gemini (primary) and automatically falls back to Groq if Gemini
 * is unconfigured, rate-limited, or errors. Returns null if both fail.
 */
export async function generateWithLlmFallback(
  systemPrompt: string,
  userPrompt: string,
  timeoutMs = 12000,
): Promise<LlmGenerationResult | null> {
  const geminiResult = await callGemini(systemPrompt, userPrompt, timeoutMs);
  if (geminiResult) return geminiResult;

  const groqResult = await callGroq(systemPrompt, userPrompt, timeoutMs);
  if (groqResult) return groqResult;

  return null;
}

/**
 * Generates a 768-d embedding via Gemini text-embedding-004 for pgvector storage/search.
 */
export async function generateEmbedding(
  text: string,
  timeoutMs = 8000,
): Promise<number[] | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || !text.trim()) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'models/text-embedding-004',
          content: {
            parts: [{ text: text.slice(0, 4000) }],
          },
        }),
        signal: controller.signal,
      },
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      embedding?: { values?: number[] };
    };
    const values = data.embedding?.values;
    return Array.isArray(values) && values.length > 0 ? values : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
