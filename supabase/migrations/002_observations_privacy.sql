-- ============================================================
-- FloraIQ — Supabase Database Schema
-- Migration: 002_observations_privacy
-- Run this in: Supabase Dashboard → SQL Editor → Run
--
-- Fixes: migration 001 made the observations table publicly
-- readable with `using (true)`. That exposed every user's
-- user_id together with the exact latitude/longitude of every
-- scan — effectively a public log of where each user has been.
-- ============================================================

-- 1. Remove the blanket public read policy
drop policy if exists "Observations are publicly readable" on public.observations;

-- 2. Owners can read their own rows in full
create policy "Users read own observations"
  on public.observations for select
  using (auth.uid() = user_id);

-- 3. Community/map features read through an anonymized view instead:
--    no user_id, coordinates rounded to 2 decimals (~1.1 km cell).
create or replace view public.observations_public as
  select
    id,
    scientific_name,
    common_name,
    scan_mode,
    confidence,
    risk_level,
    round(latitude::numeric, 2)::double precision  as latitude,
    round(longitude::numeric, 2)::double precision as longitude,
    country,
    created_at
  from public.observations
  where latitude is not null and longitude is not null;

grant select on public.observations_public to anon, authenticated;

-- 4. Tighten the chat_sessions update policy: 001 had `using` but no
--    `with check`, so an update could reassign a session to another user.
drop policy if exists "Users update own sessions" on public.chat_sessions;

create policy "Users update own sessions"
  on public.chat_sessions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
