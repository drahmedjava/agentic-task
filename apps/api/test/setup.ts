// Same environment as the running API...
process.loadEnvFile(new URL('../../../.env', import.meta.url).pathname);
// ...but a separate database and Redis db (see global-setup.ts).
process.env.DATABASE_URL = process.env.DATABASE_URL!.replace(/\/[^/]+$/, '/workspace_test');
process.env.REDIS_URL = `${process.env.REDIS_URL!.replace(/\/\d+$/, '')}/1`;
