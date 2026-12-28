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
