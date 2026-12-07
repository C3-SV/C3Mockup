"use client";

import { useId, useState, type ChangeEvent } from "react";
import { FiTrash2, FiUpload } from "react-icons/fi";
import { MAX_AVATAR_INPUT_BYTES } from "@c3/config";
import { Button } from "@c3/ui";
import { errorMessage } from "@/lib/admin-me";

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** Mensaje si el archivo no sirve como imagen, o null. El servidor vuelve a comprobar el formato real. */
function checkImageFile(file: { type: string; size: number }): string | null {
  if (!ACCEPTED_TYPES.includes(file.type)) {
    return "Usa una imagen JPEG, PNG o WebP.";
  }
  if (file.size > MAX_AVATAR_INPUT_BYTES) {
    return "La imagen pesa más de 3 MB.";
  }
  return null;
}

type Busy = "idle" | "saving" | "removing";

/**
 * Imagen opcional sin recorte (el pie del directorio). Como la foto de perfil, elegir no guarda: la imagen se guarda al
 * pulsar «Subir imagen». El archivo va tal cual: el servidor lo procesa. Reutilizable para otras imágenes sin recorte.
 */
export function SubidorImagen({
  imageUrl,
  altText,
  onLocalPreview,
  onSave,
  onRemove,
}: {
  /** Imagen ya guardada, o null si no hay. */
  imageUrl: string | null;
  altText: string;
  /** URL local de la imagen preparada, o null cuando no hay ninguna pendiente. */
  onLocalPreview: (url: string | null) => void;
  onSave: (image: File) => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const inputId = useId();
  const [pending, setPending] = useState<{ file: File; url: string } | null>(null);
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

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Vaciar el campo permite volver a elegir el mismo archivo tras un error.
    event.target.value = "";
    if (!file) {
      return;
    }

    const problem = checkImageFile(file);
    if (problem) {
      setMessage("");
      setError(problem);
      return;
    }

    setError("");
    setMessage("");
    if (pending) {
      URL.revokeObjectURL(pending.url);
    }
    const url = URL.createObjectURL(file);
    setPending({ file, url });
    onLocalPreview(url);
    setMessage("Vista previa lista.");
  }

  async function upload() {
    if (!pending) {
      return;
    }
    setBusy("saving");
    setError("");
    setMessage("");
    try {
      await onSave(pending.file);
      dropPending();
      setMessage("Imagen guardada.");
    } catch (caught) {
      setError(errorMessage(caught, "No pudimos guardar la imagen. Inténtalo de nuevo."));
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
      setMessage("Imagen retirada.");
    } catch (caught) {
      setError(errorMessage(caught, "No pudimos quitar la imagen. Inténtalo de nuevo."));
    } finally {
      setBusy("idle");
    }
  }

  const shown = pending?.url ?? imageUrl;
  const disabled = busy !== "idle";

  return (
    <div className="grid gap-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
      {shown ? (
        // Blob local o imagen ya guardada en el bucket: host externo, sin optimizador de imágenes.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={shown} alt={altText} className="h-24 max-w-full rounded-lg bg-subtle object-contain sm:max-w-56" />
      ) : (
        <div aria-hidden="true" className="flex h-24 w-40 items-center justify-center rounded-lg border border-dashed border-line text-xs text-muted">
          Sin imagen
        </div>
      )}

      <div className="grid gap-4">
        <div className="grid gap-1.5">
          <label htmlFor={inputId} className="text-sm font-medium text-ink">
            Elegir imagen
          </label>
          <input
            id={inputId}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={disabled}
            onChange={handleFile}
            className="block w-full text-sm text-ink file:mr-3 file:h-11 file:cursor-pointer file:rounded-lg file:border file:border-line file:bg-surface file:px-4 file:font-semibold file:text-ink file:hover:bg-subtle focus-visible:outline-none file:focus-visible:ring-[3px] file:focus-visible:ring-brand/40"
          />
          <p className="text-xs text-muted">JPEG, PNG o WebP de hasta 3 MB. La imagen se guarda al subirla.</p>
        </div>

        {pending ? (
          <div className="flex flex-wrap gap-2">
            <Button className="h-11" onClick={upload} disabled={disabled}>
              <FiUpload aria-hidden="true" />
              Subir imagen
            </Button>
            <Button variant="ghost" className="h-11" onClick={dropPending} disabled={disabled}>
              Descartar imagen
            </Button>
          </div>
        ) : null}

        {imageUrl ? (
          confirming ? (
            <div role="group" aria-label="Confirmar retirada de la imagen" className="grid gap-3 rounded-lg border border-line bg-subtle p-3">
              <p className="text-sm text-ink">¿Quitar la imagen?</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="danger" className="h-11" onClick={remove} disabled={disabled}>
                  Sí, quitar imagen
                </Button>
                <Button variant="secondary" className="h-11" onClick={() => setConfirming(false)} disabled={disabled}>
                  Cancelar
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="secondary" className="h-11 self-start" onClick={() => setConfirming(true)} disabled={disabled}>
              <FiTrash2 aria-hidden="true" />
              Quitar imagen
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
