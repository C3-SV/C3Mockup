import { expect, test } from "@playwright/test";
import { expectNoHorizontalScroll, expectNoSeriousA11y } from "./helpers";

/**
 * Tarjeta de miembro /directorio/[slug] (T7) en 390 y 1280 px. En e2e no hay Firestore: un slug mal formado responde
 * 404 antes de consultar nada (como /eventos/[slug]). Las tarjetas reales se prueban en pruebas unitarias con
 * Firestore simulado, no aquí.
 */

test("un slug mal formado responde 404 con X-Robots-Tag noindex", async ({ page }) => {
  const response = await page.goto("/directorio/Slug-Invalido");

  expect(response?.status()).toBe(404);
  expect(response?.headers()["x-robots-tag"]).toContain("noindex");
});

test("el 404 del directorio no tiene scroll horizontal y pasa axe", async ({ page }) => {
  await page.goto("/directorio/Slug-Invalido");

  await expectNoHorizontalScroll(page);
  await expectNoSeriousA11y(page, "#contenido");
});
