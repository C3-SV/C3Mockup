"use client";

import { FiArrowDown, FiArrowUp, FiPlus, FiTrash2 } from "react-icons/fi";
import { Button, Field, Input, Select } from "@c3/ui";
import { linkTypes, MAX_LABEL, MAX_LINKS, type LinkType } from "@c3/config";
import { linkRowError, linkTypeLabels, linkValueField } from "@/lib/admin-members";
import type { CardLinkDraft } from "@/lib/admin-types";

/**
 * Enlaces de una tarjeta. Genérico (valor y cambio) para que la edición propia de Fase 2 lo reutilice. El orden del
 * arreglo es el orden visual. Los errores de cada fila aparecen solo con `showErrors`, es decir, tras intentar guardar.
 */
export function CardLinksEditor({
  value,
  onChange,
  showErrors = false,
}: {
  value: CardLinkDraft[];
  onChange: (next: CardLinkDraft[]) => void;
  showErrors?: boolean;
}) {
  function updateRow(index: number, patch: Partial<CardLinkDraft>) {
    onChange(value.map((row, position) => (position === index ? { ...row, ...patch } : row)));
  }

  function moveRow(index: number, delta: 1 | -1) {
    const target = index + delta;
    if (target < 0 || target >= value.length) {
      return;
    }
    const next = [...value];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  }

  function removeRow(index: number) {
    onChange(value.filter((_, position) => position !== index));
  }

  function addRow() {
    onChange([...value, { id: crypto.randomUUID(), type: "website", label: "", value: "", visible: true }]);
  }

  return (
    <div className="grid gap-3">
      {value.length === 0 ? <p className="text-sm text-muted">Esta tarjeta todavía no tiene enlaces.</p> : null}

      {value.map((row, index) => {
        const number = index + 1;
        const field = linkValueField(row.type);
        const error = showErrors ? linkRowError(row) : null;
        const errorId = `link-error-${row.id}`;

        return (
          <div
            key={row.id}
            role="group"
            aria-label={`Enlace ${number}`}
            className="grid gap-3 rounded-lg border border-line bg-surface p-3 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1.4fr)]"
          >
            <Field label="Tipo">
              <Select value={row.type} onChange={(event) => updateRow(index, { type: event.target.value as LinkType })}>
                {linkTypes.map((type) => (
                  <option key={type} value={type}>
                    {linkTypeLabels[type]}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Etiqueta">
              <Input
                maxLength={MAX_LABEL}
                value={row.label}
                onChange={(event) => updateRow(index, { label: event.target.value })}
              />
            </Field>

            <Field label={field.label} hint={field.hint} error={error ?? undefined} errorId={errorId}>
              <Input
                value={row.value}
                placeholder={field.placeholder}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? errorId : undefined}
                onChange={(event) => updateRow(index, { value: event.target.value })}
              />
            </Field>

            <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-3">
              <label className="inline-flex items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={row.visible}
                  onChange={(event) => updateRow(index, { visible: event.target.checked })}
                  className="h-4 w-4 accent-brand"
                />
                Visible en la tarjeta
              </label>

              <div className="flex items-center gap-1">
                <Button
                  variant="secondary"
                  className="w-10 px-0"
                  aria-label={`Subir enlace ${number}`}
                  disabled={index === 0}
                  onClick={() => moveRow(index, -1)}
                >
                  <FiArrowUp aria-hidden="true" />
                </Button>
                <Button
                  variant="secondary"
                  className="w-10 px-0"
                  aria-label={`Bajar enlace ${number}`}
                  disabled={index === value.length - 1}
                  onClick={() => moveRow(index, 1)}
                >
                  <FiArrowDown aria-hidden="true" />
                </Button>
                <Button
                  variant="danger"
                  className="w-10 px-0"
                  aria-label={`Eliminar enlace ${number}`}
                  onClick={() => removeRow(index)}
                >
                  <FiTrash2 aria-hidden="true" />
                </Button>
              </div>
            </div>
          </div>
        );
      })}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted" aria-live="polite">
          {value.length} de {MAX_LINKS} enlaces
        </p>
        <Button variant="secondary" onClick={addRow} disabled={value.length >= MAX_LINKS}>
          <FiPlus aria-hidden="true" />
          Agregar enlace
        </Button>
      </div>
    </div>
  );
}
