"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { Button, Card, Field, Input, Textarea, cn } from "@c3/ui";
import type { DirectoryCardFooter } from "@c3/ui/directory";
import { lineKeys, MAX_BIO, MAX_HEADLINE, MAX_NAME, type LineKey } from "@c3/config";
import { fetchMe } from "@/lib/admin-api";
import { lineLabels } from "@/lib/admin-analytics";
import {
  errorMessage,
  isSameDraft,
  removeOwnAvatar,
  saveOwnCard,
  toOwnDraft,
  toPreviewCard,
  uploadOwnAvatar,
  type OwnCardDraft,
} from "@/lib/admin-me";
import { cardEntryRowError } from "@/lib/admin-members";
import type { OwnCardView, OwnMemberView } from "@/lib/admin-types";
import { useAdminData } from "./admin-provider";
import { AvatarUploader } from "./avatar-uploader";
import { CardLinksEditor } from "./card-links-editor";
import { MemberProfilePreview } from "./member-profile-preview";

/** Círculo de color de cada línea. Usa los tokens del DS, sin valores sueltos. */
const SWATCH: Record<LineKey, string> = {
  compite: "bg-[var(--c3-compite)]",
  crea: "bg-[var(--c3-crea)]",
  conecta: "bg-[var(--c3-conecta)]",
};

/**
 * Objetivos táctiles de 44 px dentro del editor de enlaces, sin tocar el componente compartido. El casilla vuelve a su
 * tamaño porque su selector es más específico que el del resto.
 */
const LINKS_TOUCH =
  "[&_button]:h-11 [&_button]:min-w-11 [&_input]:h-11 [&_select]:h-11 [&_input[type=checkbox]]:h-4 [&_label]:min-h-11";

type Status = { kind: "idle" | "saved" | "error"; text: string };

function Section({ title, children }: { title: string; children: ReactNode }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId}>
      <Card className="grid gap-5 p-5 sm:p-6">
        <h2 id={titleId} className="text-base font-semibold text-ink">
          {title}
        </h2>
        {children}
      </Card>
    </section>
  );
}

/**
 * Editor de /mi-perfil. Guarda solo con «Guardar cambios» (texto, enlaces y acento); la foto se guarda al subirla. La
 * vista previa se alimenta del borrador: cada cambio se ve al instante, sin llamadas al servidor.
 */
export function MemberProfileEditor({
  member,
  card,
  footer,
  onDirtyChange,
}: {
  member: OwnMemberView;
  card: OwnCardView;
  /** Pie público configurado por C3, para la vista previa. */
  footer?: DirectoryCardFooter;
  /** Avisa a la página para que confirme antes de salir con cambios sin guardar. */
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { getToken } = useAdminData();
  const groupId = useId();
  const accentLabelId = useId();
  const [committed, setCommitted] = useState<OwnCardDraft>(() => toOwnDraft(card, member));
  const [draft, setDraft] = useState<OwnCardDraft>(() => toOwnDraft(card, member));
  const [avatarUrl, setAvatarUrl] = useState(card.avatarUrl);
  const [localPhoto, setLocalPhoto] = useState<string | null>(null);
  const [showLinkErrors, setShowLinkErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: "idle", text: "" });

  const dirty = !isSameDraft(draft, committed);

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  useEffect(() => {
    if (!dirty) {
      return;
    }
    function warnBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [dirty]);

  function edit(patch: Partial<OwnCardDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
  }

  async function save() {
    setShowLinkErrors(true);
    if (draft.links.some((row) => cardEntryRowError(row) !== null)) {
      setStatus({ kind: "error", text: "Revisa los enlaces marcados. No se guardó nada." });
      return;
    }

    const sent = draft;
    setSaving(true);
    setStatus({ kind: "idle", text: "" });
    try {
      await saveOwnCard(await getToken(), sent, committed.position);
      setCommitted(sent);
      setStatus({ kind: "saved", text: "Guardado correctamente" });
    } catch (caught) {
      setStatus({ kind: "error", text: errorMessage(caught, "No pudimos guardar los cambios. Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  }

  async function savePhoto(image: Blob) {
    const uploaded = await uploadOwnAvatar(await getToken(), image);
    setAvatarUrl(uploaded.avatarUrl);
  }

  async function removePhoto() {
    await removeOwnAvatar(await getToken());
    // La URL externa de compatibilidad, si existe, sigue visible: se vuelve a leer la tarjeta para mostrar lo real.
    // Si la relectura falla, el borrado ya ocurrió: se da por bueno y se queda sin foto (la URL externa, si hay, reaparece al recargar).
    try {
      const { card: refreshed } = await fetchMe(await getToken());
      setAvatarUrl(refreshed?.avatarUrl ?? null);
    } catch {
      setAvatarUrl(null);
    }
  }

  const previewCard = toPreviewCard(draft, member, { slug: card.slug, avatarUrl: localPhoto ?? avatarUrl });
  const statusText = saving ? "Guardando…" : dirty ? "Cambios sin guardar" : status.kind === "saved" ? status.text : "";

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start">
      <div className="grid min-w-0 gap-6">
        <Section title="Información personal">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Cargo">
              <Input
                maxLength={MAX_NAME}
                className="h-11"
                value={draft.position}
                onChange={(event) => edit({ position: event.target.value })}
              />
            </Field>
            <dl className="space-y-1">
              <dt className="text-sm font-medium text-ink">Área</dt>
              <dd className="text-sm text-ink">{member.department}</dd>
              <dd className="text-xs text-muted">C3 gestiona el área</dd>
            </dl>
          </div>

          <Field label="Nombre de presentación" hint={`${draft.displayName.length} de ${MAX_NAME} caracteres`}>
            <Input
              maxLength={MAX_NAME}
              className="h-11"
              value={draft.displayName}
              onChange={(event) => edit({ displayName: event.target.value })}
            />
          </Field>

          <Field label="Titular" hint={`${draft.headline.length} de ${MAX_HEADLINE} caracteres`}>
            <Input
              maxLength={MAX_HEADLINE}
              className="h-11"
              value={draft.headline}
              onChange={(event) => edit({ headline: event.target.value })}
            />
          </Field>

          <Field label="Biografía" hint={`${draft.bio.length} de ${MAX_BIO} caracteres`}>
            <Textarea maxLength={MAX_BIO} value={draft.bio} onChange={(event) => edit({ bio: event.target.value })} />
          </Field>
        </Section>

        <Section title="Enlaces">
          <div className={LINKS_TOUCH}>
            <CardLinksEditor value={draft.links} onChange={(links) => edit({ links })} showErrors={showLinkErrors} />
          </div>
        </Section>

        <Section title="Apariencia">
          <div className="grid gap-2">
            <span id={accentLabelId} className="text-sm font-medium text-ink">
              Color de acento
            </span>
            <div role="radiogroup" aria-labelledby={accentLabelId} className="flex flex-wrap gap-2">
              {lineKeys.map((line) => {
                const active = draft.accent === line;
                return (
                  <label
                    key={line}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-3 rounded-lg border px-3 text-sm font-medium text-ink",
                      active ? "border-brand bg-brand-soft" : "border-line bg-surface",
                    )}
                  >
                    <input
                      type="radio"
                      name={groupId}
                      value={line}
                      checked={active}
                      onChange={() => edit({ accent: line })}
                      className="h-4 w-4 accent-brand"
                    />
                    <span aria-hidden="true" className={cn("h-5 w-5 rounded-full", SWATCH[line])} />
                    {lineLabels[line]}
                  </label>
                );
              })}
            </div>
          </div>
        </Section>

        <Section title="Foto">
          <AvatarUploader
            photoUrl={avatarUrl}
            name={draft.displayName.trim() || member.fullName}
            onLocalPreview={setLocalPhoto}
            onSave={savePhoto}
            onRemove={removePhoto}
          />
        </Section>

        <div className="sticky bottom-0 z-10 grid gap-2 border-t border-line bg-surface py-3">
          {status.kind === "error" ? (
            <p role="alert" className="text-sm font-medium text-danger">
              {status.text}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p aria-live="polite" className="text-sm text-muted">
              {statusText}
            </p>
            <Button className="h-11" onClick={save} disabled={!dirty || saving}>
              Guardar cambios
            </Button>
          </div>
        </div>
      </div>

      <div className="lg:sticky lg:top-6">
        <MemberProfilePreview card={previewCard} published={card.published} footer={footer} />
      </div>
    </div>
  );
}
