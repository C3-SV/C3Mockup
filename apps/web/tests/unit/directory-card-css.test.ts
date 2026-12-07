import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * CSS compartido de la tarjeta: solo tokens --c3-* y contraste AA en las tres variantes de acento. Los valores salen
 * de tokens.css, no se copian aquí, para que un cambio de token no deje la prueba en verde por accidente.
 */
const css = readFileSync(join(__dirname, "../../../../packages/ui/src/directory/directory.css"), "utf8");
const tokens = readFileSync(join(__dirname, "../../app/ds/tokens.css"), "utf8");
const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "");

function tokenHex(name: string): string {
  const match = tokens.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`));
  if (!match) throw new Error(`Token --${name} no encontrado en tokens.css`);
  return match[1];
}

/** Luminancia relativa WCAG de un #rrggbb. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Texto de cada variante y su par sobre el acento (iniciales). Crea usa su texto propio, nunca el turquesa base. */
const VARIANTES = [
  { accent: "compite", texto: "c3-compite", acento: "c3-compite", sobre: "c3-texto-inverso" },
  { accent: "crea", texto: "c3-crea-texto", acento: "c3-crea", sobre: "c3-navy" },
  { accent: "conecta", texto: "c3-conecta", acento: "c3-conecta", sobre: "c3-texto-inverso" },
] as const;

describe("CSS compartido de la tarjeta", () => {
  it("no contiene colores literales: solo tokens --c3-*", () => {
    expect(withoutComments).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(withoutComments).not.toMatch(/\brgba?\(/);
  });

  it.each(VARIANTES)("la variante $accent pinta el texto con su token de línea", ({ accent, texto }) => {
    const bloque = new RegExp(`data-accent="${accent}"\\]\\s*\\{[^}]*--c3-directorio-texto-acento:\\s*var\\(--${texto}\\)`);
    expect(withoutComments).toMatch(bloque);
  });

  it.each(VARIANTES)("la variante $accent cumple AA: texto sobre blanco y iniciales sobre su acento", ({ texto, acento, sobre }) => {
    expect(contrast(tokenHex(texto), tokenHex("c3-superficie"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokenHex(sobre), tokenHex(acento))).toBeGreaterThanOrEqual(4.5);
  });
});
