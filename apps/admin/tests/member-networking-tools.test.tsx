// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemberNetworkingTools } from "@/components/member-networking-tools";

const mocks = vi.hoisted(() => ({ getToken: vi.fn(async () => "member-token"), fetchAdminApi: vi.fn() }));
vi.mock("@/components/admin-provider", () => ({ useAdminData: () => ({ getToken: mocks.getToken }) }));
vi.mock("@/lib/admin-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin-api")>()),
  fetchAdminApi: mocks.fetchAdminApi,
}));

const member = {
  fullName: "Ana Ruiz", position: "Coordinadora", department: "Crea", membershipStatus: "active" as const,
  networking: { messagesEnabled: false, emailNotificationsEnabled: false },
};

describe("member networking tools", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchAdminApi.mockResolvedValue({ ok: true, networking: { messagesEnabled: true, emailNotificationsEnabled: true } });
  });

  it("generates a local QR for the permanent C3 URL only after requesting it", async () => {
    render(<MemberNetworkingTools member={member} slug="ana-ruiz" />);
    expect(screen.queryByRole("img", { name: /Código QR/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mostrar código QR" }));
    const image = await screen.findByRole("img", { name: "Código QR para https://c3.com.sv/directorio/ana-ruiz" });
    expect(image.getAttribute("src")).toMatch(/^data:image\/svg\+xml,/);
  });

  it("starts with receipt disabled and saves the member's own opt-in", async () => {
    render(<MemberNetworkingTools member={member} slug="ana-ruiz" />);
    const messages = screen.getByRole("checkbox", { name: "Permitir que te dejen mensajes desde tu tarjeta" });
    expect(messages).not.toBeChecked();
    fireEvent.click(messages);
    await screen.findByText("Preferencias guardadas.");
    expect(mocks.fetchAdminApi).toHaveBeenCalledWith("/api/me/networking", "member-token", {
      method: "PATCH", body: JSON.stringify({ messagesEnabled: true }),
    });
    expect(screen.getByRole("checkbox", { name: "Avisarme por correo cuando llegue un mensaje" })).toBeChecked();
  });
});
