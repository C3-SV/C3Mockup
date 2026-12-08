"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FiExternalLink } from "react-icons/fi";
import { Badge, Button, Card } from "@c3/ui";
import { createMember, fetchMember, publicMemberUrl, toCreatePayload, toUpdatePayload, updateMember } from "@/lib/admin-members";
import type { AdminFeedback, AdminMemberDetail, MemberDraft } from "@/lib/admin-types";
import { useAdminData } from "./admin-provider";
import { MemberForm } from "./admin-member-form";
import { MemberPhotoSection } from "./member-photo-section";
import { AdminMain, AdminTopbar } from "./admin-shell";
import { ConfirmDialog, ErrorState, InlineFeedback, LoadingSkeleton } from "./admin-primitives";

const idleFeedback: AdminFeedback = { kind: "idle", text: "" };

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Publicación de la tarjeta: separada del formulario, con su propia llamada. Sin membresía activa no se publica. */
function PublishPanel({
  member,
  publishing,
  onPublish,
  onUnpublish,
}: {
  member: AdminMemberDetail;
  publishing: boolean;
  onPublish: () => void;
  onUnpublish: () => void;
}) {
  const published = member.card.published;
  const active = member.membershipStatus === "active";
  const url = publicMemberUrl(member.cardSlug);

  const helper = published
    ? `Visible en ${url}`
    : active
      ? "Borrador: solo se ve en el panel. Publícala para que aparezca en el directorio."
      : "Activa la membresía para publicar la tarjeta.";

  return (
    <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold text-ink">Tarjeta pública</h2>
          <Badge tone={published ? "brand" : "neutral"}>{published ? "Publicada" : "Borrador"}</Badge>
        </div>
        <p className="break-all text-sm text-muted">{helper}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" href={url} target="_blank" rel="noopener noreferrer">
          <FiExternalLink aria-hidden="true" />
          Ver tarjeta
        </Button>
        {published ? (
          <Button variant="secondary" disabled={publishing} onClick={onUnpublish}>
            Despublicar tarjeta
          </Button>
        ) : (
          <Button disabled={publishing || !active} onClick={onPublish}>
            Publicar tarjeta
          </Button>
        )}
      </div>
    </Card>
  );
}

/**
 * Alta y edición de un miembro. Crear deja el borrador y lleva a su ficha; editar guarda los campos del formulario
 * (nunca slug, correo ni publicación) y publicar es un paso aparte.
 */
export function AdminMemberEditorPage({ mode, memberId }: { mode: "create" | "edit"; memberId?: string }) {
  const router = useRouter();
  const { getToken, setFeedback: setGlobalFeedback } = useAdminData();
  const [member, setMember] = useState<AdminMemberDetail | null>(null);
  const [loading, setLoading] = useState(mode === "edit");
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [unpublishOpen, setUnpublishOpen] = useState(false);
  // Cada guardado correcto vuelve a montar el formulario con lo que devolvió el servidor.
  const [version, setVersion] = useState(0);
  const [feedback, setFeedback] = useState<AdminFeedback>(idleFeedback);

  useEffect(() => {
    if (mode !== "edit" || !memberId) {
      return;
    }
    const id = memberId;
    let current = true;

    async function load() {
      try {
        const token = await getToken();
        const { member: loaded } = await fetchMember(token, id);
        if (current) {
          setMember(loaded);
          setLoadError("");
        }
      } catch (error) {
        if (current) {
          setLoadError(errorText(error, "No pudimos cargar el miembro."));
        }
      } finally {
        if (current) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      current = false;
    };
  }, [getToken, mode, memberId, reloadKey]);

  function retryLoad() {
    setLoading(true);
    setLoadError("");
    setReloadKey((key) => key + 1);
  }

  /** Rechaza si el servidor no guarda: el formulario muestra el motivo y conserva lo escrito. */
  async function saveDraft(draft: MemberDraft) {
    setSaving(true);
    setFeedback(idleFeedback);
    try {
      const token = await getToken();
      if (mode === "create") {
        const { member: created } = await createMember(token, toCreatePayload(draft));
        setGlobalFeedback({ kind: "success", text: "Miembro creado como borrador." });
        router.replace(`/admin/members/${encodeURIComponent(created.id)}`);
        return;
      }
      if (!memberId) {
        throw new Error("Falta el identificador del miembro.");
      }
      const { member: updated } = await updateMember(token, memberId, toUpdatePayload(draft));
      setMember(updated);
      setVersion((current) => current + 1);
      setFeedback({ kind: "success", text: "Cambios guardados." });
    } finally {
      setSaving(false);
    }
  }

  async function setPublished(published: boolean) {
    if (!memberId) {
      return;
    }
    setPublishing(true);
    setFeedback(idleFeedback);
    try {
      const token = await getToken();
      const { member: updated } = await updateMember(token, memberId, { published });
      setMember(updated);
      setFeedback({ kind: "success", text: published ? "Tarjeta publicada." : "Tarjeta despublicada." });
    } catch (error) {
      setFeedback({ kind: "error", text: errorText(error, "No pudimos cambiar la publicación.") });
    } finally {
      setPublishing(false);
    }
  }

  const title = mode === "edit" ? member?.fullName || "Miembro" : "Nuevo miembro";

  return (
    <AdminMain>
      <AdminTopbar
        breadcrumbs={[
          { label: "Dashboard", href: "/admin" },
          { label: "Miembros", href: "/admin/members" },
          { label: title },
        ]}
        title={title}
        description={
          mode === "create"
            ? "Se crea como borrador: no aparece en el directorio hasta que lo publiques."
            : "Edita los datos y la tarjeta. Publicarla es un paso aparte."
        }
      />

      <InlineFeedback feedback={feedback} />

      {mode === "edit" && loading ? (
        <Card className="grid gap-3 p-5">
          {Array.from({ length: 3 }).map((_, index) => (
            <LoadingSkeleton key={index} className="h-10" />
          ))}
        </Card>
      ) : mode === "edit" && loadError ? (
        <ErrorState description={loadError} onRetry={retryLoad} />
      ) : (
        <>
          {member ? (
            <PublishPanel
              member={member}
              publishing={publishing}
              onPublish={() => void setPublished(true)}
              onUnpublish={() => setUnpublishOpen(true)}
            />
          ) : null}

          {member ? (
            <MemberPhotoSection memberId={member.id} name={member.fullName} externalUrl={member.card.avatarUrl} />
          ) : null}

          <Card className="p-5 sm:p-6">
            <MemberForm
              key={version}
              mode={mode}
              initialMember={member}
              saving={saving}
              onSubmit={saveDraft}
            />
          </Card>
        </>
      )}

      <ConfirmDialog
        open={unpublishOpen}
        title="Despublicar tarjeta"
        description="La tarjeta dejará de verse en el directorio. Podrás volver a publicarla cuando quieras."
        confirmLabel="Despublicar"
        confirmVariant="danger"
        onCancel={() => setUnpublishOpen(false)}
        onConfirm={() => {
          setUnpublishOpen(false);
          void setPublished(false);
        }}
      />
    </AdminMain>
  );
}
