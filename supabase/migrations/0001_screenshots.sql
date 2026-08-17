-- Recall mirrors derived screenshot metadata here. The images themselves never
-- leave the device, so this table holds text and structured analysis only.

create table if not exists public.screenshots (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  asset_id text not null,
  created_at timestamptz not null,
  detected_at timestamptz not null,
  title text,
  summary text,
  category text,
  confidence real,
  likely_intent text,
  tags text[] not null default '{}',
  analysis jsonb,
  needs_attention boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (user_id, asset_id)
);

create index if not exists screenshots_user_created_idx
  on public.screenshots (user_id, created_at desc);

create index if not exists screenshots_user_category_idx
  on public.screenshots (user_id, category);

alter table public.screenshots enable row level security;

create policy "Screenshots are private to their owner"
  on public.screenshots
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
