// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AdminUsersPage } from "@/components/admin-users-page";
import type { AdminUser } from "@/lib/admin-types";

/**
 * Módulo Usuarios (spec §5): lista, búsqueda, alta, cambios de rol y de estado con confirmación, y errores del
 * servidor (409) mostrados en la pantalla. Corre con fetch simulado y el proveedor sustituido por un token.
 */

const data = vi.hoisted(() => ({ getToken: vi.fn(async () => "token-admin") }));

vi.mock("@/components/admin-provider", () => ({ useAdminData: () => data }));

const ana: AdminUser = {
  id: "ana@c3.com.sv",
  email: "ana@c3.com.sv",
  displayName: "Ana Pérez",
  role: "admin",
  status: "active",
  linked: true,
  memberId: null,
  roleUpdatedAt: null,
};
const luis: AdminUser = {
  id: "luis@c3.com.sv",
  email: "luis@c3.com.sv",
  displayName: "",
  role: "member",
  status: "active",
  linked: false,
  memberId: "m-1",
  roleUpdatedAt: null,
};
const marta: AdminUser = {
  id: "marta@c3.com.sv",
  email: "marta@c3.com.sv",
  displayName: "Marta Ruiz",
  role: "member",
  status: "inactive",
  linked: true,
  memberId: null,
  roleUpdatedAt: null,
};

type Reply = { status: number; body: unknown };
let handler: (method: string, url: string, body: unknown) => Reply;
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

function serveUsers(users: AdminUser[] = [ana, luis, marta]) {
  handler = (method, url) => {
    if (method === "GET" && url === "/api/users") return { status: 200, body: { ok: true, users } };
    return { status: 500, body: { ok: false, message: `Sin respuesta para ${method} ${url}.` } };
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  serveUsers();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AdminUsersPage: lista", () => {
  it("muestra cada usuario con su rol, estado, vínculo y si es miembro", async () => {
    render(<AdminUsersPage />);

    expect(await screen.findByText("Ana Pérez")).toBeInTheDocument();
    expect(screen.getByText("luis@c3.com.sv")).toBeInTheDocument();
    expect(screen.getByText("3 de 3")).toBeInTheDocument();

    const luisRow = rowOf("luis@c3.com.sv");
    expect(within(luisRow).getByText("Miembro", { selector: "span" })).toBeInTheDocument();
    expect(within(luisRow).getByText("Activo")).toBeInTheDocument();
    expect(within(luisRow).getByText("No")).toBeInTheDocument();
    expect(within(luisRow).getByText("Sí")).toBeInTheDocument();
    expect(sentRequests()).toEqual([{ method: "GET", url: "/api/users", body: undefined }]);
  });

  it("filtra por nombre o correo sin distinguir mayúsculas ni tildes", async () => {
    render(<AdminUsersPage />);
    await screen.findByText("Ana Pérez");

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "PÉREZ" } });

    expect(screen.getByText("Ana Pérez")).toBeInTheDocument();
    expect(screen.queryByText("luis@c3.com.sv")).not.toBeInTheDocument();
    expect(screen.getByText("1 de 3")).toBeInTheDocument();
  });
});

describe("AdminUsersPage: alta", () => {
  it("autoriza un usuario nuevo con su nombre y rol, y lo añade a la lista", async () => {
    handler = (method, url) => {
      if (method === "POST" && url === "/api/users") {
        return {
          status: 201,
          body: {
            ok: true,
            user: { id: "nuevo@c3.com.sv", email: "nuevo@c3.com.sv", displayName: "Nuevo", role: "admin", status: "active", linked: false, memberId: null, roleUpdatedAt: null },
          },
        };
      }
      return { status: 200, body: { ok: true, users: [ana, luis, marta] } };
    };
    render(<AdminUsersPage />);
    await screen.findByText("Ana Pérez");

    fireEvent.change(screen.getByRole("textbox", { name: "Correo" }), { target: { value: "nuevo@c3.com.sv" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Nombre (opcional)" }), { target: { value: "Nuevo" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Rol" }), { target: { value: "admin" } });
    fireEvent.click(screen.getByRole("button", { name: "Autorizar usuario" }));

    expect(await screen.findByText("nuevo@c3.com.sv")).toBeInTheDocument();
    expect(sentRequests()).toContainEqual({
      method: "POST",
      url: "/api/users",
      body: { email: "nuevo@c3.com.sv", displayName: "Nuevo", role: "admin" },
    });
    expect(screen.getByRole("textbox", { name: "Correo" })).toHaveValue("");
  });

  it("muestra en el formulario el 409 de un correo ya existente", async () => {
    handler = (method, url) => {
      if (method === "POST" && url === "/api/users") {
        return { status: 409, body: { ok: false, message: "Ya existe un usuario con ese correo." } };
      }
      return { status: 200, body: { ok: true, users: [ana, luis, marta] } };
    };
    render(<AdminUsersPage />);
    await screen.findByText("Ana Pérez");

    fireEvent.change(screen.getByRole("textbox", { name: "Correo" }), { target: { value: "ana@c3.com.sv" } });
    fireEvent.click(screen.getByRole("button", { name: "Autorizar usuario" }));

    expect(await screen.findByText("Ya existe un usuario con ese correo.")).toBeInTheDocument();
    expect(screen.getByText("3 de 3")).toBeInTheDocument();
  });
});

describe("AdminUsersPage: cambios de rol y estado", () => {
  it("quitar el rol de administrador pide confirmación y muestra el 409 del último administrador", async () => {
    handler = (method) => {
      if (method === "PATCH") {
        return { status: 409, body: { ok: false, message: "No puedes quitar al último administrador activo." } };
      }
      return { status: 200, body: { ok: true, users: [ana, luis, marta] } };
    };
    render(<AdminUsersPage />);
    await screen.findByText("Ana Pérez");

    fireEvent.change(screen.getByRole("combobox", { name: "Rol de Ana Pérez" }), { target: { value: "member" } });
    expect(sentRequests().some((request) => request.method === "PATCH")).toBe(false);

    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Quitar rol" }));

    expect(await screen.findByText("No puedes quitar al último administrador activo.")).toBeInTheDocument();
    expect(sentRequests()).toContainEqual({ method: "PATCH", url: "/api/users/ana%40c3.com.sv", body: { role: "member" } });
    expect(screen.getByRole("combobox", { name: "Rol de Ana Pérez" })).toHaveValue("admin");
  });

  it("desactivar pide confirmación y actualiza la fila con la respuesta", async () => {
    handler = (method, url) => {
      if (method === "PATCH" && url === "/api/users/luis%40c3.com.sv") {
        return { status: 200, body: { ok: true, user: { ...luis, status: "inactive" } } };
      }
      return { status: 200, body: { ok: true, users: [ana, luis, marta] } };
    };
    render(<AdminUsersPage />);
    await screen.findByText("luis@c3.com.sv");

    fireEvent.click(within(rowOf("luis@c3.com.sv")).getByRole("button", { name: /desactivar/i }));
    expect(sentRequests().some((request) => request.method === "PATCH")).toBe(false);

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Desactivar" }));

    await waitFor(() => expect(within(rowOf("luis@c3.com.sv")).getByText("Inactivo")).toBeInTheDocument());
    expect(sentRequests()).toContainEqual({ method: "PATCH", url: "/api/users/luis%40c3.com.sv", body: { status: "inactive" } });
  });
});

describe("AdminUsersPage: estados de carga", () => {
  it("un fallo al cargar ofrece reintentar", async () => {
    handler = () => ({ status: 500, body: { ok: false, message: "No pudimos cargar los usuarios." } });
    render(<AdminUsersPage />);

    expect(await screen.findByText("No pudimos cargar los usuarios.")).toBeInTheDocument();

    serveUsers();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByText("Ana Pérez")).toBeInTheDocument();
  });
});
