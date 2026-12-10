import React, { useEffect, useRef } from 'react';

interface LandingPageProps {
  onLaunch: (preset?: string) => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onLaunch }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const CELL_SIZE = 32;
    const RADIUS = 240;
    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let rafId = 0;

    const pointer = {
      x: -9999,
      y: -9999,
      targetX: -9999,
      targetY: -9999,
      active: false,
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const handleMouseMove = (e: MouseEvent) => {
      pointer.targetX = e.clientX;
      pointer.targetY = e.clientY;
      if (!pointer.active) {
        pointer.x = e.clientX;
        pointer.y = e.clientY;
        pointer.active = true;
      }
    };

    const handleMouseLeave = () => {
      pointer.active = false;
    };

    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    document.addEventListener('mouseleave', handleMouseLeave);
    resize();

    const render = () => {
      pointer.x += (pointer.targetX - pointer.x) * 0.16;
      pointer.y += (pointer.targetY - pointer.y) * 0.16;

      ctx.clearRect(0, 0, width, height);

      if (pointer.active) {
        const radial = ctx.createRadialGradient(
          pointer.x,
          pointer.y,
          0,
          pointer.x,
          pointer.y,
          RADIUS * 1.35,
        );
        radial.addColorStop(0, 'rgba(91, 70, 246, 0.08)');
        radial.addColorStop(0.55, 'rgba(16, 185, 129, 0.035)');
        radial.addColorStop(1, 'rgba(248, 250, 252, 0)');
        ctx.fillStyle = radial;
        ctx.fillRect(0, 0, width, height);
      }

      const cols = Math.ceil(width / CELL_SIZE) + 1;
      const rows = Math.ceil(height / CELL_SIZE) + 1;

      for (let r = 0; r < rows; r++) {
        const y = r * CELL_SIZE;
        for (let c = 0; c < cols; c++) {
          const x = c * CELL_SIZE;
          const centerX = x + CELL_SIZE * 0.5;
          const centerY = y + CELL_SIZE * 0.5;

          let intensity = 0;
          if (pointer.active) {
            const dx = centerX - pointer.x;
            const dy = centerY - pointer.y;
            const dist = Math.hypot(dx, dy);
            if (dist < RADIUS) {
              intensity = Math.pow(1 - dist / RADIUS, 2);
            }
          }

          if (intensity > 0.01) {
            const isEmeraldAccent = (r + c) % 5 === 0;
            ctx.fillStyle = isEmeraldAccent
              ? `rgba(16, 185, 129, ${(intensity * 0.075).toFixed(4)})`
              : `rgba(91, 70, 246, ${(intensity * 0.085).toFixed(4)})`;
            ctx.fillRect(x + 1, y + 1, CELL_SIZE - 2, CELL_SIZE - 2);

            ctx.strokeStyle = `rgba(91, 70, 246, ${(intensity * 0.22).toFixed(4)})`;
            ctx.lineWidth = 1;
            ctx.strokeRect(x + 0.5, y + 0.5, CELL_SIZE - 1, CELL_SIZE - 1);
          }

          ctx.fillStyle =
            intensity > 0.05
              ? `rgba(91, 70, 246, ${(0.22 + intensity * 0.55).toFixed(3)})`
              : 'rgba(203, 213, 225, 0.72)';
          ctx.beginPath();
          ctx.arc(x, y, intensity > 0.05 ? 1.35 : 1.0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseleave', handleMouseLeave);
    };
  }, []);

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#F8FAFC] font-sans text-slate-900 antialiased selection:bg-indigo-100 selection:text-indigo-800">
      {/* Interactive Cursor-Reactive Background Grid & Radial Highlight Canvas */}
      <canvas
        ref={canvasRef}
        className="pointer-events-none fixed inset-0 z-0 h-full w-full"
      />

      {/* 1. MINIMAL TOP NAVIGATION BAR */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:h-[72px] sm:px-6 lg:px-8">
          {/* Brand Identity */}
          <a href="#" className="group flex items-center gap-3 focus:outline-none">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#5B46F6] text-white shadow-sm transition-colors group-hover:bg-[#4935DB]">
              <svg
                className="h-5 w-5 text-white"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 4.44-2.54Z" />
                <path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-4.44-2.54Z" />
                <circle cx="9" cy="9" r="1" fill="currentColor" />
                <circle cx="15" cy="14" r="1" fill="currentColor" />
                <path d="M9 9h3m0 5h3" />
              </svg>
            </div>
            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                  AdaptPath AI
                </span>
                <span className="hidden items-center rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-700 sm:inline-flex">
                  UNISYS PS 08 · CODE RED &apos;26
                </span>
              </div>
              <span className="hidden text-[11px] text-slate-600 md:block">
                Adaptive Engineering Curriculum &amp; Spaced-Repetition Planner
              </span>
            </div>
          </a>

          {/* Section Anchor Links */}
          <nav className="hidden items-center gap-8 text-sm font-medium text-slate-700 md:flex">
            <a
              href="#the-problem"
              className="transition-colors hover:text-[#5B46F6]"
            >
              The Problem
            </a>
            <a
              href="#how-it-works"
              className="transition-colors hover:text-[#5B46F6]"
            >
              How It Works
            </a>
            <a
              href="#capabilities"
              className="transition-colors hover:text-[#5B46F6]"
            >
              Capabilities
            </a>
          </nav>

          {/* Clean Primary CTA */}
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => onLaunch('default')}
              className="inline-flex items-center gap-2 rounded-xl bg-[#5B46F6] px-4 py-2 text-xs font-semibold text-white shadow-md transition-all hover:bg-[#4935DB] active:scale-[0.99] sm:px-5 sm:py-2.5 sm:text-sm"
            >
              <span>Launch Workspace</span>
              <svg
                className="h-4 w-4 text-white"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="2.2"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M13 7l5 5m0 0l-5 5m5-5H6"
                />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* 2. CLEAN, EDITORIAL HERO SECTION */}
        <section className="pb-16 pt-12 sm:pb-24 sm:pt-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-3xl space-y-6 text-center">
              {/* Eyebrow Badge */}
              <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 shadow-sm">
                <span className="animate-pulse-soft h-2 w-2 rounded-full bg-[#5B46F6]" />
                <span className="text-xs font-semibold text-slate-800">
                  Adaptive Engineering Onboarding
                </span>
                <span className="text-slate-300">·</span>
                <span className="text-xs font-semibold text-[#5B46F6]">
                  Deterministic NLP &amp; Spaced Repetition
                </span>
              </div>

              {/* Headline */}
              <h1 className="text-3xl font-extrabold leading-[1.14] tracking-tight text-slate-900 sm:text-5xl">
                Stop drowning new engineers in{' '}
                <span className="text-[#5B46F6]">
                  messy, unstructured docs.
                </span>
              </h1>

              {/* Plain, Compelling Explanation */}
              <p className="mx-auto max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
                Engineering teams store critical knowledge across outdated wikis,
                raw SQL schemas, incident transcripts, and scattered codebases.{' '}
                <strong className="font-semibold text-slate-900">
                  AdaptPath AI
                </strong>{' '}
                automatically distills those raw files into a logical,
                step-by-step curriculum tailored to your team&apos;s schedule.
              </p>

              {/* Two Clean CTAs */}
              <div className="flex flex-col items-center justify-center gap-3.5 pt-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => onLaunch('default')}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#5B46F6] px-6 py-3.5 text-sm font-semibold text-white shadow-md transition-all hover:bg-[#4935DB] active:scale-[0.99] sm:w-auto sm:text-base"
                >
                  <span>Launch Workspace</span>
                  <svg
                    className="h-4 w-4 text-white"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth="2.2"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M13 7l5 5m0 0l-5 5m5-5H6"
                    />
                  </svg>
                </button>

                <a
                  href="#how-it-works"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3.5 text-sm font-medium text-slate-800 shadow-sm transition-all hover:bg-slate-50 sm:w-auto sm:text-base"
                >
                  <span>See How It Works</span>
                  <svg
                    className="h-4 w-4 text-slate-500"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M19 9l-7 7-7-7"
                    />
                  </svg>
                </a>
              </div>
            </div>

            {/* CONCEPTUAL TRANSFORMATION DIAGRAM */}
            <div className="mx-auto mt-14 max-w-5xl sm:mt-16">
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xl sm:p-8 lg:p-10">
                <div className="mb-8 text-center">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-widest text-slate-500">
                    System Architecture Overview
                  </span>
                  <h2 className="mt-1 text-base font-bold text-slate-900 sm:text-lg">
                    How Raw Knowledge Becomes Operational Mastery
                  </h2>
                </div>

                {/* 3-Stage Visual Pipeline */}
                <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-11 lg:gap-4">
                  {/* STAGE 1 */}
                  <div className="space-y-3.5 rounded-2xl border border-slate-200 bg-slate-50 p-5 lg:col-span-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                        1. Raw Engineering Inputs
                      </span>
                      <span className="rounded bg-slate-200/70 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        Unstructured
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600">
                      Drop your existing documentation and source files as-is—no
                      manual formatting or cleanup required.
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-800 shadow-sm">
                        <span className="h-2 w-2 rounded-full bg-amber-500" />
                        ledger_schema.sql
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-800 shadow-sm">
                        <span className="h-2 w-2 rounded-full bg-[#5B46F6]" />
                        middleware.ts
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-800 shadow-sm">
                        <span className="h-2 w-2 rounded-full bg-rose-500" />
                        postmortem.vtt
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-800 shadow-sm">
                        <span className="h-2 w-2 rounded-full bg-slate-500" />
                        legacy_wiki.pdf
                      </span>
                    </div>
                  </div>

                  {/* CONNECTOR 1 */}
                  <div className="flex items-center justify-center lg:col-span-1">
                    <svg
                      className="hidden h-6 w-10 text-[#5B46F6] lg:block"
                      viewBox="0 0 40 24"
                      fill="none"
                    >
                      <line
                        x1="0"
                        y1="12"
                        x2="32"
                        y2="12"
                        stroke="currentColor"
                        strokeWidth="2"
                        className="animate-flow-line"
                      />
                      <path
                        d="M28 7L35 12L28 17"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <svg
                      className="h-8 w-6 text-[#5B46F6] lg:hidden"
                      viewBox="0 0 24 32"
                      fill="none"
                    >
                      <line
                        x1="12"
                        y1="0"
                        x2="12"
                        y2="24"
                        stroke="currentColor"
                        strokeWidth="2"
                        className="animate-flow-line"
                      />
                      <path
                        d="M7 20L12 27L17 20"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </div>

                  {/* STAGE 2: Center Engine Card (Explicit High-Contrast Styling) */}
                  <div className="flex flex-col items-center justify-center space-y-3 rounded-2xl border border-[#4935DB] bg-[#5B46F6] p-5 text-center text-white shadow-md lg:col-span-2">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/30 bg-white/20 text-white">
                      <svg
                        className="h-6 w-6 text-white"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z"
                        />
                      </svg>
                    </div>
                    <div className="space-y-1">
                      <div className="text-xs font-bold uppercase tracking-wide text-white">
                        2. AdaptPath Engine
                      </div>
                      <p className="text-[11px] leading-snug text-indigo-100">
                        Deduplicates chunks &amp; builds DAG order
                      </p>
                    </div>
                  </div>

                  {/* CONNECTOR 2 */}
                  <div className="flex items-center justify-center lg:col-span-1">
                    <svg
                      className="hidden h-6 w-10 text-emerald-600 lg:block"
                      viewBox="0 0 40 24"
                      fill="none"
                    >
                      <line
                        x1="0"
                        y1="12"
                        x2="32"
                        y2="12"
                        stroke="currentColor"
                        strokeWidth="2"
                        className="animate-flow-line"
                      />
                      <path
                        d="M28 7L35 12L28 17"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <svg
                      className="h-8 w-6 text-emerald-600 lg:hidden"
                      viewBox="0 0 24 32"
                      fill="none"
                    >
                      <line
                        x1="12"
                        y1="0"
                        x2="12"
                        y2="24"
                        stroke="currentColor"
                        strokeWidth="2"
                        className="animate-flow-line"
                      />
                      <path
                        d="M7 20L12 27L17 20"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </div>

                  {/* STAGE 3 */}
                  <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 lg:col-span-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-emerald-900">
                        3. Structured Path
                      </span>
                      <span className="rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        Ready to Learn
                      </span>
                    </div>
                    <ul className="space-y-2 text-xs text-slate-800">
                      <li className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-[#5B46F6]" />
                        <span className="font-medium">
                          Phase 1: Core Foundations
                        </span>
                      </li>
                      <li className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-rose-500" />
                        <span className="font-medium">
                          Critical Production Workflows
                        </span>
                      </li>
                      <li className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-600" />
                        <span className="font-medium">
                          Phase 2: OJT &amp; Spaced Review
                        </span>
                      </li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. "WHY ADAPTPATH AI?" */}
        <section
          id="the-problem"
          className="border-y border-slate-200 bg-white py-16 sm:py-24"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="mb-12 max-w-2xl">
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[#5B46F6]">
                Why AdaptPath AI?
              </span>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                Why traditional engineering onboarding breaks down
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
                Handing a new hire a folder of Confluence links and repository
                READMEs creates cognitive overload instead of clarity. Here is
                how AdaptPath AI fixes the bottleneck.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-3 lg:gap-8">
              {/* Card 1 */}
              <div className="flex flex-col justify-between space-y-6 rounded-2xl border border-slate-200 bg-slate-50 p-6">
                <div className="space-y-3">
                  <div className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800">
                    The Problem · Bloated Wikis
                  </div>
                  <h3 className="text-lg font-bold text-slate-900">
                    Duplicate &amp; Outdated Docs
                  </h3>
                  <p className="text-sm leading-relaxed text-slate-600">
                    Multiple versions of runbooks, slide decks, and meeting
                    notes repeat the same architecture details while hiding
                    critical updates.
                  </p>
                </div>
                <div className="space-y-1.5 border-t border-slate-200 pt-4">
                  <div className="font-mono text-[11px] font-semibold uppercase text-emerald-800">
                    ✓ AdaptPath Solution
                  </div>
                  <p className="text-xs leading-relaxed text-slate-700">
                    Automatically detects overlapping explanations and merges
                    redundant chunks into concise, single-source study modules.
                  </p>
                </div>
              </div>

              {/* Card 2 */}
              <div className="flex flex-col justify-between space-y-6 rounded-2xl border border-slate-200 bg-slate-50 p-6">
                <div className="space-y-3">
                  <div className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                    The Problem · Flat File Lists
                  </div>
                  <h3 className="text-lg font-bold text-slate-900">
                    No Prerequisite Sequence
                  </h3>
                  <p className="text-sm leading-relaxed text-slate-600">
                    Engineers end up reading advanced incident postmortems or
                    batch workers before understanding the underlying database
                    schema.
                  </p>
                </div>
                <div className="space-y-1.5 border-t border-slate-200 pt-4">
                  <div className="font-mono text-[11px] font-semibold uppercase text-emerald-800">
                    ✓ AdaptPath Solution
                  </div>
                  <p className="text-xs leading-relaxed text-slate-700">
                    Constructs a topological Prerequisite Graph (DAG) so
                    foundational concepts are always mastered before dependent
                    services.
                  </p>
                </div>
              </div>

              {/* Card 3 */}
              <div className="flex flex-col justify-between space-y-6 rounded-2xl border border-slate-200 bg-slate-50 p-6">
                <div className="space-y-3">
                  <div className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-800">
                    The Problem · Cram &amp; Forget
                  </div>
                  <h3 className="text-lg font-bold text-slate-900">
                    Post-Onboarding Decay
                  </h3>
                  <p className="text-sm leading-relaxed text-slate-600">
                    Reading everything in week one leads to rapid forgetting
                    when an actual production incident hits weeks later.
                  </p>
                </div>
                <div className="space-y-1.5 border-t border-slate-200 pt-4">
                  <div className="font-mono text-[11px] font-semibold uppercase text-emerald-800">
                    ✓ AdaptPath Solution
                  </div>
                  <p className="text-xs leading-relaxed text-slate-700">
                    Splits learning into Initial Onboarding vs. On-the-Job (OJT)
                    phases and schedules spaced-repetition checkpoints.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. "HOW IT WORKS" */}
        <section id="how-it-works" className="py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="mb-12 max-w-2xl">
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[#5B46F6]">
                Step-by-Step Workflow
              </span>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                How AdaptPath AI builds your curriculum
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
                A deterministic, transparent four-stage pipeline designed around
                real engineering workflows and time constraints.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {/* Step 1 */}
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all hover:shadow-md">
                <div className="mb-5 flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-[#5B46F6]">
                    <svg
                      className="h-5 w-5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                      />
                    </svg>
                  </div>
                  <span className="font-mono text-xs font-bold text-slate-500">
                    01
                  </span>
                </div>
                <h3 className="mb-2 text-base font-bold text-slate-900">
                  Ingest Any Engineering Archive
                </h3>
                <p className="text-sm leading-relaxed text-slate-600">
                  Drop raw code (
                  <code className="font-mono text-xs font-semibold text-slate-800">
                    .ts
                  </code>
                  ,{' '}
                  <code className="font-mono text-xs font-semibold text-slate-800">
                    .py
                  </code>
                  ,{' '}
                  <code className="font-mono text-xs font-semibold text-slate-800">
                    .sql
                  </code>
                  ), runbooks, architecture PDFs, or meeting transcripts without
                  pre-cleaning.
                </p>
              </div>

              {/* Step 2 */}
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all hover:shadow-md">
                <div className="mb-5 flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-[#5B46F6]">
                    <svg
                      className="h-5 w-5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
                      />
                    </svg>
                  </div>
                  <span className="font-mono text-xs font-bold text-slate-500">
                    02
                  </span>
                </div>
                <h3 className="mb-2 text-base font-bold text-slate-900">
                  Deduplicate &amp; Map Prerequisites
                </h3>
                <p className="text-sm leading-relaxed text-slate-600">
                  Automatically merges redundant explanations and builds a
                  Prerequisite Graph (DAG) so foundational concepts always come
                  first.
                </p>
              </div>

              {/* Step 3 */}
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all hover:shadow-md">
                <div className="mb-5 flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700">
                    <svg
                      className="h-5 w-5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                      />
                    </svg>
                  </div>
                  <span className="font-mono text-xs font-bold text-slate-500">
                    03
                  </span>
                </div>
                <h3 className="mb-2 text-base font-bold text-slate-900">
                  Split Into Initial vs. OJT
                </h3>
                <p className="text-sm leading-relaxed text-slate-600">
                  Separates day-one critical knowledge from deep-dive topics
                  that can wait until later—adapting automatically if onboarding
                  time shrinks.
                </p>
              </div>

              {/* Step 4 */}
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all hover:shadow-md">
                <div className="mb-5 flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
                    <svg
                      className="h-5 w-5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                  </div>
                  <span className="font-mono text-xs font-bold text-slate-500">
                    04
                  </span>
                </div>
                <h3 className="mb-2 text-base font-bold text-slate-900">
                  Retain With Spaced Repetition
                </h3>
                <p className="text-sm leading-relaxed text-slate-600">
                  Reinforces critical systems knowledge over time with targeted
                  check-ins and reviews before memory decay sets in.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 5. CLEAN CLOSING CALL-TO-ACTION BANNER */}
        <section id="capabilities" className="pb-16 sm:pb-24">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
            <div className="relative space-y-6 overflow-hidden rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xl sm:p-12">
              <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#5B46F6] via-indigo-500 to-emerald-500" />

              <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
                Ready to explore the workspace?
              </div>

              <h2 className="mx-auto max-w-2xl text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                Turn your engineering documentation into an adaptive learning
                plan today.
              </h2>

              <p className="mx-auto max-w-xl text-sm leading-relaxed text-slate-600 sm:text-base">
                Upload your raw project files, architecture PDFs, slide decks,
                SQL schemas, and meeting transcripts directly inside the planner
                to generate a tailored learning path.
              </p>

              <div className="flex flex-col flex-wrap items-center justify-center gap-3 pt-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => onLaunch()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#5B46F6] px-7 py-3.5 text-sm font-semibold text-white shadow-md transition-all hover:bg-[#4935DB] active:scale-[0.99] sm:w-auto sm:text-base"
                >
                  <span>Launch Workspace</span>
                  <svg
                    className="h-4 w-4 text-white"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth="2.2"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M13 7l5 5m0 0l-5 5m5-5H6"
                    />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* MINIMAL FOOTER */}
      <footer className="relative z-10 border-t border-slate-200 bg-white py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-xs text-slate-600 sm:flex-row sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-[#5B46F6] text-[11px] font-bold text-white">
              A
            </div>
            <span className="font-semibold text-slate-800">AdaptPath AI</span>
            <span>·</span>
            <span>
              Adaptive Engineering Curriculum &amp; Spaced-Repetition Planner
            </span>
          </div>
          <div className="font-mono text-slate-500">
            UNISYS PS 08 · CODE RED &apos;26
          </div>
        </div>
      </footer>
    </div>
  );
};
