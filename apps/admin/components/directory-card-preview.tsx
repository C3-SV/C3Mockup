"use client";

import "@c3/ui/directory.css";
import { DEFAULT_DIRECTORY_FOOTER, type PublicMemberCard } from "@c3/config";
import { MemberCard, type DirectoryCardFooter } from "@c3/ui/directory";

/**
 * Vista previa de la tarjeta pública dentro del admin, con la misma presentación que la web. Los logos salen del
 * sitio público: el admin no los sirve. El acceso a NEXT_PUBLIC_SITE_URL va literal para que Next lo sustituya.
 * Sin `footer` usa el pie predeterminado; el ajuste del pie pasa el borrador que se está editando.
 */
export function DirectoryCardPreview({ card, footer }: { card: PublicMemberCard; footer?: DirectoryCardFooter }) {
  const base = (process.env.NEXT_PUBLIC_SITE_URL || "https://c3.com.sv").replace(/\/+$/, "");

  return (
    <MemberCard
      card={card}
      footer={
        footer ?? {
          text: DEFAULT_DIRECTORY_FOOTER.text,
          ctaLabel: DEFAULT_DIRECTORY_FOOTER.ctaLabel,
          ctaUrl: DEFAULT_DIRECTORY_FOOTER.ctaUrl,
          imageUrl: null,
        }
      }
      logoSrc={`${base}/brand/logo-c3-blanco-monocromatico.png`}
      headerLogoSrc={`${base}/brand/c3/c3-sim-azul.png`}
    />
  );
}
