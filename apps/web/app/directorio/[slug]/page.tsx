import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MemberCard } from "@/components/directory/MemberCard";
import { getPublishedCard } from "@/lib/directory";
import { absoluteUrl } from "@/lib/metadata";

/**
 * Tarjeta pública de un miembro (spec 2026-12-07 §5). Dinámica: despublicar surte efecto de inmediato. Nunca
 * indexable, tampoco su 404: robots en la metadata y X-Robots-Tag en next.config.ts.
 */
export const dynamic = "force-dynamic";

type DirectoryPageProps = { params: Promise<{ slug: string }> };

const NOINDEX: Metadata["robots"] = { index: false, follow: false, noarchive: true };
const GENERIC_DESCRIPTION = "Tarjeta de miembro de C3, Competitive Coding Club en El Salvador.";
const MAX_BIO_DESCRIPTION = 160;

/** Descripción: el titular; sin titular, la biografía recortada; sin ninguno, una genérica. */
function describeCard(headline: string, bio: string): string {
  if (headline) return headline;
  if (!bio) return GENERIC_DESCRIPTION;
  return bio.length > MAX_BIO_DESCRIPTION ? `${bio.slice(0, MAX_BIO_DESCRIPTION - 1).trimEnd()}…` : bio;
}

export async function generateMetadata({ params }: DirectoryPageProps): Promise<Metadata> {
  const { slug } = await params;
  const card = await getPublishedCard(slug);

  // Sin tarjeta también es noindex: la respuesta 404 no debe quedar indexada.
  if (!card) {
    return { title: "Tarjeta no disponible · C3", robots: NOINDEX };
  }

  const path = `/directorio/${slug}`;
  const title = `${card.displayName} · C3`;
  const description = describeCard(card.headline, card.bio);
  // La foto solo es imagen social si es https; si no, la tarjeta no declara imagen propia.
  const photo = card.avatarUrl?.startsWith("https://") ? card.avatarUrl : null;

  return {
    title,
    description,
    robots: NOINDEX,
    alternates: { canonical: absoluteUrl(path) },
    openGraph: {
      type: "profile",
      title,
      description,
      url: absoluteUrl(path),
      images: photo ? [{ url: photo, alt: card.displayName }] : undefined,
    },
    // Sin esto, Twitter heredaría la imagen institucional del layout.
    twitter: {
      card: "summary",
      title,
      description,
      images: photo ? [photo] : undefined,
    },
  };
}

export default async function DirectoryPage({ params }: DirectoryPageProps) {
  const { slug } = await params;
  const card = await getPublishedCard(slug);
  if (!card) {
    notFound();
  }

  // Sin PageShell: la tarjeta es una vista propia, con su main para que el enlace de salto del layout funcione.
  return (
    <main id="contenido" className="c3-directorio">
      <MemberCard card={card} />
    </main>
  );
}
