import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicMemberCard } from "@c3/config";

/**
 * Ruta /directorio/[slug] (T7): metadata noindex siempre (también sin tarjeta), 404 si no hay tarjeta publicada,
 * y una página propia (<main id="contenido">) sin la cabecera ni el pie del sitio.
 */

const found = vi.hoisted(() => ({ card: null as PublicMemberCard | null }));

vi.mock("@/lib/directory", () => ({ getPublishedCard: async () => found.card }));
vi.mock("@/lib/directory-footer-settings", () => ({
  getDirectoryFooter: async () => ({ text: "Pie", ctaLabel: "Conoce C3", ctaUrl: "https://c3.com.sv", imageUrl: null }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  },
}));

import * as route from "@/app/directorio/[slug]/page";

const SLUG = "ana-lopez";
const NOINDEX = { index: false, follow: false, noarchive: true };

const CARD: PublicMemberCard = {
  slug: SLUG,
  displayName: "Ana López",
  position: "Ingeniera de datos",
  department: "Crea",
  headline: "Compite y crea",
  bio: "Biografía corta.",
  avatarUrl: "https://example.com/ana.jpg",
  links: [],
  appearance: { accent: "crea" },
};

const params = () => Promise.resolve({ slug: SLUG });

beforeEach(() => {
  found.card = { ...CARD };
});

describe("/directorio/[slug] metadata", () => {
  it("es dinámica para que despublicar surta efecto de inmediato", () => {
    expect(route.dynamic).toBe("force-dynamic");
  });

  it("robots noindex, nofollow, noarchive para una tarjeta publicada", async () => {
    const metadata = await route.generateMetadata({ params: params() });
    expect(metadata.robots).toEqual(NOINDEX);
  });

  it("robots noindex, nofollow, noarchive también cuando la tarjeta no existe", async () => {
    found.card = null;
    const metadata = await route.generateMetadata({ params: params() });
    expect(metadata.robots).toEqual(NOINDEX);
  });

  it("título con el nombre, canonical absoluto y Open Graph de la tarjeta", async () => {
    const metadata = await route.generateMetadata({ params: params() });

    expect(metadata.title).toBe("Ana López · C3");
    expect(metadata.alternates?.canonical).toBe(`https://c3.com.sv/directorio/${SLUG}`);
    const og = metadata.openGraph as Record<string, unknown>;
    expect(og.url).toBe(`https://c3.com.sv/directorio/${SLUG}`);
    expect(og.title).toBe("Ana López · C3");
    expect(JSON.stringify(og.images)).toContain("https://example.com/ana.jpg");
  });

  it("la foto solo es imagen social si es https", async () => {
    found.card = { ...CARD, avatarUrl: "http://example.com/ana.jpg" };
    const metadata = await route.generateMetadata({ params: params() });
    expect((metadata.openGraph as Record<string, unknown>).images).toBeUndefined();
  });

  it("sin foto no hereda la imagen institucional en Twitter", async () => {
    found.card = { ...CARD, avatarUrl: null };
    const metadata = await route.generateMetadata({ params: params() });
    expect(JSON.stringify(metadata.twitter)).not.toContain("og-image");
  });

  it("la descripción usa el titular; sin titular, la biografía recortada a 160 caracteres", async () => {
    const headline = await route.generateMetadata({ params: params() });
    expect(headline.description).toBe("Compite y crea");

    found.card = { ...CARD, headline: "", bio: "a".repeat(300) };
    const bio = await route.generateMetadata({ params: params() });
    expect(String(bio.description).length).toBeLessThanOrEqual(160);
    expect(String(bio.description).endsWith("…")).toBe(true);
  });

  it("sin titular ni biografía usa una descripción genérica", async () => {
    found.card = { ...CARD, headline: "", bio: "" };
    const metadata = await route.generateMetadata({ params: params() });
    expect(metadata.description).toMatch(/C3/);
  });
});

describe("/directorio/[slug] página", () => {
  it("sin tarjeta publicada responde 404", async () => {
    found.card = null;
    await expect(route.default({ params: params() })).rejects.toThrow("404");
  });

  it("renderiza su propio <main id=contenido> con el nombre como h1, sin cabecera ni pie del sitio", async () => {
    const element = await route.default({ params: params() });
    const { container } = render(element);

    expect(container.querySelector("main#contenido h1")?.textContent).toBe("Ana López");
    expect(container.querySelector(".c3-site-header")).toBeNull();
    expect(container.querySelector(".c3-footer")).toBeNull();
  });
});
