// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemberProfilePage } from "@/components/member-profile-page";

/** Mi perfil: identidad de GET /api/me, editor si hay tarjeta, aviso sin tarjeta y enlace al panel solo para admins. */

const data = vi.hoisted(() => ({
  getToken: vi.fn(async () => "token-de-prueba"),
  signOut: vi.fn(async () => undefined),
}));

vi.mock("@/components/admin-provider", () => ({ useAdminData: () => data }));

const MEMBER = { fullName: "Ana Ruiz", position: "Coordinadora", department: "Compite", membershipStatus: "active", networking: { messagesEnabled: false, emailNotificationsEnabled: false } };
const CARD = {
  slug: "ana-ruiz",
  published: true,
  displayName: "Ana Ruiz",
  headline: "",
  bio: "",
  avatarUrl: null,
  appearance: { accent: "compite" },
  links: [],
};

function serveMe(user: Record<string, unknown>, ficha: { member?: unknown; card?: unknown } = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => ({ ok: true, user, member: ficha.member ?? null, card: ficha.card ?? null }),
        }) as unknown as Response,
    ),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("MemberProfilePage", () => {
  it("un miembro con tarjeta ve el editor de su propia ficha", async () => {
    serveMe({ email: "ana@c3.com.sv", name: "Ana Ruiz", picture: "", role: "member", memberId: "m-1" }, { member: MEMBER, card: CARD });

    render(<MemberProfilePage />);

    expect(await screen.findByLabelText("Nombre de presentación")).toHaveValue("Ana Ruiz");
    expect(screen.queryByText("Aún no tienes una tarjeta")).not.toBeInTheDocument();
  });

  it("un administrador con tarjeta ve el editor y también el enlace al panel", async () => {
    serveMe({ email: "chris@c3.com.sv", name: "Chris", picture: "", role: "admin", memberId: "m-2" }, { member: MEMBER, card: CARD });

    render(<MemberProfilePage />);

    expect(await screen.findByLabelText("Nombre de presentación")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /panel administrativo/i })).toHaveAttribute("href", "/admin");
  });

  it("cerrar sesión con cambios sin guardar pide confirmación", async () => {
    serveMe({ email: "ana@c3.com.sv", name: "Ana Ruiz", picture: "", role: "member", memberId: "m-1" }, { member: MEMBER, card: CARD });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<MemberProfilePage />);

    fireEvent.change(await screen.findByLabelText("Titular"), { target: { value: "Nuevo" } });
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(data.signOut).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    expect(data.signOut).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it("cerrar sesión sin cambios no pregunta", async () => {
    serveMe({ email: "ana@c3.com.sv", name: "Ana Ruiz", picture: "", role: "member", memberId: "m-1" }, { member: MEMBER, card: CARD });
    const confirm = vi.spyOn(window, "confirm");
    render(<MemberProfilePage />);

    await screen.findByLabelText("Nombre de presentación");
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));

    expect(confirm).not.toHaveBeenCalled();
    expect(data.signOut).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it("un miembro sin tarjeta ve su rol y el aviso, sin editor", async () => {
    serveMe({ email: "ana@c3.com.sv", name: "Ana Pérez", picture: "", role: "member", memberId: null });

    render(<MemberProfilePage />);

    expect(await screen.findByText("Ana Pérez")).toBeInTheDocument();
    expect(screen.queryByLabelText("Nombre de presentación")).not.toBeInTheDocument();
  });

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
