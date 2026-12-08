import { describe, expect, it } from "vitest";
import { applyAdminInit, applyGateError, parseInitArgs, planAdminInit } from "@/lib/init-admins";
import type { StoredUser } from "@/lib/users-repository";
import { FakeFirestore } from "./helpers/fake-firestore";

/**
 * Migración de ADMIN_ALLOWED_EMAILS a users/{email} (spec 2026-12-07 §6). Corre contra el Firestore simulado.
 */

const [CHRIS, CLUB] = ["chris.marroquin2309@gmail.com", "competitivecodingclub.sv@gmail.com"];
const ACTOR = "init-admins script";

function storedUser(email: string, over: Partial<StoredUser> = {}): StoredUser {
  return {
    email,
    normalizedEmail: email,
    authUid: null,
    role: "member",
    status: "active",
    memberId: null,
    displayName: "",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    lastLoginAt: null,
    roleUpdatedBy: null,
    roleUpdatedAt: null,
    ...over,
  };
}

function storedIn(db: FakeFirestore): StoredUser[] {
  return db.ids("users").map((id) => db.read("users", id) as StoredUser);
}

function plan(existing: StoredUser[], over: { initial?: string[]; legacy?: string[]; includeLegacy?: boolean } = {}) {
  return planAdminInit({ existing, initial: [CHRIS, CLUB], legacy: [], includeLegacy: false, ...over });
}

describe("planAdminInit", () => {
  it("crea a los dos administradores iniciales cuando no existen y cuenta los administradores finales", () => {
    const result = plan([]);

    expect(result.actions.map(({ email, kind }) => ({ email, kind }))).toEqual([
      { email: CHRIS, kind: "create" },
      { email: CLUB, kind: "create" },
    ]);
    expect(result.conflicts).toEqual([]);
    expect(result.finalActiveAdmins).toBe(2);
  });

  it("normaliza los correos iniciales y omite los duplicados", () => {
    const result = plan([], { initial: [` ${CHRIS.toUpperCase()} `, CHRIS] });

    expect(result.actions.map(({ email }) => email)).toEqual([CHRIS]);
  });

  it("un administrador activo ya existente se omite sin cambios", () => {
    const result = plan([storedUser(CHRIS, { role: "admin" })]);

    expect(result.actions).toContainEqual({ email: CHRIS, kind: "skip", reason: expect.any(String) });
    expect(result.conflicts).toEqual([]);
    expect(result.finalActiveAdmins).toBe(2);
  });

  it("un miembro existente es conflicto y no planea escritura", () => {
    const result = plan([storedUser(CHRIS)]);

    expect(result.conflicts).toEqual([
      { email: CHRIS, reason: "existe como member; cámbialo desde el admin" },
    ]);
    expect(result.actions.map(({ email }) => email)).toEqual([CLUB]);
  });

  it("un administrador inactivo es conflicto", () => {
    const result = plan([storedUser(CHRIS, { role: "admin", status: "inactive" })]);

    expect(result.conflicts).toEqual([
      { email: CHRIS, reason: "existe como admin inactivo; cámbialo desde el admin" },
    ]);
  });

  it("un correo inicial no válido es conflicto y no bloquea a los demás", () => {
    const result = plan([], { initial: ["no-es-un-correo", CLUB] });

    expect(result.conflicts).toEqual([{ email: "no-es-un-correo", reason: "correo no válido" }]);
    expect(result.actions.map(({ email }) => email)).toEqual([CLUB]);
  });

  it("sin includeLegacy, los extras de ADMIN_ALLOWED_EMAILS se listan como no importados", () => {
    const result = plan([], { legacy: ["ana@c3.com.sv", CHRIS.toUpperCase()] });

    expect(result.legacyOnly).toEqual(["ana@c3.com.sv"]);
    expect(result.actions.map(({ email }) => email)).toEqual([CHRIS, CLUB]);
    expect(result.finalActiveAdmins).toBe(2);
  });

  it("con includeLegacy, los extras se planean como administradores nuevos", () => {
    const result = plan([], { legacy: ["ana@c3.com.sv"], includeLegacy: true });

    expect(result.actions).toContainEqual({ email: "ana@c3.com.sv", kind: "create", reason: expect.any(String) });
    expect(result.finalActiveAdmins).toBe(3);
  });

  it("un extra legacy que ya es miembro es conflicto solo si se importa", () => {
    const existing = [storedUser("ana@c3.com.sv")];

    expect(plan(existing, { legacy: ["ana@c3.com.sv"] }).conflicts).toEqual([]);
    expect(plan(existing, { legacy: ["ana@c3.com.sv"], includeLegacy: true }).conflicts).toHaveLength(1);
  });

  it("un extra legacy no válido es conflicto", () => {
    const result = plan([], { legacy: ["ana@@c3"] });

    expect(result.conflicts).toEqual([
      { email: "ana@@c3", reason: "correo no válido en ADMIN_ALLOWED_EMAILS" },
    ]);
  });

  it("cuenta los administradores activos existentes que no están en la lista inicial", () => {
    const result = plan([
      storedUser("ana@c3.com.sv", { role: "admin" }),
      storedUser("bob@c3.com.sv", { role: "admin", status: "inactive" }),
    ]);

    expect(result.finalActiveAdmins).toBe(3);
  });

  it("sin administradores iniciales ni existentes, el conteo final es 0", () => {
    expect(plan([], { initial: [] }).finalActiveAdmins).toBe(0);
  });
});

describe("applyAdminInit", () => {
  it("escribe cada administrador con los valores de la migración", async () => {
    const db = new FakeFirestore();

    const result = await applyAdminInit(db, plan([]), ACTOR);

    expect(result).toEqual({ created: [CHRIS, CLUB], conflicts: [] });
    expect(db.read("users", CHRIS)).toEqual({
      email: CHRIS,
      normalizedEmail: CHRIS,
      authUid: null,
      role: "admin",
      status: "active",
      memberId: null,
      displayName: "",
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      lastLoginAt: null,
      roleUpdatedBy: ACTOR,
      roleUpdatedAt: expect.any(String),
    });
  });

  it("es idempotente: el segundo plan solo omite y no escribe nada", async () => {
    const db = new FakeFirestore();
    await applyAdminInit(db, plan([]), ACTOR);
    const commits = db.commits.length;

    const second = plan(storedIn(db));

    expect(second.actions.every(({ kind }) => kind === "skip")).toBe(true);
    expect(second.conflicts).toEqual([]);
    expect(second.finalActiveAdmins).toBe(2);
    expect(await applyAdminInit(db, second, ACTOR)).toEqual({ created: [], conflicts: [] });
    expect(db.commits).toHaveLength(commits);
  });

  it("si el correo aparece antes de confirmar, ese ítem es conflicto sin sobrescribirlo y el resto se crea", async () => {
    const db = new FakeFirestore();
    const intruder = storedUser(CHRIS, { displayName: "Registro previo" });
    const planned = plan([]);
    let injected = false;
    db.beforeCommit = () => {
      if (!injected) {
        injected = true;
        db.put("users", CHRIS, intruder);
      }
    };

    const result = await applyAdminInit(db, planned, ACTOR);

    expect(result.created).toEqual([CLUB]);
    expect(result.conflicts).toEqual([
      { email: CHRIS, reason: "apareció durante la ejecución; no se sobrescribe" },
    ]);
    expect(db.aborts).toBeGreaterThan(0);
    expect(db.read("users", CHRIS)).toEqual(intruder);
  });
});

describe("parseInitArgs", () => {
  it("lee las banderas y el valor de --project", () => {
    expect(parseInitArgs(["--apply", "--project", "c3-club-dev", "--include-legacy", "--confirm-production"])).toEqual({
      apply: true,
      includeLegacy: true,
      confirmProduction: true,
      project: "c3-club-dev",
    });
  });

  it("sin banderas es ensayo: nada de escritura ni de extras", () => {
    expect(parseInitArgs([])).toEqual({ apply: false, includeLegacy: false, confirmProduction: false, project: undefined });
  });

  it("una bandera desconocida (o un typo) falla en vez de ignorarse", () => {
    expect(() => parseInitArgs(["--aply"])).toThrow(/--aply/);
    // Sin valor, --project queda sin definir y applyGateError se niega a escribir.
    expect(parseInitArgs(["--project"]).project).toBeUndefined();
  });
});

describe("applyGateError", () => {
  const dev = { projectId: "c3-club-dev", requestedProject: "c3-club-dev", confirmProduction: false };

  it("sin --project no escribe", () => {
    expect(applyGateError({ ...dev, requestedProject: undefined })).toMatch(/--project/);
  });

  it("--project distinto de FIREBASE_PROJECT_ID no escribe", () => {
    expect(applyGateError({ ...dev, requestedProject: "otro-dev" })).toMatch(/no coincide/);
  });

  it("un proyecto de pruebas no necesita confirmación", () => {
    expect(applyGateError(dev)).toBeNull();
  });

  it("un proyecto que no parece de pruebas exige --confirm-production", () => {
    const production = { projectId: "c3-club-sv", requestedProject: "c3-club-sv", confirmProduction: false };

    expect(applyGateError(production)).toMatch(/--confirm-production/);
    expect(applyGateError({ ...production, confirmProduction: true })).toBeNull();
  });
});
