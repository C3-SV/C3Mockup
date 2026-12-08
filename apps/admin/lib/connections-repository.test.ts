import { describe, expect, it } from "vitest";
import { FakeFirestore } from "../tests/helpers/fake-firestore";
import { deleteOwnConnection, listOwnConnections, markOwnConnectionRead, type ConnectionStore } from "./connections-repository";

const now = new Date("2026-12-07T12:00:00.000Z");
function store() {
  const db = new FakeFirestore();
  db.put("networkingMessages", "own-new", { recipientMemberId: "member-1", contactInformation: "contact", message: "hola", createdAt: new Date(now.getTime() - 1_000), expiresAt: new Date(now.getTime() + 100_000), readAt: null });
  db.put("networkingMessages", "own-old", { recipientMemberId: "member-1", contactInformation: "old", message: "anterior", createdAt: new Date(now.getTime() - 2_000), expiresAt: new Date(now.getTime() - 1), readAt: null });
  db.put("networkingMessages", "other", { recipientMemberId: "member-2", contactInformation: "private", message: "secreto", createdAt: now, expiresAt: new Date(now.getTime() + 100_000), readAt: null });
  return db;
}

describe("own networking inbox", () => {
  it("lists only the authenticated member's unexpired messages with a stable cursor", async () => {
    const db = store();
    const result = await listOwnConnections(db as unknown as ConnectionStore, "member-1", undefined, now);
    expect(result.messages).toEqual([{ id: "own-new", contactInformation: "contact", message: "hola", createdAt: new Date(now.getTime() - 1_000).toISOString(), readAt: null }]);
    expect(result.messages.some((message) => JSON.stringify(message).includes("private"))).toBe(false);
  });

  it("marks read and deletes only a message owned by the member", async () => {
    const db = store();
    await markOwnConnectionRead(db as unknown as ConnectionStore, "member-1", "own-new", now);
    expect(db.read("networkingMessages", "own-new")?.readAt).toEqual(now);
    await expect(markOwnConnectionRead(db as unknown as ConnectionStore, "member-1", "other", now)).rejects.toMatchObject({ status: 404 });
    await deleteOwnConnection(db as unknown as ConnectionStore, "member-1", "own-new", now);
    expect(db.read("networkingMessages", "own-new")).toBeUndefined();
    await expect(deleteOwnConnection(db as unknown as ConnectionStore, "member-1", "own-old", now)).rejects.toMatchObject({ status: 404 });
  });

  it("paginates without returning another member's messages", async () => {
    const db = new FakeFirestore();
    for (let index = 0; index < 22; index += 1) {
      db.put("networkingMessages", `m-${index}`, { recipientMemberId: "member-1", contactInformation: "c", message: `m${index}`, createdAt: new Date(now.getTime() - index), expiresAt: new Date(now.getTime() + 100_000), readAt: null });
    }
    const first = await listOwnConnections(db as unknown as ConnectionStore, "member-1", undefined, now);
    const second = await listOwnConnections(db as unknown as ConnectionStore, "member-1", first.nextCursor ?? undefined, now);
    expect(first.messages).toHaveLength(20);
    expect(second.messages).toHaveLength(2);
    expect(new Set([...first.messages, ...second.messages].map((message) => message.id)).size).toBe(22);
  });
});
