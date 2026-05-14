import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";

import { handler, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessProject } from "@/server/auth/access";
import {
  buildAuthorizeUrl,
  buildCallbackRedirectUri,
  getGithubAppConfig,
  getProjectById,
  setStateCookie,
} from "@/server/projects";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessProject(session.user.id, session.user.role, id, "view");

  await getProjectById(id);
  const cfg = getGithubAppConfig();

  const csrf = randomBytes(24).toString("base64url");
  const redirectUri = buildCallbackRedirectUri();
  const url = buildAuthorizeUrl({
    clientId: cfg.clientId,
    state: csrf,
    redirectUri,
  });

  const res = NextResponse.redirect(url);
  setStateCookie(res, {
    projectId: id,
    csrf,
    returnTo: `/projects/${id}/settings`,
    expiresAt: Date.now() + 10 * 60_000,
  });
  return res;
});
