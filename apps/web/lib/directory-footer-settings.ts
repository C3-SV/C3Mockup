import "server-only";

import { cache } from "react";
import { buildMediaUrl, DEFAULT_DIRECTORY_FOOTER, validateDirectoryFooterInput, type CardAvatar } from "@c3/config";
import type { DirectoryCardFooter } from "@c3/ui/directory";
import { getAdminFirestore } from "@/lib/events";

/**
 * Pie del directorio para la web (spec 2026-12-07 §2, «Footer»). Se lee en cada petición de tarjeta desde
 * siteSettings/directoryFooter. El pie no es crítico: sin documento, con datos que no pasan la validación o si
 * Firestore falla, se usan los predeterminados y la tarjeta se sirve igual.
 */

const FOOTER_COLLECTION = "siteSettings";
const FOOTER_DOC = "directoryFooter";

function fallback(): DirectoryCardFooter {
  return {
    text: DEFAULT_DIRECTORY_FOOTER.text,
    ctaLabel: DEFAULT_DIRECTORY_FOOTER.ctaLabel,
    ctaUrl: DEFAULT_DIRECTORY_FOOTER.ctaUrl,
    imageUrl: null,
  };
}

/** URL pública de la imagen del pie: solo con clave y base de R2 configuradas. */
function imageUrlOf(image: CardAvatar | null | undefined): string | null {
  return image?.key ? buildMediaUrl(process.env.R2_PUBLIC_BASE_URL, image.key) : null;
}

async function readDirectoryFooter(): Promise<DirectoryCardFooter> {
  try {
    const snapshot = await getAdminFirestore().collection(FOOTER_COLLECTION).doc(FOOTER_DOC).get();
    if (!snapshot.exists) {
      return fallback();
    }

    // La validación se repite al leer: lo guardado puede venir de antes o de otra vía. Solo el texto y el botón se
    // revalidan; la imagen es independiente y se conserva si su clave sigue siendo válida.
    const data = (snapshot.data() ?? {}) as Record<string, unknown> & { image?: CardAvatar | null };
    const imageUrl = imageUrlOf(data.image);
    const checked = validateDirectoryFooterInput(data);
    if (!checked.ok) {
      console.warn("Pie del directorio no válido en Firestore; se usa el predeterminado:", checked.errors);
      return { ...fallback(), imageUrl };
    }
    return { ...checked.footer, imageUrl };
  } catch (error) {
    console.error("No pudimos leer el pie del directorio; se usa el predeterminado:", error);
    return fallback();
  }
}

/** generateMetadata y la página piden el pie una sola vez por petición. */
export const getDirectoryFooter = cache(readDirectoryFooter);
