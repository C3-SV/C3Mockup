import { cert, getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { applyGateError } from "../lib/init-admins";
import {
  applyReconciliation,
  isOldEnough,
  ORPHAN_MIN_AGE_MS,
  parseReconcileArgs,
  reconcileMedia,
  type ReconcileReport,
  type ReconcileStore,
} from "../lib/storage/reconcile";
import { createR2Store } from "../lib/storage/r2";
import { loadLocalEnv, readCredentials } from "./_env";

/**
 * Reconciliación del presupuesto de medios (spec 2026-12-07 §2, «Presupuesto»). Compara members/ y brand/directory/ en
 * R2 con storageStats/c3-media y con las claves que guardan Firestore.
 *
 *   ENSAYO (por defecto, no escribe):
 *     pnpm --filter @c3/admin storage:reconcile
 *
 *   APLICAR (reescribe el contador; el proyecto debe coincidir con FIREBASE_PROJECT_ID):
 *     pnpm --filter @c3/admin storage:reconcile --apply --project <id> [--confirm-production]
 *
 *   APLICAR Y BORRAR huérfanos de 24 h o más (nunca los referenciados ni los recientes):
 *     pnpm --filter @c3/admin storage:reconcile --apply --delete-orphans --project <id> [--confirm-production]
 *
 * Las referencias rotas solo se informan. Ejecútalo sin subidas en curso: el listado no es atómico.
 */

const ORPHAN_HOURS = ORPHAN_MIN_AGE_MS / (60 * 60 * 1000);

function printReport(report: ReconcileReport, now: Date) {
  const matches = report.counter.bytes === report.real.bytes && report.counter.objects === report.real.objects;
  console.log(`Contador guardado: ${report.counter.bytes} bytes, ${report.counter.objects} objetos.`);
  console.log(`Real en R2 (members/ y brand/directory/): ${report.real.bytes} bytes, ${report.real.objects} objetos.`);
  console.log(matches ? "Contador: coincide." : "Contador: difiere.");

  const deletable = report.orphans.filter((object) => isOldEnough(object, now)).length;
  console.log(`Huérfanos: ${report.orphans.length}. Borrables (${ORPHAN_HOURS} h o más): ${deletable}.`);
  for (const object of report.orphans) {
    const state = isOldEnough(object, now) ? "borrable" : "se conserva";
    console.log(`  ${object.key} · ${object.sizeBytes} bytes · ${object.lastModified?.toISOString() ?? "sin fecha"} · ${state}`);
  }

  console.log(`Referencias rotas: ${report.brokenRefs.length}.`);
  for (const { path, key } of report.brokenRefs) {
    console.log(`  ${path} → ${key} (no existe en R2)`);
  }
}

async function main() {
  loadLocalEnv();

  const args = parseReconcileArgs(process.argv.slice(2));
  const credentials = readCredentials();
  if (args.apply) {
    const gateError = applyGateError({
      projectId: credentials.projectId,
      requestedProject: args.project,
      confirmProduction: args.confirmProduction,
    });
    if (gateError) {
      throw new Error(gateError);
    }
  }

  if (!getApps().length) {
    initializeApp({ credential: cert(credentials), projectId: credentials.projectId });
  }
  const sdk = getFirestore();
  // FieldValue.increment no es un método de la transacción del SDK: se expone como `increment`.
  const db: ReconcileStore = {
    collection: (path) => sdk.collection(path),
    doc: (path) => sdk.doc(path),
    runTransaction: (fn) =>
      sdk.runTransaction((tx) => fn(Object.assign(tx, { increment: (amount: number) => FieldValue.increment(amount) }))),
  };
  const store = createR2Store();
  const now = new Date();

  const report = await reconcileMedia(db, store);
  console.log(`storage-reconcile · proyecto ${credentials.projectId} · ${args.apply ? "APLICAR" : "ENSAYO"}`);
  printReport(report, now);

  if (!args.apply) {
    console.log("ENSAYO: no se escribió nada. Con --apply reescribe el contador; con --apply --delete-orphans borra los borrables.");
    return;
  }

  const result = await applyReconciliation(db, store, report, { deleteOrphans: args.deleteOrphans, now });
  for (const { key, reason } of result.failed) {
    console.error(`  no se pudo borrar ${key}: ${reason}`);
  }
  console.log(`Borrados: ${result.deleted.length}. Contador reescrito: ${result.counter.bytes} bytes, ${result.counter.objects} objetos.`);
  if (result.failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
