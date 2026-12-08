import { NETWORKING_LIMITS } from "@c3/config";
import { ApiError } from "./event-page-repository";

type Data = Record<string, unknown>;
type Snapshot = { id: string; exists: boolean; data(): Data | undefined };
type DocRef = { id: string; get(): Promise<Snapshot> };
type QuerySnapshot = { docs: Snapshot[] };
type Query = {
  where(field: string, op: "==", value: unknown): Query;
  orderBy(field: string, direction: "asc" | "desc"): Query;
  limit(count: number): Query;
  startAfter(snapshot: Snapshot): Query;
  get(): Promise<QuerySnapshot>;
};
export type ConnectionTransaction = {
  get(ref: DocRef): Promise<Snapshot>;
  update(ref: DocRef, data: Data): unknown;
  delete(ref: DocRef): unknown;
};
export type ConnectionStore = {
  collection(path: string): Query & { doc(id?: string): DocRef };
  runTransaction<T>(fn: (tx: ConnectionTransaction) => Promise<T>): Promise<T>;
};

export type OwnConnection = {
  id: string;
  contactInformation: string;
  message: string;
  createdAt: string;
  readAt: string | null;
};

function asDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
    const date = value.toDate();
    return date instanceof Date && Number.isFinite(date.getTime()) ? date : null;
  }
  if (typeof value === "string") {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date : null;
  }
  return null;
}

function requireOwned(snapshot: Snapshot, memberId: string, now: Date) {
  const data = snapshot.data();
  const expiresAt = asDate(data?.expiresAt);
  if (!snapshot.exists || data?.recipientMemberId !== memberId || !expiresAt || expiresAt <= now) {
    throw new ApiError(404, "Conexión no encontrada.");
  }
  return data;
}

/** Devuelve únicamente la información propia y vigente. El cursor es el id del último documento leído. */
export async function listOwnConnections(
  db: ConnectionStore,
  memberId: string,
  cursor: string | undefined,
  now = new Date(),
): Promise<{ messages: OwnConnection[]; nextCursor: string | null }> {
  const collection = db.collection("networkingMessages");
  let query = collection.where("recipientMemberId", "==", memberId).orderBy("createdAt", "desc");
  if (cursor) {
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(cursor)) throw new ApiError(400, "Cursor no válido.");
    const cursorSnapshot = await collection.doc(cursor).get();
    if (!cursorSnapshot.exists || cursorSnapshot.data()?.recipientMemberId !== memberId) throw new ApiError(400, "Cursor no válido.");
    query = query.startAfter(cursorSnapshot);
  }
  const page = await query.limit(NETWORKING_LIMITS.pageSize + 1).get();
  const more = page.docs.length > NETWORKING_LIMITS.pageSize;
  const selected = page.docs.slice(0, NETWORKING_LIMITS.pageSize);
  const messages = selected.flatMap((snapshot) => {
    const data = snapshot.data();
    const expiresAt = asDate(data?.expiresAt);
    const createdAt = asDate(data?.createdAt);
    const readAt = data?.readAt === null ? null : asDate(data?.readAt);
    if (
      !snapshot.exists || data?.recipientMemberId !== memberId || !expiresAt || expiresAt <= now || !createdAt ||
      typeof data.contactInformation !== "string" || typeof data.message !== "string"
    ) return [];
    return [{ id: snapshot.id, contactInformation: data.contactInformation, message: data.message, createdAt: createdAt.toISOString(), readAt: readAt?.toISOString() ?? null }];
  });
  return { messages, nextCursor: more ? selected.at(-1)?.id ?? null : null };
}

export async function markOwnConnectionRead(db: ConnectionStore, memberId: string, messageId: string, now = new Date()) {
  const ref = db.collection("networkingMessages").doc(messageId);
  await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    const data = requireOwned(snapshot, memberId, now);
    if (data.readAt === null) tx.update(ref, { readAt: now });
  });
}

export async function deleteOwnConnection(db: ConnectionStore, memberId: string, messageId: string, now = new Date()) {
  const ref = db.collection("networkingMessages").doc(messageId);
  await db.runTransaction(async (tx) => {
    requireOwned(await tx.get(ref), memberId, now);
    tx.delete(ref);
  });
}
