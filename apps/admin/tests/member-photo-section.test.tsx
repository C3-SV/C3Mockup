// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemberPhotoSection } from "@/components/member-photo-section";

/**
 * Foto de un miembro desde su ficha (solo administración): subir y quitar con POST y DELETE de
 * /api/members/[id]/avatar. Sin foto muestra las iniciales; la foto externa, si la hay, se muestra hasta que haya foto propia.
 */

const data = vi.hoisted(() => ({ getToken: vi.fn(async () => "token-admin") }));
vi.mock("@/components/admin-provider", () => ({ useAdminData: () => data }));

const resize = vi.hoisted(() => ({ resizeAvatar: vi.fn(async () => new Blob(["webp"], { type: "image/webp" })) }));
vi.mock("@/lib/image-resize", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/image-resize")>()),
  resizeAvatar: resize.resizeAvatar,
}));

const R2_URL = "https://r2.example/members/m-1/avatar-1.webp";
const EXTERNAL_URL = "https://fotos.example/ana.jpg";

const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
  const url = String(input);
  if (init?.method === "POST") return { ok: true, status: 200, json: async () => ({ ok: true, avatarUrl: R2_URL }) } as unknown as Response;
  if (init?.method === "DELETE") return { ok: true, status: 200, json: async () => ({ ok: true }) } as unknown as Response;
  return { ok: false, status: 500, json: async () => ({ ok: false, message: url }) } as unknown as Response;
});

function renderSection(externalUrl: string | null = null) {
  render(<MemberPhotoSection memberId="m-1" name="Ana Ruiz" externalUrl={externalUrl} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  URL.createObjectURL = vi.fn(() => "blob:vista-previa");
  URL.revokeObjectURL = vi.fn();
});

describe("MemberPhotoSection", () => {
  it("sin foto muestra las iniciales y no ofrece retirar nada", () => {
    renderSection();

    expect(screen.getByText("AR")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Quitar foto" })).not.toBeInTheDocument();
  });

  it("sin foto propia muestra la foto externa como la foto actual", () => {
    renderSection(EXTERNAL_URL);

    expect(screen.getByRole("img", { name: "Foto de Ana Ruiz" })).toHaveAttribute("src", EXTERNAL_URL);
  });

  it("sube la foto con POST multipart a la ruta del miembro y muestra la URL que devuelve", async () => {
    renderSection(EXTERNAL_URL);
    fireEvent.change(screen.getByLabelText("Elegir foto"), {
      target: { files: [new File(["jpeg"], "rostro.jpg", { type: "image/jpeg" })] },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Subir foto" }));

    expect(await screen.findByText("Foto guardada.")).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("/api/members/m-1/avatar");
    expect(init?.method).toBe("POST");
    expect((init?.body as FormData).get("file")).toBeInstanceOf(File);
    expect(screen.getByRole("img", { name: "Foto de Ana Ruiz" })).toHaveAttribute("src", R2_URL);
  });

  it("retira la foto propia con DELETE tras confirmar y vuelve a la foto externa", async () => {
    renderSection(EXTERNAL_URL);
    fireEvent.change(screen.getByLabelText("Elegir foto"), {
      target: { files: [new File(["jpeg"], "rostro.jpg", { type: "image/jpeg" })] },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Subir foto" }));
    await screen.findByText("Foto guardada.");

    fireEvent.click(screen.getByRole("button", { name: "Quitar foto" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, quitar foto" }));

    expect(await screen.findByText("Foto retirada.")).toBeInTheDocument();
    const removal = fetchMock.mock.calls.find(([, init]) => init?.method === "DELETE");
    expect(String(removal?.[0])).toBe("/api/members/m-1/avatar");
    expect(screen.getByRole("img", { name: "Foto de Ana Ruiz" })).toHaveAttribute("src", EXTERNAL_URL);
  });
});
