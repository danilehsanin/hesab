// Schema migrations. Owner: thread A.
// Each change of SCHEMA_VERSION adds MIGRATIONS[N] = (snapshot) => snapshot of version N+1. Pure; never deletes data.
// store.js keeps an encrypted copy of the pre-migration data in meta 'preMigration' before applying.
// After Danil has entered real data, any schema change needs his approval (DECISIONS T3).
import { SCHEMA_VERSION } from './contracts.js';
import { migrateDealsV2 } from './realestate.js';

export const MIGRATIONS = {
  1: migrateDealsV2,   // 2026-12-05: real-estate projects -> deals (dealType, new statuses, solo = me 100%)
};

/** Migrate a snapshot from version `from` to `to`. Throws if a step is missing or `from` is newer than this app. */
export function migrate(snapshot, from, to = SCHEMA_VERSION, migrations = MIGRATIONS) {
  if (from > to) throw new Error(`داده از نسخه‌ی جدیدتر اپ است (${from} > ${to}). اپ را به‌روز کنید.`);
  let snap = structuredClone(snapshot);
  for (let v = from; v < to; v++) {
    const step = migrations[v];
    if (!step) throw new Error(`مسیر مهاجرت از نسخه‌ی ${v} به ${v + 1} وجود ندارد`);
    snap = step(snap);
  }
  return snap;
}
