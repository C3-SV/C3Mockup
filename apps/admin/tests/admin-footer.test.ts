import { describe, expect, it } from "vitest";
import { footerFieldErrors, type FooterDraft } from "@/lib/admin-footer";

/** Validación del pie en el cliente: mismas reglas que el servidor, con un error por campo. El servidor decide. */

const VALID: FooterDraft = { text: "Conectamos talento, tecnología y oportunidades.", ctaLabel: "Conoce C3", ctaUrl: "https://c3.com.sv" };

describe("footerFieldErrors", () => {
  it("un pie válido no tiene errores", () => {
    expect(footerFieldErrors(VALID)).toEqual({});
  });

  it("el texto y la etiqueta del botón son obligatorios", () => {
    const errors = footerFieldErrors({ ...VALID, text: "   ", ctaLabel: "" });

    expect(errors.text).toBeDefined();
    expect(errors.ctaLabel).toBeDefined();
  });

  it("el texto admite 160 caracteres y no más", () => {
    expect(footerFieldErrors({ ...VALID, text: "a".repeat(160) })).toEqual({});
    expect(footerFieldErrors({ ...VALID, text: "a".repeat(161) }).text).toBeDefined();
  });

  it("la etiqueta del botón admite 30 caracteres y no más", () => {
    expect(footerFieldErrors({ ...VALID, ctaLabel: "a".repeat(30) })).toEqual({});
    expect(footerFieldErrors({ ...VALID, ctaLabel: "a".repeat(31) }).ctaLabel).toBeDefined();
  });

  it.each(["https://c3.com.sv", "https://www.c3.com.sv/conoce", "https://eventos.c3.com.sv"])(
    "acepta el destino %s",
    (ctaUrl) => {
      expect(footerFieldErrors({ ...VALID, ctaUrl }).ctaUrl).toBeUndefined();
    },
  );

  it.each([
    "http://c3.com.sv",
    "https://evil.com",
    "https://c3.com.sv.evil.com",
    "https://notc3.com.sv",
    "https://c3.com.sv:8443",
    "https://usuario@c3.com.sv",
    "no es una url",
    "",
  ])("rechaza el destino %s: solo c3.com.sv por https", (ctaUrl) => {
    expect(footerFieldErrors({ ...VALID, ctaUrl }).ctaUrl).toBeDefined();
  });
});
