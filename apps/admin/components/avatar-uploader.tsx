"use client";

import { useId, useState, type ChangeEvent } from "react";
import { FiTrash2, FiUpload } from "react-icons/fi";
import { Button } from "@c3/ui";
import { errorMessage } from "@/lib/admin-me";
import { memberInitials } from "@/lib/admin-members";
import { checkAvatarFile, resizeAvatar } from "@/lib/image-resize";

type Busy = "idle" | "preparing" | "saving" | "removing";

/**
 * Foto de la tarjeta. Elegir y preparar no guarda nada: la foto se guarda solo al pulsar «Subir foto». La vista previa
 * local se comunica con `onLocalPreview` para que la tarjeta de la vista previa la muestre antes de subirla.
 */
export function AvatarUploader({
  photoUrl,
  name,
  onLocalPreview,
  onSave,
  onRemove,
}: {
  /** Foto ya guardada, o null si la tarjeta no tiene. */
  photoUrl: string | null;
  name: string;
  /** URL local de la foto preparada, o null cuando no hay ninguna pendiente. */
  onLocalPreview: (url: string | null) => void;
  onSave: (image: Blob) => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const inputId = useId();
  const [pending, setPending] = useState<{ image: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState<Busy>("idle");
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function dropPending() {
    if (pending) {
      onLocalPreview(null);
      URL.revokeObjectURL(pending.url);
      setPending(null);
    }
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Vaciar el campo permite volver a elegir el mismo archivo tras un error.
    event.target.value = "";
    if (!file) {
      return;
    }

    const problem = checkAvatarFile(file);
    if (problem) {
      setMessage("");
      setError(problem);
      return;
    }

    setError("");
    setMessage("");
    setBusy("preparing");
    try {
      const image = await resizeAvatar(file);
      if (pending) {
        URL.revokeObjectURL(pending.url);
      }
      const url = URL.createObjectURL(image);
      setPending({ image, url });
      onLocalPreview(url);
      setMessage("Vista previa lista.");
    } catch (caught) {
      setError(errorMessage(caught, "No pudimos preparar la imagen. Prueba con otra."));
    } finally {
      setBusy("idle");
    }
  }

  async function upload() {
    if (!pending) {
      return;
    }
    setBusy("saving");
    setError("");
    setMessage("");
    try {
      await onSave(pending.image);
      dropPending();
      setMessage("Foto guardada.");
    } catch (caught) {
      setError(errorMessage(caught, "No pudimos guardar la foto. Inténtalo de nuevo."));
    } finally {
      setBusy("idle");
    }
  }

  async function remove() {
    setBusy("removing");
    setError("");
    setMessage("");
    try {
      await onRemove();
      setConfirming(false);
      setMessage("Foto retirada.");
    } catch (caught) {
      setError(errorMessage(caught, "No pudimos quitar la foto. Inténtalo de nuevo."));
    } finally {
      setBusy("idle");
    }
  }

  const shown = pending?.url ?? photoUrl;
  const disabled = busy !== "idle";

  return (
    <div className="grid gap-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
      {shown ? (
        // Blob local o foto ya guardada en el bucket: host externo, sin optimizador de imágenes.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={shown} alt={`Foto de ${name}`} width={112} height={112} className="h-28 w-28 rounded-full object-cover" />
      ) : (
        <span
          aria-hidden="true"
          className="flex h-28 w-28 items-center justify-center rounded-full bg-brand-soft text-2xl font-semibold text-brand"
        >
          {memberInitials(name)}
        </span>
      )}

      <div className="grid gap-4">
        <div className="grid gap-1.5">
          <label htmlFor={inputId} className="text-sm font-medium text-ink">
            Elegir foto
          </label>
          <input
            id={inputId}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={disabled}
            onChange={handleFile}
            className="block w-full text-sm text-ink file:mr-3 file:h-11 file:cursor-pointer file:rounded-lg file:border file:border-line file:bg-surface file:px-4 file:font-semibold file:text-ink file:hover:bg-subtle focus-visible:outline-none file:focus-visible:ring-[3px] file:focus-visible:ring-brand/40"
          />
          <p className="text-xs text-muted">JPEG, PNG o WebP de hasta 10 MB. La reducimos en tu navegador.</p>
          <p className="text-xs font-medium text-ink">La foto se guarda al subirla.</p>
        </div>

        {pending ? (
          <div className="flex flex-wrap gap-2">
            <Button className="h-11" onClick={upload} disabled={disabled}>
              <FiUpload aria-hidden="true" />
              Subir foto
            </Button>
            <Button variant="ghost" className="h-11" onClick={dropPending} disabled={disabled}>
              Descartar foto
            </Button>
          </div>
        ) : null}

        {photoUrl ? (
          confirming ? (
            <div role="group" aria-label="Confirmar retirada de la foto" className="grid gap-3 rounded-lg border border-line bg-subtle p-3">
              <p className="text-sm text-ink">¿Quitar tu foto de la tarjeta?</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="danger" className="h-11" onClick={remove} disabled={disabled}>
                  Sí, quitar foto
                </Button>
                <Button variant="secondary" className="h-11" onClick={() => setConfirming(false)} disabled={disabled}>
                  Cancelar
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="secondary" className="h-11 self-start" onClick={() => setConfirming(true)} disabled={disabled}>
              <FiTrash2 aria-hidden="true" />
              Quitar foto
            </Button>
          )
        ) : null}

        <p aria-live="polite" className="text-sm text-muted">
          {message}
        </p>
        {error ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
