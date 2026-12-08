import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Lectura pública de memberCards/{slug} (T7): solo tarjetas publicadas, proyección pública que nunca copia el
 * documento completo, y un fallo de Firestore se propaga (no se convierte en 404).
 */

const store = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  collections: [] as string[],
  requested: [] as string[],
  fail: false,
}));

vi.mock("@/lib/events", () => ({
  getAdminFirestore: () => ({
    collection: (name: string) => {
      store.collections.push(name);
      return {
        doc: (id: string) => ({
          get: async () => {
            store.requested.push(id);
            if (store.fail) throw new Error("PERMISSION_DENIED: projects/c3-secret");
            const data = store.docs.get(id);
            return { exists: data !== undefined, id, data: () => data };
          },
        }),
      };
    },
  }),
}));

import { getPublishedCard } from "@/lib/directory";

function storedCard(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    slug: "ana-lopez",
    memberId: "m-1",
    displayName: "Ana López",
    position: "Ingeniera de datos",
    department: "Crea",
    headline: "Compite y crea",
    bio: "Biografía corta.",
    avatarUrl: "https://example.com/ana.jpg",
    links: [
      { id: "web", type: "website", label: "Sitio", url: "https://ana.example.com", visible: true },
      { id: "oculto", type: "email", label: "Correo", url: "mailto:ana@example.com", visible: false },
    ],
    appearance: { theme: "light", accent: "crea" },
    published: true,
    email: "ana@example.com",
    authUid: "uid-1",
    role: "member",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-02T00:00:00.000Z",
    ...over,
  };
}

beforeEach(() => {
  store.docs.clear();
  store.collections.length = 0;
  store.requested.length = 0;
  store.fail = false;
});

describe("getPublishedCard", () => {
  it("lee memberCards/{slug} y devuelve la tarjeta con solo los enlaces visibles", async () => {
    store.docs.set("ana-lopez", storedCard());

    const card = await getPublishedCard("ana-lopez");

    expect(store.collections).toEqual(["memberCards"]);
    expect(store.requested).toEqual(["ana-lopez"]);
    expect(card?.displayName).toBe("Ana López");
    expect(card?.links.map((link) => link.id)).toEqual(["web"]);
  });

  it("devuelve exactamente el contrato público, sin correo, UID, rol, memberId ni estado", async () => {
    store.docs.set("ana-lopez", storedCard());

    const card = await getPublishedCard("ana-lopez");

    expect(Object.keys(card ?? {}).sort()).toEqual([
      "appearance",
      "avatarUrl",
      "bio",
      "department",
      "displayName",
      "headline",
      "links",
      "position",
      "slug",
    ]);
    expect(JSON.stringify(card)).not.toMatch(/ana@example\.com|uid-1|m-1|"role"|"published"|mailto:/);
  });

  it("una tarjeta sin publicar o sin el indicador published devuelve null", async () => {
    store.docs.set("sin-publicar", storedCard({ published: false }));
    store.docs.set("sin-indicador", storedCard({ published: undefined }));

    expect(await getPublishedCard("sin-publicar")).toBeNull();
    expect(await getPublishedCard("sin-indicador")).toBeNull();
  });

  it("una tarjeta inexistente devuelve null", async () => {
    expect(await getPublishedCard("no-existe")).toBeNull();
  });

  it("un slug mal formado devuelve null sin consultar Firestore", async () => {
    for (const slug of ["ab", "Ana-Lopez", "ana_lopez", "../admin", "ana-lopez-", "ana--lopez"]) {
      expect(await getPublishedCard(slug), slug).toBeNull();
    }
    expect(store.collections).toEqual([]);
  });

  it("descarta enlaces visibles con un esquema no permitido (javascript:, http:)", async () => {
    store.docs.set(
      "ana-lopez",
      storedCard({
        links: [
          { id: "web", type: "website", label: "Sitio", url: "https://ana.example.com", visible: true },
          { id: "js", type: "custom", label: "Mal", url: "javascript:alert(1)", visible: true },
          { id: "http", type: "website", label: "Sin cifrar", url: "http://ana.example.com", visible: true },
          { id: "mail", type: "email", label: "Correo", url: "mailto:ana@example.com", visible: true },
          { id: "tel", type: "phone", label: "Teléfono", url: "tel:+50371234567", visible: true },
        ],
      }),
    );

    const card = await getPublishedCard("ana-lopez");

    expect(card?.links.map((link) => link.id)).toEqual(["web", "mail", "tel"]);
  });

  it("un avatar que no es https se devuelve como null", async () => {
    store.docs.set("ana-lopez", storedCard({ avatarUrl: "http://example.com/ana.jpg" }));

    const card = await getPublishedCard("ana-lopez");

    expect(card?.avatarUrl).toBeNull();
  });

  it("con clave de R2 pero base no https, conserva el avatar externo https", async () => {
    vi.stubEnv("R2_PUBLIC_BASE_URL", "http://pub.example.dev");
    store.docs.set("ana-lopez", storedCard({ avatar: { key: "members/m1/avatar-a.webp", contentType: "image/webp", sizeBytes: 1 } }));

    const card = await getPublishedCard("ana-lopez");
    vi.unstubAllEnvs();

    expect(card?.avatarUrl).toBe("https://example.com/ana.jpg");
  });

  it("un fallo de Firestore se propaga: no se convierte en null (y por tanto en 404)", async () => {
    store.fail = true;

    await expect(getPublishedCard("ana-lopez")).rejects.toThrow("PERMISSION_DENIED");
  });
});
