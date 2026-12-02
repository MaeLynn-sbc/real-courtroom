-- Owner request (2026-12-02): "can we add here how many brackets we can
-- create?" — the number of brackets (pools) planned for a category, set
-- from the tournament's Categories table before any team is registered.
-- It is the number the category's own "draw pools" form opens with; the
-- draw itself still happens there, once the teams are in.
--
-- Additive and nullable: null = not planned yet (the draw form opens
-- with 2, as it always has).
ALTER TABLE "TournamentCategory" ADD COLUMN IF NOT EXISTS "plannedPoolCount" INTEGER;
