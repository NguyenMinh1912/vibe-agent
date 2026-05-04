import type { DB } from "@/lib/db";

export interface SeedModule {
  name: string;
  run(db: DB): Promise<void>;
}
