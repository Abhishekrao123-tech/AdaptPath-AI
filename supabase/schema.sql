-- AdaptPath AI — Supabase (PostgreSQL + pgvector) Schema
-- Run this SQL in your Supabase SQL Editor before enabling SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY.

create extension if not exists vector;

-- 1. Workspaces (scoped by owner_id: 'guest' or auth.users.id::text)
create table if not exists public.workspaces (
  id text primary key,
  owner_id text not null default 'guest',
  dataset_name text not null,
  dataset_description text not null default '',
  preset_id text,
  current_date text not null,
  last_updated timestamptz not null default now(),
  constraints jsonb not null default '{}'::jsonb,
  schedule jsonb not null default '{}'::jsonb,
  ingestion_stats jsonb not null default '{}'::jsonb,
  completed_week_numbers integer[] not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists idx_workspaces_owner_updated
  on public.workspaces (owner_id, last_updated desc);

-- 2. Ingested File Manifests
create table if not exists public.ingested_files (
  id text not null,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  file_name text not null,
  extension text not null,
  size_bytes bigint not null default 0,
  extracted_chars integer not null default 0,
  section_count integer not null default 0,
  raw_estimated_minutes integer not null default 0,
  status text not null,
  status_message text not null default '',
  preview text not null default '',
  primary key (workspace_id, id)
);

-- 3. Extracted Concepts (curriculum + exercise + quiz + SM-2 state)
create table if not exists public.concepts (
  id text not null,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  title text not null,
  summary text not null,
  category text not null,
  estimated_minutes integer not null,
  tags text[] not null default '{}',
  source_citations jsonb not null default '[]'::jsonb,
  hands_on_exercise jsonb not null default '{}'::jsonb,
  quiz_questions jsonb not null default '[]'::jsonb,
  spaced_repetition jsonb not null default '{}'::jsonb,
  primary key (workspace_id, id)
);

-- 4. Prerequisite DAG Edges
create table if not exists public.concept_prerequisites (
  workspace_id text not null references public.workspaces(id) on delete cascade,
  concept_id text not null,
  prerequisite_id text not null,
  primary key (workspace_id, concept_id, prerequisite_id)
);

-- 5. Quiz Attempts Log
create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null references public.workspaces(id) on delete cascade,
  concept_id text not null,
  owner_id text not null default 'guest',
  score_percent integer not null,
  rating_applied text not null,
  answers jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- 6. Resource Chunks + pgvector Embeddings (768-d Gemini text-embedding-004)
create table if not exists public.resource_chunks (
  id text not null,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  file_name text not null,
  reference text not null,
  heading text not null,
  content text not null,
  embedding vector(768),
  primary key (workspace_id, id)
);

create index if not exists idx_resource_chunks_embedding
  on public.resource_chunks using ivfflat (embedding vector_cosine_ops)
  with (lists = 50);

-- 7. Vector similarity search RPC for Grounded Resource Q&A
create or replace function public.match_resource_chunks (
  query_embedding vector(768),
  match_workspace_id text,
  match_count integer default 5
)
returns table (
  id text,
  file_name text,
  reference text,
  heading text,
  content text,
  similarity double precision
)
language sql stable
as $$
  select
    rc.id,
    rc.file_name,
    rc.reference,
    rc.heading,
    rc.content,
    1 - (rc.embedding <=> query_embedding) as similarity
  from public.resource_chunks rc
  where rc.workspace_id = match_workspace_id
    and rc.embedding is not null
  order by rc.embedding <=> query_embedding
  limit match_count;
$$;
