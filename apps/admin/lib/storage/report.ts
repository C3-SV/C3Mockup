import { evaluateUsage, getBudgetBytes, readStorageStats, STATS_DOC, type BudgetSnapshot, type UsageState } from "./budget";

/** Uso del bucket de medios para el administrador (GET /api/storage). Mide R2, no la cuenta de Cloudflare. */
export type StorageReport = {
  bytes: number;
  objects: number;
  budgetBytes: number;
  percent: number;
  state: UsageState;
};

export async function readStorageReport(
  db: { doc(path: string): { get(): Promise<BudgetSnapshot> } },
  env: Record<string, string | undefined> = process.env,
): Promise<StorageReport> {
  const stats = readStorageStats(await db.doc(STATS_DOC).get());
  const budgetBytes = getBudgetBytes(env);
  const { percent, state } = evaluateUsage(stats.bytes, budgetBytes);
  return { bytes: stats.bytes, objects: stats.objects, budgetBytes, percent, state };
}
