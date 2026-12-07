import type { PublicMemberCard } from "@c3/config";
import { BrandMark } from "@/components/brand/BrandMark";
import { directoryFooter } from "@/lib/directory-footer";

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
 * Presentación única de la tarjeta pública: columna compacta, móvil primero, con su pie institucional. Es un
 * componente de servidor sin estado: los enlaces conservan el orden del arreglo y los opcionales vacíos no dejan
 * ningún nodo.
 */
export function MemberCard({ card }: { card: PublicMemberCard }) {
  const cargo = [card.position, card.department].filter(Boolean).join(" · ");

  return (
    <>
      <article className="c3-directorio__tarjeta" data-accent={card.appearance.accent}>
        <header className="c3-directorio__banda">
          <BrandMark variant="header" alt="C3" imageClassName="c3-directorio__logo" />
        </header>

        <div className="c3-directorio__cuerpo">
          {card.avatarUrl ? (
            // Foto con medidas fijas y <img> simple, como pide la tarjeta (sin optimización de Next).
            // eslint-disable-next-line @next/next/no-img-element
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
              {card.links.map((link) => {
                const external = link.url.startsWith("https://");
                return (
                  <li key={link.id}>
                    <a
                      className="c3-directorio__enlace"
                      href={link.url}
                      target={external ? "_blank" : undefined}
                      rel={external ? "noopener noreferrer" : undefined}
                    >
                      <span>{link.label}</span>
                      {external ? (
                        <span className="c3-directorio__flecha" aria-hidden="true">
                          ↗
                        </span>
                      ) : null}
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </article>

      <footer className="c3-directorio__pie">
        <BrandMark variant="footer" alt="C3" imageClassName="c3-directorio__logo-pie" />
        <p className="c3-directorio__pie-texto">{directoryFooter.institution}</p>
        <p className="c3-directorio__pie-texto">{directoryFooter.lines}</p>
        <a
          className="c3-directorio__pie-enlace"
          href={directoryFooter.linkHref}
          target="_blank"
          rel="noopener noreferrer"
        >
          {directoryFooter.linkLabel} <span aria-hidden="true">↗</span>
        </a>
      </footer>
    </>
  );
}
