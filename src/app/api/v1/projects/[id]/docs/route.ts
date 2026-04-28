import {
  created,
  handler,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { CreateDocSchema } from "@/lib/validations/doc-schema";
import { createDoc, listDocs } from "@/server/docs";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const docs = await listDocs(id);
  return ok(docs);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const input = await parseJson(req, CreateDocSchema);
  const doc = await createDoc(id, input);
  return created(doc);
});
