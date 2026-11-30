-- Umpire live scoring (owner request, 2026-11-30, Ill City tournament):
-- "a web page app where the umpire can log in. encode live scores."
--
-- Tournament.umpireCode: the shared sign-in code for /umpire (null = off).
-- Match.liveState / liveRev / umpireName: the point-by-point record of a
-- match scored from the umpire app, its compare-and-swap counter, and who
-- scored it.
--
-- Additive with safe defaults: every existing tournament has umpire
-- scoring off, every existing match has no live record, and a rollback to
-- the previous build ignores these columns entirely.
ALTER TABLE "Tournament" ADD COLUMN IF NOT EXISTS "umpireCode" TEXT;
ALTER TABLE "Match" ADD COLUMN IF NOT EXISTS "liveState" JSONB;
ALTER TABLE "Match" ADD COLUMN IF NOT EXISTS "liveRev" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Match" ADD COLUMN IF NOT EXISTS "umpireName" TEXT;
