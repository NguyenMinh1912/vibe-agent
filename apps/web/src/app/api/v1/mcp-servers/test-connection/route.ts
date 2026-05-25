import { handler, ok, parseJson, requireSession } from "@/lib/api";
import { TestMcpServerConnectionSchema } from "@/lib/validations/mcp-server-schema";
import { testMcpServerConnection } from "@/server/mcp-servers";

// Probe an MCP endpoint without persisting anything. Accepts the form
// values the user is currently editing (URL + headers) so they can
// validate before saving; if `id` is supplied and headers are omitted,
// the server falls back to the saved (decrypted) headers.
export const POST = handler(async (req) => {
  await requireSession(req);
  const input = await parseJson(req, TestMcpServerConnectionSchema);
  const result = await testMcpServerConnection(input);
  return ok(result);
});
