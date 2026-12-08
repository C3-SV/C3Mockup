"use client";

import { useState } from "react";
import { DirectoryIcon } from "@c3/ui/directory";

export function DirectoryShareButton({ displayName, url }: { displayName: string; url: string }) {
  const [status, setStatus] = useState("");

  async function share() {
    setStatus("");
    try {
      if (navigator.share) {
        await navigator.share({ title: `${displayName} · C3`, text: `Conoce la tarjeta de ${displayName} en C3.`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setStatus("Enlace copiado.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setStatus("No pudimos copiar el enlace. Puedes copiarlo desde la barra de direcciones.");
    }
  }

  return (
    <div>
      <button type="button" onClick={share} className="c3-directorio__compartir">
        <DirectoryIcon name="share" />
        <span>Compartir tarjeta</span>
      </button>
      {status ? <span role="status" className="c3-directorio__share-status">{status}</span> : null}
    </div>
  );
}
