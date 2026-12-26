import { normalizeHttpsUrl, readText } from "./directory";
import type { CardAvatar } from "./media";

export const MAX_FOOTER_TEXT = 160;
export const MAX_FOOTER_CTA_LABEL = 30;

/** Dominio del botón del pie: el sitio y sus subdominios, nada más. */
const C3_HOST = "c3.com.sv";

/** Pie del directorio: un único documento (siteSettings/directoryFooter), no un CMS. */
export type DirectoryFooter = {
  text: string;
  ctaLabel: string;
  ctaUrl: string;
  image: CardAvatar | null;
};

export const DEFAULT_DIRECTORY_FOOTER: DirectoryFooter = {
  text: "Conectamos talento, tecnología y oportunidades.",
  ctaLabel: "Conoce C3",
  ctaUrl: "https://c3.com.sv",
  image: null,
};

export type DirectoryFooterFields = Omit<DirectoryFooter, "image">;

export type DirectoryFooterResult = { ok: true; footer: DirectoryFooterFields } | { ok: false; errors: string[] };

/**
 * Texto, etiqueta y enlace del pie. La imagen no es editable por este validador: si llega en la petición se ignora
 * y el resultado nunca la incluye, para que el repositorio conserve la imagen guardada.
 */
export function validateDirectoryFooterInput(input: unknown): DirectoryFooterResult {
  if (!input || typeof input !== "object") {
    return { ok: false, errors: ["Datos del pie no válidos."] };
  }
  const data = input as Record<string, unknown>;
  const text = readText(data.text, MAX_FOOTER_TEXT, true);
  const ctaLabel = readText(data.ctaLabel, MAX_FOOTER_CTA_LABEL, true);
  const ctaUrl = normalizeDirectoryFooterCtaUrl(data.ctaUrl);

  const errors: string[] = [];
  if (text === null) errors.push(`Texto: obligatorio, máximo ${MAX_FOOTER_TEXT} caracteres.`);
  if (ctaLabel === null) errors.push(`Texto del botón: obligatorio, máximo ${MAX_FOOTER_CTA_LABEL} caracteres.`);
  if (ctaUrl === null) errors.push("Enlace del botón: debe ser https://c3.com.sv o un subdominio de c3.com.sv.");

  if (text === null || ctaLabel === null || ctaUrl === null) {
    return { ok: false, errors };
  }
  return { ok: true, footer: { text, ctaLabel, ctaUrl } };
}

/** HTTPS en c3.com.sv o un subdominio, sin credenciales y en el puerto HTTPS estándar. */
export function normalizeDirectoryFooterCtaUrl(value: unknown): string | null {
  const href = normalizeHttpsUrl(value);
  if (href === null) {
    return null;
  }
  const { hostname, port } = new URL(href);
  const ownHost = hostname === C3_HOST || hostname.endsWith(`.${C3_HOST}`);
  return ownHost && port === "" ? href : null;
}
