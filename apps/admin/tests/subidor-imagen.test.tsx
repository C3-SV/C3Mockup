// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SubidorImagen } from "@/components/subidor-imagen";

/** Imagen sin recorte (pie del directorio): validación de tipo y tamaño, vista previa local y guardado al subir. */

const MAX_BYTES = 3 * 1024 * 1024;

function renderSubidor(overrides: Partial<Parameters<typeof SubidorImagen>[0]> = {}) {
  const props = {
    imageUrl: null as string | null,
    altText: "Imagen del pie",
    onLocalPreview: vi.fn(),
    onSave: vi.fn(async () => undefined),
    onRemove: vi.fn(async () => undefined),
    ...overrides,
  };
  render(<SubidorImagen {...props} />);
  return props;
}

function pickFile(file: File) {
  fireEvent.change(screen.getByLabelText("Elegir imagen"), { target: { files: [file] } });
}

beforeEach(() => {
  vi.clearAllMocks();
  URL.createObjectURL = vi.fn(() => "blob:vista-previa");
  URL.revokeObjectURL = vi.fn();
});

describe("SubidorImagen", () => {
  it("rechaza un archivo que no es JPEG, PNG o WebP y no prepara nada", async () => {
    const props = renderSubidor();
    pickFile(new File(["texto"], "nota.gif", { type: "image/gif" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Usa una imagen JPEG, PNG o WebP.");
    expect(props.onLocalPreview).not.toHaveBeenCalled();
  });

  it("rechaza una imagen de más de 3 MB, el máximo que acepta el servidor", async () => {
    const props = renderSubidor();
    pickFile(new File([new Uint8Array(MAX_BYTES + 1)], "grande.png", { type: "image/png" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("La imagen pesa más de 3 MB.");
    expect(props.onSave).not.toHaveBeenCalled();
  });

  it("muestra la vista previa local y guarda el archivo tal cual solo al pulsar Subir imagen", async () => {
    const props = renderSubidor();
    const file = new File(["png"], "pie.png", { type: "image/png" });
    pickFile(file);

    expect(await screen.findByRole("button", { name: "Subir imagen" })).toBeInTheDocument();
    expect(props.onLocalPreview).toHaveBeenLastCalledWith("blob:vista-previa");
    expect(props.onSave).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Subir imagen" }));

    expect(props.onSave).toHaveBeenCalledWith(file);
    expect(await screen.findByText("Imagen guardada.")).toBeInTheDocument();
  });

  it("muestra la imagen guardada y permite retirarla tras confirmar", async () => {
    const props = renderSubidor({ imageUrl: "https://r2.example/brand/directory/a.webp" });

    expect(screen.getByRole("img", { name: "Imagen del pie" })).toHaveAttribute(
      "src",
      "https://r2.example/brand/directory/a.webp",
    );

    fireEvent.click(screen.getByRole("button", { name: "Quitar imagen" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, quitar imagen" }));

    expect(props.onRemove).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Imagen retirada.")).toBeInTheDocument();
  });

  it("sin imagen no ofrece retirar nada", () => {
    renderSubidor();

    expect(screen.queryByRole("button", { name: "Quitar imagen" })).not.toBeInTheDocument();
  });
});
