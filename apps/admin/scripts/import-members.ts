import { readFileSync } from "fs";

import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { applyGateError } from "../lib/init-admins";
import { parseImportArgs, planMemberCsv, type ImportPlan } from "../lib/import-members";
import { createMember, listMembers } from "../lib/members-repository";
import { loadLocalEnv, readCredentials } from "./_env";

/**
 * Importa miembros desde un CSV (spec 2026-12-07, tarea T8). Cada alta es createMember: miembro, tarjeta en borrador y
 * usuario en una sola transacción. Este script nunca publica una tarjeta.
 *
 *   ENSAYO (por defecto, no escribe):
 *     pnpm --filter @c3/admin import:members --file <ruta.csv>
 *
 *   APLICAR (escribe; el proyecto debe coincidir con FIREBASE_PROJECT_ID):
 *     pnpm --filter @c3/admin import:members --file <ruta.csv> --apply --project <id> [--confirm-production]
 *
 * Con errores o conflictos no se escribe nada. Volver a ejecutarlo es seguro: los correos ya importados se omiten.
 */

const ACTOR = "import-members script";

function printPlan(plan: ImportPlan) {
  for (const { line, payload } of plan.create) {
    console.log(`  create   línea ${line} · ${payload.email} · enlace ${payload.slug} · borrador · ${payload.access.role}/${payload.access.status}`);
  }
  for (const { line, reason } of plan.skip) {
    console.log(`  skip     línea ${line} · ${reason}`);
  }
  for (const { line, reason } of plan.conflicts) {
    console.log(`  conflict línea ${line} · ${reason}`);
  }
  for (const { line, reason } of plan.errors) {
    console.log(`  error    línea ${line} · ${reason}`);
  }
  console.log(
    `Crear: ${plan.create.length}. Omitir: ${plan.skip.length}. Conflictos: ${plan.conflicts.length}. Errores: ${plan.errors.length}.`,
  );
}

async function main() {
  loadLocalEnv();

  const args = parseImportArgs(process.argv.slice(2));
  if (!args.file) {
    throw new Error("Falta --file <ruta.csv> con las columnas fullName,email,department,position.");
  }
  const csv = readFileSync(args.file, "utf8");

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
  const db = getFirestore();

  const members = await listMembers(db);
  const plan = planMemberCsv(
    csv,
    new Set(members.map((member) => member.email)),
    new Set(members.map((member) => member.cardSlug)),
  );

  console.log(`import-members · proyecto ${credentials.projectId} · ${args.apply ? "APLICAR" : "ENSAYO"}`);
  printPlan(plan);

  if (plan.errors.length > 0 || plan.conflicts.length > 0) {
    console.error("Hay errores o conflictos: no se escribe nada. Corrígelos y vuelve a ensayar.");
    process.exitCode = 1;
    return;
  }
  const admins = plan.create.filter(({ payload }) => payload.access.role === "admin");
  if (args.apply && admins.length > 0 && !args.allowAdmins) {
    console.error(`El archivo crea ${admins.length} administrador(es). Revisa el ensayo y repite con --allow-admins.`);
    process.exitCode = 1;
    return;
  }
  if (!args.apply) {
    console.log("Ensayo: no se escribió nada. Para aplicar: --apply --project <id>.");
    return;
  }

  // Cada alta es su propia transacción: si una falla, las demás siguen y volver a ejecutar completa lo pendiente.
  let created = 0;
  for (const { line, payload } of plan.create) {
    try {
      const { access, ...member } = payload;
      await createMember(db, ACTOR, member, access);
      created += 1;
    } catch (error) {
      console.error(`línea ${line} · ${error instanceof Error ? error.message : error}`);
      process.exitCode = 1;
    }
  }
  console.log(`Creados: ${created} de ${plan.create.length}.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
