/**
 * The Postgres contract and concurrency suites truncate every table they
 * touch. They only ever connect to TEST_DATABASE_URL, never to DATABASE_URL
 * or POSTGRES_URL, so running `npm test` with the app's database exported
 * cannot wipe it.
 */
export function testDatabaseUrl(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const url = env.TEST_DATABASE_URL?.trim();
  if (!url) return null;
  const appUrls = [env.DATABASE_URL, env.POSTGRES_URL].map((u) => u?.trim());
  if (appUrls.includes(url)) {
    throw new Error(
      "TEST_DATABASE_URL points at the application database. The Postgres test suites truncate tables, so give them a disposable database.",
    );
  }
  return url;
}

/**
 * Give one suite its own schema inside the test database. Vitest runs files
 * in parallel, and two suites truncating the same tables at once fail each
 * other's assertions.
 */
export async function testSchemaUrl(url: string, schema: string): Promise<string> {
  if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error(`bad schema name: ${schema}`);
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  try {
    await pool.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
  } finally {
    await pool.end();
  }
  const scoped = new URL(url);
  scoped.searchParams.set("options", `-c search_path=${schema}`);
  return scoped.toString();
}
