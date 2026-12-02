-- Per-tournament match settings (owner request, 2026-12-02): "give me an
-- option also to the settings in every tournament to adjust the time and
-- all" — game points per stage (pool to 11, semis and finals to 15),
-- minutes set aside per match, and the timeout length.
--
-- One JSON column, read through services/tournaments/match-settings.ts,
-- which fills in the defaults for anything missing. Additive: null means
-- "all defaults", which is exactly how every tournament behaved before.
ALTER TABLE "Tournament" ADD COLUMN IF NOT EXISTS "matchSettings" JSONB;
