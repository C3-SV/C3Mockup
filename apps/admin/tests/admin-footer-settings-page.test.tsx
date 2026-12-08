// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AdminFooterSettingsPage } from "@/components/admin-footer-settings-page";

/**
 * Ajustes del pie de las tarjetas (P7): texto, botón, imagen y vista previa con una tarjeta de ejemplo sintética.
 * Corre con fetch simulado; el guardado va con PUT y la imagen con POST/DELETE.
 */

const data = vi.hoisted(() => ({ getToken: vi.fn(async () => "token-admin"), setFeedback: vi.fn() }));
vi.mock("@/components/admin-provider", () => ({ useAdminData: () => data }));

const SAVED = {
  text: "Conectamos talento, tecnología y oportunidades.",
  ctaLabel: "Conoce C3",
  ctaUrl: "https://c3.com.sv",
  imageUrl: null as string | null,
};

type Reply = { status: number; body: unknown };
let handler: (method: string, url: string) => Reply;
const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
  const reply = handler(init?.method ?? "GET", String(input));
  return { ok: reply.status < 400, status: reply.status, json: async () => reply.body } as unknown as Response;
});

/** Cuerpo JSON de cada petición de escritura; el FormData de la imagen se revisa aparte. */
const writes = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method && init.method !== "GET")
    .map(([url, init]) => ({
      method: init?.method,
      url: String(url),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body,
    }));

function serve(footer = SAVED, percent = 10) {
  const state = percent >= 95 ? "blocked" : percent >= 90 ? "warning" : "ok";
  handler = (method, url) => {
    if (method === "GET" && url === "/api/settings/directory-footer") return { status: 200, body: { ok: true, footer } };
    if (method === "GET" && url === "/api/storage") {
      return { status: 200, body: { ok: true, bytes: percent * 10, objects: 2, budgetBytes: 1000, percent, state } };
    }
    return { status: 500, body: { ok: false, message: `Sin respuesta para ${method} ${url}.` } };
  };
}

async function renderLoaded(footer = SAVED) {
  serve(footer);
  render(<AdminFooterSettingsPage />);
  await screen.findByRole("textbox", { name: "Texto del pie" });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  URL.createObjectURL = vi.fn(() => "blob:vista-previa");
  URL.revokeObjectURL = vi.fn();
});

describe("AdminFooterSettingsPage", () => {
  it("carga el pie guardado y lo muestra en una tarjeta de ejemplo sintética", async () => {
    await renderLoaded();

    expect(screen.getByRole("textbox", { name: "Texto del pie" })).toHaveValue(SAVED.text);
    expect(screen.getByRole("textbox", { name: "Texto del botón" })).toHaveValue(SAVED.ctaLabel);
    expect(screen.getByRole("textbox", { name: "Destino del botón" })).toHaveValue(SAVED.ctaUrl);
    expect(screen.getByText("Nombre Apellido")).toBeInTheDocument();
    expect(screen.getByText("Cargo en C3 · Área de ejemplo")).toBeInTheDocument();
    expect(screen.getByText(/datos sintéticos/)).toBeInTheDocument();
    // El texto también está como contenido del textarea: se mira solo el pie de la tarjeta.
    expect(document.querySelector(".c3-directorio__pie-texto")).toHaveTextContent(SAVED.text);
  });

  it("cuenta los caracteres del texto y de la etiqueta del botón", async () => {
    await renderLoaded();

    expect(screen.getByText(`${SAVED.text.length} de 160 caracteres`)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Texto del pie" }), { target: { value: "Hola" } });
    expect(screen.getByText("4 de 160 caracteres")).toBeInTheDocument();
    expect(screen.getByText(`${SAVED.ctaLabel.length} de 30 caracteres`)).toBeInTheDocument();
  });

  it("indica que el destino solo admite c3.com.sv y no envía un enlace de otro dominio", async () => {
    await renderLoaded();
    expect(screen.getByText("Solo enlaces de c3.com.sv")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("textbox", { name: "Destino del botón" }), { target: { value: "https://evil.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await screen.findByText("El enlace debe ser https://c3.com.sv o un subdominio de c3.com.sv.")).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("sin cambios el botón está deshabilitado; al editar avisa «Cambios sin guardar» y advierte al salir", async () => {
    await renderLoaded();
    const save = screen.getByRole("button", { name: "Guardar cambios" });
    expect(save).toBeDisabled();
    expect(screen.queryByText("Cambios sin guardar")).toBeNull();

    fireEvent.change(screen.getByRole("textbox", { name: "Texto del pie" }), { target: { value: "Otro" } });
    expect(save).toBeEnabled();
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);

    fireEvent.change(screen.getByRole("textbox", { name: "Texto del pie" }), { target: { value: SAVED.text } });
    expect(save).toBeDisabled();
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
  });

  it("guarda con PUT solo texto, etiqueta y destino, y confirma", async () => {
    await renderLoaded();
    handler = (method, url) => {
      if (method === "PUT" && url === "/api/settings/directory-footer") {
        return { status: 200, body: { ok: true, footer: { ...SAVED, text: "Texto nuevo" } } };
      }
      return { status: 200, body: { ok: true, footer: SAVED, bytes: 0, objects: 0, budgetBytes: 1000, percent: 0, state: "ok" } };
    };

    fireEvent.change(screen.getByRole("textbox", { name: "Texto del pie" }), { target: { value: "Texto nuevo" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await screen.findByText("Pie guardado.")).toBeInTheDocument();
    expect(writes()).toEqual([
      {
        method: "PUT",
        url: "/api/settings/directory-footer",
        body: { text: "Texto nuevo", ctaLabel: SAVED.ctaLabel, ctaUrl: SAVED.ctaUrl },
      },
    ]);
  });

  it("sube la imagen con POST multipart y la retira con DELETE tras confirmar", async () => {
    await renderLoaded();
    const withImage = { ...SAVED, imageUrl: "https://r2.example/brand/directory/a.webp" };
    handler = (method, url) => {
      if (method === "POST" && url === "/api/settings/directory-footer/image") return { status: 200, body: { ok: true, footer: withImage } };
      if (method === "DELETE" && url === "/api/settings/directory-footer/image") return { status: 200, body: { ok: true, footer: SAVED } };
      return { status: 200, body: { ok: true, footer: SAVED } };
    };

    const file = new File(["png"], "pie.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("Elegir imagen"), { target: { files: [file] } });
    fireEvent.click(await screen.findByRole("button", { name: "Subir imagen" }));

    expect(await screen.findByText("Imagen guardada.")).toBeInTheDocument();
    const upload = fetchMock.mock.calls.find(([url]) => String(url) === "/api/settings/directory-footer/image");
    expect(upload?.[1]?.body).toBeInstanceOf(FormData);
    expect((upload?.[1]?.body as FormData).get("file")).toBeInstanceOf(File);

    fireEvent.click(screen.getByRole("button", { name: "Quitar imagen" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, quitar imagen" }));

    await waitFor(() => expect(writes().at(-1)).toMatchObject({ method: "DELETE", url: "/api/settings/directory-footer/image" }));
  });

  it("muestra el consumo del bucket con el aviso de almacenamiento", async () => {
    serve(SAVED, 95);
    render(<AdminFooterSettingsPage />);

    const notice = await screen.findByRole("alert");
    expect(within(notice).getByText("Las nuevas subidas están bloqueadas")).toBeInTheDocument();
  });
});
