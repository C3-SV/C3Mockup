// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemberProfilePage } from "@/components/member-profile-page";

/** Perfil de solo lectura (/mi-perfil): identidad de GET /api/me, aviso sin tarjeta y enlace al panel solo para admins. */

const data = vi.hoisted(() => ({
  getToken: vi.fn(async () => "token-de-prueba"),
  signOut: vi.fn(async () => undefined),
}));

vi.mock("@/components/admin-provider", () => ({ useAdminData: () => data }));

function serveMe(user: Record<string, unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, user }) }) as unknown as Response),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("MemberProfilePage", () => {
  it("un miembro sin tarjeta ve su rol y el aviso, sin enlace al panel", async () => {
    serveMe({ email: "ana@c3.com.sv", name: "Ana Pérez", picture: "", role: "member", memberId: null });

    render(<MemberProfilePage />);

    expect(await screen.findByText("Ana Pérez")).toBeInTheDocument();
    expect(screen.getByText("Miembro")).toBeInTheDocument();
    expect(screen.getByText("Aún no tienes una tarjeta")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /panel administrativo/i })).not.toBeInTheDocument();
  });

  it("un administrador ve su rol y un enlace al panel", async () => {
    serveMe({ email: "chris@c3.com.sv", name: "Chris", picture: "", role: "admin", memberId: null });

    render(<MemberProfilePage />);

    expect(await screen.findByText("Administrador")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /panel administrativo/i })).toHaveAttribute("href", "/admin");
  });
});
