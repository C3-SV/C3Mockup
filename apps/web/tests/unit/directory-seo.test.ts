import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

/**
 * Tarjetas fuera de los buscadores (T7): el sitemap no las lista, el encabezado X-Robots-Tag cubre la ruta y
 * robots.txt no la bloquea (si lo hiciera, el buscador no vería el noindex).
 */

vi.mock("@/lib/events", () => {
  class FirebaseNotConfiguredError extends Error {}
  return {
    FirebaseNotConfiguredError,
    getPublicEvents: async () => [],
    getAdminFirestore: () => ({
      collection: () => ({
        get: async () => ({ docs: [] }),
        doc: () => ({ get: async () => ({ exists: false, data: () => undefined }) }),
      }),
    }),
  };
});

import sitemap from "@/app/sitemap";
import nextConfig from "../../next.config";

const WEB = join(__dirname, "..", "..");

describe("tarjetas del directorio fuera del buscador", () => {
  it("el sitemap no incluye /directorio", async () => {
    const entries = await sitemap();
    expect(entries.filter((entry) => entry.url.includes("/directorio"))).toEqual([]);
  });

  it("next.config envía X-Robots-Tag noindex, nofollow, noarchive a /directorio/:path*", async () => {
    const headers = (await nextConfig.headers?.()) ?? [];
    const rule = headers.find((entry) => entry.source === "/directorio/:path*");

    expect(rule?.headers).toEqual([{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }]);
  });

  it("robots.txt no bloquea /directorio", () => {
    const robots = readFileSync(join(WEB, "public", "robots.txt"), "utf8");
    expect(robots).not.toMatch(/Disallow:.*directorio/i);
  });
});
