import { MAX_FOOTER_CTA_LABEL, MAX_FOOTER_TEXT, normalizeHttpsUrl } from "@c3/config";

/** Texto, etiqueta y destino del pie tal como los escribe el admin. La imagen se gestiona aparte. */
export type FooterDraft = { text: string; ctaLabel: string; ctaUrl: string };

export type FooterFieldErrors = Partial<Record<keyof FooterDraft, string>>;

const C3_HOST = "c3.com.sv";

/**
 * Mismo criterio que el servidor (validateDirectoryFooterInput): https en c3.com.sv o un subdominio, sin puerto.
 * El servidor decide; esto solo avisa antes de enviar.
 */
function isC3Url(value: string): boolean {
  const href = normalizeHttpsUrl(value);
  if (href === null) {
    return false;
  }
  const { hostname, port } = new URL(href);
  return (hostname === C3_HOST || hostname.endsWith(`.${C3_HOST}`)) && port === "";
}

/** Un error por campo, con el texto que se muestra junto al control. Vacío = el pie se puede enviar. */
export function footerFieldErrors(draft: FooterDraft): FooterFieldErrors {
  const errors: FooterFieldErrors = {};
  const text = draft.text.trim();
  const ctaLabel = draft.ctaLabel.trim();

  if (text.length === 0) {
    errors.text = "Escribe el texto del pie.";
  } else if (text.length > MAX_FOOTER_TEXT) {
    errors.text = `Máximo ${MAX_FOOTER_TEXT} caracteres.`;
  }

  if (ctaLabel.length === 0) {
    errors.ctaLabel = "Escribe el texto del botón.";
  } else if (ctaLabel.length > MAX_FOOTER_CTA_LABEL) {
    errors.ctaLabel = `Máximo ${MAX_FOOTER_CTA_LABEL} caracteres.`;
  }

  if (!isC3Url(draft.ctaUrl.trim())) {
    errors.ctaUrl = "El enlace debe ser https://c3.com.sv o un subdominio de c3.com.sv.";
  }

  return errors;
}
