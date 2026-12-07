import { normalizeEmail } from "@c3/config";
import type { StoredUser, UserStore } from "./users-repository";

/**
 * Migración de ADMIN_ALLOWED_EMAILS a users/{email} (spec 2026-12-07 §6), usada por scripts/init-admins.ts.
 *
 * Ninguna regla cambia un registro existente: lo que existe y no es un administrador activo se reporta como
 * conflicto. El planificador es puro; applyAdminInit solo crea, cada ítem en su propia transacción.
 */

// Colección de users-repository.ts (no exportada allí).
const USERS_COLLECTION = "users";
const NON_PRODUCTION_MARKERS = ["dev", "test", "staging", "local"];

export type InitAction = { email: string; kind: "create" | "promote" | "skip"; reason: string };
export type InitConflict = { email: string; reason: string };
export type AdminInitPlan = {
  actions: InitAction[];
  conflicts: InitConflict[];
  /** Extras de ADMIN_ALLOWED_EMAILS que no están en la lista inicial, importados o no. */
  legacyOnly: string[];
  finalActiveAdmins: number;
};

const isActiveAdmin = (user: Pick<StoredUser, "role" | "status">) => user.role === "admin" && user.status === "active";

export function planAdminInit(input: {
  existing: StoredUser[];
  initial: string[];
  legacy: string[];
  includeLegacy: boolean;
}): AdminInitPlan {
  const stored = new Map(input.existing.map((user) => [user.email, user]));
  const actions: InitAction[] = [];
  const conflicts: InitConflict[] = [];
  const planned = new Set<string>();

  const plan = (email: string) => {
    if (planned.has(email)) {
      return;
    }
    planned.add(email);
    const user = stored.get(email);
    if (!user) {
      actions.push({ email, kind: "create", reason: "no existe: se crea como administrador activo" });
    } else if (isActiveAdmin(user)) {
      actions.push({ email, kind: "skip", reason: "ya es administrador activo" });
    } else {
      const inactive = user.status === "inactive" ? " inactivo" : "";
      conflicts.push({ email, reason: `existe como ${user.role}${inactive}; cámbialo desde el admin` });
    }
  };

  const initialEmails: string[] = [];
  for (const raw of input.initial) {
    const email = normalizeEmail(raw);
    if (email === null) {
      conflicts.push({ email: raw.trim(), reason: "correo no válido" });
    } else {
      initialEmails.push(email);
    }
  }
  initialEmails.forEach(plan);

  const legacyOnly: string[] = [];
  for (const raw of input.legacy) {
    const email = normalizeEmail(raw);
    if (email === null) {
      conflicts.push({ email: raw.trim(), reason: "correo no válido en ADMIN_ALLOWED_EMAILS" });
    } else if (!initialEmails.includes(email) && !legacyOnly.includes(email)) {
      legacyOnly.push(email);
    }
  }
  if (input.includeLegacy) {
    legacyOnly.forEach(plan);
  }

  const creates = actions.filter(({ kind }) => kind === "create").length;
  return {
    actions,
    conflicts,
    legacyOnly,
    finalActiveAdmins: input.existing.filter(isActiveAdmin).length + creates,
  };
}

/**
 * Crea cada administrador planeado en su propia transacción. Si el correo aparece antes de confirmar, ese ítem
 * queda como conflicto y no se sobrescribe; los demás siguen.
 */
export async function applyAdminInit(db: UserStore, plan: AdminInitPlan, actorEmail: string) {
  const created: string[] = [];
  const conflicts: InitConflict[] = [];

  for (const { email, kind } of plan.actions) {
    if (kind !== "create") {
      continue;
    }
    const now = new Date().toISOString();
    const appeared = await db.runTransaction(async (tx) => {
      const ref = db.collection(USERS_COLLECTION).doc(email);
      if ((await tx.get(ref)).exists) {
        return true;
      }
      const user: StoredUser = {
        email,
        normalizedEmail: email,
        authUid: null,
        role: "admin",
        status: "active",
        memberId: null,
        displayName: "",
        createdAt: now,
        updatedAt: now,
        lastLoginAt: null,
        roleUpdatedBy: actorEmail,
        roleUpdatedAt: now,
      };
      tx.set(ref, user);
      return false;
    });

    if (appeared) {
      conflicts.push({ email, reason: "apareció durante la ejecución; no se sobrescribe" });
    } else {
      created.push(email);
    }
  }

  return { created, conflicts };
}

export type InitArgs = { apply: boolean; includeLegacy: boolean; confirmProduction: boolean; project: string | undefined };

/** Banderas del script. Una bandera desconocida (o un typo) falla: nunca se ignora en silencio. */
export function parseInitArgs(argv: string[]): InitArgs {
  const args: InitArgs = { apply: false, includeLegacy: false, confirmProduction: false, project: undefined };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--apply") {
      args.apply = true;
    } else if (arg === "--include-legacy") {
      args.includeLegacy = true;
    } else if (arg === "--confirm-production") {
      args.confirmProduction = true;
    } else if (arg === "--project") {
      args.project = argv[index + 1];
      index += 1;
    } else {
      throw new Error(`Bandera no reconocida: ${arg}.`);
    }
  }
  return args;
}

/**
 * Motivo por el que --apply no debe escribir, o null. El nombre del proyecto es una heurística contra errores de
 * tecleo, no una garantía de que sea de pruebas.
 */
export function applyGateError(input: {
  projectId: string;
  requestedProject: string | undefined;
  confirmProduction: boolean;
}): string | null {
  if (!input.requestedProject) {
    return "--apply exige --project <id> con el mismo valor que FIREBASE_PROJECT_ID.";
  }
  if (input.requestedProject !== input.projectId) {
    return `--project (${input.requestedProject}) no coincide con FIREBASE_PROJECT_ID (${input.projectId}).`;
  }
  const looksNonProduction = NON_PRODUCTION_MARKERS.some((marker) => input.projectId.toLowerCase().includes(marker));
  if (!looksNonProduction && !input.confirmProduction) {
    return `El proyecto ${input.projectId} no contiene dev, test, staging ni local: añade --confirm-production para escribir en él.`;
  }
  return null;
}
