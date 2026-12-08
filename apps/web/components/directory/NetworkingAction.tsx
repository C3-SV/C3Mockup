"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import type { CardActionKind } from "@c3/config";
import { DirectoryIcon } from "@c3/ui/directory";

type Props = { action: CardActionKind; slug: string; displayName: string };

/** Acción interactiva de la tarjeta. Solo la opción de mensaje necesita JS y carga en el sitio público. */
export function NetworkingAction({ action, slug, displayName }: Props) {
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<{ kind: "success" | "error" | "limit"; message: string } | null>(null);
  const idempotency = useRef<{ fingerprint: string; key: string } | null>(null);
  const contactId = useId();
  const messageId = useId();
  const consentId = useId();
  const honeypotId = useId();

  if (action === "save-contact") {
    return (
      <a
        className="c3-directorio__enlace c3-directorio__enlace--primario"
        href={`/api/directorio/${encodeURIComponent(slug)}/contact.vcf`}
      >
        <DirectoryIcon name="save-contact" />
        <span>Guardar contacto</span>
      </a>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const fingerprint = JSON.stringify([data.get("contactInformation"), data.get("message")]);
    if (!idempotency.current || idempotency.current.fingerprint !== fingerprint) {
      idempotency.current = { fingerprint, key: crypto.randomUUID() };
    }
    setSending(true);
    setStatus(null);
    try {
      const response = await fetch(`/api/directorio/${encodeURIComponent(slug)}/connections`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idempotency.current.key },
        body: JSON.stringify({
          contactInformation: data.get("contactInformation"),
          message: data.get("message"),
          consent: data.get("consent") === "on",
          honeypot: data.get("website"),
        }),
      });
      const result = (await response.json().catch(() => null)) as { ok?: boolean; code?: string; message?: string } | null;
      if (response.ok && result?.ok) {
        form.reset();
        idempotency.current = null;
        setStatus({ kind: "success", message: "¡Mensaje enviado! Tu información ha sido compartida correctamente." });
      } else if (response.status === 429) {
        setStatus({ kind: "limit", message: "Has alcanzado el límite de envíos. Inténtalo más tarde." });
      } else {
        setStatus({ kind: "error", message: "No pudimos enviar tu mensaje. Revisa los datos e inténtalo de nuevo." });
      }
    } catch {
      setStatus({ kind: "error", message: "No pudimos enviar tu mensaje. Revisa tu conexión e inténtalo de nuevo." });
    } finally {
      setSending(false);
    }
  }

  return (
    <details id="dejar-un-mensaje" className="c3-directorio__mensaje">
      <summary className="c3-directorio__enlace">
        <DirectoryIcon name="leave-message" />
        <span>Dejar un mensaje</span>
      </summary>
      <form className="c3-directorio__mensaje-form" onSubmit={submit}>
        <p>Deja tu información para {displayName}. La compartiremos con esta persona para que pueda contactarte.</p>
        <label htmlFor={contactId}>¿Quién eres y cómo puedo contactarte?</label>
        <textarea id={contactId} name="contactInformation" required maxLength={300} rows={3} />
        <label htmlFor={messageId}>¿Qué te gustaría decirme?</label>
        <textarea id={messageId} name="message" required maxLength={500} rows={4} />
        <div className="c3-directorio__honeypot" aria-hidden="true">
          <label htmlFor={honeypotId}>Sitio web</label>
          <input id={honeypotId} name="website" tabIndex={-1} autoComplete="off" />
        </div>
        <label className="c3-directorio__consentimiento" htmlFor={consentId}>
          <input id={consentId} type="checkbox" name="consent" required />
          <span>Acepto compartir esta información con el destinatario para que pueda contactarme.</span>
        </label>
        <p className="c3-directorio__privacidad">
          Usaremos estos datos solo para compartir tu mensaje con el destinatario. Consulta el <a href="/privacidad">aviso de privacidad</a>.
        </p>
        {status ? <p role={status.kind === "error" || status.kind === "limit" ? "alert" : "status"}>{status.message}</p> : null}
        <button type="submit" disabled={sending} className="c3-directorio__enviar-mensaje">
          {sending ? "Enviando…" : "Enviar mensaje"}
        </button>
      </form>
    </details>
  );
}
