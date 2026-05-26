import postgres from "postgres";

/**
 * Creates the application database if it doesn't already exist. Uses a
 * Node Postgres client because the lightweight Zonky binary bundle we
 * ship doesn't include `psql`.
 */
export async function ensureDatabase(opts: {
  host: string;
  port: number;
  superuser: string;
  superuserPassword: string;
  database: string;
}): Promise<void> {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(opts.database)) {
    throw new Error(`unsafe database name: ${opts.database}`);
  }
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(opts.superuser)) {
    throw new Error(`unsafe role name: ${opts.superuser}`);
  }

  const sql = postgres({
    host: opts.host,
    port: opts.port,
    user: opts.superuser,
    password: opts.superuserPassword,
    database: "postgres",
    max: 1,
    idle_timeout: 5,
    connect_timeout: 10,
    // The default ssl: false is correct for the loopback embedded
    // cluster — postgresql.conf has no ssl cert wired up.
  });

  try {
    const rows = await sql<{ exists: number }[]>`
      SELECT 1 AS exists FROM pg_database WHERE datname = ${opts.database}
    `;
    if (rows.length > 0) return;
    // `CREATE DATABASE` can't run in a parameterised statement and
    // can't be wrapped in a transaction. We've already validated the
    // identifiers above.
    await sql.unsafe(
      `CREATE DATABASE "${opts.database}" OWNER "${opts.superuser}"`,
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}
