import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FirebaseAuthError } from "firebase-admin/auth";
import { createMember } from "@/lib/members-repository";
import { createUser } from "@/lib/users-repository";
import { FakeFirestore } from "./helpers/fake-firestore";
import { FakeMediaStore } from "./helpers/fake-media-store";

/**
 * Rutas del pie del directorio (spec 2026-12-07 §4): GET/PUT /api/settings/directory-footer y POST/DELETE
 * /api/settings/directory-footer/image. Todo exige administración. El SDK de Firebase y R2 se sustituyen por dobles.
 */

const sdk = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  db: null as unknown as FakeFirestore,
  media: null as unknown as FakeMediaStore,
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

vi.mock("firebase-admin/firestore", async () => {
  const { fieldIncrement: increment } = await import("./helpers/fake-firestore");
  return {
    FieldValue: { increment },
    getFirestore: () => ({
      collection: (path: string) => sdk.db.collection(path),
      doc: (path: string) => sdk.db.doc(path),
      runTransaction: (...args: Parameters<FakeFirestore["runTransaction"]>) => sdk.db.runTransaction(...args),
    }),
  };
});

// El bucket es el doble en memoria: lo recibe el módulo de firebase-admin en su primera operación.
vi.mock("@/lib/storage/r2", () => ({ createR2Store: () => sdk.media }));

import { DELETE as imageDELETE, POST as imagePOST } from "@/app/api/settings/directory-footer/image/route";
import { GET, PUT } from "@/app/api/settings/directory-footer/route";

const ADMIN = "chris@c3.com.sv";
const ANA = "ana@c3.com.sv";
const BASE = "https://pub.example.dev";
const PHOTO = /^https:\/\/pub\.example\.dev\/brand\/directory\/[0-9a-f-]{36}\.webp$/;

const sessions = new Map<string, Record<string, unknown> | Error>();

function sdkAuthError(code: string, message: string) {
  return new (FirebaseAuthError as unknown as new (prefix: string, code: string, message: string) => FirebaseAuthError)(
    "auth",
    code,
    message,
  );
}

function signIn(token: string, uid: string, email: string) {
  sessions.set(token, { uid, email, email_verified: true, name: "Nombre", picture: "" });
}

const memberInput = (email: string, fullName: string) => ({
  fullName,
  email,
  position: "Ingeniera",
  department: "Compite",
  membershipStatus: "active",
  headline: "",
  bio: "",
  avatarUrl: null,
  links: [],
  accent: "compite",
});

async function png(): Promise<Buffer> {
  return sharp({ create: { width: 800, height: 200, channels: 3, background: { r: 30, g: 40, b: 120 } } })
    .png()
    .toBuffer();
}

/** Foto como archivo del formulario. El Buffer de Node es un Uint8Array; el tipo del repo no lo declara así. */
const photo = (bytes: Buffer, name = "pie.png") => new File([bytes as unknown as BlobPart], name, { type: "image/png" });

function request(path: string, init: { method?: string; token?: string; body?: BodyInit; headers?: Record<string, string> } = {}) {
  // Un cliente real declara el tamaño del multipart; aquí se estima sumando sus partes (la ruta lo exige).
  const size = init.body instanceof FormData ? [...init.body.values()].reduce<number>((n, v) => n + (typeof v === "string" ? v.length : v.size) + 200, 0) 
    : typeof init.body === "string" ? init.body.length : undefined;
  const headers: Record<string, string> = { ...(size === undefined ? {} : { "content-length": String(size) }), ...(init.headers ?? {}) };
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  return new Request(`https://admin.test${path}`, { method: init.method ?? "GET", headers, body: init.body });
}

function jsonBody(value: unknown) {
  return { body: JSON.stringify(value), headers: { "content-type": "application/json" } };
}

function form(fields: Record<string, Blob | string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    data.append(name, value);
  }
  return data;
}

const footerDoc = () => sdk.db.read("siteSettings", "directoryFooter");
const valid = (over: Record<string, unknown> = {}) => ({
  text: "Un pie nuevo.",
  ctaLabel: "Conoce C3",
  ctaUrl: "https://c3.com.sv",
  ...over,
});

beforeAll(() => {
  sdk.media = new FakeMediaStore();
  // setup.ts borra las credenciales; el cliente simulado solo necesita que existan.
  process.env.FIREBASE_PROJECT_ID = "demo-c3";
  process.env.FIREBASE_CLIENT_EMAIL = "cuenta-de-prueba@demo-c3.iam.gserviceaccount.com";
  process.env.FIREBASE_PRIVATE_KEY = "clave-de-prueba";
  process.env.R2_PUBLIC_BASE_URL = BASE;
  delete process.env.R2_BUDGET_BYTES;
});

afterAll(() => {
  delete process.env.FIREBASE_PROJECT_ID;
  delete process.env.FIREBASE_CLIENT_EMAIL;
  delete process.env.FIREBASE_PRIVATE_KEY;
  delete process.env.R2_PUBLIC_BASE_URL;
});

beforeEach(async () => {
  sdk.db = new FakeFirestore();
  sdk.media.objects.clear();
  sdk.media.deleted.length = 0;
  sessions.clear();
  sdk.verifyIdToken.mockReset();
  sdk.verifyIdToken.mockImplementation(async (token: string) => {
    const session = sessions.get(token);
    if (session === undefined) {
      throw sdkAuthError("argument-error", "Decoding Firebase ID token failed.");
    }
    if (session instanceof Error) {
      throw session;
    }
    return session;
  });

  await createUser(sdk.db, ADMIN, { email: ADMIN, role: "admin" });
  await createMember(sdk.db, ADMIN, memberInput(ANA, "Ana Pérez"));
  signIn("token-admin", "uid-admin", ADMIN);
  signIn("token-ana", "uid-ana", ANA);
});

describe("autorización del pie", () => {
  it("sin token responde 401 en todas las rutas y no escribe", async () => {
    const responses = [
      await GET(request("/api/settings/directory-footer")),
      await PUT(request("/api/settings/directory-footer", { method: "PUT", ...jsonBody(valid()) })),
      await imagePOST(request("/api/settings/directory-footer/image", { method: "POST", body: form({ file: photo(await png()) }) })),
      await imageDELETE(request("/api/settings/directory-footer/image", { method: "DELETE" })),
    ];

    expect(responses.map((response) => response.status)).toEqual([401, 401, 401, 401]);
    expect(footerDoc()).toBeUndefined();
    expect(sdk.media.objects.size).toBe(0);
  });

  it("un miembro (no administrador) responde 403 en todas las rutas y no cambia nada", async () => {
    const responses = [
      await GET(request("/api/settings/directory-footer", { token: "token-ana" })),
      await PUT(request("/api/settings/directory-footer", { method: "PUT", token: "token-ana", ...jsonBody(valid()) })),
      await imagePOST(
        request("/api/settings/directory-footer/image", {
          method: "POST",
          token: "token-ana",
          body: form({ file: photo(await png()) }),
        }),
      ),
      await imageDELETE(request("/api/settings/directory-footer/image", { method: "DELETE", token: "token-ana" })),
    ];

    expect(responses.map((response) => response.status)).toEqual([403, 403, 403, 403]);
    expect(footerDoc()).toBeUndefined();
    expect(sdk.media.objects.size).toBe(0);
  });
});

describe("GET y PUT /api/settings/directory-footer", () => {
  it("sin documento, GET devuelve los predeterminados y ninguna imagen", async () => {
    const response = await GET(request("/api/settings/directory-footer", { token: "token-admin" }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.footer).toEqual({
      text: "Conectamos talento, tecnología y oportunidades.",
      ctaLabel: "Conoce C3",
      ctaUrl: "https://c3.com.sv",
      imageUrl: null,
    });
  });

  it("PUT guarda el texto y el botón con el administrador como autor", async () => {
    const response = await PUT(
      request("/api/settings/directory-footer", { method: "PUT", token: "token-admin", ...jsonBody(valid()) }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.footer).toMatchObject({ text: "Un pie nuevo.", ctaUrl: "https://c3.com.sv/" });
    expect(footerDoc()).toMatchObject({ text: "Un pie nuevo.", updatedBy: ADMIN });
  });

  it("PUT con un enlace fuera de c3.com.sv es 400 y no cambia el pie", async () => {
    const response = await PUT(
      request("/api/settings/directory-footer", {
        method: "PUT",
        token: "token-admin",
        ...jsonBody(valid({ ctaUrl: "https://evil.example" })),
      }),
    );

    expect(response.status).toBe(400);
    expect(footerDoc()).toBeUndefined();
  });

  it("PUT ignora la imagen de la petición: la foto solo cambia por su ruta", async () => {
    const response = await PUT(
      request("/api/settings/directory-footer", {
        method: "PUT",
        token: "token-admin",
        ...jsonBody(valid({ image: { key: "members/x/avatar-1.webp" } })),
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.footer.imageUrl).toBeNull();
    expect(footerDoc()).not.toHaveProperty("image");
  });
});

describe("POST y DELETE /api/settings/directory-footer/image", () => {
  it("POST sube la imagen y responde la URL pública; no devuelve la clave", async () => {
    const response = await imagePOST(
      request("/api/settings/directory-footer/image", {
        method: "POST",
        token: "token-admin",
        body: form({ file: photo(await png()) }),
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.footer.imageUrl).toMatch(PHOTO);
    expect(JSON.stringify(body)).not.toContain('"key"');
    expect(sdk.media.objects.size).toBe(1);
  });

  it("POST sin el campo file es 400", async () => {
    const response = await imagePOST(
      request("/api/settings/directory-footer/image", {
        method: "POST",
        token: "token-admin",
        body: form({ otro: "x" }),
      }),
    );

    expect(response.status).toBe(400);
    expect(sdk.media.objects.size).toBe(0);
  });

  it("DELETE retira la imagen y borra su objeto", async () => {
    await imagePOST(
      request("/api/settings/directory-footer/image", {
        method: "POST",
        token: "token-admin",
        body: form({ file: photo(await png()) }),
      }),
    );
    const [key] = [...sdk.media.objects.keys()];

    const response = await imageDELETE(
      request("/api/settings/directory-footer/image", { method: "DELETE", token: "token-admin" }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.footer.imageUrl).toBeNull();
    expect(sdk.media.deleted).toEqual([key]);
  });
});
