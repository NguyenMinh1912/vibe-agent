-- The "project" onboarding step has been removed from the wizard.
-- Move any user currently parked on that step to "done" so they land
-- on the final page (where they can finish onboarding) instead of
-- being bounced back to "welcome" by the unknown-step fallback.
UPDATE "users" SET "onboarding_step" = 'done' WHERE "onboarding_step" = 'project';
