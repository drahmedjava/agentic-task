import pg from 'pg';

// Tests get their own database next to the dev one, so they never touch real chats
// (the API's startup recovery would otherwise close a turn running in the dev app).
export default async function createTestDatabase() {
  process.loadEnvFile(new URL('../../../.env', import.meta.url).pathname);
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const { rowCount } = await client.query("select 1 from pg_database where datname = 'workspace_test'");
  if (!rowCount) await client.query('create database workspace_test');
  await client.end();
}
