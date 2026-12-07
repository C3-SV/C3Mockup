import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { defaultEvents, toFirestoreEventDocument, type AdminEventRecord } from "@c3/config";
import { EVENTS_COLLECTION, upsertEventsWithPages } from "../lib/event-page-repository";
import { triggerSiteRevalidation } from "../lib/revalidate-site";
import { loadLocalEnv, readCredentials } from "./_env";

async function main() {
  loadLocalEnv();

  const serviceAccount = readCredentials();

  if (!getApps().length) {
    initializeApp({
      credential: cert(serviceAccount),
      projectId: serviceAccount.projectId,
    });
  }

  const db = getFirestore();
  const now = new Date().toISOString();

  // Mismas invariantes que el admin (una sola transacción): los eventos incluidos no traen ficha, así que se
  // conservan la ficha, su reserva de slug y createdAt de los registros que ya existen.
  const records: AdminEventRecord[] = defaultEvents.map((event) => ({
    ...toFirestoreEventDocument(event),
    page: undefined,
    createdAt: now,
    updatedAt: now,
  }));
  await upsertEventsWithPages(db, records, { now });

  const revalidation = await triggerSiteRevalidation({
    reason: "Seeded default events into Firestore",
    source: "admin/scripts/seed-events",
  });

  if (!revalidation.ok) {
    console.warn("Site revalidation failed after seeding events:", revalidation.message);
  }
  console.log(`Seeded ${defaultEvents.length} events into Firestore collection "${EVENTS_COLLECTION}".`);
}

main().catch((error) => {
  console.error("Seed failed:", error);
  process.exitCode = 1;
});
