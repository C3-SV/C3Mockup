import { describe, expect, it, vi } from "vitest";
import { createUser, listUsers, memberAccessOpen, resolveUserForAuth, updateUser } from "@/lib/users-repository";
import { FakeFirestore, type Data } from "./helpers/fake-firestore";

/**
 * Usuarios y vínculo con la identidad de Firebase (spec 2026-12-07 §3–§4). Corre contra el Firestore simulado.
 */

const DENIED = "Esta cuenta no tiene acceso autorizado.";
const LAST_ADMIN = "No puedes quitar al último administrador activo.";
const MEMBER_INACTIVE = "La membresía está inactiva; reactívala desde Miembros.";
const ACTOR = "chris@c3.com.sv";

function seedUser(db: FakeFirestore, email: string, over: Data = {}) {
  db.put("users", email, {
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
  });
}

const login = (db: FakeFirestore, uid: string, email: string) => resolveUserForAuth(db, { uid, email });

describe("resolveUserForAuth", () => {
  it("vincula el UID en el primer acceso y reserva el UID", async () => {
    const db = new FakeFirestore();
    seedUser(db, "ana@c3.com.sv", { role: "admin" });

    const user = await login(db, "uid-ana", "Ana@C3.com.sv");

    expect(user).toMatchObject({ email: "ana@c3.com.sv", authUid: "uid-ana", role: "admin" });
    expect(db.read("users", "ana@c3.com.sv")).toMatchObject({ authUid: "uid-ana", lastLoginAt: expect.any(String) });
    expect(db.read("authUids", "uid-ana")).toEqual({ email: "ana@c3.com.sv", createdAt: expect.any(String) });
  });

  it("con el interruptor de lanzamiento cerrado, un miembro activo no entra ni se vincula; un administrador sí", async () => {
    const db = new FakeFirestore();
    seedUser(db, "socia@c3.com.sv");
    seedUser(db, "admin@c3.com.sv", { role: "admin" });
    vi.stubEnv("DIRECTORY_MEMBER_ACCESS", "");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T23:59:00-06:00"));
    try {
      expect(memberAccessOpen()).toBe(false);
      await expect(login(db, "uid-m", "socia@c3.com.sv")).rejects.toMatchObject({ status: 403, message: DENIED });
      expect(db.read("users", "socia@c3.com.sv")).toMatchObject({ authUid: null });
      expect(db.read("authUids", "uid-m")).toBeUndefined();
      await expect(login(db, "uid-a", "admin@c3.com.sv")).resolves.toMatchObject({ role: "admin" });
      vi.setSystemTime(new Date("2026-12-19T00:00:00-06:00"));
      expect(memberAccessOpen()).toBe(true);
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
      process.env.DIRECTORY_MEMBER_ACCESS = "enabled";
    }
  });

  it("rechaza un correo sin usuario y un usuario inactivo, sin reservar ningún UID", async () => {
    const db = new FakeFirestore();
    seedUser(db, "baja@c3.com.sv", { status: "inactive" });

    await expect(login(db, "uid-x", "nadie@c3.com.sv")).rejects.toMatchObject({ status: 403, message: DENIED });
    await expect(login(db, "uid-y", "baja@c3.com.sv")).rejects.toMatchObject({ status: 403, message: DENIED });
    expect(db.ids("authUids")).toEqual([]);
  });

  it("un segundo UID para el mismo usuario se rechaza sin tocar la vinculación", async () => {
    const db = new FakeFirestore();
    seedUser(db, "ana@c3.com.sv");
    await login(db, "uid-1", "ana@c3.com.sv");
    const transaction = vi.spyOn(db, "runTransaction");

    await expect(login(db, "uid-2", "ana@c3.com.sv")).rejects.toMatchObject({ status: 403, message: DENIED });
    expect(db.read("users", "ana@c3.com.sv")).toMatchObject({ authUid: "uid-1" });
    expect(db.ids("authUids")).toEqual(["uid-1"]);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("un usuario ya vinculado entra sin abrir transacción: solo lee su documento", async () => {
    const db = new FakeFirestore();
    seedUser(db, "ana@c3.com.sv", { authUid: "uid-1", role: "admin" });
    const transaction = vi.spyOn(db, "runTransaction");

    const user = await login(db, "uid-1", "ana@c3.com.sv");

    expect(user).toMatchObject({ authUid: "uid-1", role: "admin" });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("un UID ya reservado por otro usuario no se vincula a este", async () => {
    const db = new FakeFirestore();
    seedUser(db, "ana@c3.com.sv");
    db.put("authUids", "uid-9", { email: "otra@c3.com.sv", createdAt: "2026-12-01T00:00:00.000Z" });

    await expect(login(db, "uid-9", "ana@c3.com.sv")).rejects.toMatchObject({ status: 403, message: DENIED });
    expect(db.read("users", "ana@c3.com.sv")).toMatchObject({ authUid: null });
  });

  it("repetir el acceso con el mismo UID no escribe nada", async () => {
    const db = new FakeFirestore();
    seedUser(db, "ana@c3.com.sv");
    await login(db, "uid-1", "ana@c3.com.sv");
    const commits = db.commits.length;

    const user = await login(db, "uid-1", "ana@c3.com.sv");

    expect(user.authUid).toBe("uid-1");
    expect(db.commits).toHaveLength(commits);
  });
});

describe("createUser", () => {
  it("crea un usuario activo y sin vincular, con el autor de la asignación de rol", async () => {
    const db = new FakeFirestore();

    const user = await createUser(db, ACTOR, {
      email: "Nuevo@C3.com.sv",
      role: "member",
      displayName: "Nueva Persona",
    });

    expect(user).toEqual({
      id: "nuevo@c3.com.sv",
      email: "nuevo@c3.com.sv",
      displayName: "Nueva Persona",
      role: "member",
      status: "active",
      linked: false,
      memberId: null,
      roleUpdatedAt: expect.any(String),
    });
    expect(db.read("users", "nuevo@c3.com.sv")).toMatchObject({ authUid: null, memberId: null, roleUpdatedBy: ACTOR });
  });

  it("un correo ya existente es un 409 y no reemplaza al usuario", async () => {
    const db = new FakeFirestore();
    seedUser(db, "ana@c3.com.sv", { role: "admin" });

    await expect(createUser(db, ACTOR, { email: "ana@c3.com.sv", role: "member" })).rejects.toMatchObject({
      status: 409,
    });
    expect(db.read("users", "ana@c3.com.sv")).toMatchObject({ role: "admin" });
  });

  it("correo, rol o campos fuera de la lista son un 400 y no escriben nada", async () => {
    const db = new FakeFirestore();

    await expect(createUser(db, ACTOR, { email: "a@c3.com.sv", role: "owner" })).rejects.toMatchObject({ status: 400 });
    await expect(createUser(db, ACTOR, { email: "no-es-correo", role: "member" })).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      createUser(db, ACTOR, { email: "a@c3.com.sv", role: "member", authUid: "uid-x" }),
    ).rejects.toMatchObject({ status: 400 });
    expect(db.ids("users")).toEqual([]);
  });
});

describe("listUsers", () => {
  it("devuelve la forma pública: nunca el UID, solo si está vinculado", async () => {
    const db = new FakeFirestore();
    seedUser(db, "ana@c3.com.sv", { authUid: "uid-ana", role: "admin", memberId: "m-1" });
    seedUser(db, "luis@c3.com.sv");

    const users = await listUsers(db);

    expect(users).toEqual([
      expect.objectContaining({ id: "ana@c3.com.sv", linked: true, memberId: "m-1", role: "admin" }),
      expect.objectContaining({ id: "luis@c3.com.sv", linked: false, memberId: null }),
    ]);
    expect(JSON.stringify(users)).not.toContain("uid-ana");
  });
});

describe("updateUser", () => {
  it("el único administrador activo no puede ser degradado ni desactivado", async () => {
    const db = new FakeFirestore();
    seedUser(db, "ana@c3.com.sv", { role: "admin" });

    await expect(updateUser(db, "ana@c3.com.sv", ACTOR, { role: "member" })).rejects.toMatchObject({
      status: 409,
      message: LAST_ADMIN,
    });
    await expect(updateUser(db, "ana@c3.com.sv", ACTOR, { status: "inactive" })).rejects.toMatchObject({
      status: 409,
      message: LAST_ADMIN,
    });
    expect(db.read("users", "ana@c3.com.sv")).toMatchObject({ role: "admin", status: "active" });
  });

  it("con dos administradores activos, uno puede ser degradado y queda registrado quién lo hizo", async () => {
    const db = new FakeFirestore();
    seedUser(db, "ana@c3.com.sv", { role: "admin" });
    seedUser(db, "luis@c3.com.sv", { role: "admin" });

    const user = await updateUser(db, "ana@c3.com.sv", ACTOR, { role: "member" });

    expect(user).toMatchObject({ role: "member", status: "active" });
    expect(db.read("users", "ana@c3.com.sv")).toMatchObject({
      roleUpdatedBy: ACTOR,
      roleUpdatedAt: expect.any(String),
    });
  });

  it("dos degradaciones concurrentes de los dos únicos administradores: solo una tiene éxito", async () => {
    const db = new FakeFirestore();
    seedUser(db, "ana@c3.com.sv", { role: "admin" });
    seedUser(db, "luis@c3.com.sv", { role: "admin" });
    // Las dos transacciones leen antes de que cualquiera confirme.
    let arrived = 0;
    let release!: () => void;
    const opened = new Promise<void>((resolve) => {
      release = resolve;
    });
    db.beforeCommit = async ({ attempt }) => {
      if (attempt !== 1) return;
      arrived += 1;
      if (arrived === 2) release();
      await opened;
    };

    const results = await Promise.allSettled([
      updateUser(db, "ana@c3.com.sv", ACTOR, { role: "member" }),
      updateUser(db, "luis@c3.com.sv", ACTOR, { role: "member" }),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(results.find((result) => result.status === "rejected")).toMatchObject({
      reason: { status: 409, message: LAST_ADMIN },
    });
    expect(db.ids("users").filter((id) => db.read("users", id)?.role === "admin")).toHaveLength(1);
  });

  it("campos fuera de la lista (sin asignación masiva) y valores no válidos son un 400 sin escribir", async () => {
    const db = new FakeFirestore();
    seedUser(db, "luis@c3.com.sv");

    await expect(
      updateUser(db, "luis@c3.com.sv", ACTOR, { role: "admin", authUid: "uid-x" }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(updateUser(db, "luis@c3.com.sv", ACTOR, { memberId: "m-1" })).rejects.toMatchObject({ status: 400 });
    await expect(updateUser(db, "luis@c3.com.sv", ACTOR, { status: "suspendido" })).rejects.toMatchObject({
      status: 400,
    });
    expect(db.read("users", "luis@c3.com.sv")).toMatchObject({ role: "member", authUid: null, memberId: null });
  });

  it("reactivar a un usuario cuya membresía está inactiva es un 409 y no escribe nada", async () => {
    const db = new FakeFirestore();
    seedUser(db, "ana@c3.com.sv", { status: "inactive", memberId: "m-1" });
    db.put("members", "m-1", { membershipStatus: "inactive" });
    const commits = db.commits.length;

    await expect(updateUser(db, "ana@c3.com.sv", ACTOR, { status: "active" })).rejects.toMatchObject({
      status: 409,
      message: MEMBER_INACTIVE,
    });
    expect(db.read("users", "ana@c3.com.sv")).toMatchObject({ status: "inactive" });
    expect(db.commits).toHaveLength(commits);
  });

  it("reactivar a un usuario con membresía activa, o sin membresía, sí se permite", async () => {
    const db = new FakeFirestore();
    seedUser(db, "ana@c3.com.sv", { status: "inactive", memberId: "m-1" });
    db.put("members", "m-1", { membershipStatus: "active" });
    seedUser(db, "luis@c3.com.sv", { status: "inactive" });

    await expect(updateUser(db, "ana@c3.com.sv", ACTOR, { status: "active" })).resolves.toMatchObject({
      status: "active",
    });
    await expect(updateUser(db, "luis@c3.com.sv", ACTOR, { status: "active" })).resolves.toMatchObject({
      status: "active",
    });
  });

  it("un usuario inexistente es un 404", async () => {
    await expect(updateUser(new FakeFirestore(), "nadie@c3.com.sv", ACTOR, { role: "admin" })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("cambiar solo el nombre no toca el registro de rol", async () => {
    const db = new FakeFirestore();
    seedUser(db, "luis@c3.com.sv");

    await updateUser(db, "luis@c3.com.sv", ACTOR, { displayName: "Luis" });

    expect(db.read("users", "luis@c3.com.sv")).toMatchObject({
      displayName: "Luis",
      roleUpdatedBy: null,
      roleUpdatedAt: null,
    });
  });
});
