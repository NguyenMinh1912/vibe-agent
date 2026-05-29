-- Backfill: add Claude Opus 4.8 to every provider that was seeded with the
-- prior Opus 4.7 model in migration 0014. Skips providers that have been
-- curated manually (no opus-4-7 present), and avoids duplicates via the
-- provider_id/name unique constraint.
INSERT INTO "provider_models" ("provider_id", "name", "display_name", "context_window")
SELECT p.id, 'claude-opus-4-8', 'Claude Opus 4.8', 1000000
FROM "ai_providers" p
WHERE EXISTS (
  SELECT 1 FROM "provider_models" m
  WHERE m.provider_id = p.id AND m.name = 'claude-opus-4-7'
)
ON CONFLICT ("provider_id", "name") DO NOTHING;
