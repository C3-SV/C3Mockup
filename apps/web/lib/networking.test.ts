import { describe, expect, it } from "vitest";
import { FakeFirestore } from "../../admin/tests/helpers/fake-firestore";
import {
  submitNetworkingMessage,
  validateNetworkingMessage,
  type NetworkingDocument,
  type NetworkingDocumentReference,
  type NetworkingSnapshot,
  type NetworkingStore,
  type NetworkingTransaction,
} from "./networking";

class MemoryStore implements NetworkingStore {
  private readonly docs = new Map<string, NetworkingDocument>();
  private transactionTail: Promise<void> = Promise.resolve();
  private nextId = 0;
  collection(path: string) {
    const ref = (id = `auto-${++this.nextId}`): NetworkingDocumentReference & { id: string } => ({
      id,
      get: async () => this.snapshot(path, id),
      path: `${path}/${id}`,
    });
    return Object.assign(ref(), {
      doc: (id?: string) => ref(id),
      where: () => this.collection(path),
      orderBy: () => this.collection(path),
      limit: () => this.collection(path),
      startAfter: () => this.collection(path),
      get: async () => ({ empty: true, docs: [] }),
    });
  }
  async runTransaction<T>(fn: (tx: NetworkingTransaction) => Promise<T>): Promise<T> {
    const previous = this.transactionTail;
    let release = () => {};
    this.transactionTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    const pending = new Map<string, NetworkingDocument | null>();
    const snapshot = (ref: NetworkingDocumentReference) => this.snapshot((ref as { path: string }).path.split("/").slice(0, -1).join("/"), ref.id);
    const tx: NetworkingTransaction = {
      get: async (ref) => snapshot(ref),
      set: (ref, data) => pending.set((ref as { path: string }).path, structuredClone(data)),
      update: (ref, data) => pending.set((ref as { path: string }).path, { ...this.docs.get((ref as { path: string }).path), ...data }),
      delete: (ref) => pending.set((ref as { path: string }).path, null),
    };
    try {
      const result = await fn(tx);
      for (const [path, data] of pending) {
        if (data === null) this.docs.delete(path);
        else this.docs.set(path, data);
      }
      return result;
    } finally {
      release();
    }
  }
  put(path: string, id: string, data: NetworkingDocument) { this.docs.set(`${path}/${id}`, structuredClone(data)); }
  private snapshot(path: string, id: string): NetworkingSnapshot {
    const data = this.docs.get(`${path}/${id}`);
    return { id, exists: data !== undefined, data: () => data ? structuredClone(data) : undefined };
  }
  list(path: string) { return [...this.docs.entries()].filter(([key]) => key.startsWith(`${path}/`)).map(([, value]) => value); }
}

function readyStore() {
  const db = new MemoryStore();
  db.put("memberCards", "ana-c3", {
    memberId: "member-1", published: true, displayName: "Ana", links: [{ id: "message", kind: "action", action: "leave-message", visible: true }],
  });
  db.put("members", "member-1", {
    userId: "ana@example.com", membershipStatus: "active", networking: { messagesEnabled: true, emailNotificationsEnabled: true },
  });
  db.put("users", "ana@example.com", {
    email: "ana@example.com", memberId: "member-1", role: "member", status: "active",
  });
  return db;
}

const input = {
  slug: "ana-c3", contactInformation: "ana.test@example.net", message: "Hola, conectemos", consent: true as const,
  idempotencyDigest: "idempotency-digest", sourceDigest: "source-digest", now: new Date("2026-12-07T12:00:00Z"), notificationsConfigured: true,
};

describe("networking message validation and persistence", () => {
  it("requires consent and bounds visitor content", () => {
    expect(validateNetworkingMessage({ contactInformation: "x", message: "y", consent: false }).ok).toBe(false);
    expect(validateNetworkingMessage({ contactInformation: "x".repeat(301), message: "y", consent: true }).ok).toBe(false);
  });

  it("persists only against an active published destination and private preferences", async () => {
    const db = readyStore();
    const result = await submitNetworkingMessage(db, input);
    expect(result.kind).toBe("stored");
    expect(db.list("networkingMessages")).toHaveLength(1);
    expect(db.list("networkingMessages")[0]).toMatchObject({
      recipientMemberId: "member-1", contactInformation: "ana.test@example.net", consentVersion: "2026-12-07-v1", notificationStatus: "pending",
    });
    expect(JSON.stringify(db.list("networkingMessages"))).not.toContain("ana@example.com");
  });

  it("deduplicates retries and enforces origin limits", async () => {
    const db = readyStore();
    const first = await submitNetworkingMessage(db, input);
    expect(await submitNetworkingMessage(db, input)).toMatchObject({ kind: "duplicate" });
    expect(db.list("networkingMessages")).toHaveLength(1);
    for (let n = 1; n < 4; n += 1) {
      await submitNetworkingMessage(db, { ...input, idempotencyDigest: `id-${n}` });
    }
    expect(await submitNetworkingMessage(db, { ...input, idempotencyDigest: "fourth" })).toEqual({ kind: "limited" });
    expect(first.kind).toBe("stored");
  });

  it("rejects inactive members and cards without the visible message action", async () => {
    const db = readyStore();
    db.put("members", "member-1", { userId: "ana@example.com", membershipStatus: "inactive", networking: { messagesEnabled: true } });
    await expect(submitNetworkingMessage(db, input)).rejects.toMatchObject({ status: 404 });
  });

  it("enforces the origin budget under concurrent submissions", async () => {
    const db = new FakeFirestore();
    db.put("memberCards", "ana-c3", { memberId: "member-1", published: true, displayName: "Ana", links: [{ id: "message", kind: "action", action: "leave-message", visible: true }] });
    db.put("members", "member-1", { userId: "ana@example.com", membershipStatus: "active", networking: { messagesEnabled: true, emailNotificationsEnabled: false } });
    db.put("users", "ana@example.com", { email: "ana@example.com", memberId: "member-1", role: "member", status: "active" });
    const results = await Promise.all(Array.from({ length: 6 }, (_, index) => submitNetworkingMessage(db as unknown as NetworkingStore, {
      ...input, idempotencyDigest: `parallel-${index}`, notificationsConfigured: false,
    })));
    expect(results.filter((result) => result.kind === "stored")).toHaveLength(3);
    expect(results.filter((result) => result.kind === "limited")).toHaveLength(3);
    expect(db.ids("networkingMessages")).toHaveLength(3);
    expect(db.aborts).toBeGreaterThan(0);
  });
});
