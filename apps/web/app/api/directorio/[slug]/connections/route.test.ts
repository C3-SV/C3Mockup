import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAdminFirestore: vi.fn(),
  sendBrevoTransactionalEmail: vi.fn(),
  setNetworkingNotificationStatus: vi.fn(),
  submitNetworkingMessage: vi.fn(),
}));
vi.mock("@/lib/events", () => ({ getAdminFirestore: mocks.getAdminFirestore }));
vi.mock("@/lib/brevo", () => ({ sendBrevoTransactionalEmail: mocks.sendBrevoTransactionalEmail }));
vi.mock("@/lib/networking", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/networking")>()),
  setNetworkingNotificationStatus: mocks.setNetworkingNotificationStatus,
  submitNetworkingMessage: mocks.submitNetworkingMessage,
}));

import { POST } from "./route";

const context = { params: Promise.resolve({ slug: "ana-c3" }) };
const payload = { contactInformation: "Vero; vero@example.net", message: "Hola, conversemos", consent: true };
const req = (body: unknown, headers: HeadersInit = {}) => new Request("https://c3.com.sv/api/directorio/ana-c3/connections", {
  method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": "65efc001-58f0-4c00-b7de-f001ac949001", ...headers }, body: JSON.stringify(body),
});

describe("POST directory connection", () => {
  const previous = { secret: process.env.DIRECTORY_RATE_LIMIT_SECRET, vercel: process.env.VERCEL };
  beforeEach(() => {
    process.env.DIRECTORY_RATE_LIMIT_SECRET = "a-secure-test-secret-longer-than-32-chars";
    delete process.env.VERCEL;
    process.env.BREVO_API_KEY = "mock-key";
    process.env.BREVO_SENDER_EMAIL = "verified@example.org";
    mocks.getAdminFirestore.mockReturnValue({});
    mocks.submitNetworkingMessage.mockResolvedValue({
      kind: "stored", messageId: "message-id", recipientMemberId: "member-1", recipientName: "Ana", recipientEmail: "ana@example.org", notificationStatus: "pending",
    });
    mocks.sendBrevoTransactionalEmail.mockResolvedValue({ messageId: "brevo-id" });
    mocks.setNetworkingNotificationStatus.mockResolvedValue(undefined);
  });
  afterEach(() => {
    if (previous.secret === undefined) delete process.env.DIRECTORY_RATE_LIMIT_SECRET;
    else process.env.DIRECTORY_RATE_LIMIT_SECRET = previous.secret;
    if (previous.vercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previous.vercel;
  });

  it("rejects oversized requests before parsing", async () => {
    const response = await POST(req(payload, { "Content-Length": "9000" }), context);
    expect(response.status).toBe(413);
    expect(mocks.submitNetworkingMessage).not.toHaveBeenCalled();
  });

  it("returns a quiet success for the honeypot without persisting", async () => {
    const response = await POST(req({ ...payload, honeypot: "filled" }), context);
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ ok: true });
    expect(mocks.submitNetworkingMessage).not.toHaveBeenCalled();
  });

  it("stores with HMAC digests and sends a generic notification without visitor details", async () => {
    const response = await POST(req(payload, { "x-vercel-forwarded-for": "203.0.113.22" }), context);
    expect(response.status).toBe(201);
    expect(mocks.submitNetworkingMessage).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      slug: "ana-c3", contactInformation: payload.contactInformation, idempotencyDigest: expect.stringMatching(/^[a-f0-9]{64}$/), sourceDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
    }));
    expect(JSON.stringify(mocks.submitNetworkingMessage.mock.calls)).not.toContain("203.0.113.22");
    expect(mocks.sendBrevoTransactionalEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: [{ email: "ana@example.org", name: "Ana" }], subject: "Recibiste una nueva conexión | C3", signal: expect.any(AbortSignal),
    }));
    expect(JSON.stringify(mocks.sendBrevoTransactionalEmail.mock.calls)).not.toContain("vero@example.net");
    expect(JSON.stringify(mocks.sendBrevoTransactionalEmail.mock.calls)).not.toContain("Marta");
    expect(mocks.sendBrevoTransactionalEmail.mock.calls[0]?.[0]).not.toHaveProperty("replyTo");
    expect(mocks.setNetworkingNotificationStatus).toHaveBeenCalledWith({}, "message-id", "accepted");
  });

  it("keeps the successful message when notification delivery fails", async () => {
    mocks.sendBrevoTransactionalEmail.mockRejectedValue(new Error("network detail"));
    const response = await POST(req(payload), context);
    expect(response.status).toBe(201);
    expect(mocks.setNetworkingNotificationStatus).toHaveBeenCalledWith({}, "message-id", "failed");
  });
});
