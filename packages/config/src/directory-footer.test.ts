import { describe, expect, it } from "vitest";
import {
  DEFAULT_DIRECTORY_FOOTER,
  MAX_FOOTER_CTA_LABEL,
  MAX_FOOTER_TEXT,
  validateDirectoryFooterInput,
} from "./directory-footer";

const valid = { text: "Conectamos talento.", ctaLabel: "Conoce C3", ctaUrl: "https://c3.com.sv" };

describe("DEFAULT_DIRECTORY_FOOTER", () => {
  it("tiene los textos del sitio y ninguna imagen", () => {
    expect(DEFAULT_DIRECTORY_FOOTER).toEqual({
      text: "Conectamos talento, tecnología y oportunidades.",
      ctaLabel: "Conoce C3",
      ctaUrl: "https://c3.com.sv",
      image: null,
    });
  });

  it("supera el mismo validador que el editor", () => {
    expect(validateDirectoryFooterInput(DEFAULT_DIRECTORY_FOOTER).ok).toBe(true);
  });
});

describe("validateDirectoryFooterInput", () => {
  it("devuelve texto, etiqueta y enlace, y nunca la imagen", () => {
    const result = validateDirectoryFooterInput({
      ...valid,
      image: { key: "brand/directory/x.webp", contentType: "image/webp", sizeBytes: 10 },
    });

    expect(result).toEqual({ ok: true, footer: { ...valid, ctaUrl: "https://c3.com.sv/" } });
  });

  it("el texto va de 1 a MAX_FOOTER_TEXT caracteres", () => {
    expect(validateDirectoryFooterInput({ ...valid, text: "t".repeat(MAX_FOOTER_TEXT) }).ok).toBe(true);
    expect(validateDirectoryFooterInput({ ...valid, text: "t".repeat(MAX_FOOTER_TEXT + 1) }).ok).toBe(false);
    expect(validateDirectoryFooterInput({ ...valid, text: "   " }).ok).toBe(false);
    expect(validateDirectoryFooterInput({ ...valid, text: null }).ok).toBe(false);
  });

  it("la etiqueta del CTA va de 1 a MAX_FOOTER_CTA_LABEL caracteres", () => {
    expect(validateDirectoryFooterInput({ ...valid, ctaLabel: "c".repeat(MAX_FOOTER_CTA_LABEL) }).ok).toBe(true);
    expect(validateDirectoryFooterInput({ ...valid, ctaLabel: "c".repeat(MAX_FOOTER_CTA_LABEL + 1) }).ok).toBe(false);
    expect(validateDirectoryFooterInput({ ...valid, ctaLabel: "" }).ok).toBe(false);
  });

  it.each(["https://c3.com.sv", "https://www.c3.com.sv/contacto", "https://eventos.c3.com.sv/"])(
    "acepta el CTA en el sitio: %s",
    (ctaUrl) => {
      expect(validateDirectoryFooterInput({ ...valid, ctaUrl }).ok).toBe(true);
    },
  );

  it.each([
    "http://c3.com.sv",
    "javascript:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "https://c3.com.sv.evil.com",
    "https://evilc3.com.sv",
    "https://evil.com/c3.com.sv",
    "https://c3.com.sv@evil.com",
    "https://admin:secreto@c3.com.sv",
    "https://c3.com.sv:8443",
    "https://c3.com.sv.",
    "https://www.google.com",
    "",
    "no es una url",
  ])("rechaza el CTA %s", (ctaUrl) => {
    expect(validateDirectoryFooterInput({ ...valid, ctaUrl }).ok).toBe(false);
  });

  it("sin texto, etiqueta ni enlace devuelve un error por campo", () => {
    const result = validateDirectoryFooterInput({});

    expect(result.ok === false && result.errors).toHaveLength(3);
  });

  it("rechaza datos que no son un objeto", () => {
    expect(validateDirectoryFooterInput(null).ok).toBe(false);
    expect(validateDirectoryFooterInput("pie").ok).toBe(false);
  });
});
