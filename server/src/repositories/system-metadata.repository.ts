import { Injectable } from '@nestjs/common';
import { sql, type Insertable, type Kysely } from 'kysely';
import { InjectKysely } from 'nestjs-kysely';
import { readFile } from 'node:fs/promises';
import { GenerateSql } from 'src/decorators.js';
import { DB } from 'src/schema/index.js';
import { SystemMetadataTable } from 'src/schema/tables/system-metadata.table.js';
import type { SystemMetadata } from 'src/types.js';

type Upsert = Insertable<SystemMetadataTable>;

@Injectable()
export class SystemMetadataRepository {
  constructor(@InjectKysely() private db: Kysely<DB>) {}

  @GenerateSql({ params: ['metadata_key'] })
  async get<T extends keyof SystemMetadata>(key: T): Promise<SystemMetadata[T] | null> {
    const metadata = await this.db
      .selectFrom('system_metadata')
      .select('value')
      .where('key', '=', key)
      .executeTakeFirst();

    if (!metadata) {
      return null;
    }
    return metadata.value as SystemMetadata[T];
  }

  async set<T extends keyof SystemMetadata>(key: T, value: SystemMetadata[T]): Promise<void> {
    await this.db
      .insertInto('system_metadata')
      .values({ key, value } as Upsert)
      .onConflict((oc) => oc.columns(['key']).doUpdateSet({ value } as Upsert))
      .execute();
  }

  async upsertNestedValue(
    key: keyof SystemMetadata,
    namespace: string,
    entryKey: string,
    entryValue: string,
  ): Promise<void> {
    const initialValue = { [namespace]: { [entryKey]: entryValue } };
    await this.db
      .insertInto('system_metadata')
      .values({ key, value: initialValue } as Upsert)
      .onConflict((oc) =>
        oc.columns(['key']).doUpdateSet({
          value: sql`jsonb_set(
            coalesce(system_metadata.value, '{}'::jsonb),
            ARRAY[${namespace}::text],
            coalesce(system_metadata.value -> ${namespace}::text, '{}'::jsonb) || jsonb_build_object(${entryKey}::text, ${entryValue}::text),
            true
          )` as any,
        }),
      )
      .execute();
  }

  @GenerateSql({ params: ['metadata_key'] })
  async delete<T extends keyof SystemMetadata>(key: T): Promise<void> {
    await this.db.deleteFrom('system_metadata').where('key', '=', key).execute();
  }

  readFile(filename: string): Promise<string> {
    return readFile(filename, { encoding: 'utf8' });
  }
}
