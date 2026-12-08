// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AdminMemberEditorPage } from "@/components/admin-member-editor-page";
import type { AdminMemberDetail } from "@/lib/admin-types";

/**
 * Alta y edición de un miembro (T6): sugerencia de enlace, qué se envía en cada caso, publicar/despublicar y
 * confirmación al desactivar la membresía. Corre con la pantalla real, fetch simulado y el proveedor sustituido.
 */

const data = vi.hoisted(() => ({ getToken: vi.fn(async () => "token-admin"), setFeedback: vi.fn() }));
const routerMock = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }));

vi.mock("@/components/admin-provider", () => ({ useAdminData: () => data }));
vi.mock("next/navigation", () => ({ useRouter: () => routerMock, usePathname: () => "/admin/members" }));

const ana: AdminMemberDetail = {
  id: "m-1",
  fullName: "Ana Ruiz",
  department: "Compite",
  position: "Coordinadora",
  membershipStatus: "active",
  email: "ana@c3.com.sv",
  cardSlug: "ana-ruiz",
  card: {
    slug: "ana-ruiz",
    memberId: "m-1",
    displayName: "Ana Ruiz",
    position: "Coordinadora",
    department: "Compite",
    headline: "Programa en Python",
    bio: "",
    avatarUrl: null,
    links: [{ id: "l1", type: "email", label: "Correo", url: "mailto:ana@c3.com.sv", visible: true }],
    appearance: { accent: "compite" },
    published: false,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-02T00:00:00.000Z",
  },
  user: { role: "member", status: "active", linked: false },
};

type Reply = { status: number; body: unknown };
let handler: (method: string, url: string, body: Record<string, unknown>) => Reply;
const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  const reply = handler(init?.method ?? "GET", String(input), body);
  return { ok: reply.status < 400, status: reply.status, json: async () => reply.body } as unknown as Response;
});

const sentRequests = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    method: init?.method ?? "GET",
    url: String(url),
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  }));

const writes = () => sentRequests().filter((request) => request.method !== "GET");

function serveMember(member: AdminMemberDetail = ana) {
  handler = (method, url) => {
    if (method === "GET" && url === `/api/members/${member.id}`) return { status: 200, body: { ok: true, member } };
    return { status: 500, body: { ok: false, message: `Sin respuesta para ${method} ${url}.` } };
  };
}

function fillNewMember() {
  fireEvent.change(screen.getByRole("textbox", { name: "Nombre completo" }), { target: { value: "Luis Pérez" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Correo" }), { target: { value: "luis@c3.com.sv" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Cargo" }), { target: { value: "Mentor" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Área" }), { target: { value: "Conecta" } });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  serveMember();
});

describe("alta de miembro", () => {
  it("sugiere el enlace desde el nombre y deja de seguirlo cuando el admin lo edita", () => {
    render(<AdminMemberEditorPage mode="create" />);
    const name = screen.getByRole("textbox", { name: "Nombre completo" });
    const slug = screen.getByRole("textbox", { name: "Enlace de la tarjeta" });

    fireEvent.change(name, { target: { value: "Ana Ruiz" } });
    expect(slug).toHaveValue("ana-ruiz");

    fireEvent.change(slug, { target: { value: "ana-r" } });
    fireEvent.change(name, { target: { value: "Ana Ruiz Soto" } });
    expect(slug).toHaveValue("ana-r");
  });

  it("no envía published, manda slug y correo, y al crear va a la ficha con el aviso de borrador", async () => {
    handler = (method, url) => {
      if (method === "POST" && url === "/api/members") {
        return { status: 201, body: { ok: true, member: { ...ana, id: "m-9", cardSlug: "luis-perez" } } };
      }
      return { status: 500, body: { ok: false, message: "inesperado" } };
    };
    render(<AdminMemberEditorPage mode="create" />);
    fillNewMember();
    fireEvent.click(screen.getByRole("button", { name: "Crear miembro" }));

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/admin/members/m-9"));
    const [request] = writes();
    expect(request).toMatchObject({ method: "POST", url: "/api/members" });
    expect(request.body).toMatchObject({
      slug: "luis-perez",
      fullName: "Luis Pérez",
      email: "luis@c3.com.sv",
      position: "Mentor",
      department: "Conecta",
      membershipStatus: "active",
      accent: "compite",
    });
    expect(request.body).not.toHaveProperty("published");
    expect(data.setFeedback).toHaveBeenCalledWith({ kind: "success", text: "Miembro creado como borrador." });
  });

  it("un enlace ya en uso (409) se muestra en el formulario y no navega", async () => {
    handler = (method, url) => {
      if (method === "POST" && url === "/api/members") {
        return { status: 409, body: { ok: false, message: "Ese enlace ya está en uso; elige otro." } };
      }
      return { status: 500, body: { ok: false, message: "inesperado" } };
    };
    render(<AdminMemberEditorPage mode="create" />);
    fillNewMember();
    fireEvent.click(screen.getByRole("button", { name: "Crear miembro" }));

    expect(await screen.findByText("Ese enlace ya está en uso; elige otro.")).toBeInTheDocument();
    expect(routerMock.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "Nombre completo" })).toHaveValue("Luis Pérez");
  });

  it("no envía nada si faltan datos obligatorios", () => {
    render(<AdminMemberEditorPage mode="create" />);
    fireEvent.click(screen.getByRole("button", { name: "Crear miembro" }));

    expect(screen.getByText("El nombre completo es obligatorio.")).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });
});

describe("edición de miembro", () => {
  it("el correo es de solo lectura y la edición solo envía los campos del formulario", async () => {
    handler = (method, url, body) => {
      if (method === "GET") return { status: 200, body: { ok: true, member: ana } };
      if (method === "PATCH" && url === "/api/members/m-1") {
        return { status: 200, body: { ok: true, member: { ...ana, position: body.position } } };
      }
      return { status: 500, body: { ok: false, message: "inesperado" } };
    };
    render(<AdminMemberEditorPage mode="edit" memberId="m-1" />);

    const email = await screen.findByRole("textbox", { name: "Correo" });
    expect(email).toHaveAttribute("readonly");
    expect(email).toHaveValue("ana@c3.com.sv");
    expect(screen.getByRole("textbox", { name: "Enlace de la tarjeta" })).toHaveAttribute("readonly");

    fireEvent.change(screen.getByRole("textbox", { name: "Cargo" }), { target: { value: "Directora" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await screen.findByText("Cambios guardados.")).toBeInTheDocument();
    const [request] = writes();
    expect(request).toMatchObject({ method: "PATCH", url: "/api/members/m-1" });
    expect(Object.keys(request.body).sort()).toEqual(
      ["accent", "avatarUrl", "bio", "department", "fullName", "headline", "links", "membershipStatus", "position"].sort(),
    );
    expect(request.body.position).toBe("Directora");
    expect(request.body.links).toEqual([expect.objectContaining({ type: "email", url: "ana@c3.com.sv" })]);
  });

  it("un rechazo del servidor al guardar se muestra en el formulario", async () => {
    handler = (method) => {
      if (method === "GET") return { status: 200, body: { ok: true, member: ana } };
      return { status: 400, body: { ok: false, message: "Cargo: obligatorio, máximo 80 caracteres." } };
    };
    render(<AdminMemberEditorPage mode="edit" memberId="m-1" />);
    await screen.findByRole("textbox", { name: "Correo" });

    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await screen.findByText("Cargo: obligatorio, máximo 80 caracteres.")).toBeInTheDocument();
  });

  it("pasar la membresía a inactiva pide confirmación; cancelar la devuelve a activa sin enviar nada", async () => {
    render(<AdminMemberEditorPage mode="edit" memberId="m-1" />);
    await screen.findByRole("textbox", { name: "Correo" });

    fireEvent.change(screen.getByRole("combobox", { name: "Membresía" }), { target: { value: "inactive" } });
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/despublica la tarjeta/i)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Membresía" })).toHaveValue("active");
    expect(writes()).toEqual([]);
  });

  it("confirmar la desactivación la aplica al guardar, no antes", async () => {
    handler = (method, url, body) => {
      if (method === "GET") return { status: 200, body: { ok: true, member: ana } };
      if (method === "PATCH") return { status: 200, body: { ok: true, member: { ...ana, membershipStatus: body.membershipStatus } } };
      return { status: 500, body: { ok: false, message: "inesperado" } };
    };
    render(<AdminMemberEditorPage mode="edit" memberId="m-1" />);
    await screen.findByRole("textbox", { name: "Correo" });

    fireEvent.change(screen.getByRole("combobox", { name: "Membresía" }), { target: { value: "inactive" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Desactivar" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(writes()).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].body.membershipStatus).toBe("inactive");
  });

  it("publicar envía solo published y cambia el botón a despublicar", async () => {
    handler = (method, url, body) => {
      if (method === "GET") return { status: 200, body: { ok: true, member: ana } };
      if (method === "PATCH") {
        return { status: 200, body: { ok: true, member: { ...ana, card: { ...ana.card, published: body.published } } } };
      }
      return { status: 500, body: { ok: false, message: "inesperado" } };
    };
    render(<AdminMemberEditorPage mode="edit" memberId="m-1" />);

    fireEvent.click(await screen.findByRole("button", { name: "Publicar tarjeta" }));

    expect(await screen.findByRole("button", { name: "Despublicar tarjeta" })).toBeInTheDocument();
    expect(writes()).toEqual([{ method: "PATCH", url: "/api/members/m-1", body: { published: true } }]);
  });

  it("con membresía inactiva, publicar queda deshabilitado y explicado", async () => {
    serveMember({ ...ana, membershipStatus: "inactive" });
    render(<AdminMemberEditorPage mode="edit" memberId="m-1" />);

    expect(await screen.findByRole("button", { name: "Publicar tarjeta" })).toBeDisabled();
    expect(screen.getByText("Activa la membresía para publicar la tarjeta.")).toBeInTheDocument();
  });

  it("si la carga falla, muestra el motivo y ofrece reintentar", async () => {
    handler = () => ({ status: 404, body: { ok: false, message: "Miembro no encontrado." } });
    render(<AdminMemberEditorPage mode="edit" memberId="m-404" />);

    expect(await screen.findByText("Miembro no encontrado.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });
});

describe("foto en la ficha", () => {
  it("en edición hay una sección Foto y el enlace externo se llama Foto externa (https)", async () => {
    render(<AdminMemberEditorPage mode="edit" memberId="m-1" />);

    expect(await screen.findByRole("heading", { name: "Foto" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Foto externa (https)" })).toBeInTheDocument();
  });

  it("en alta todavía no hay foto que subir", () => {
    render(<AdminMemberEditorPage mode="create" />);

    expect(screen.queryByRole("heading", { name: "Foto" })).not.toBeInTheDocument();
  });
});
