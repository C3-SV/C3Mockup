// @vitest-environment jsdom
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MAX_LINKS } from "@c3/config";
import { CardLinksEditor } from "@/components/card-links-editor";
import type { CardEntryDraft } from "@/lib/admin-types";

/** Editor de enlaces de la tarjeta: orden visual, máximo, validación por fila y tipo de valor. Componente genérico. */

function Harness({ initial, showErrors = false }: { initial: CardEntryDraft[]; showErrors?: boolean }) {
  const [links, setLinks] = useState(initial);
  return <CardLinksEditor value={links} onChange={setLinks} showErrors={showErrors} />;
}

const row = (id: string, label: string, value: string): CardEntryDraft => ({
  id,
  type: "website",
  label,
  value,
  visible: true,
});

const labelsInOrder = () => screen.getAllByRole("textbox", { name: "Etiqueta" }).map((input) => (input as HTMLInputElement).value);

describe("CardLinksEditor", () => {
  it("agrega, sube, baja y quita enlaces manteniendo el orden visual", () => {
    render(<Harness initial={[row("a", "Primero", "https://a.example.org/"), row("b", "Segundo", "https://b.example.org/")]} />);

    fireEvent.click(screen.getByRole("button", { name: "Agregar enlace" }));
    const third = within(screen.getByRole("group", { name: "Enlace 3" }));
    fireEvent.change(third.getByRole("textbox", { name: "Etiqueta" }), { target: { value: "Tercero" } });
    fireEvent.change(third.getByRole("textbox", { name: "Dirección" }), { target: { value: "https://c.example.org/" } });
    expect(labelsInOrder()).toEqual(["Primero", "Segundo", "Tercero"]);

    fireEvent.click(screen.getByRole("button", { name: "Subir enlace 3" }));
    expect(labelsInOrder()).toEqual(["Primero", "Tercero", "Segundo"]);

    fireEvent.click(screen.getByRole("button", { name: "Bajar enlace 1" }));
    expect(labelsInOrder()).toEqual(["Tercero", "Primero", "Segundo"]);
    expect(screen.getByRole("button", { name: "Subir enlace 1" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Bajar enlace 3" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Eliminar enlace 2" }));
    expect(labelsInOrder()).toEqual(["Tercero", "Segundo"]);
  });

  it("no deja agregar más enlaces que el máximo", () => {
    const full = Array.from({ length: MAX_LINKS }, (_, index) => row(`r${index}`, `Enlace ${index}`, "https://x.example.org/"));
    render(<Harness initial={full} />);

    expect(screen.getByRole("button", { name: "Agregar enlace" })).toBeDisabled();
    expect(screen.getByText(`${MAX_LINKS} de ${MAX_LINKS} enlaces`)).toBeInTheDocument();
  });

  it("ordena y oculta acciones internas junto con enlaces sin campos de URL editables", () => {
    const action: CardEntryDraft = { id: "save", kind: "action", action: "save-contact", visible: true };
    render(<Harness initial={[action, row("web", "Sitio", "https://c3.com.sv")]} />);
    const first = screen.getByRole("group", { name: "Acción 1" });
    expect(within(first).getByText("Acción interna · Guardar contacto")).toBeInTheDocument();
    expect(within(first).queryByRole("textbox")).not.toBeInTheDocument();
    expect(within(first).getByRole("button", { name: "Bajar acción 1" })).toHaveClass("min-h-11", "min-w-11");

    fireEvent.click(within(first).getByRole("checkbox", { name: "Visible en la tarjeta" }));
    fireEvent.click(within(first).getByRole("button", { name: "Bajar acción 1" }));
    expect(screen.getByRole("group", { name: "Enlace 1" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Acción 2" })).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Acción 2" })).getByRole("checkbox", { name: "Visible en la tarjeta" })).not.toBeChecked();
  });

  it("rechaza un enlace javascript: y lo señala en su fila, sin mostrar errores antes de intentar guardar", () => {
    const bad = [row("x", "Web", "javascript:alert(1)")];
    const { rerender } = render(<Harness initial={bad} />);
    expect(screen.queryByText(/Revisa tipo, etiqueta y dirección/)).not.toBeInTheDocument();

    rerender(<Harness initial={bad} showErrors />);
    const group = within(screen.getByRole("group", { name: "Enlace 1" }));
    expect(group.getByText(/Revisa tipo, etiqueta y dirección/)).toBeInTheDocument();
    expect(group.getByRole("textbox", { name: "Dirección" })).toHaveAttribute("aria-invalid", "true");
  });

  it("el valor del enlace cambia de etiqueta según el tipo (correo, número o enlace)", () => {
    render(<Harness initial={[row("c", "Contacto", "")]} />);
    const group = within(screen.getByRole("group", { name: "Enlace 1" }));

    fireEvent.change(group.getByRole("combobox", { name: "Tipo" }), { target: { value: "email" } });
    expect(group.getByRole("textbox", { name: "Correo del enlace" })).toBeInTheDocument();

    fireEvent.change(group.getByRole("combobox", { name: "Tipo" }), { target: { value: "phone" } });
    expect(group.getByRole("textbox", { name: "Número" })).toBeInTheDocument();
  });
});
