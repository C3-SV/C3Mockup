"use client";

import { useId, useState } from "react";
import { FiCopy, FiExternalLink } from "react-icons/fi";
import type { PublicMemberCard } from "@c3/config";
import { Button, Card } from "@c3/ui";
import type { DirectoryCardFooter } from "@c3/ui/directory";
import { publicMemberUrl } from "@/lib/admin-members";
import { DirectoryCardPreview } from "./directory-card-preview";

/**
 * Vista previa de la tarjeta con sus dos acciones. Recibe la tarjeta del borrador: los cambios se ven sin llamadas al
 * servidor. «Ver mi tarjeta» solo aparece cuando C3 ya la publicó.
 */
export function MemberProfilePreview({
  card,
  published,
  footer,
}: {
  card: PublicMemberCard;
  published: boolean;
  /** Pie configurado por C3; sin él, el predeterminado. */
  footer?: DirectoryCardFooter;
}) {
  const titleId = useId();
  const [copyStatus, setCopyStatus] = useState("");
  const url = publicMemberUrl(card.slug);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopyStatus("Enlace copiado.");
    } catch {
      setCopyStatus("No pudimos copiar el enlace.");
    }
  }

  return (
    <section aria-labelledby={titleId}>
      <Card className="grid gap-5 p-5">
        <h2 id={titleId} className="text-base font-semibold text-ink">
          Vista previa
        </h2>

        <DirectoryCardPreview card={card} footer={footer} />

        <div className="grid gap-3">
          {published ? (
            <Button href={url} target="_blank" rel="noopener noreferrer" variant="secondary" className="h-11">
              <FiExternalLink aria-hidden="true" />
              Ver mi tarjeta
            </Button>
          ) : (
            <p className="text-sm text-muted">Tu tarjeta aún no es pública; la publica C3</p>
          )}

          <Button variant="secondary" className="h-11" onClick={copyLink}>
            <FiCopy aria-hidden="true" />
            Copiar enlace
          </Button>
          <p aria-live="polite" className="text-sm text-muted">
            {copyStatus}
          </p>
        </div>
      </Card>
    </section>
  );
}
