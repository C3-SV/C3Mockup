// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AdminMembersPage } from "@/components/admin-members-page";
import type { AdminMemberDetail, AdminMemberListItem } from "@/lib/admin-types";

/**
 * Lista de Miembros (T6): búsqueda, filtro por membresía, copiar enlace, ver tarjeta y publicar/despublicar. El
 * cambio de publicación envía solo `published`, y despublicar pide confirmación. Corre con fetch simulado.
 */

const data = vi.hoisted(() => ({ getToken: vi.fn(async () => "token-admin") }));

vi.mock("@/components/admin-provider", () => ({ useAdminData: () => data }));

const ana: AdminMemberListItem = {
  id: "m-1",
  fullName: "Ana Pérez",
  department: "Compite",
  position: "Coordinadora",
  membershipStatus: "active",
  email: "ana@c3.com.sv",
  cardSlug: "ana-perez",
  published: true,
  avatarUrl: null,
  linked: true,
};
const luis: AdminMemberListItem = {
  id: "m-2",
  fullName: "Luis Ruiz",
  department: "Crea",
  position: "Mentor",
  membershipStatus: "active",
  email: "luis@c3.com.sv",
  cardSlug: "luis-ruiz",
  published: false,
  avatarUrl: null,
  linked: false,
};
const marta: AdminMemberListItem = {
  id: "m-3",
  fullName: "Marta Soto",
  department: "Conecta",
  position: "Asesora",
  membershipStatus: "inactive",
  email: "marta@c3.com.sv",
  cardSlug: "marta-soto",
  published: false,
  avatarUrl: null,
  linked: true,
};

/** Detalle que devuelve PATCH: misma forma que el servidor (solo se usan los campos de la fila). */
function detailOf(item: AdminMemberListItem, published: boolean): AdminMemberDetail {
  return {
    id: item.id,
    fullName: item.fullName,
    department: item.department,
    position: item.position,
    membershipStatus: item.membershipStatus,
    email: item.email,
    cardSlug: item.cardSlug,
    card: {
      slug: item.cardSlug,
      memberId: item.id,
      displayName: item.fullName,
      position: item.position,
      department: item.department,
      headline: "",
      bio: "",
      avatarUrl: null,
      links: [],
      appearance: { accent: "compite" },
      published,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    },
    user: { role: "member", status: "active", linked: item.linked },
  };
}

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

const rowOf = (text: string) => screen.getByText(text).closest("tr") as HTMLElement;

/** Consumo del bucket (GET /api/storage) con el 10 %: el aviso de almacenamiento de la lista lo pide siempre. */
const STORAGE_REPLY: Reply = {
  status: 200,
  body: { ok: true, bytes: 100, objects: 1, budgetBytes: 1000, percent: 10, state: "ok" },
};

function serveMembers(members: AdminMemberListItem[] = [ana, luis, marta]) {
  handler = (method, url) => {
    if (method === "GET" && url === "/api/members") return { status: 200, body: { ok: true, members } };
    if (method === "GET" && url === "/api/storage") return STORAGE_REPLY;
    return { status: 500, body: { ok: false, message: `Sin respuesta para ${method} ${url}.` } };
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  serveMembers();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AdminMembersPage: lista", () => {
  it("muestra área, cargo, membresía y tarjeta de cada miembro", async () => {
    render(<AdminMembersPage />);

    expect(await screen.findByText("Ana Pérez")).toBeInTheDocument();
    expect(screen.getByText("3 de 3")).toBeInTheDocument();

    const anaRow = within(rowOf("Ana Pérez"));
    expect(anaRow.getByText("Compite")).toBeInTheDocument();
    expect(anaRow.getByText("Coordinadora")).toBeInTheDocument();
    expect(anaRow.getByText("Activa")).toBeInTheDocument();
    expect(anaRow.getByText("Publicada")).toBeInTheDocument();

    const martaRow = within(rowOf("Marta Soto"));
    expect(martaRow.getByText("Inactiva")).toBeInTheDocument();
    expect(martaRow.getByText("Borrador")).toBeInTheDocument();
    expect(martaRow.getByRole("button", { name: /publicar tarjeta de marta soto/i })).toBeDisabled();

    // El aviso de almacenamiento también pide su dato; aquí solo importa que la lista pida sus miembros.
    expect(sentRequests().filter((request) => request.url !== "/api/storage")).toEqual([
      { method: "GET", url: "/api/members", body: undefined },
    ]);
  });

  it("filtra por texto de búsqueda y por estado de membresía", async () => {
    render(<AdminMembersPage />);
    await screen.findByText("Ana Pérez");

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "mentor" } });
    expect(screen.getByText("Luis Ruiz")).toBeInTheDocument();
    expect(screen.queryByText("Ana Pérez")).not.toBeInTheDocument();
    expect(screen.getByText("1 de 3")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Membresía" }), { target: { value: "inactive" } });
    expect(screen.getByText("Marta Soto")).toBeInTheDocument();
    expect(screen.queryByText("Luis Ruiz")).not.toBeInTheDocument();
  });

  it("copia el enlace público de la tarjeta y lo confirma", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<AdminMembersPage />);
    await screen.findByText("Ana Pérez");

    fireEvent.click(within(rowOf("Ana Pérez")).getByRole("button", { name: /copiar enlace/i }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/directorio\/ana-perez$/)));
    expect(await screen.findByText("Enlace copiado")).toBeInTheDocument();
  });

  it("ver tarjeta abre el enlace público en una pestaña nueva", async () => {
    render(<AdminMembersPage />);
    await screen.findByText("Ana Pérez");

    const link = within(rowOf("Ana Pérez")).getByRole("link", { name: /ver tarjeta/i });
    expect(link.getAttribute("href")).toMatch(/\/directorio\/ana-perez$/);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });
});

describe("AdminMembersPage: publicar y despublicar", () => {
  it("publicar envía solo published y actualiza la fila con la respuesta", async () => {
    handler = (method, url, body) => {
      if (method === "PATCH" && url === "/api/members/m-2") {
        return { status: 200, body: { ok: true, member: detailOf(luis, body.published === true) } };
      }
      if (url === "/api/storage") return STORAGE_REPLY;
      return { status: 200, body: { ok: true, members: [ana, luis, marta] } };
    };
    render(<AdminMembersPage />);
    await screen.findByText("Luis Ruiz");

    fireEvent.click(within(rowOf("Luis Ruiz")).getByRole("button", { name: /publicar tarjeta de luis ruiz/i }));

    expect(await screen.findByText("Tarjeta publicada: Luis Ruiz.")).toBeInTheDocument();
    expect(sentRequests()).toContainEqual({ method: "PATCH", url: "/api/members/m-2", body: { published: true } });
    expect(within(rowOf("Luis Ruiz")).getByText("Publicada")).toBeInTheDocument();
  });

  it("despublicar pide confirmación antes de enviar el cambio", async () => {
    handler = (method, url, body) => {
      if (method === "PATCH" && url === "/api/members/m-1") {
        return { status: 200, body: { ok: true, member: detailOf(ana, body.published === true) } };
      }
      if (url === "/api/storage") return STORAGE_REPLY;
      return { status: 200, body: { ok: true, members: [ana, luis, marta] } };
    };
    render(<AdminMembersPage />);
    await screen.findByText("Ana Pérez");

    fireEvent.click(within(rowOf("Ana Pérez")).getByRole("button", { name: /despublicar tarjeta de ana pérez/i }));
    expect(sentRequests().some((request) => request.method === "PATCH")).toBe(false);
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Despublicar" }));

    expect(await screen.findByText("Tarjeta despublicada: Ana Pérez.")).toBeInTheDocument();
    expect(sentRequests()).toContainEqual({ method: "PATCH", url: "/api/members/m-1", body: { published: false } });
  });

  it("muestra el rechazo del servidor junto a la lista", async () => {
    handler = (method, url) => {
      if (method === "PATCH") {
        return { status: 409, body: { ok: false, message: "Una membresía inactiva no puede publicarse." } };
      }
      if (url === "/api/storage") return STORAGE_REPLY;
      return { status: 200, body: { ok: true, members: [ana, luis, marta] } };
    };
    render(<AdminMembersPage />);
    await screen.findByText("Luis Ruiz");

    fireEvent.click(within(rowOf("Luis Ruiz")).getByRole("button", { name: /publicar tarjeta de luis ruiz/i }));

    expect(await screen.findByText("Una membresía inactiva no puede publicarse.")).toBeInTheDocument();
    expect(within(rowOf("Luis Ruiz")).getByText("Borrador")).toBeInTheDocument();
  });
});

describe("AdminMembersPage: estados", () => {
  it("un fallo al cargar ofrece reintentar", async () => {
    handler = () => ({ status: 500, body: { ok: false, message: "No pudimos cargar los miembros." } });
    render(<AdminMembersPage />);

    expect(await screen.findByText("No pudimos cargar los miembros.")).toBeInTheDocument();

    serveMembers();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByText("Ana Pérez")).toBeInTheDocument();
  });

  it("sin miembros muestra el estado vacío con alta", async () => {
    serveMembers([]);
    render(<AdminMembersPage />);

    expect(await screen.findByText("Todavía no hay miembros")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /nuevo miembro/i })).toHaveAttribute("href", "/admin/members/new");
  });
});

describe("AdminMembersPage: almacenamiento", () => {
  it("muestra el consumo del bucket de medios junto a la lista", async () => {
    render(<AdminMembersPage />);

    expect(await screen.findByText("Consumo del bucket de C3, no de toda la cuenta de Cloudflare")).toBeInTheDocument();
  });
});
