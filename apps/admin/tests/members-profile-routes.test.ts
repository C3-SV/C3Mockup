import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FirebaseAuthError } from "firebase-admin/auth";
import { createMember } from "@/lib/members-repository";
import { createUser } from "@/lib/users-repository";
import { type Data, FakeFirestore } from "./helpers/fake-firestore";
import { FakeMediaStore } from "./helpers/fake-media-store";

/**
 * Rutas de mi perfil, fotos y almacenamiento (spec 2026-12-07 §4). El SDK de Firebase y R2 se sustituyen por dobles;
 * Firestore y el bucket son los simulados. Cada prueba comprueba el código HTTP y lo que se escribió.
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

// El bucket es el doble en memoria: cada prueba recibe el suyo.
vi.mock("@/lib/storage/r2", () => ({ createR2Store: () => sdk.media }));

import { GET as meGET, PATCH as mePATCH } from "@/app/api/me/route";
import { DELETE as meAvatarDELETE, POST as meAvatarPOST } from "@/app/api/me/avatar/route";
import { DELETE as adminAvatarDELETE, POST as adminAvatarPOST } from "@/app/api/members/[id]/avatar/route";
import { GET as storageGET } from "@/app/api/storage/route";

const ADMIN = "chris@c3.com.sv";
const ANA = "ana@c3.com.sv";
const LUIS = "luis@c3.com.sv";
const BASE = "https://pub.example.dev";
const GIB = 1024 ** 3;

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

const memberInput = (email: string, fullName: string, over: Record<string, unknown> = {}) => ({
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
  ...over,
});

async function jpeg(width = 800, height = 600): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 80, b: 40 } } })
    .jpeg()
    .toBuffer();
}

/** Foto como archivo del formulario. El Buffer de Node es un Uint8Array; el tipo del repo no lo declara así. */
const photo = (bytes: Buffer, name = "a.jpg") => new File([bytes as unknown as BlobPart], name, { type: "image/jpeg" });

/** Petición con Bearer opcional. */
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

const member = (id: string) => ({ params: Promise.resolve({ id }) });
const card = (slug: string) => sdk.db.read("memberCards", slug) as Data & { avatar?: { contentType: string } | null };
const anaId = () => (sdk.db.read("users", ANA) as { memberId: string }).memberId;
const luisId = () => (sdk.db.read("users", LUIS) as { memberId: string }).memberId;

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
  // Un solo bucket por archivo: el módulo de firebase-admin guarda la primera instancia de R2 que crea.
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
  await createMember(sdk.db, ADMIN, memberInput(LUIS, "Luis Mena", { slug: "luis-mena" }));
  signIn("token-admin", "uid-admin", ADMIN);
  signIn("token-ana", "uid-ana", ANA);
  signIn("token-luis", "uid-luis", LUIS);
});

describe("autenticación de las rutas nuevas", () => {
  it("sin token responden 401 en todas las rutas", async () => {
    const jpg = photo(await jpeg(), "foto.jpg");
    const responses = [
      await meGET(request("/api/me")),
      await mePATCH(request("/api/me", { method: "PATCH", ...jsonBody({ headline: "x" }) })),
      await meAvatarPOST(request("/api/me/avatar", { method: "POST", body: form({ file: jpg }) })),
      await meAvatarDELETE(request("/api/me/avatar", { method: "DELETE" })),
      await adminAvatarPOST(request("/api/members/x/avatar", { method: "POST" }), member(anaId())),
      await storageGET(request("/api/storage")),
    ];

    expect(responses.map((response) => response.status)).toEqual([401, 401, 401, 401, 401, 401]);
  });

  it("un miembro no entra en las rutas de administración: 403 y nada cambia", async () => {
    const jpg = photo(await jpeg(), "foto.jpg");
    const response = await adminAvatarPOST(
      request(`/api/members/${luisId()}/avatar`, { method: "POST", token: "token-ana", body: form({ file: jpg }) }),
      member(luisId()),
    );
    const storage = await storageGET(request("/api/storage", { token: "token-ana" }));

    expect(response.status).toBe(403);
    expect(storage.status).toBe(403);
    expect(sdk.media.objects.size).toBe(0);
    expect(card("luis-mena").avatar ?? null).toBeNull();
  });
});

describe("PATCH /api/me", () => {
  it("cambia la tarjeta propia con los campos permitidos y responde la vista pública", async () => {
    const response = await mePATCH(
      request("/api/me", { method: "PATCH", token: "token-ana", ...jsonBody({ headline: "Hola", accent: "crea" }) }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, card: { headline: "Hola", appearance: { accent: "crea" } } });
    expect(card("ana-perez")).toMatchObject({ headline: "Hola" });
    expect(JSON.stringify(body)).not.toContain("uid-ana");
    expect(body.card).not.toHaveProperty("avatar");
  });

  it("el memberId del cuerpo se rechaza: la identidad sale solo del token", async () => {
    const response = await mePATCH(
      request("/api/me", {
        method: "PATCH",
        token: "token-ana",
        ...jsonBody({ headline: "Intruso", memberId: luisId() }),
      }),
    );

    expect(response.status).toBe(400);
    expect(card("ana-perez").headline).toBe("");
    expect(card("luis-mena").headline).toBe("");
  });

  it("guarda el cargo propio para Mi perfil y la tarjeta pública", async () => {
    const response = await mePATCH(
      request("/api/me", { method: "PATCH", token: "token-ana", ...jsonBody({ position: "  Mentora técnica  " }) }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, member: { position: "Mentora técnica", department: "Compite" } });
    expect(card("ana-perez")).toMatchObject({ position: "Mentora técnica", department: "Compite" });
    expect(card("luis-mena").position).toBe("Ingeniera");
  });

  it("área, publicación, permisos y slug son 400 y se rechaza todo el cambio", async () => {
    for (const input of [{ published: true }, { department: "Crea" }, { role: "admin" }, { slug: "otro" }]) {
      const response = await mePATCH(request("/api/me", { method: "PATCH", token: "token-ana", ...jsonBody({ position: "Mentora", ...input }) }));
      expect(response.status).toBe(400);
    }
    expect(card("ana-perez").published).toBe(false);
    expect(card("ana-perez").position).toBe("Ingeniera");
  });

  it("un cuerpo que no es JSON es 400", async () => {
    const response = await mePATCH(request("/api/me", { method: "PATCH", token: "token-ana", body: "no-json" }));
    expect(response.status).toBe(400);
  });
});

describe("GET /api/me", () => {
  it("devuelve la foto resuelta con R2_PUBLIC_BASE_URL y la apariencia con solo el acento, sin claves internas", async () => {
    await meAvatarPOST(
      request("/api/me/avatar", { method: "POST", token: "token-ana", body: form({ file: photo(await jpeg(), "a.jpg") }) }),
    );

    const body = await (await meGET(request("/api/me", { token: "token-ana" }))).json();

    expect(body.card.avatarUrl).toMatch(new RegExp(`^${BASE}/members/${anaId()}/avatar-.*\\.webp$`));
    expect(body.card.appearance).toEqual({ accent: "compite" });
    expect(body.card).not.toHaveProperty("avatar");
    expect(JSON.stringify(body)).not.toContain("uid-ana");
  });

  it("incluye el pie público configurado, con la imagen resuelta y sin claves ni auditoría", async () => {
    sdk.db.put("siteSettings", "directoryFooter", {
      text: "Pie del admin",
      ctaLabel: "Conoce C3",
      ctaUrl: "https://c3.com.sv",
      image: { key: "brand/directory/abc.webp", contentType: "image/webp", sizeBytes: 9 },
      updatedBy: ADMIN,
    });

    const body = await (await meGET(request("/api/me", { token: "token-ana" }))).json();

    expect(body.footer).toEqual({
      text: "Pie del admin",
      ctaLabel: "Conoce C3",
      ctaUrl: "https://c3.com.sv/",
      imageUrl: `${BASE}/brand/directory/abc.webp`,
    });
    expect(JSON.stringify(body)).not.toContain(ADMIN);
  });

  it("sin documento o con un pie no válido devuelve los predeterminados", async () => {
    const empty = await (await meGET(request("/api/me", { token: "token-ana" }))).json();
    expect(empty.footer).toMatchObject({ ctaUrl: expect.stringMatching(/^https:\/\/c3\.com\.sv/), imageUrl: null });

    sdk.db.put("siteSettings", "directoryFooter", { text: "", ctaLabel: "x", ctaUrl: "https://evil.com" });
    const invalid = await (await meGET(request("/api/me", { token: "token-ana" }))).json();
    expect(invalid.footer.ctaUrl).not.toContain("evil");
    expect(invalid.footer.text).toBe(empty.footer.text);
  });

  it("una tarjeta con theme de Fase 1 se lee sin error", async () => {
    sdk.db.put("memberCards", "ana-perez", { ...card("ana-perez"), appearance: { theme: "dark", accent: "conecta" } });

    const body = await (await meGET(request("/api/me", { token: "token-ana" }))).json();

    expect(body.card.appearance).toEqual({ accent: "conecta" });
  });
});

describe("POST y DELETE /api/me/avatar", () => {
  it("sube una foto: responde la URL pública y guarda la clave del servidor", async () => {
    const response = await meAvatarPOST(
      request("/api/me/avatar", { method: "POST", token: "token-ana", body: form({ file: photo(await jpeg(), "a.jpg") }) }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.avatarUrl).toMatch(new RegExp(`^${BASE}/members/${anaId()}/avatar-.*\\.webp$`));
    expect(sdk.media.objects.size).toBe(1);
    expect(card("ana-perez").avatar).toMatchObject({ contentType: "image/webp" });
  });

  it("un campo extra (clave, ruta, memberId) se rechaza con 400 y no se escribe nada", async () => {
    const response = await meAvatarPOST(
      request("/api/me/avatar", {
        method: "POST",
        token: "token-ana",
        body: form({ file: photo(await jpeg(), "a.jpg"), memberId: luisId() }),
      }),
    );

    expect(response.status).toBe(400);
    expect(sdk.media.objects.size).toBe(0);
    expect(card("luis-mena").avatar ?? null).toBeNull();
  });

  it("sin campo file, o con el campo como texto, es 400", async () => {
    const missing = await meAvatarPOST(
      request("/api/me/avatar", { method: "POST", token: "token-ana", body: form({ otra: "x" }) }),
    );
    const asText = await meAvatarPOST(
      request("/api/me/avatar", { method: "POST", token: "token-ana", body: form({ file: "texto" }) }),
    );

    expect(missing.status).toBe(400);
    expect(asText.status).toBe(400);
  });

  it("un cuerpo que no es multipart es 400", async () => {
    const response = await meAvatarPOST(
      request("/api/me/avatar", { method: "POST", token: "token-ana", ...jsonBody({ file: "x" }) }),
    );
    expect(response.status).toBe(400);
  });

  it("un archivo de más de 3 MB es 413 y una cabecera Content-Length enorme también", async () => {
    const big = photo(Buffer.from(new Uint8Array(3 * 1024 * 1024 + 1)), "grande.jpg");
    const tooBig = await meAvatarPOST(
      request("/api/me/avatar", { method: "POST", token: "token-ana", body: form({ file: big }) }),
    );
    const declared = await meAvatarPOST(
      request("/api/me/avatar", {
        method: "POST",
        token: "token-ana",
        headers: { "content-length": String(20 * 1024 * 1024) },
        body: form({ file: photo(await jpeg(), "a.jpg") }),
      }),
    );

    expect(tooBig.status).toBe(413);
    expect(declared.status).toBe(413);
    expect(sdk.media.objects.size).toBe(0);
  });

  it("un archivo que no es imagen, aunque se llame .jpg, es 422 y no se guarda", async () => {
    const response = await meAvatarPOST(
      request("/api/me/avatar", {
        method: "POST",
        token: "token-ana",
        body: form({ file: new File(["<html>no es una foto</html>"], "foto.jpg", { type: "image/jpeg" }) }),
      }),
    );

    expect(response.status).toBe(422);
    expect(sdk.media.objects.size).toBe(0);
  });

  it("la subida de un miembro nunca toca la tarjeta de otro", async () => {
    await meAvatarPOST(
      request("/api/me/avatar", { method: "POST", token: "token-ana", body: form({ file: photo(await jpeg(), "a.jpg") }) }),
    );

    expect(card("ana-perez").avatar).toBeTruthy();
    expect(card("luis-mena").avatar ?? null).toBeNull();
  });

  it("DELETE retira la foto propia y deja la tarjeta sin avatar", async () => {
    await meAvatarPOST(
      request("/api/me/avatar", { method: "POST", token: "token-ana", body: form({ file: photo(await jpeg(), "a.jpg") }) }),
    );

    const response = await meAvatarDELETE(request("/api/me/avatar", { method: "DELETE", token: "token-ana" }));

    expect(response.status).toBe(200);
    expect(card("ana-perez").avatar).toBeNull();
    expect(sdk.media.objects.size).toBe(0);
  });
});

describe("rutas de administración de fotos y almacenamiento", () => {
  it("el administrador sube y retira la foto de un miembro; el id de la ruta manda y el cuerpo no", async () => {
    const response = await adminAvatarPOST(
      request(`/api/members/${luisId()}/avatar`, {
        method: "POST",
        token: "token-admin",
        body: form({ file: photo(await jpeg(), "a.jpg") }),
      }),
      member(luisId()),
    );

    expect(response.status).toBe(200);
    expect(card("luis-mena").avatar).toBeTruthy();
    expect(card("ana-perez").avatar ?? null).toBeNull();

    const removed = await adminAvatarDELETE(
      request(`/api/members/${luisId()}/avatar`, { method: "DELETE", token: "token-admin" }),
      member(luisId()),
    );
    expect(removed.status).toBe(200);
    expect(card("luis-mena").avatar).toBeNull();
  });

  it("un id de miembro que no existe es 404 y un campo extra es 400", async () => {
    const missing = await adminAvatarPOST(
      request("/api/members/no-existe/avatar", {
        method: "POST",
        token: "token-admin",
        body: form({ file: photo(await jpeg(), "a.jpg") }),
      }),
      member("no-existe"),
    );
    const extra = await adminAvatarPOST(
      request(`/api/members/${luisId()}/avatar`, {
        method: "POST",
        token: "token-admin",
        body: form({ file: photo(await jpeg(), "a.jpg"), key: "members/x/avatar-1.webp" }),
      }),
      member(luisId()),
    );

    expect(missing.status).toBe(404);
    expect(extra.status).toBe(400);
    expect(sdk.media.objects.size).toBe(0);
  });

  it("GET /api/storage devuelve uso, presupuesto y estado al administrador", async () => {
    sdk.db.put("storageStats", "c3-media", { bytes: 1024, objects: 2 });

    const response = await storageGET(request("/api/storage", { token: "token-admin" }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      ok: true,
      bytes: 1024,
      objects: 2,
      budgetBytes: 2 * GIB,
      percent: (1024 / (2 * GIB)) * 100,
      state: "ok",
    });
  });

  it("GET /api/storage avisa al 90 % y bloquea al 95 %", async () => {
    sdk.db.put("storageStats", "c3-media", { bytes: Math.ceil(0.95 * 2 * GIB), objects: 9 });

    const body = await (await storageGET(request("/api/storage", { token: "token-admin" }))).json();

    expect(body.state).toBe("blocked");
  });
});
