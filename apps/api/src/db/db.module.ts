import { Global, Module, OnApplicationShutdown, Inject } from '@nestjs/common';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import * as schema from './schema.js';

export const DB = Symbol('DB');
export type Db = NodePgDatabase<typeof schema>;

const pool = new Pool({ connectionString: config.DATABASE_URL });

@Global()
@Module({
  providers: [
    {
      provide: DB,
      // Apply pending migrations before anything uses the database.
      useFactory: async (): Promise<Db> => {
        const db = drizzle(pool, { schema });
        const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));
        await migrate(db, { migrationsFolder });
        return db;
      },
    },
  ],
  exports: [DB],
})
export class DbModule implements OnApplicationShutdown {
  async onApplicationShutdown() {
    await pool.end();
  }
}

export const InjectDb = () => Inject(DB);
