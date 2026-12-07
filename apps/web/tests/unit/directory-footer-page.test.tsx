import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_DIRECTORY_FOOTER } from "@c3/config";

/**
 * Página /directorio/[slug] con sus datos reales (tarjeta y pie) sobre un Firestore simulado. Cubre: el pie
 * compartido cambia en todas las tarjetas, un fallo del pie no tumba la tarjeta, un fallo de la tarjeta sí (error.tsx),
 * y la foto sale de R2 si hay clave y base, de la URL externa si no, o no sale.
 */

const db = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  failing: new Set<string>(),
}));

vi.mock("@/lib/events", () => ({
  getAdminFirestore: () => ({
    collection: (path: string) => ({
      doc: (id: string) => ({
        get: async () => {
          if (db.failing.has(path)) {
            throw new Error("Firestore no responde.");
          }
          const data = db.docs.get(`${path}/${id}`);
          return { exists: data !== undefined, data: () => data };
        },
      }),
    }),
  }),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  },
}));

import * as route from "@/app/directorio/[slug]/page";
import { getPublishedCard } from "@/lib/directory";

const BASE = "https://pub.example.dev";
const LOGO = "/brand/logo-c3-blanco-monocromatico.png";
const KEY = "members/ana-lopez/avatar-1111.webp";

function seedCard(slug: string, over: Record<string, unknown> = {}) {
  db.docs.set(`memberCards/${slug}`, {
    slug,
    memberId: `id-${slug}`,
    published: true,
    displayName: "Ana López",
    position: "Ingeniera",
    department: "Crea",
    headline: "",
    bio: "",
    avatarUrl: null,
    links: [],
    appearance: { accent: "crea" },
    ...over,
  });
}

function seedFooter(text: string) {
  db.docs.set("siteSettings/directoryFooter", {
    text,
    ctaLabel: "Conoce C3",
    ctaUrl: "https://c3.com.sv",
    image: null,
  });
}

/** Renderiza la tarjeta de un slug y devuelve su contenedor. */
async function renderCard(slug: string) {
  const element = await route.default({ params: Promise.resolve({ slug }) });
  return render(element).container;
}

const footerText = (container: HTMLElement) => container.querySelector(".c3-directorio__pie-texto")?.textContent;
const photo = (container: HTMLElement) => container.querySelector<HTMLImageElement>(".c3-directorio__foto");

beforeEach(() => {
  db.docs.clear();
  db.failing.clear();
  process.env.R2_PUBLIC_BASE_URL = BASE;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  delete process.env.R2_PUBLIC_BASE_URL;
  vi.restoreAllMocks();
});

describe("pie del directorio en la página", () => {
  it("el pie guardado aparece en dos tarjetas distintas, y un cambio llega a la siguiente petición", async () => {
    seedCard("ana-lopez");
    seedCard("luis-mena", { displayName: "Luis Mena" });
    seedFooter("Primer texto del pie.");

    const first = await renderCard("ana-lopez");
    seedFooter("Texto nuevo del pie.");
    const second = await renderCard("luis-mena");

    expect(footerText(first)).toBe("Primer texto del pie.");
    expect(footerText(second)).toBe("Texto nuevo del pie.");
    expect(second.querySelector("h1")?.textContent).toBe("Luis Mena");
  });

  it("sin documento del pie se muestra el predeterminado", async () => {
    seedCard("ana-lopez");

    const container = await renderCard("ana-lopez");

    expect(footerText(container)).toBe(DEFAULT_DIRECTORY_FOOTER.text);
  });

  it("si Firestore falla al leer el pie, la tarjeta se sirve igual con el pie predeterminado", async () => {
    seedCard("ana-lopez");
    db.failing.add("siteSettings");

    const container = await renderCard("ana-lopez");

    expect(container.querySelector("h1")?.textContent).toBe("Ana López");
    expect(footerText(container)).toBe(DEFAULT_DIRECTORY_FOOTER.text);
  });

  it("si Firestore falla al leer la tarjeta, la página no se sirve: error.tsx, no un pie", async () => {
    seedCard("ana-lopez");
    db.failing.add("memberCards");

    await expect(route.default({ params: Promise.resolve({ slug: "ana-lopez" }) })).rejects.toThrow(
      "Firestore no responde.",
    );
  });

  it("el logo del pie es el oficial", async () => {
    seedCard("ana-lopez");

    const container = await renderCard("ana-lopez");

    expect(container.querySelector<HTMLImageElement>(".c3-directorio__logo-pie")?.getAttribute("src")).toBe(LOGO);
  });
});

describe("foto de la tarjeta", () => {
  it("con clave de R2 y base pública, la foto sale de R2", async () => {
    seedCard("ana-lopez", { avatar: { key: KEY, contentType: "image/webp", sizeBytes: 10 } });

    const container = await renderCard("ana-lopez");

    expect(photo(container)?.getAttribute("src")).toBe(`${BASE}/${KEY}`);
  });

  it("sin clave de R2 usa la URL externa https de compatibilidad", async () => {
    seedCard("ana-lopez", { avatarUrl: "https://example.com/ana.jpg" });

    const container = await renderCard("ana-lopez");

    expect(photo(container)?.getAttribute("src")).toBe("https://example.com/ana.jpg");
  });

  it("con clave pero sin base pública, cae a la URL externa; si tampoco hay, muestra iniciales", async () => {
    delete process.env.R2_PUBLIC_BASE_URL;
    seedCard("ana-lopez", { avatar: { key: KEY, contentType: "image/webp", sizeBytes: 10 } });
    const initials = await renderCard("ana-lopez");

    expect(photo(initials)).toBeNull();
    expect(initials.querySelector(".c3-directorio__iniciales")?.textContent).toBe("AL");

    seedCard("ana-lopez", {
      avatar: { key: KEY, contentType: "image/webp", sizeBytes: 10 },
      avatarUrl: "https://example.com/ana.jpg",
    });
    const external = await renderCard("ana-lopez");

    expect(photo(external)?.getAttribute("src")).toBe("https://example.com/ana.jpg");
  });

  it("la tarjeta pública no lleva la clave, el objeto de foto ni identificadores internos", async () => {
    seedCard("ana-lopez", { avatar: { key: KEY, contentType: "image/webp", sizeBytes: 10 } });

    const card = await getPublishedCard("ana-lopez");

    // La URL pública contiene la clave como ruta; el objeto de foto (key, sizeBytes…) no debe salir.
    expect(card).not.toHaveProperty("avatar");
    expect(card).not.toHaveProperty("memberId");
    expect(card).not.toHaveProperty("published");
    expect(JSON.stringify(card)).not.toMatch(/"key"|"sizeBytes"|"contentType"/);
    expect(card?.avatarUrl).toBe(`${BASE}/${KEY}`);
  });
});
