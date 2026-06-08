-- Seed a default Codex provider so the agent form has a codex-capable option
-- out of the box (mirrors the "Claude (default)" provider seeded in 0014).
-- Without this, agents set to the codex runtime have no codex models to pick.
-- codex_home stays NULL → codex falls back to ~/.codex. Idempotent: skips if a
-- provider with this name already exists.
WITH seeded AS (
  INSERT INTO "ai_providers" ("name", "codex_home")
  SELECT 'Codex (default)', NULL
  WHERE NOT EXISTS (
    SELECT 1 FROM "ai_providers" WHERE "name" = 'Codex (default)'
  )
  RETURNING "id"
)
INSERT INTO "provider_models" ("provider_id", "name", "display_name", "context_window")
SELECT s.id, m.name, m.display_name, m.context_window
FROM seeded s
CROSS JOIN (VALUES
  ('gpt-5-codex', 'GPT-5 Codex', 400000),
  ('gpt-5', 'GPT-5', 400000)
) AS m(name, display_name, context_window)
ON CONFLICT ("provider_id", "name") DO NOTHING;
