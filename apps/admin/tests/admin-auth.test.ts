import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FirebaseAuthError } from "firebase-admin/auth";
import { FakeFirestore, type Data } from "./helpers/fake-firestore";

/**
 * Autorización de las rutas del admin (spec 2026-12-07 §4): token verificado y revocación, correo verificado,
 * usuario activo en Firestore y rol. El SDK de Firebase se sustituye por un doble; Firestore es el simulado.
 */

const sdk = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  db: null as unknown as FakeFirestore,
}));

vi.mock("server-only", () => ({}));

vi.mock("firebase-admin/app", () => ({
  cert: (serviceAccount: unknown) => serviceAccount,
  getApp: () => ({}),
  getApps: () => [{}],
  initializeApp: () => ({}),
}));

vi.mock("firebase-admin/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("firebase-admin/auth")>()),
  getAuth: () => ({ verifyIdToken: sdk.verifyIdToken }),
}));

// El cliente de firebase-admin se cachea en el módulo: se delega en el Firestore simulado de cada prueba.
vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => ({
    collection: (path: string) => sdk.db.collection(path),
    runTransaction: (...args: Parameters<FakeFirestore["runTransaction"]>) => sdk.db.runTransaction(...args),
  }),
}));

import { GET as meGET } from "@/app/api/me/route";
import { GET as eventsGET, POST as eventsPOST } from "@/app/api/events/route";
import { GET as sessionGET } from "@/app/api/session/route";
import { PATCH as userPATCH } from "@/app/api/users/[id]/route";
import { GET as usersGET, POST as usersPOST } from "@/app/api/users/route";
import { verifyAdminRequest, verifyAuthenticatedRequest, verifyUserRequest } from "@/lib/firebase-admin";

/** El SDK construye sus errores con (prefijo, código, mensaje); el constructor público no está tipado así. */
const sdkAuthError = (code: string, message: string) =>
  new (FirebaseAuthError as unknown as new (prefix: string, code: string, message: string) => FirebaseAuthError)(
    "auth",
    code,
    message,
  );

/** Respuestas del SDK por token: un objeto de reclamaciones o un error que lanzar. */
const sessions = new Map<string, Record<string, unknown> | Error>();

function signIn(token: string, uid: string, email: string | undefined, extra: Data = {}) {
  sessions.set(token, { uid, email, email_verified: true, name: "Nombre", picture: "", ...extra });
}

function seedUser(email: string, over: Data = {}) {
  sdk.db.put("users", email, {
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

function request(path: string, init: { method?: string; token?: string; body?: unknown } = {}) {
  return new Request(`https://admin.test${path}`, {
    method: init.method ?? "GET",
    headers: init.token ? { authorization: `Bearer ${init.token}` } : {},
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

const userRoute = (id: string) => ({ params: Promise.resolve({ id }) });

beforeAll(() => {
  // setup.ts borra las credenciales; el cliente simulado solo necesita que existan.
  process.env.FIREBASE_PROJECT_ID = "demo-c3";
  process.env.FIREBASE_CLIENT_EMAIL = "cuenta-de-prueba@demo-c3.iam.gserviceaccount.com";
  process.env.FIREBASE_PRIVATE_KEY = "clave-de-prueba";
});

afterAll(() => {
  delete process.env.FIREBASE_PROJECT_ID;
  delete process.env.FIREBASE_CLIENT_EMAIL;
  delete process.env.FIREBASE_PRIVATE_KEY;
});

beforeEach(() => {
  sdk.db = new FakeFirestore();
  sessions.clear();
  sdk.verifyIdToken.mockReset();
  sdk.verifyIdToken.mockImplementation(async (token: string, checkRevoked: boolean) => {
    if (checkRevoked !== true) {
      throw new Error("verifyIdToken debe comprobar la revocación.");
    }
    const session = sessions.get(token);
    if (session === undefined) {
      throw sdkAuthError("argument-error", "Decoding Firebase ID token failed.");
    }
    if (session instanceof Error) {
      throw session;
    }
    return session;
  });
});

describe("verificación del token", () => {
  it("sin token es un 401", async () => {
    await expect(verifyUserRequest(request("/api/me"))).rejects.toMatchObject({ status: 401 });
  });

  it("token inválido, caducado o revocado es un 401, y la revocación se comprueba", async () => {
    sessions.set("caducado", sdkAuthError("id-token-expired", "El token caducó."));
    sessions.set("revocado", sdkAuthError("id-token-revoked", "El token fue revocado."));

    for (const token of ["basura", "caducado", "revocado"]) {
      await expect(verifyAuthenticatedRequest(request("/api/me", { token }))).rejects.toMatchObject({ status: 401 });
    }
    expect(sdk.verifyIdToken).toHaveBeenCalledWith("revocado", true);
  });

  it("un error inesperado del SDK no se disfraza de 401", async () => {
    sessions.set("roto", new Error("fallo interno"));

    await expect(verifyAuthenticatedRequest(request("/api/me", { token: "roto" }))).rejects.toThrow("fallo interno");
  });

  it("correo sin verificar o ausente es un 403", async () => {
    signIn("sin-verificar", "uid-1", "ana@c3.com.sv", { email_verified: false });
    signIn("sin-correo", "uid-2", undefined);

    await expect(verifyAuthenticatedRequest(request("/api/me", { token: "sin-verificar" }))).rejects.toMatchObject({
      status: 403,
    });
    await expect(verifyAuthenticatedRequest(request("/api/me", { token: "sin-correo" }))).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe("acceso de usuario y rol", () => {
  it("un correo sin usuario o un usuario inactivo es un 403", async () => {
    seedUser("baja@c3.com.sv", { status: "inactive" });
    signIn("tok-nadie", "uid-n", "nadie@c3.com.sv");
    signIn("tok-baja", "uid-b", "baja@c3.com.sv");

    await expect(verifyUserRequest(request("/api/me", { token: "tok-nadie" }))).rejects.toMatchObject({ status: 403 });
    await expect(verifyUserRequest(request("/api/me", { token: "tok-baja" }))).rejects.toMatchObject({ status: 403 });
  });

  it("el primer acceso vincula el UID; otro UID para el mismo usuario es un 403", async () => {
    seedUser("ana@c3.com.sv", { role: "admin" });
    signIn("tok-1", "uid-1", "ana@c3.com.sv");
    signIn("tok-2", "uid-2", "ana@c3.com.sv");

    const context = await verifyUserRequest(request("/api/me", { token: "tok-1" }));
    expect(context).toMatchObject({ uid: "uid-1", email: "ana@c3.com.sv", role: "admin", userId: "ana@c3.com.sv" });
    await expect(verifyUserRequest(request("/api/me", { token: "tok-2" }))).rejects.toMatchObject({ status: 403 });
  });

  it("verifyAdminRequest rechaza a un miembro y acepta a un administrador", async () => {
    seedUser("miembro@c3.com.sv", { memberId: "m-1" });
    seedUser("admin@c3.com.sv", { role: "admin" });
    signIn("tok-m", "uid-m", "miembro@c3.com.sv");
    signIn("tok-a", "uid-a", "admin@c3.com.sv");

    await expect(verifyAdminRequest(request("/api/events", { token: "tok-m" }))).rejects.toMatchObject({ status: 403 });
    await expect(verifyAdminRequest(request("/api/events", { token: "tok-a" }))).resolves.toMatchObject({
      role: "admin",
    });
  });
});

describe("rutas", () => {
  it("/api/session devuelve la identidad de un miembro activo, sin UID", async () => {
    seedUser("miembro@c3.com.sv", { memberId: "m-1" });
    signIn("tok-m", "uid-m", "miembro@c3.com.sv", { name: "Miembro" });

    const response = await sessionGET(request("/api/session", { token: "tok-m" }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      user: { email: "miembro@c3.com.sv", name: "Miembro", picture: "", role: "member", memberId: "m-1" },
    });
  });

  it("/api/me devuelve la identidad del llamante", async () => {
    seedUser("miembro@c3.com.sv", { memberId: "m-1" });
    signIn("tok-m", "uid-m", "miembro@c3.com.sv", { name: "Miembro" });

    const response = await meGET(request("/api/me", { token: "tok-m" }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      user: { email: "miembro@c3.com.sv", name: "Miembro", picture: "", role: "member", memberId: "m-1" },
    });
  });

  it("un miembro recibe 403 en eventos y usuarios, y nada cambia", async () => {
    seedUser("miembro@c3.com.sv");
    signIn("tok-m", "uid-m", "miembro@c3.com.sv");

    expect((await eventsGET(request("/api/events", { token: "tok-m" }))).status).toBe(403);
    expect(
      (await eventsPOST(request("/api/events", { method: "POST", token: "tok-m", body: {} }))).status,
    ).toBe(403);
    expect((await usersGET(request("/api/users", { token: "tok-m" }))).status).toBe(403);
    expect(
      (
        await usersPOST(
          request("/api/users", { method: "POST", token: "tok-m", body: { email: "x@c3.com.sv", role: "admin" } }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await userPATCH(
          request("/api/users/miembro@c3.com.sv", { method: "PATCH", token: "tok-m", body: { role: "admin" } }),
          userRoute("miembro@c3.com.sv"),
        )
      ).status,
    ).toBe(403);
    expect(sdk.db.ids("users")).toEqual(["miembro@c3.com.sv"]);
    expect(sdk.db.read("users", "miembro@c3.com.sv")).toMatchObject({ role: "member" });
  });

  it("sin token, /api/users responde 401", async () => {
    expect((await usersGET(request("/api/users"))).status).toBe(401);
  });

  it("un administrador lista sin exponer el UID y la regla del último admin llega a la API", async () => {
    seedUser("admin@c3.com.sv", { role: "admin" });
    signIn("tok-a", "uid-a", "admin@c3.com.sv");

    const list = await usersGET(request("/api/users", { token: "tok-a" }));
    const listBody = await list.json();
    expect(list.status).toBe(200);
    expect(listBody.users).toEqual([expect.objectContaining({ id: "admin@c3.com.sv", linked: true, role: "admin" })]);
    expect(JSON.stringify(listBody)).not.toContain("uid-a");

    const created = await usersPOST(
      request("/api/users", { method: "POST", token: "tok-a", body: { email: "nuevo@c3.com.sv", role: "member" } }),
    );
    expect(created.status).toBe(201);

    const demoted = await userPATCH(
      request("/api/users/admin@c3.com.sv", { method: "PATCH", token: "tok-a", body: { role: "member" } }),
      userRoute("admin@c3.com.sv"),
    );
    expect(demoted.status).toBe(409);
    expect(await demoted.json()).toEqual({ ok: false, message: "No puedes quitar al último administrador activo." });
  });
});
