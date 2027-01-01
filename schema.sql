-- Run this in the Supabase SQL Editor for your project.
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  name varchar(80) not null check (char_length(btrim(name)) between 2 and 80),
  email varchar(254) not null check (
    char_length(btrim(email)) between 3 and 254
    and btrim(email) ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  message text not null check (char_length(btrim(message)) between 10 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists feedback_created_at_idx
  on public.feedback (created_at desc);

alter table public.feedback enable row level security;

-- Browser/anon clients get no direct access. The backend uses the server-only
-- service role key, and its policy permits only the operations this app needs.
revoke all on table public.feedback from public, anon, authenticated;
grant select, insert on table public.feedback to service_role;

drop policy if exists "Service role can read feedback" on public.feedback;
create policy "Service role can read feedback"
  on public.feedback for select
  to service_role
  using (true);

drop policy if exists "Service role can insert feedback" on public.feedback;
create policy "Service role can insert feedback"
  on public.feedback for insert
  to service_role
  with check (
    char_length(btrim(name)) between 2 and 80
    and char_length(btrim(email)) between 3 and 254
    and char_length(btrim(message)) between 10 and 2000
  );
