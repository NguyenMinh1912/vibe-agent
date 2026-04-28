import { created, handler, requireSession } from "@/lib/api";
import { createGlobalTerminal } from "@/server/terminal";

export const POST = handler(async (req) => {
  await requireSession(req);
  const term = await createGlobalTerminal();
  return created(term);
});
