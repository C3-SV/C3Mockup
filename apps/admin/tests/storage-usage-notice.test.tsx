// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { StorageUsageNotice } from "@/components/storage-usage-notice";

/** Aviso de almacenamiento: 90 % en ámbar, 95 % en rojo con bloqueo de subidas nuevas. Corre con fetch simulado. */

const data = vi.hoisted(() => ({ getToken: vi.fn(async () => "token-admin") }));
vi.mock("@/components/admin-provider", () => ({ useAdminData: () => data }));

const BUDGET = 1000;
const WARNING = "Queda poco espacio en el bucket de medios.";
const BLOCKED = "Las nuevas subidas están bloqueadas";
const SCOPE = "Consumo del bucket de C3, no de toda la cuenta de Cloudflare";

/** Respuesta de GET /api/storage con el porcentaje dado; el estado sigue los mismos umbrales que el servidor. */
function serveStorage(percent: number) {
  const state = percent >= 95 ? "blocked" : percent >= 90 ? "warning" : "ok";
  const fetchMock = vi.fn(
    async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, bytes: percent * 10, objects: 4, budgetBytes: BUDGET, percent, state }),
      }) as unknown as Response,
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("StorageUsageNotice", () => {
  it("a 89 % muestra el consumo sin aviso", async () => {
    serveStorage(89);
    const { container } = render(<StorageUsageNotice />);

    expect(await screen.findByText("89 %")).toBeInTheDocument();
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
    expect(screen.queryByText(BLOCKED)).not.toBeInTheDocument();
    expect(container.querySelector('[data-state="ok"]')).toBeInTheDocument();
  });

  it("a 90 % muestra el aviso ámbar sin bloquear", async () => {
    serveStorage(90);
    const { container } = render(<StorageUsageNotice />);

    expect(await screen.findByText(WARNING)).toBeInTheDocument();
    expect(screen.queryByText(BLOCKED)).not.toBeInTheDocument();
    expect(container.querySelector('[data-state="warning"]')).toBeInTheDocument();
  });

  it("a 95 % avisa en rojo de que las nuevas subidas están bloqueadas", async () => {
    serveStorage(95);
    const { container } = render(<StorageUsageNotice />);

    expect(await screen.findByRole("alert")).toHaveTextContent(BLOCKED);
    expect(container.querySelector('[data-state="blocked"]')).toBeInTheDocument();
  });

  it("siempre dice qué mide: el bucket de C3, no la cuenta de Cloudflare", async () => {
    serveStorage(10);
    render(<StorageUsageNotice />);

    expect(await screen.findByText(SCOPE)).toBeInTheDocument();
  });

  it("pide GET /api/storage con el token del administrador", async () => {
    const fetchMock = serveStorage(10);
    render(<StorageUsageNotice />);
    await screen.findByText("10 %");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/storage",
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer token-admin" }) }),
    );
  });

  it("si no puede leer el consumo lo dice sin bloquear la pantalla", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ ok: false, message: "fallo" }) }) as unknown as Response),
    );
    render(<StorageUsageNotice />);

    expect(await screen.findByText("No pudimos leer el consumo de almacenamiento.")).toBeInTheDocument();
  });
});
