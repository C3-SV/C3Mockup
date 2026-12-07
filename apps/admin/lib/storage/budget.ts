import { ApiError } from "../event-page-repository";

/**
 * Presupuesto de almacenamiento del bucket de medios (spec 2026-12-07 §2, «Presupuesto»). Mide lo que hay en R2,
 * no la cuenta de Cloudflare.
 *
 * - storageStats/c3-media guarda { bytes, objects }. Cada subida o borrado lo actualiza en su misma transacción, así
 *   no hace falta listar el bucket en cada subida. Una reconciliación futura lo recalcula desde R2 si se desvía.
 * - Estados: 90 % o más, aviso; 95 % o más, bloqueado. Bloqueado rechaza subidas nuevas, pero reemplazar por algo
 *   menor o borrar sigue permitido (delta ≤ 0).
 * - Como users-repository, recibe un adaptador con la forma mínima de Firestore, no el SDK.
 */

export const STATS_DOC = "storageStats/c3-media";

const DEFAULT_BUDGET_BYTES = 2 * 1024 ** 3;
const WARNING_PERCENT = 90;
const BLOCKED_PERCENT = 95;

export type StorageStats = { bytes: number; objects: number };
export type UsageState = "ok" | "warning" | "blocked";

export interface BudgetDocRef {
  readonly path: string;
}

export interface BudgetSnapshot {
  readonly exists: boolean;
  data(): unknown;
}

/** Forma mínima de la transacción de Firestore. `increment` equivale a FieldValue.increment del SDK. */
export interface BudgetTransaction {
  get(ref: BudgetDocRef): Promise<BudgetSnapshot>;
  set(ref: BudgetDocRef, data: Record<string, unknown>, options: { merge: true }): unknown;
  increment(amount: number): unknown;
}

/** Presupuesto en bytes desde R2_BUDGET_BYTES; sin valor, 2 GiB. Un valor no positivo es un error de configuración. */
export function getBudgetBytes(env: Record<string, string | undefined> = process.env): number {
  const raw = env.R2_BUDGET_BYTES?.trim();
  if (!raw) {
    return DEFAULT_BUDGET_BYTES;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new ApiError(500, "R2_BUDGET_BYTES debe ser un número positivo de bytes.");
  }
  return value;
}

/** Porcentaje usado y estado. Compara multiplicando, sin dividir, para que el umbral exacto no dependa de la división. */
export function evaluateUsage(bytes: number, budget: number): { percent: number; state: UsageState } {
  const scaled = bytes * 100;
  let state: UsageState = "ok";
  if (scaled >= BLOCKED_PERCENT * budget) {
    state = "blocked";
  } else if (scaled >= WARNING_PERCENT * budget) {
    state = "warning";
  }
  return { percent: (bytes / budget) * 100, state };
}

/** Rechaza una subida nueva (delta > 0) cuando el presupuesto está bloqueado. Borrar o reemplazar por algo menor pasa. */
export function assertUploadAllowed(stats: StorageStats, incomingDelta: number, budget: number = getBudgetBytes()): void {
  if (incomingDelta > 0 && evaluateUsage(stats.bytes, budget).state === "blocked") {
    throw new ApiError(507, "Almacenamiento al límite; avisa a un administrador.");
  }
}

const safeCount = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);

/** Lee las estadísticas guardadas; sin documento, o con valores que no son números positivos, cuenta como cero. */
export function readStorageStats(snapshot: BudgetSnapshot): StorageStats {
  const data = (snapshot.exists ? snapshot.data() : undefined) as Record<string, unknown> | undefined;
  return { bytes: safeCount(data?.bytes), objects: safeCount(data?.objects) };
}

/** Delta que no deja el total por debajo de cero. El `|| 0` evita devolver -0 cuando el total ya es cero. */
const bounded = (delta: number, total: number): number => Math.max(delta, -total) || 0;

/**
 * Suma el delta al presupuesto dentro de la transacción. Firestore exige leer antes de escribir: llámalo después de
 * las demás lecturas de la transacción. El decremento se acota al total guardado para no bajar de cero.
 */
export async function applyDelta(
  tx: BudgetTransaction,
  ref: BudgetDocRef,
  deltaBytes: number,
  deltaObjects: number,
  now: string,
): Promise<void> {
  const current = readStorageStats(await tx.get(ref));
  tx.set(
    ref,
    {
      bytes: tx.increment(bounded(deltaBytes, current.bytes)),
      objects: tx.increment(bounded(deltaObjects, current.objects)),
      updatedAt: now,
    },
    { merge: true },
  );
}
