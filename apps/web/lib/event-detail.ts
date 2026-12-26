// Solo servidor: la protección viene de "@/lib/events" (import "server-only"), de donde sale el acceso a Firestore.
import { cache } from "react";
import type { DocumentSnapshot } from "firebase-admin/firestore";
import { isValidEventPageSlug, type EventItem } from "@c3/config";
import { getAdminFirestore } from "@/lib/events";
import { parseEventDocument } from "@/lib/events-parse";

const EVENTS_COLLECTION = "events";
const SLUG_RESERVATIONS_COLLECTION = "eventPageSlugs";
const RESERVATION_BATCH_SIZE = 500;

/**
 * Id del evento al que pertenece el slug según su reserva, o null si no hay reserva activa (inexistente, retirada
 * o con datos inválidos). La reserva es lo que hace pública una ficha (spec §4).
 */
function activeReservationEventId(reservation: DocumentSnapshot): string | null {
  if (!reservation.exists) {
    return null;
  }
  const reserved = reservation.data();
  if (
    typeof reserved !== "object" ||
    reserved === null ||
    typeof reserved.eventId !== "string" ||
    !reserved.eventId ||
    reserved.retired !== false
  ) {
    return null;
  }
  return reserved.eventId;
}

/**
 * Evento con ficha publicada para /eventos/{slug}, o null (→ 404) si no existe una reserva activa, el documento,
 * la ficha publicada o un evento base válido.
 *
 * Resuelve por reserva (eventPageSlugs/{slug}) y documento real (events/{eventId}); proyecta con la misma función
 * pública que el catálogo, así que borradores y derechos de la galería nunca salen de aquí. No usa defaultEvents
 * y no captura errores de Firestore: un fallo de infraestructura debe llegar al límite de error del servidor,
 * no disfrazarse de 404 ni de otro evento. La memoria publicada no se vuelve a validar contra el reloj (R13).
 */
async function readPublicEventBySlug(slug: string): Promise<EventItem | null> {
  if (!isValidEventPageSlug(slug)) {
    return null;
  }

  const db = getAdminFirestore();

  const reservation = await db.collection(SLUG_RESERVATIONS_COLLECTION).doc(slug).get();
  const eventId = activeReservationEventId(reservation);
  if (!eventId) {
    return null;
  }

  const snapshot = await db.collection(EVENTS_COLLECTION).doc(eventId).get();
  if (!snapshot.exists) {
    return null;
  }
  const data = snapshot.data();
  if (typeof data !== "object" || data === null) {
    return null;
  }

  const event = parseEventDocument(snapshot.id, data as Record<string, unknown>);
  // La ficha del documento debe ser la que reservó este slug.
  if (!event?.page || event.page.slug !== slug) {
    return null;
  }

  return event;
}

/** La página y generateMetadata piden lo mismo en una petición: se lee una vez. */
export const getPublicEventBySlug = cache(readPublicEventBySlug);

/**
 * Todos los eventos con ficha publicada, para el sitemap. Misma regla que el detalle: documento real de
 * Firestore, proyección pública (sin borradores) y reserva activa a nombre de ese documento. Una ficha publicada
 * sin reserva (huérfana), con reserva retirada o de otro evento no se lista. Sin respaldo a defaultEvents y sin
 * capturar errores: quien llama decide qué hacer si Firestore falla.
 */
export async function getPublishedEventPages(): Promise<EventItem[]> {
  const db = getAdminFirestore();
  const snapshot = await db.collection(EVENTS_COLLECTION).get();

  const candidates = snapshot.docs.flatMap((doc) => {
    const event = parseEventDocument(doc.id, doc.data() as Record<string, unknown>);
    const slug = event?.page?.slug;
    return event && slug && isValidEventPageSlug(slug) ? [{ docId: doc.id, event, slug }] : [];
  });
  if (candidates.length === 0) return [];

  const collection = db.collection(SLUG_RESERVATIONS_COLLECTION);
  const slugs = [...new Set(candidates.map(({ slug }) => slug))];
  const activeReservations = new Map<string, string | null>();
  // Agrupa las lecturas por solicitud sin depender del orden de respuesta de Firestore.
  for (let i = 0; i < slugs.length; i += RESERVATION_BATCH_SIZE) {
    const refs = slugs.slice(i, i + RESERVATION_BATCH_SIZE).map((slug) => collection.doc(slug));
    for (const reservation of await db.getAll(...refs)) {
      activeReservations.set(reservation.id, activeReservationEventId(reservation));
    }
  }

  return candidates.filter(({ slug, docId }) => activeReservations.get(slug) === docId).map(({ event }) => event);
}
