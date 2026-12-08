import { isCardAction, type CardActionKind, type PublicMemberCard } from "@c3/config";
import type { ReactNode } from "react";
import { DirectoryIcon } from "./icons";

/** Pie de la tarjeta. Lo decide quien la usa: la web y la vista previa del admin pasan el valor que corresponda. */
export type DirectoryCardFooter = {
  text: string;
  ctaLabel: string;
  ctaUrl: string;
  imageUrl: string | null;
};

export type MemberCardProps = {
  card: PublicMemberCard;
  footer: DirectoryCardFooter;
  /** Logo blanco del pie (fondo navy), archivo oficial tal cual. */
  logoSrc: string;
  /** Logo azul de la cabecera (fondo claro), archivo oficial tal cual. */
  headerLogoSrc: string;
  /** Elementos interactivos del sitio que conserva el orden de acciones de la tarjeta. */
  actionContents?: Partial<Record<CardActionKind, ReactNode>>;
  /** Acciones secundarias fuera de la lista ordenable (por ejemplo, compartir). */
  secondaryActions?: ReactNode;
};

/** Iniciales de hasta dos palabras del nombre (para la foto de respaldo). */
function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
}

/**
 * Presentación única de la tarjeta pública: columna compacta, móvil primero, con su pie. Sin estado ni `next/image`:
 * las imágenes son <img> con medidas fijas, así sirve igual en la web y en la vista previa del admin.
 */
export function MemberCard({ card, footer, logoSrc, headerLogoSrc, actionContents = {}, secondaryActions }: MemberCardProps) {
  const cargo = [card.position, card.department].filter(Boolean).join(" · ");

  return (
    <>
      <article className="c3-directorio__tarjeta" data-accent={card.appearance.accent}>
        <header className="c3-directorio__banda">
          <span className="c3-brand-mark">
            <img src={headerLogoSrc} alt="C3" className="c3-directorio__logo" />
          </span>
        </header>

        <div className="c3-directorio__cuerpo">
          {card.avatarUrl ? (
            // Foto con medidas fijas y <img> simple, como pide la tarjeta (sin optimización de Next).
            <img
              src={card.avatarUrl}
              alt={card.displayName}
              width={112}
              height={112}
              loading="eager"
              referrerPolicy="no-referrer"
              className="c3-directorio__foto"
            />
          ) : (
            <span className="c3-directorio__iniciales" aria-hidden="true">
              {initialsOf(card.displayName)}
            </span>
          )}

          <h1 className="c3-directorio__nombre">{card.displayName}</h1>
          {cargo ? <p className="c3-etiqueta c3-directorio__cargo">{cargo}</p> : null}
          {card.headline ? <p className="c3-directorio__titular">{card.headline}</p> : null}
          {card.bio ? <p className="c3-directorio__bio">{card.bio}</p> : null}

          {card.links.length > 0 ? (
            <ul className="c3-directorio__enlaces">
              {card.links.map((entry) => {
                if (isCardAction(entry)) {
                  const fallbackHref = entry.action === "save-contact"
                    ? `/api/directorio/${encodeURIComponent(card.slug)}/contact.vcf`
                    : `#dejar-un-mensaje`;
                  return (
                    <li key={entry.id} data-card-action={entry.action}>
                      {actionContents[entry.action] ?? (
                        <a
                          className={
                            entry.action === "save-contact"
                              ? "c3-directorio__enlace c3-directorio__enlace--primario"
                              : "c3-directorio__enlace"
                          }
                          href={fallbackHref}
                        >
                          <DirectoryIcon name={entry.action} />
                          <span>{entry.action === "save-contact" ? "Guardar contacto" : "Dejar un mensaje"}</span>
                        </a>
                      )}
                    </li>
                  );
                }
                const external = entry.url.startsWith("https://");
                return (
                  <li key={entry.id}>
                    <a
                      className="c3-directorio__enlace"
                      href={entry.url}
                      target={external ? "_blank" : undefined}
                      rel={external ? "noopener noreferrer" : undefined}
                    >
                      <DirectoryIcon name={entry.type} />
                      <span>{entry.label}</span>
                      {external ? <DirectoryIcon name="external" /> : null}
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </article>
      {secondaryActions ? <div className="c3-directorio__acciones-secundarias">{secondaryActions}</div> : null}

      <footer className="c3-directorio__pie">
        <span className="c3-brand-mark">
          <img src={logoSrc} alt="C3" className="c3-directorio__logo-pie" />
        </span>
        <p className="c3-directorio__pie-texto">{footer.text}</p>
        {footer.imageUrl ? (
          // Imagen decorativa: el texto del pie ya dice lo que hace falta.
          <img className="c3-directorio__pie-imagen" src={footer.imageUrl} alt="" loading="lazy" />
        ) : null}
        <a className="c3-directorio__pie-enlace" href={footer.ctaUrl} target="_blank" rel="noopener noreferrer">
          <span>{footer.ctaLabel}</span>
          <DirectoryIcon name="external" />
        </a>
      </footer>
    </>
  );
}
