import {
  CONNECTION_CONSENT_VERSION,
  MAX_CONNECTION_CONTACT,
  MAX_CONNECTION_MESSAGE,
  NETWORKING_LIMITS,
  isCardAction,
  isValidSlug,
} from "@c3/config";
import { createHmac } from "node:crypto";

/** HMAC para valores de origen e idempotencia; el dato original nunca se escribe en Firestore. */
export function digestNetworkingValue(secret: string, value: string): string {
  return createHmac("sha256", secret).update(value).digest("hex");
}

export type NetworkingMessageInput = {
  contactInformation: string;
  message: string;
  consent: true;
};

export type NetworkingMessageStatus = "pending" | "accepted" | "failed" | "skipped";

export type NetworkingDocument = Record<string, unknown>;
export type NetworkingSnapshot = { id: string; exists: boolean; data(): NetworkingDocument | undefined };
export type NetworkingDocumentReference = { id: string; path: string; get(): Promise<NetworkingSnapshot> };
export type NetworkingQuerySnapshot = { empty: boolean; docs: NetworkingSnapshot[] };
export type NetworkingQuery = NetworkingDocumentReference & {
  where(field: string, op: "==", value: unknown): NetworkingQuery;
  orderBy(field: string, direction: "asc" | "desc"): NetworkingQuery;
  limit(count: number): NetworkingQuery;
  startAfter(snapshot: NetworkingSnapshot): NetworkingQuery;
  get(): Promise<NetworkingQuerySnapshot>;
};
export type NetworkingTransaction = {
  get(ref: NetworkingDocumentReference): Promise<NetworkingSnapshot>;
  set(ref: NetworkingDocumentReference, data: NetworkingDocument): unknown;
  update(ref: NetworkingDocumentReference, data: NetworkingDocument): unknown;
  delete(ref: NetworkingDocumentReference): unknown;
};
export type NetworkingStore = {
  collection(path: string): NetworkingQuery & { doc(id?: string): NetworkingDocumentReference };
  runTransaction<T>(fn: (tx: NetworkingTransaction) => Promise<T>): Promise<T>;
};

export class NetworkingError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "NetworkingError";
  }
}

export function validateNetworkingMessage(input: unknown):
  | { ok: true; data: NetworkingMessageInput }
  | { ok: false; message: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, message: "Datos no válidos." };
  const data = input as Record<string, unknown>;
  if (Object.keys(data).some((key) => !["contactInformation", "message", "consent", "honeypot"].includes(key))) {
    return { ok: false, message: "Datos no válidos." };
  }
  if (typeof data.contactInformation !== "string" || typeof data.message !== "string") {
    return { ok: false, message: "Completa ambos campos." };
  }
  const contactInformation = data.contactInformation.trim();
  const message = data.message.trim();
  if (!contactInformation || contactInformation.length > MAX_CONNECTION_CONTACT) {
    return { ok: false, message: `La información de contacto es obligatoria y admite hasta ${MAX_CONNECTION_CONTACT} caracteres.` };
  }
  if (!message || message.length > MAX_CONNECTION_MESSAGE) {
    return { ok: false, message: `El mensaje es obligatorio y admite hasta ${MAX_CONNECTION_MESSAGE} caracteres.` };
  }
  if (data.consent !== true) return { ok: false, message: "Acepta el consentimiento para compartir la información." };
  if (data.honeypot !== undefined && typeof data.honeypot !== "string") return { ok: false, message: "Datos no válidos." };
  return { ok: true, data: { contactInformation, message, consent: true } };
}

function count(snapshot: NetworkingSnapshot): number {
  const value = snapshot.data()?.count;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function isUsableMemberId(value: unknown): value is string {
  return typeof value === "string" && /^(?!__.*__$)[A-Za-z0-9_-]{1,40}$/.test(value);
}

type ResolvedTarget = {
  memberId: string;
  email: string;
  name: string;
  emailNotificationsEnabled: boolean;
};

async function readTarget(tx: NetworkingTransaction, db: NetworkingStore, slug: string): Promise<ResolvedTarget | null> {
  const cardSnapshot = await tx.get(db.collection("memberCards").doc(slug));
  const card = cardSnapshot.data();
  if (!cardSnapshot.exists || card?.published !== true || !isUsableMemberId(card.memberId)) return null;
  const entries = Array.isArray(card.links) ? card.links : [];
  const enabled = entries.some(
    (entry) => entry && typeof entry === "object" && isCardAction(entry as never) &&
      (entry as { action?: unknown }).action === "leave-message" && (entry as { visible?: unknown }).visible === true,
  );
  if (!enabled) return null;

  const memberSnapshot = await tx.get(db.collection("members").doc(card.memberId));
  const member = memberSnapshot.data();
  const networking = member?.networking as Partial<import("@c3/config").NetworkingPreferences> | undefined;
  if (!memberSnapshot.exists || member?.membershipStatus !== "active" || typeof member.userId !== "string") return null;

  const userSnapshot = await tx.get(db.collection("users").doc(member.userId));
  const user = userSnapshot.data();
  if (
    !userSnapshot.exists || typeof user?.email !== "string" || user.memberId !== card.memberId ||
    user.status !== "active" || (user.role !== "member" && user.role !== "admin") ||
    networking?.messagesEnabled !== true
  ) return null;

  return {
    memberId: card.memberId,
    email: user.email,
    name: typeof card.displayName === "string" ? card.displayName.replace(/\s+/g, " ").trim().slice(0, 80) || "Integrante de C3" : "Integrante de C3",
    emailNotificationsEnabled: networking?.emailNotificationsEnabled === true,
  };
}

function expiresAt(now: Date, hours: number): Date {
  return new Date(now.getTime() + hours * 60 * 60 * 1000);
}

export type SubmitNetworkingInput = NetworkingMessageInput & {
  slug: string;
  idempotencyDigest: string;
  sourceDigest: string;
  now?: Date;
  notificationsConfigured: boolean;
};

export type SubmitNetworkingResult =
  | { kind: "limited" }
  | { kind: "duplicate"; notificationStatus: NetworkingMessageStatus }
  | {
      kind: "stored";
      messageId: string;
      recipientMemberId: string;
      recipientName: string;
      recipientEmail: string;
      notificationStatus: NetworkingMessageStatus;
    };

/** Persiste mensaje, deduplicación y presupuestos en una transacción antes de intentar notificar. */
export async function submitNetworkingMessage(
  db: NetworkingStore,
  input: SubmitNetworkingInput,
): Promise<SubmitNetworkingResult> {
  if (!isValidSlug(input.slug)) throw new NetworkingError(404, "Tarjeta no disponible.");
  const now = input.now ?? new Date();
  const day = now.toISOString().slice(0, 10);
  const originWindow = Math.floor(now.getTime() / NETWORKING_LIMITS.originWindowMs);
  const key = `${input.slug}-${input.idempotencyDigest}`;
  const dedupeRef = db.collection("networkingIdempotency").doc(key);
  const sourceCardWindow = `${input.slug}-${input.sourceDigest}-${originWindow}`;
  const messageCardRef = db.collection("networkingRateLimits").doc(`messages-card-${input.slug}-${day}`);
  const messageGlobalRef = db.collection("networkingRateLimits").doc(`messages-global-${day}`);
  const messageOriginRef = db.collection("networkingRateLimits").doc(`messages-origin-${sourceCardWindow}`);

  return db.runTransaction(async (tx) => {
    const duplicate = await tx.get(dedupeRef);
    const previous = duplicate.data();
    if (duplicate.exists && typeof previous?.messageId === "string") {
      const previousStatus = previous?.notificationStatus;
      const notificationStatus: NetworkingMessageStatus =
        previousStatus === "accepted" || previousStatus === "failed" || previousStatus === "skipped" || previousStatus === "pending"
          ? previousStatus
          : "skipped";
      return { kind: "duplicate", notificationStatus };
    }

    const target = await readTarget(tx, db, input.slug);
    if (!target) throw new NetworkingError(404, "Esta tarjeta no puede recibir mensajes.");

    const [cardCount, globalCount, originCount] = await Promise.all([
      tx.get(messageCardRef), tx.get(messageGlobalRef), tx.get(messageOriginRef),
    ]);
    if (
      count(cardCount) >= NETWORKING_LIMITS.messagesPerCardPerDay ||
      count(globalCount) >= NETWORKING_LIMITS.messagesPerDirectoryPerDay ||
      count(originCount) >= NETWORKING_LIMITS.messagesPerOriginAndCard
    ) return { kind: "limited" };

    let notificationStatus: NetworkingMessageStatus = "skipped";
    if (target.emailNotificationsEnabled && input.notificationsConfigured) {
      const recipientRef = db.collection("networkingRateLimits").doc(`notifications-recipient-${target.memberId}-${day}`);
      const globalNotificationRef = db.collection("networkingRateLimits").doc(`notifications-global-${day}`);
      const [recipientCount, globalNotificationCount] = await Promise.all([tx.get(recipientRef), tx.get(globalNotificationRef)]);
      if (
        count(recipientCount) < NETWORKING_LIMITS.notificationsPerRecipientPerDay &&
        count(globalNotificationCount) < NETWORKING_LIMITS.notificationsPerDirectoryPerDay
      ) {
        notificationStatus = "pending";
        tx.set(recipientRef, { count: count(recipientCount) + 1, expiresAt: expiresAt(now, 48) });
        tx.set(globalNotificationRef, { count: count(globalNotificationCount) + 1, expiresAt: expiresAt(now, 48) });
      }
    }

    const messageRef = db.collection("networkingMessages").doc();
    const messageExpiresAt = new Date(now.getTime() + NETWORKING_LIMITS.retentionDays * 24 * 60 * 60 * 1000);
    tx.set(messageRef, {
      recipientMemberId: target.memberId,
      contactInformation: input.contactInformation,
      message: input.message,
      createdAt: now,
      readAt: null,
      expiresAt: messageExpiresAt,
      consentAt: now,
      consentVersion: CONNECTION_CONSENT_VERSION,
      notificationStatus,
    });
    tx.set(dedupeRef, { messageId: messageRef.id, notificationStatus, expiresAt: expiresAt(now, 48) });
    tx.set(messageCardRef, { count: count(cardCount) + 1, expiresAt: expiresAt(now, 48) });
    tx.set(messageGlobalRef, { count: count(globalCount) + 1, expiresAt: expiresAt(now, 48) });
    tx.set(messageOriginRef, { count: count(originCount) + 1, expiresAt: expiresAt(now, 48) });
    return {
      kind: "stored",
      messageId: messageRef.id,
      recipientMemberId: target.memberId,
      recipientName: target.name,
      recipientEmail: target.email,
      notificationStatus,
    };
  });
}

export async function setNetworkingNotificationStatus(
  db: NetworkingStore,
  messageId: string,
  status: Exclude<NetworkingMessageStatus, "pending">,
): Promise<void> {
  const ref = db.collection("networkingMessages").doc(messageId);
  await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists || snapshot.data()?.notificationStatus !== "pending") return;
    tx.update(ref, { notificationStatus: status, notificationUpdatedAt: new Date() });
  });
}
