// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AvatarUploader } from "@/components/avatar-uploader";

/** Foto propia: validación previa, vista previa local, guardado explícito al subir y retirada con confirmación. */

const resize = vi.hoisted(() => ({ resizeAvatar: vi.fn(async () => new Blob(["webp"], { type: "image/webp" })) }));
vi.mock("@/lib/image-resize", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/image-resize")>()),
  resizeAvatar: resize.resizeAvatar,
}));

function renderUploader(overrides: Partial<Parameters<typeof AvatarUploader>[0]> = {}) {
  const props = {
    photoUrl: null as string | null,
    name: "Ana Ruiz",
    onLocalPreview: vi.fn(),
    onSave: vi.fn(async () => undefined),
    onRemove: vi.fn(async () => undefined),
    ...overrides,
  };
  render(<AvatarUploader {...props} />);
  return props;
}

function pickFile(file: File) {
  fireEvent.change(screen.getByLabelText("Elegir foto"), { target: { files: [file] } });
}

const jpeg = () => new File(["jpeg"], "rostro.jpg", { type: "image/jpeg" });

beforeEach(() => {
  vi.clearAllMocks();
  URL.createObjectURL = vi.fn(() => "blob:vista-previa");
  URL.revokeObjectURL = vi.fn();
});

describe("AvatarUploader", () => {
  it("sin foto muestra las iniciales del nombre", () => {
    renderUploader();

    expect(screen.getByText("AR")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Quitar foto" })).not.toBeInTheDocument();
  });

  it("rechaza un archivo que no es imagen y no prepara nada", async () => {
    const props = renderUploader();
    pickFile(new File(["texto"], "nota.txt", { type: "text/plain" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Usa una imagen JPEG, PNG o WebP.");
    expect(resize.resizeAvatar).not.toHaveBeenCalled();
    expect(props.onLocalPreview).not.toHaveBeenCalled();
  });

  it("prepara la vista previa local y solo guarda al pulsar Subir foto", async () => {
    const props = renderUploader();
    pickFile(jpeg());

    expect(await screen.findByRole("button", { name: "Subir foto" })).toBeInTheDocument();
    expect(props.onLocalPreview).toHaveBeenLastCalledWith("blob:vista-previa");
    expect(screen.getByText("La foto se guarda al subirla.")).toBeInTheDocument();
    expect(props.onSave).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Subir foto" }));

    expect(props.onSave).toHaveBeenCalledWith(expect.any(Blob));
    expect(await screen.findByText("Foto guardada.")).toBeInTheDocument();
    expect(props.onLocalPreview).toHaveBeenLastCalledWith(null);
  });

  it("un error del servidor al subir se muestra y conserva la vista previa", async () => {
    const props = renderUploader({ onSave: vi.fn(async () => Promise.reject(new Error("La imagen pesa más de 3 MB."))) });
    pickFile(jpeg());
    fireEvent.click(await screen.findByRole("button", { name: "Subir foto" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("La imagen pesa más de 3 MB.");
    expect(screen.getByRole("button", { name: "Subir foto" })).toBeInTheDocument();
    expect(props.onLocalPreview).not.toHaveBeenLastCalledWith(null);
  });

  it("quitar la foto pide confirmación antes de borrarla", () => {
    const props = renderUploader({ photoUrl: "https://r2.example/members/m/avatar-1.webp" });

    fireEvent.click(screen.getByRole("button", { name: "Quitar foto" }));
    expect(props.onRemove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Sí, quitar foto" }));
    expect(props.onRemove).toHaveBeenCalledTimes(1);
  });

  it("cancelar la confirmación no quita la foto", () => {
    const props = renderUploader({ photoUrl: "https://r2.example/members/m/avatar-1.webp" });

    fireEvent.click(screen.getByRole("button", { name: "Quitar foto" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(props.onRemove).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Sí, quitar foto" })).not.toBeInTheDocument();
  });
});
