// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { OWNER_EDITABLE_FIELDS } from "@c3/config";
import { MemberProfileEditor } from "@/components/member-profile-editor";
import type { OwnCardView, OwnMemberView } from "@/lib/admin-types";

/** Editor de /mi-perfil: campos permitidos, vista previa sin servidor, estados de guardado y acciones de la tarjeta. */

vi.mock("@/components/admin-provider", () => ({
  useAdminData: () => ({ getToken: vi.fn(async () => "token-propio"), signOut: vi.fn(async () => undefined) }),
}));

// El navegador reduce la foto con canvas; jsdom no lo tiene. La reducción se prueba en image-resize-canvas.
vi.mock("@/lib/image-resize", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/image-resize")>()),
  resizeAvatar: vi.fn(async () => new Blob(["webp"], { type: "image/webp" })),
}));

const MEMBER: OwnMemberView = { fullName: "Ana Ruiz", position: "Coordinadora", department: "Compite", membershipStatus: "active", networking: { messagesEnabled: false, emailNotificationsEnabled: false } };

function cardFixture(overrides: Partial<OwnCardView> = {}): OwnCardView {
  return {
    slug: "ana-ruiz",
    published: true,
    displayName: "Ana Ruiz",
    headline: "Programa en Python",
    bio: "Bio de prueba",
    avatarUrl: null,
    appearance: { accent: "compite" },
    links: [
      { id: "l1", type: "email", label: "Correo", url: "mailto:ana@c3.com.sv", visible: true },
      { id: "l2", type: "website", label: "Sitio", url: "https://ana.dev", visible: true },
      { id: "l3", type: "instagram", label: "Instagram", url: "https://instagram.com/ana", visible: false },
    ],
    ...overrides,
  };
}

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
  async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }) as unknown as Response,
);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderEditor(card = cardFixture(), onDirtyChange = vi.fn()) {
  render(<MemberProfileEditor member={MEMBER} card={card} onDirtyChange={onDirtyChange} />);
  return { onDirtyChange };
}

const preview = () => screen.getByRole("article");
const saveButton = () => screen.getByRole("button", { name: "Guardar cambios" });
const previewLinkNames = () =>
  screen
    .getAllByRole("link")
    .map((link) => link.textContent?.replace("↗", "").trim() ?? "")
    .filter((name) => ["Correo", "Sitio", "Instagram"].includes(name));
const lastPatchBody = () => JSON.parse(String((fetchMock.mock.calls.at(-1) as [string, RequestInit])[1].body));

describe("información personal", () => {
  it("permite editar el cargo y lo muestra en la vista previa, con el área de solo lectura", async () => {
    renderEditor();

    const section = screen.getByRole("region", { name: "Información personal" });
    const position = within(section).getByRole("textbox", { name: "Cargo" });
    expect(position).toHaveValue("Coordinadora");
    expect(within(section).getByText("Compite")).toBeInTheDocument();
    expect(within(section).queryByRole("textbox", { name: "Área" })).not.toBeInTheDocument();

    fireEvent.change(position, { target: { value: "Líder técnica" } });
    expect(within(preview()).getByText("Líder técnica · Compite")).toBeInTheDocument();
    fireEvent.click(saveButton());

    expect(await screen.findByText("Guardado correctamente")).toBeInTheDocument();
    expect(lastPatchBody()).toHaveProperty("position", "Líder técnica");
    expect(lastPatchBody()).not.toHaveProperty("department");
  });

  it("editar el nombre actualiza la vista previa sin llamar al servidor", () => {
    renderEditor();

    fireEvent.change(screen.getByLabelText("Nombre de presentación"), { target: { value: "Anita" } });

    expect(screen.getByRole("heading", { level: 1, name: "Anita" })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("apariencia", () => {
  it("el grupo de acento tiene nombre y cada opción muestra su nombre visible", () => {
    renderEditor();

    const group = screen.getByRole("radiogroup", { name: "Color de acento" });
    expect(within(group).getAllByRole("radio")).toHaveLength(3);
    expect(within(group).getByRole("radio", { name: "Compite" })).toBeChecked();
  });

  it("los tres acentos cambian data-accent de la vista previa", () => {
    renderEditor();

    fireEvent.click(screen.getByRole("radio", { name: "Conecta" }));
    expect(preview()).toHaveAttribute("data-accent", "conecta");

    fireEvent.click(screen.getByRole("radio", { name: "Crea" }));
    expect(preview()).toHaveAttribute("data-accent", "crea");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("teclado", () => {
  it("las opciones de acento y los botones de orden son controles nativos enfocables", () => {
    renderEditor();

    const radios = within(screen.getByRole("radiogroup", { name: "Color de acento" })).getAllByRole("radio");
    radios[1].focus();
    expect(radios[1]).toHaveFocus();

    const subir = screen.getByRole("button", { name: "Subir enlace 2" });
    subir.focus();
    expect(subir).toHaveFocus();
    expect(subir.tagName).toBe("BUTTON");
  });
});

describe("foto", () => {
  it("subir la foto llama a POST /api/me/avatar, muestra el estado y la usa en la vista previa", async () => {
    URL.createObjectURL = vi.fn(() => "blob:vista-previa");
    URL.revokeObjectURL = vi.fn();
    renderEditor();

    fetchMock.mockImplementationOnce(
      async () =>
        ({ ok: true, status: 200, json: async () => ({ ok: true, avatarUrl: "https://r2.example/a.webp" }) }) as unknown as Response,
    );
    fireEvent.change(screen.getByLabelText("Elegir foto"), {
      target: { files: [new File(["jpeg"], "rostro.jpg", { type: "image/jpeg" })] },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Subir foto" }));

    expect(await screen.findByText("Foto guardada.")).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
    expect(url).toBe("/api/me/avatar");
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(FormData);
    // Tras guardar, la vista previa muestra la foto persistida (la URL del servidor), no la local.
    expect(screen.getByRole("img", { name: "Ana Ruiz" })).toHaveAttribute("src", "https://r2.example/a.webp");
  });
});

describe("pie de la vista previa", () => {
  it("usa el pie configurado por C3 y, sin él, el predeterminado", () => {
    const { unmount } = render(
      <MemberProfileEditor
        member={MEMBER}
        card={cardFixture()}
        footer={{ text: "Pie configurado", ctaLabel: "Ir a C3", ctaUrl: "https://c3.com.sv/x", imageUrl: null }}
        onDirtyChange={vi.fn()}
      />,
    );
    expect(document.querySelector(".c3-directorio__pie-texto")).toHaveTextContent("Pie configurado");
    unmount();

    renderEditor();
    expect(document.querySelector(".c3-directorio__pie-texto")).not.toHaveTextContent("Pie configurado");
  });
});

describe("quitar foto", () => {
  it("si el borrado funciona pero la relectura falla, da el borrado por bueno y quita la imagen", async () => {
    renderEditor(cardFixture({ avatarUrl: "https://r2.example/a.webp" }));
    fetchMock
      .mockImplementationOnce(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }) as unknown as Response)
      .mockImplementationOnce(async () => {
        throw new Error("sin red");
      });

    fireEvent.click(screen.getByRole("button", { name: /Quitar foto/ }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, quitar foto" }));

    expect(await screen.findByText("Foto retirada.")).toBeInTheDocument();
    expect(screen.queryByText(/No pudimos quitar la foto/)).toBeNull();
    expect(screen.queryByRole("img", { name: "Ana Ruiz" })).toBeNull();
  });
});

describe("enlaces", () => {
  it("reordenar y ocultar actualiza la vista previa y el payload", async () => {
    renderEditor();
    expect(previewLinkNames()).toEqual(["Correo", "Sitio"]);

    fireEvent.click(screen.getByRole("button", { name: "Subir enlace 2" }));
    expect(previewLinkNames()).toEqual(["Sitio", "Correo"]);

    fireEvent.click(within(screen.getByRole("group", { name: "Enlace 2" })).getByRole("checkbox"));
    expect(previewLinkNames()).toEqual(["Sitio"]);

    fireEvent.click(saveButton());
    expect(await screen.findByText("Guardado correctamente")).toBeInTheDocument();
    const links = lastPatchBody().links as { id: string; visible: boolean }[];
    expect(links.map((link) => [link.id, link.visible])).toEqual([
      ["l2", true],
      ["l1", false],
      ["l3", false],
    ]);
  });

  it("un enlace que no valida bloquea el guardado y marca la fila", () => {
    renderEditor();

    fireEvent.change(within(screen.getByRole("group", { name: "Enlace 1" })).getByLabelText("Correo del enlace"), {
      target: { value: "no-es-correo" },
    });
    fireEvent.click(saveButton());

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText("Revisa los enlaces marcados. No se guardó nada.")).toHaveAttribute("role", "alert");
    expect(within(screen.getByRole("group", { name: "Enlace 1" })).getByRole("alert")).toHaveTextContent(
      "Revisa tipo, etiqueta y dirección",
    );
  });
});

describe("guardado", () => {
  it("guardar envía solo los campos permitidos y confirma", async () => {
    renderEditor();

    fireEvent.change(screen.getByLabelText("Titular"), { target: { value: "Nuevo titular" } });
    fireEvent.click(saveButton());

    expect(await screen.findByText("Guardado correctamente")).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/me");
    expect(init.method).toBe("PATCH");
    expect(Object.keys(lastPatchBody()).sort()).toEqual(OWNER_EDITABLE_FIELDS.filter((field) => field !== "position").sort());
    expect(lastPatchBody().headline).toBe("Nuevo titular");
  });

  it("muestra Cambios sin guardar, luego Guardando… durante el envío", async () => {
    renderEditor();
    fireEvent.change(screen.getByLabelText("Titular"), { target: { value: "Otro" } });
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();

    let finish!: (response: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.click(saveButton());
    expect(await screen.findByText("Guardando…")).toBeInTheDocument();

    await act(async () => finish({ ok: true, status: 200, json: async () => ({ ok: true }) } as unknown as Response));
    expect(await screen.findByText("Guardado correctamente")).toBeInTheDocument();
  });

  it("un error del servidor se muestra inline y los cambios siguen pendientes", async () => {
    renderEditor();
    fetchMock.mockImplementationOnce(
      async () => ({ ok: false, status: 400, json: async () => ({ ok: false, message: "Titular: máximo 120 caracteres." }) }) as unknown as Response,
    );

    fireEvent.change(screen.getByLabelText("Titular"), { target: { value: "x" } });
    fireEvent.click(saveButton());

    expect(await screen.findByRole("alert")).toHaveTextContent("Titular: máximo 120 caracteres.");
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();
  });

  it("avisa al salir solo si hay cambios sin guardar", () => {
    const { onDirtyChange } = renderEditor();

    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);

    fireEvent.change(screen.getByLabelText("Titular"), { target: { value: "Otro" } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });
});

describe("tarjeta pública", () => {
  it("sin publicar avisa y no ofrece Ver mi tarjeta", () => {
    renderEditor(cardFixture({ published: false }));

    expect(screen.getByText("Tu tarjeta aún no es pública; la publica C3")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Ver mi tarjeta" })).not.toBeInTheDocument();
  });

  it("publicada enlaza a la tarjeta pública en una pestaña nueva", () => {
    renderEditor();

    const link = screen.getByRole("link", { name: "Ver mi tarjeta" });
    expect(link).toHaveAttribute("href", expect.stringMatching(/\/directorio\/ana-ruiz$/));
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("Copiar enlace copia la dirección pública", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    renderEditor();

    fireEvent.click(screen.getByRole("button", { name: "Copiar enlace" }));

    expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/directorio\/ana-ruiz$/));
    expect(await screen.findByText("Enlace copiado.")).toBeInTheDocument();
  });
});
