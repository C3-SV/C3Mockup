import { MAX_FOOTER_CTA_LABEL, MAX_FOOTER_TEXT, normalizeDirectoryFooterCtaUrl } from "@c3/config";

/** Texto, etiqueta y destino del pie tal como los escribe el admin. La imagen se gestiona aparte. */
export type FooterDraft = { text: string; ctaLabel: string; ctaUrl: string };

export type FooterFieldErrors = Partial<Record<keyof FooterDraft, string>>;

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

  if (normalizeDirectoryFooterCtaUrl(draft.ctaUrl) === null) {
    errors.ctaUrl = "El enlace debe ser https://c3.com.sv o un subdominio de c3.com.sv.";
  }

  return errors;
}
