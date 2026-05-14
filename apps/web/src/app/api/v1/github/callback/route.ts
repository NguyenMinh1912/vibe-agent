import { NextResponse } from "next/server";

import { env } from "@/config/env";
import { ApiError, handler, parseQuery, requireSession } from "@/lib/api";
import { GithubCallbackQuerySchema } from "@/lib/validations/project-schema";
import {
  clearStateCookie,
  connectProjectFromCallback,
  readStateCookie,
} from "@/server/projects";

export const GET = handler(async (req) => {
  await requireSession(req);
  const { code, state } = parseQuery(req, GithubCallbackQuerySchema);

  const stateCookie = readStateCookie(req);
  if (!stateCookie || stateCookie.csrf !== state) {
    throw ApiError.badRequest("Invalid OAuth state");
  }

  await connectProjectFromCallback({
    projectId: stateCookie.projectId,
    code,
  });

  const target = new URL(stateCookie.returnTo, env.VIBE_WEB_URL);
  target.searchParams.set("github", "connected");
  const res = NextResponse.redirect(target);
  clearStateCookie(res);
  return res;
});
