"use client";

import { FiArrowDown, FiArrowUp, FiPlus, FiTrash2 } from "react-icons/fi";
import { Button, Field, Input, Select } from "@c3/ui";
import { linkTypes, MAX_CARD_ENTRIES, MAX_LABEL, MAX_LINKS, type CardActionKind, type LinkType } from "@c3/config";
import { cardEntryRowError, linkTypeLabels, linkValueField } from "@/lib/admin-members";
import type { CardEntryDraft } from "@/lib/admin-types";

const ACTION_LABEL: Record<CardActionKind, string> = {
  "save-contact": "Guardar contacto",
  "leave-message": "Dejar un mensaje",
};

/**
 * Enlaces de una tarjeta. Genérico (valor y cambio) para que la edición propia de Fase 2 lo reutilice. El orden del
 * arreglo es el orden visual. Los errores de cada fila aparecen solo con `showErrors`, es decir, tras intentar guardar.
 */
export function CardLinksEditor({
  value,
  onChange,
  showErrors = false,
}: {
  value: CardEntryDraft[];
  onChange: (next: CardEntryDraft[]) => void;
  showErrors?: boolean;
}) {
  function updateRow(index: number, patch: Record<string, unknown>) {
    onChange(value.map((row, position) => (position === index ? { ...row, ...patch } : row)) as CardEntryDraft[]);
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
    if (value.filter((row) => row.kind !== "action").length >= MAX_LINKS || value.length >= MAX_CARD_ENTRIES) return;
    onChange([...value, { id: crypto.randomUUID(), type: "website", label: "", value: "", visible: true }]);
  }

  function addAction(action: CardActionKind) {
    if (value.length >= MAX_CARD_ENTRIES || value.some((row) => row.kind === "action" && row.action === action)) return;
    onChange([...value, { id: `action-${action}`, kind: "action", action, visible: true }]);
  }

  return (
    <div className="grid gap-3">
      {value.length === 0 ? <p className="text-sm text-muted">Esta tarjeta todavía no tiene enlaces.</p> : null}

      {value.map((row, index) => {
        const number = index + 1;
        const action = row.kind === "action";
        const field = action ? null : linkValueField(row.type);
        const error = showErrors ? cardEntryRowError(row) : null;
        const errorId = `link-error-${row.id}`;

        return (
          <div
            key={row.id}
            role="group"
            aria-label={`${action ? "Acción" : "Enlace"} ${number}`}
            className="grid gap-3 rounded-lg border border-line bg-surface p-3 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1.4fr)]"
          >
            {action ? (
              <p className="text-sm font-medium text-ink md:col-span-3">Acción interna · {ACTION_LABEL[row.action]}</p>
            ) : (
              <>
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

                <Field label={field!.label} hint={field!.hint} error={error ?? undefined} errorId={errorId}>
                  <Input
                    value={row.value}
                    placeholder={field!.placeholder}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? errorId : undefined}
                    onChange={(event) => updateRow(index, { value: event.target.value })}
                  />
                </Field>
              </>
            )}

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
                  className="h-11 min-h-11 w-11 min-w-11 px-0"
                  aria-label={`Subir ${action ? "acción" : "enlace"} ${number}`}
                  disabled={index === 0}
                  onClick={() => moveRow(index, -1)}
                >
                  <FiArrowUp aria-hidden="true" />
                </Button>
                <Button
                  variant="secondary"
                  className="h-11 min-h-11 w-11 min-w-11 px-0"
                  aria-label={`Bajar ${action ? "acción" : "enlace"} ${number}`}
                  disabled={index === value.length - 1}
                  onClick={() => moveRow(index, 1)}
                >
                  <FiArrowDown aria-hidden="true" />
                </Button>
                <Button
                  variant="danger"
                  className="h-11 min-h-11 w-11 min-w-11 px-0"
                  aria-label={`Eliminar ${action ? "acción" : "enlace"} ${number}`}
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
          {value.filter((row) => row.kind !== "action").length} de {MAX_LINKS} enlaces
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={addRow} disabled={value.length >= MAX_CARD_ENTRIES || value.filter((row) => row.kind !== "action").length >= MAX_LINKS}>
          <FiPlus aria-hidden="true" />
          Agregar enlace
          </Button>
          <Button variant="secondary" onClick={() => addAction("save-contact")} disabled={value.length >= MAX_CARD_ENTRIES || value.some((row) => row.kind === "action" && row.action === "save-contact")}>
            <FiPlus aria-hidden="true" /> Guardar contacto
          </Button>
          <Button variant="secondary" onClick={() => addAction("leave-message")} disabled={value.length >= MAX_CARD_ENTRIES || value.some((row) => row.kind === "action" && row.action === "leave-message")}>
            <FiPlus aria-hidden="true" /> Dejar un mensaje
          </Button>
        </div>
      </div>
    </div>
  );
}
