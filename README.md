# AdaptPath AI — Adaptive AI-Powered Training Plan Generator
#website link:https://adaptpath-ai.onrender.com/
Built for **Code Red '26 — Unisys PS 08**.

## Core Capabilities
- **Messy Multi-File Ingestion:** Real parsers for `.pdf`, `.docx`, `.pptx`, `.txt`, `.md`, `.vtt`/`.srt`, and source code (`.py`, `.ts`, `.js`, `.sql`, `.java`, `.cpp`, `.yaml`, `.json`) with safe fallbacks so malformed/empty files never crash the workspace.
- **Deduplication & Prerequisite DAG:** TF-IDF + heading-similarity chunk clustering merges duplicate/outdated notes into canonical concepts with citations, and cycle-safe topological sorting constructs a verified DAG.
- **Dynamic Time-Constraint Engine:** Real-time sliders for Initial Onboarding Weeks (`1–8`), Study Hours/Week (`3–40`), OJT Hours/Week (`1–15`), per-week capacity overrides, and concept pinning with immediate Phase 1 vs. Phase 2 (OJT) re-planning and critical-path warnings.
- **Assessments & SM-2 Spaced Repetition:** Hands-on coding/runbook labs, graded concept quizzes, and SM-2 interval scheduling (`easeFactor`, `intervalDays`, `nextReviewDate`, `Due for Review` queue, plus time-travel simulation).
- **100% Offline Reliability + Gemini/Groq AI:** Uses `GEMINI_API_KEY` as primary LLM with automatic fallback to `GROQ_API_KEY` and a deterministic local NLP extractor/scheduler fallback if neither key is configured.
- **Grounded Resource Q&A:** Searches active document chunks (or Supabase `pgvector` embeddings) and answers with exact file/section citations.
- **Supabase (`PostgreSQL` + `pgvector`) & Optional Auth:** Run `supabase/schema.sql` and set `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` in `.env` for cloud persistence & Supabase Auth, or use instant Guest Demo Mode / local JSON persistence offline.

## Quick Start

```bash
cp .env.example .env
npm install
npm run dev
```
- Frontend (Vite): `http://localhost:5173`
- Backend API (Express): `http://localhost:3001`

## Production Build & Tests

```bash
npm run typecheck
npm test
npm run build
npm start
```
