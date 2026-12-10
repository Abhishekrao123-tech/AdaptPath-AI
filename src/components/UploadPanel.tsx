import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  FileCode2,
  FileText,
  Loader2,
  UploadCloud,
  X,
} from 'lucide-react';

interface UploadPanelProps {
  onIngest: (files: File[], datasetName?: string) => Promise<void>;
  compact?: boolean;
  onClose?: () => void;
}

const PIPELINE_STEPS = [
  'Parsing multi-format documents & code',
  'Deduplicating overlapping & outdated chunks',
  'Building cycle-safe prerequisite DAG',
  'Optimizing Phase 1 vs. OJT schedule',
];

const ACCEPTED_EXTENSIONS =
  '.pdf,.docx,.pptx,.txt,.md,.vtt,.srt,.py,.js,.ts,.tsx,.jsx,.cpp,.c,.h,.java,.sql,.json,.yaml,.yml,.go,.rs';

export const UploadPanel: React.FC<UploadPanelProps> = ({
  onIngest,
  compact,
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [datasetName, setDatasetName] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [activeStep, setActiveStep] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const addFiles = (fileList: FileList | null) => {
    if (!fileList) return;
    const incoming = Array.from(fileList);
    setSelectedFiles((prev) => {
      const existingNames = new Set(prev.map((f) => `${f.name}:${f.size}`));
      const unique = incoming.filter(
        (f) => !existingNames.has(`${f.name}:${f.size}`),
      );
      return [...prev, ...unique];
    });
    setErrorMsg(null);
  };

  const removeFile = (idx: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleRunIngestion = async () => {
    if (selectedFiles.length === 0) return;
    setIsProcessing(true);
    setErrorMsg(null);
    setActiveStep(0);

    const timer = window.setInterval(() => {
      setActiveStep((s) => (s < PIPELINE_STEPS.length - 1 ? s + 1 : s));
    }, 450);

    try {
      await onIngest(selectedFiles, datasetName.trim() || undefined);
      setActiveStep(PIPELINE_STEPS.length);
      setSelectedFiles([]);
      setDatasetName('');
      if (onClose) onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to process uploaded files',
      );
    } finally {
      window.clearInterval(timer);
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          addFiles(e.dataTransfer.files);
        }}
        onClick={() => !isProcessing && inputRef.current?.click()}
        className={`cursor-pointer rounded-xl border-2 border-dashed transition ${
          compact ? 'p-5' : 'p-7'
        } ${
          isDragging
            ? 'border-indigo-500 bg-indigo-50/70'
            : 'border-slate-300 bg-slate-50/60 hover:border-indigo-400 hover:bg-slate-50'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPTED_EXTENSIONS}
          onChange={(e) => addFiles(e.target.files)}
          className="hidden"
        />
        <div className="flex flex-col items-center text-center">
          <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-lg border border-indigo-200 bg-white text-indigo-600 shadow-sm">
            <UploadCloud className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-slate-900">
            Drop messy training archives here, or click to browse
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Supports <span className="font-mono">.pdf</span>,{' '}
            <span className="font-mono">.docx</span>,{' '}
            <span className="font-mono">.pptx</span>,{' '}
            <span className="font-mono">.txt/.md/.vtt</span>, and source code (
            <span className="font-mono">
              .py, .ts, .js, .sql, .java, .cpp, .yaml
            </span>
            )
          </p>
        </div>
      </div>

      {selectedFiles.length > 0 && (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs font-semibold text-slate-700">
              {selectedFiles.length} file{selectedFiles.length > 1 ? 's' : ''}{' '}
              staged for adaptive extraction
            </span>
            <input
              type="text"
              value={datasetName}
              onChange={(e) => setDatasetName(e.target.value)}
              placeholder="Optional archive name (e.g. Billing Service Onboarding)"
              className="w-full rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none sm:w-72"
            />
          </div>

          <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
            {selectedFiles.map((file, idx) => {
              const isCode = /\.(py|ts|tsx|js|jsx|sql|cpp|c|java|yaml|yml|json|go)$/i.test(
                file.name,
              );
              return (
                <div
                  key={`${file.name}-${idx}`}
                  className="flex items-center justify-between rounded-md border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-xs"
                >
                  <div className="flex items-center gap-2 truncate">
                    {isCode ? (
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    )}
                    <span className="truncate font-medium text-slate-800">
                      {file.name}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {(file.size / 1024).toFixed(1)} KB
                    </span>
                  </div>
                  {!isProcessing && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFile(idx);
                      }}
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {isProcessing && (
            <div className="space-y-1.5 rounded-lg border border-indigo-100 bg-indigo-50/50 p-3">
              {PIPELINE_STEPS.map((step, i) => {
                const done = i < activeStep;
                const current = i === activeStep;
                return (
                  <div key={step} className="flex items-center gap-2 text-xs">
                    {done ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" />
                    ) : current ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                    ) : (
                      <span className="h-3.5 w-3.5 rounded-full border border-slate-300" />
                    )}
                    <span
                      className={
                        done
                          ? 'font-medium text-teal-800'
                          : current
                            ? 'font-semibold text-indigo-800'
                            : 'text-slate-400'
                      }
                    >
                      {step}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {errorMsg}
            </div>
          )}

          <div className="flex justify-end gap-2">
            {!isProcessing && (
              <button
                type="button"
                onClick={() => setSelectedFiles([])}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              disabled={isProcessing}
              onClick={handleRunIngestion}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Generating Adaptive Plan...
                </>
              ) : (
                'Ingest & Generate Plan'
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
