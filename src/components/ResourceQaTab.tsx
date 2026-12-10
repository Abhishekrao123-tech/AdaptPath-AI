import React, { useState } from 'react';
import { LlmProviderMode, QaResponse, WorkspaceState } from '@shared/types';
import {
  AlertCircle,
  BookOpenCheck,
  Bot,
  Cpu,
  FileText,
  Loader2,
  Send,
  Sparkles,
} from 'lucide-react';
import { HealthStatus } from '../api';

interface ResourceQaTabProps {
  workspace: WorkspaceState;
  health: HealthStatus | null;
  onAskQuestion: (question: string) => Promise<QaResponse>;
}

export const ProviderModeBadge: React.FC<{ mode: LlmProviderMode }> = ({
  mode,
}) => {
  if (mode === 'gemini') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
        <Sparkles className="h-3 w-3" />
        Gemini AI
      </span>
    );
  }
  if (mode === 'groq') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
        <Bot className="h-3 w-3" />
        Groq Fallback
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
      <Cpu className="h-3 w-3 text-slate-500" />
      Local Deterministic
    </span>
  );
};

export const ResourceQaTab: React.FC<ResourceQaTabProps> = ({
  workspace,
  health,
  onAskQuestion,
}) => {
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<QaResponse[]>([]);

  const suggestedQuestions = [
    workspace.concepts[0]
      ? `How does ${workspace.concepts[0].title} work according to the uploaded files?`
      : 'Summarize the core architecture in these files.',
    workspace.concepts[1]
      ? `What safeguards or failure handling are required for ${workspace.concepts[1].title}?`
      : 'What production risks are documented?',
    workspace.files[0]
      ? `What is defined in ${workspace.files[0].fileName}?`
      : 'Which files were ingested?',
    'What does the archive say about Mars rover telemetry?',
  ];

  const handleSubmit = async (qText: string) => {
    const trimmed = qText.trim();
    if (!trimmed || asking) return;
    setAsking(true);
    setError(null);
    try {
      const res = await onAskQuestion(trimmed);
      setHistory((prev) => [res, ...prev]);
      setQuestion('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to answer query');
    } finally {
      setAsking(false);
    }
  };

  const activePreferredMode: LlmProviderMode =
    health?.preferredMode ||
    workspace.ingestionStats.llmProvider ||
    'deterministic';

  return (
    <div className="space-y-6">
      {/* Header & Input Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BookOpenCheck className="h-4 w-4 text-indigo-600" />
              <h2 className="text-sm font-semibold text-slate-900">
                Grounded Resource Q&amp;A
              </h2>
              <ProviderModeBadge mode={activePreferredMode} />
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Ask questions across{' '}
              <strong className="text-slate-700">
                {workspace.datasetName}
              </strong>{' '}
              ({workspace.files.length} source files). Answers cite exact
              file/section references and clearly report when a topic is not
              covered.
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-[11px] text-slate-600">
            Pipeline: Gemini Primary → Groq Fallback → Local Deterministic
          </div>
        </div>

        {/* Question Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit(question);
          }}
          className="mt-4 flex flex-col gap-2 sm:flex-row"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question about the uploaded docs, schemas, code, or runbooks..."
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={asking || !question.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
          >
            {asking ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Searching...
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                Ask Grounded AI
              </>
            )}
          </button>
        </form>

        {/* Suggested Prompts */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500">Try:</span>
          {suggestedQuestions.map((sq) => (
            <button
              key={sq}
              type="button"
              disabled={asking}
              onClick={() => {
                setQuestion(sq);
                void handleSubmit(sq);
              }}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-left text-[11px] font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800"
            >
              {sq}
            </button>
          ))}
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}
      </div>

      {/* Q&A History */}
      {history.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
          Ask any technical question above to test grounded retrieval with exact
          file/section citations. Try the final chip to verify out-of-scope
          guardrails!
        </div>
      ) : (
        <div className="space-y-4">
          {history.map((item, idx) => (
            <div
              key={`${item.question}-${idx}`}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  {item.question}
                </h3>
                <div className="flex items-center gap-2">
                  <ProviderModeBadge mode={item.mode} />
                  {item.grounded ? (
                    <span className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700">
                      <BookOpenCheck className="h-3 w-3" />
                      Grounded ({item.citations.length} source
                      {item.citations.length === 1 ? '' : 's'})
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                      <AlertCircle className="h-3 w-3" />
                      Not Covered in Docs
                    </span>
                  )}
                </div>
              </div>

              <div className="whitespace-pre-line text-xs leading-relaxed text-slate-700 sm:text-sm">
                {item.answer}
              </div>

              {item.citations.length > 0 && (
                <div className="space-y-2 pt-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Supporting Source Excerpts
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {item.citations.map((cit, cIdx) => (
                      <div
                        key={cIdx}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-slate-800">
                            <FileText className="h-3.5 w-3.5 text-indigo-600" />
                            {cit.fileName} · {cit.reference}
                          </span>
                          <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500 ring-1 ring-slate-200">
                            {Math.round(cit.score * 100)}% match
                          </span>
                        </div>
                        <div className="mt-1 font-medium text-slate-700">
                          {cit.heading}
                        </div>
                        <p className="mt-1 line-clamp-3 font-mono text-[11px] text-slate-600">
                          {cit.snippet}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
