import { handler, ok } from "@/lib/api";

export const GET = handler(async () => {
  return ok({
    status: "healthy",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});
