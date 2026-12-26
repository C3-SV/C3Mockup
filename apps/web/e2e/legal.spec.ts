import { expect, test } from "@playwright/test";
import { expectNoHorizontalScroll, expectNoSeriousA11y } from "./helpers";

const documents = [
  { label: "Privacidad", path: "/privacidad", title: "Privacidad", version: "0.3", date: "2026-12-07" },
  { label: "Términos", path: "/terminos", title: "Términos de uso del sitio", version: "0.2", date: "2026-11-14" },
  {
    label: "Convivencia",
    path: "/codigo-de-conducta",
    title: "Convivencia en actividades y espacios de C3",
    version: "0.2",
    date: "2026-11-14",
  },
] as const;

test.describe("documentos legales base 0.2", () => {
  for (const document of documents) {
    test(`${document.path} abre desde el pie con versión y secciones enlazadas`, async ({ page }) => {
      await page.goto("/");
      await page
        .getByRole("navigation", { name: "Enlaces legales" })
        .getByRole("link", { name: document.label })
        .click();

      await expect(page).toHaveURL(new RegExp(`${document.path.replaceAll("/", "\\/")}$`));
      await expect(page.getByRole("heading", { level: 1, name: document.title })).toBeVisible();
      await expect(page.locator(".c3-legal__metadata").getByText(`Versión ${document.version}`, { exact: true })).toBeVisible();
      await expect(page.locator(".c3-legal__metadata time")).toHaveAttribute("datetime", document.date);
      await expect(page.locator(".c3-legal__introduction")).toBeVisible();
      const contactLink = page
        .locator(".c3-legal")
        .getByRole("link", { name: "competitivecodingclub.sv@gmail.com" });
      await expect(contactLink).toHaveAttribute("href", "mailto:competitivecodingclub.sv@gmail.com");
      expect(await contactLink.evaluate((link) => link.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
      await expect(contactLink).toHaveCSS("text-decoration-line", "underline");

      const sectionIds = await page.locator(".c3-legal__section").evaluateAll((sections) =>
        sections.map((section) => section.id),
      );
      const anchorTargets = await page.locator(".c3-legal__index a").evaluateAll((links) =>
        links.map((link) => (link as HTMLAnchorElement).hash.slice(1)),
      );
      expect(anchorTargets).toEqual(sectionIds);
      expect(new Set(sectionIds).size).toBe(sectionIds.length);

      await expectNoHorizontalScroll(page);
      await expectNoSeriousA11y(page);
    });
  }

  test("el aviso de privacidad del formulario lleva al documento base", async ({ page }) => {
    await page.goto("/contacto");
    const privacyNotice = page.getByRole("link", { name: /^aviso de privacidad/ });
    await expect(privacyNotice).toHaveAttribute("href", "/privacidad");
    await privacyNotice.click();

    await expect(page).toHaveURL(/\/privacidad$/);
    await expect(page.getByRole("heading", { level: 1, name: "Privacidad" })).toBeVisible();
    await expect(page.locator(".c3-legal__metadata").getByText("Versión 0.3", { exact: true })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoSeriousA11y(page);
  });
});
