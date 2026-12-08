import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { applyGateError } from "../lib/init-admins";
import { loadLocalEnv, readCredentials } from "./_env";

const BATCH_SIZE = 450;
const EXPIRING_COLLECTIONS = ["networkingMessages", "networkingIdempotency", "networkingRateLimits"];

function parseArgs(args: string[]) {
  const valueFlags = ["--project", "--member"];
  const unknown = args.filter((arg, index) =>
    !["--execute", "--confirm-production"].includes(arg) &&
    !(valueFlags.includes(arg) && typeof args[index + 1] === "string") &&
    !(index > 0 && valueFlags.includes(args[index - 1])),
  );
  if (unknown.length) throw new Error(`Argumento desconocido: ${unknown[0]}`);
  const memberIndex = args.indexOf("--member");
  const memberId = memberIndex === -1 ? undefined : args[memberIndex + 1];
  if (memberId && !/^[A-Za-z0-9_-]{1,40}$/.test(memberId)) throw new Error("--member debe ser el ID válido de un miembro.");
  return { execute: args.includes("--execute"), confirmProduction: args.includes("--confirm-production"), project: args[args.indexOf("--project") + 1], memberId };
}

async function main() {
  loadLocalEnv();
  const args = parseArgs(process.argv.slice(2));
  const credentials = readCredentials();
  if (args.execute) {
    const gateError = applyGateError({ projectId: credentials.projectId, requestedProject: args.project, confirmProduction: args.confirmProduction });
    if (gateError) throw new Error(gateError);
  }
  if (!getApps().length) initializeApp({ credential: cert(credentials), projectId: credentials.projectId });
  const db = getFirestore();
  const now = new Date();
  let total = 0;
  const collections = args.memberId ? ["networkingMessages"] : EXPIRING_COLLECTIONS;
  for (const collection of collections) {
    let cursor: import("firebase-admin/firestore").QueryDocumentSnapshot | undefined;
    let collectionCount = 0;
    while (true) {
      let query = args.memberId
        ? db.collection(collection).where("recipientMemberId", "==", args.memberId).orderBy("createdAt", "asc").limit(BATCH_SIZE)
        : db.collection(collection).where("expiresAt", "<=", now).orderBy("expiresAt", "asc").limit(BATCH_SIZE);
      if (cursor) query = query.startAfter(cursor);
      const page = await query.get();
      if (page.empty) break;
      collectionCount += page.size;
      total += page.size;
      if (args.execute) {
        const batch = db.batch();
        page.docs.forEach((document) => batch.delete(document.ref));
        await batch.commit();
      }
      cursor = page.docs.at(-1);
      if (page.size < BATCH_SIZE) break;
    }
    console.log(`${collection}: ${collectionCount} ${args.memberId ? "mensajes del miembro" : "documentos vencidos"} ${args.execute ? "eliminados" : "detectados"}.`);
  }
  console.log(`Proyecto ${credentials.projectId}: ${total} documentos ${args.execute ? "eliminados" : "detectados"}.`);
  if (!args.execute) console.log(`Ensayo: no se escribió nada. Para eliminar, usa --execute --project <id>${args.memberId ? " (y conserva --member <id>)" : ""} después de revisar el proyecto.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
