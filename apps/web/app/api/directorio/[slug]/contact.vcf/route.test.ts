import { beforeEach, describe, expect, it, vi } from "vitest";

const { getDirectoryNetworkingTarget } = vi.hoisted(() => ({ getDirectoryNetworkingTarget: vi.fn() }));
vi.mock("@/lib/directory", () => ({ getDirectoryNetworkingTarget }));

import { GET } from "./route";

const card = {
  slug: "ana-ruiz",
  displayName: "Ana Ruiz",
  position: "Mentora",
  department: "Crea",
  headline: "",
  bio: "",
  avatarUrl: null,
  links: [{ id: "save", kind: "action", action: "save-contact", visible: true }],
  appearance: { accent: "crea" },
};

describe("GET /api/directorio/[slug]/contact.vcf", () => {
  beforeEach(() => vi.clearAllMocks());

  it("descarga vCard pública con cabeceras privadas y sin datos de cuenta", async () => {
    getDirectoryNetworkingTarget.mockResolvedValue({
      card: { ...card, links: [...card.links, { id: "email", type: "email", label: "Correo", url: "mailto:ana@c3.com.sv", visible: true }] },
      memberId: "private-member-id",
      ownerEmail: "auth-only@example.com",
      preferences: { messagesEnabled: false, emailNotificationsEnabled: false },
    });

    const response = await GET(new Request("https://c3.com.sv/api/directorio/ana-ruiz/contact.vcf"), {
      params: Promise.resolve({ slug: "ana-ruiz" }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/vcard; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="c3-ana-ruiz.vcf"');
    expect(response.headers.get("cache-control")).toContain("no-store");
    const body = await response.text();
    expect(body).toContain("EMAIL;TYPE=INTERNET:ana@c3.com.sv");
    expect(body).not.toContain("auth-only@example.com");
    expect(body).not.toContain("private-member-id");
  });

  it("no descarga si falta tarjeta, acción o enlace público", async () => {
    getDirectoryNetworkingTarget.mockResolvedValue({ card: { ...card, links: [] } });
    const response = await GET(new Request("https://c3.com.sv/api/directorio/ana-ruiz/contact.vcf"), {
      params: Promise.resolve({ slug: "ana-ruiz" }),
    });
    expect(response.status).toBe(404);
    expect(getDirectoryNetworkingTarget).toHaveBeenCalledWith("ana-ruiz");
  });

  it("responde sin detalles privados ante un error de Firestore", async () => {
    getDirectoryNetworkingTarget.mockRejectedValue(new Error("sensitive Firestore detail"));
    const response = await GET(new Request("https://c3.com.sv/api/directorio/ana-ruiz/contact.vcf"), {
      params: Promise.resolve({ slug: "ana-ruiz" }),
    });
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("sensitive");
  });
});
