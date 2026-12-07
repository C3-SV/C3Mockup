import { existsSync, readFileSync } from "fs";
import path from "path";

import { cert, getApps, initializeApp } from "firebase-admin/app";
import { FirebaseAuthError, getAuth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { normalizeFirebasePrivateKey } from "@c3/config";
import {
  applyAdminInit,
  applyGateError,
  parseInitArgs,
  planAdminInit,
  type AdminInitPlan,
} from "../lib/init-admins";
import type { StoredUser } from "../lib/users-repository";

/**
 * Administradores iniciales (spec 2026-12-07 §6). Son datos de arranque del script, NO una lista de autorización:
 * el acceso se decide por users/{email} en Firestore. La app ya no lee ADMIN_ALLOWED_EMAILS; este script solo la usa
 * como entrada de migración (con --include-legacy).
 */
const INITIAL = ["chris.marroquin2309@gmail.com", "competitivecodingclub.sv@gmail.com"];

/**
 *   ENSAYO (por defecto, no escribe):
 *     pnpm --filter @c3/admin init:admins
 *     pnpm --filter @c3/admin init:admins --include-legacy     (también importa extras de ADMIN_ALLOWED_EMAILS)
 *
 *   APLICAR (escribe; el proyecto debe coincidir con FIREBASE_PROJECT_ID):
 *     pnpm --filter @c3/admin init:admins --apply --project <id> [--confirm-production]
 *
 * Con cualquier conflicto no se escribe nada. Sin --apply el script solo lee.
 */

function loadEnvFile(filePath: string) {
  if (!existsSync(filePath)) {
    return;
  }

  const contents = readFileSync(filePath, "utf8");
  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex === -1) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    let value = trimmed.slice(separatorIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function loadLocalEnv() {
  const candidates = [
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), ".env"),
    path.resolve(__dirname, "..", ".env.local"),
    path.resolve(__dirname, "..", ".env"),
  ];

  for (const filePath of candidates) {
    loadEnvFile(filePath);
  }
}

function readCredentials() {
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      "Faltan FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL o FIREBASE_PRIVATE_KEY (en el entorno o en apps/admin/.env.local).",
    );
  }

  return { projectId, clientEmail, privateKey: normalizeFirebasePrivateKey(privateKey) };
}

async function readUsers(db: Firestore): Promise<StoredUser[]> {
  return (await db.collection("users").get()).docs.map((doc) => doc.data() as StoredUser);
}

function printPlan(plan: AdminInitPlan, includeLegacy: boolean) {
  for (const { email, kind, reason } of plan.actions) {
    console.log(`  ${kind.padEnd(8)} ${email} · ${reason}`);
  }
  for (const { email, reason } of plan.conflicts) {
    console.log(`  conflict ${email} · ${reason}`);
  }
  if (!includeLegacy) {
    for (const email of plan.legacyOnly) {
      console.log(`  legacy   ${email} · no importado (usa --include-legacy)`);
    }
  }
  console.log(`Administradores activos tras aplicar: ${plan.finalActiveAdmins}`);
}

async function printAuthStatus(emails: string[]) {
  const auth = getAuth();
  for (const email of emails) {
    try {
      const user = await auth.getUserByEmail(email);
      console.log(`  auth ${email}: existe, emailVerified ${user.emailVerified}`);
    } catch (error) {
      if (error instanceof FirebaseAuthError && error.code === "auth/user-not-found") {
        console.log(`  auth ${email}: no existe`);
      } else {
        throw error;
      }
    }
  }
}

async function main() {
  loadLocalEnv();

  const args = parseInitArgs(process.argv.slice(2));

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

  const legacy = (process.env.ADMIN_ALLOWED_EMAILS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  const plan = planAdminInit({
    existing: await readUsers(db),
    initial: INITIAL,
    legacy,
    includeLegacy: args.includeLegacy,
  });

  console.log(`init-admins · proyecto ${credentials.projectId} · ${args.apply ? "APLICAR" : "ENSAYO"}`);
  printPlan(plan, args.includeLegacy);
  await printAuthStatus(plan.actions.map(({ email }) => email));

  if (plan.conflicts.length > 0 || plan.finalActiveAdmins < 1) {
    console.error(
      plan.conflicts.length > 0
        ? "Hay conflictos: no se escribe nada. Resuélvelos y vuelve a ensayar."
        : "Quedaría menos de 1 administrador activo: no se escribe nada.",
    );
    process.exitCode = 1;
    return;
  }

  if (!args.apply) {
    console.log("Ensayo: no se escribió nada. Para aplicar: --apply --project <id>.");
    return;
  }

  const result = await applyAdminInit(db, plan, "init-admins script");
  for (const { email, reason } of result.conflicts) {
    console.error(`conflict ${email} · ${reason}`);
  }
  const activeAdmins = (await readUsers(db)).filter((user) => user.role === "admin" && user.status === "active").length;
  console.log(`Creados: ${result.created.length}. Administradores activos ahora: ${activeAdmins}.`);
  if (result.conflicts.length > 0 || activeAdmins < 1) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
