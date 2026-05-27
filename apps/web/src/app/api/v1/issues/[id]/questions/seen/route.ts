import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessIssue } from "@/server/auth/access";
import { markIssueQuestionsSeen } from "@/server/sessions/agent/session-state";

// Clears the issue's pending-question dot. Called when the user opens the
// issue drawer or a session detail page — viewing the issue is the "I've
// seen the question" signal (VIBE-281). Idempotent: a no-op when nothing
// is pending. View access is enough; this only clears a UI hint.
export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(session.user.id, session.user.role, id, "view");
  await markIssueQuestionsSeen(id);
  return ok({ ok: true });
});
