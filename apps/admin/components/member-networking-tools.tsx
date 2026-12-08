"use client";

import { useState } from "react";
import { Button, Card } from "@c3/ui";
import type { OwnMemberView } from "@/lib/admin-types";
import { fetchAdminApi } from "@/lib/admin-api";
import { useAdminData } from "./admin-provider";

/** Preferencias y QR de la tarjeta propia; la codificación solo se carga al pedirlo. */
export function MemberNetworkingTools({ member, slug }: { member: OwnMemberView; slug: string }) {
  const { getToken } = useAdminData();
  const [networking, setNetworking] = useState(member.networking);
  const [svg, setSvg] = useState("");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const publicUrl = `https://c3.com.sv/directorio/${encodeURIComponent(slug)}`;

  async function update(patch: Partial<OwnMemberView["networking"]>) {
    setSaving(true);
    setStatus("");
    try {
      const result = await fetchAdminApi<{ ok: true; networking: OwnMemberView["networking"] }>(
        "/api/me/networking", await getToken(), { method: "PATCH", body: JSON.stringify(patch) },
      );
      setNetworking(result.networking);
      setStatus("Preferencias guardadas.");
    } catch {
      setStatus("No pudimos guardar tus preferencias. Inténtalo de nuevo.");
    } finally {
      setSaving(false);
    }
  }

  async function makeQr() {
    setStatus("");
    try {
      const { renderDirectoryQrSvg } = await import("@/lib/directory-qr");
      setSvg(renderDirectoryQrSvg(publicUrl));
    } catch {
      setStatus("No pudimos generar el código QR.");
    }
  }

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setStatus("Enlace copiado.");
    } catch {
      setStatus("No pudimos copiar el enlace. Puedes copiarlo manualmente.");
    }
  }

  function downloadSvg() {
    if (!svg) return;
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `directorio-c3-${slug}.svg`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function downloadPng() {
    if (!svg) return;
    let sourceUrl = "";
    let downloadUrl = "";
    try {
      sourceUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      const image = new Image();
      image.src = sourceUrl;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 512;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas is unavailable");
      context.imageSmoothingEnabled = false;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG encoding failed")), "image/png"));
      downloadUrl = URL.createObjectURL(png);
      const anchor = document.createElement("a");
      anchor.href = downloadUrl;
      anchor.download = `directorio-c3-${slug}.png`;
      anchor.click();
    } catch {
      setStatus("No pudimos descargar el QR como PNG.");
    } finally {
      if (sourceUrl) window.setTimeout(() => URL.revokeObjectURL(sourceUrl), 1000);
      if (downloadUrl) window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    }
  }

  return (
    <div className="grid gap-6">
      <Card className="grid gap-4 p-5 sm:p-6">
        <h2 className="text-base font-semibold text-ink">Conexiones</h2>
        <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
          <input type="checkbox" checked={networking.messagesEnabled} disabled={saving || member.membershipStatus !== "active"}
            onChange={(event) => void update({ messagesEnabled: event.target.checked })} />
          Permitir que te dejen mensajes desde tu tarjeta
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
          <input type="checkbox" checked={networking.emailNotificationsEnabled} disabled={saving || !networking.messagesEnabled}
            onChange={(event) => void update({ emailNotificationsEnabled: event.target.checked })} />
          Avisarme por correo cuando llegue un mensaje
        </label>
        <p className="text-sm text-muted">Los mensajes aparecen en tu bandeja privada y se eliminan después de 180 días.</p>
        <Button href="/mi-perfil/conexiones" variant="secondary" className="min-h-11 justify-self-start">Ver mis conexiones</Button>
      </Card>

      <Card className="grid gap-4 p-5 sm:p-6">
        <h2 className="text-base font-semibold text-ink">Compartir tarjeta</h2>
        <p className="break-all text-sm text-muted">{publicUrl}</p>
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" className="min-h-11" onClick={() => void copyUrl()}>Copiar enlace</Button>
          <Button variant="secondary" className="min-h-11" onClick={() => void makeQr()}>
            {svg ? "Actualizar QR" : "Mostrar código QR"}
          </Button>
        </div>
        {svg ? (
          <div className="grid justify-items-start gap-3">
            {/* SVG local, generado bajo demanda; no se envía la URL a un servicio externo. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`data:image/svg+xml,${encodeURIComponent(svg)}`} alt={`Código QR para ${publicUrl}`} width="220" height="220" />
            <Button variant="ghost" className="min-h-11" onClick={downloadSvg}>Descargar QR en SVG</Button>
            <Button variant="ghost" className="min-h-11" onClick={() => void downloadPng()}>Descargar QR en PNG</Button>
          </div>
        ) : null}
      </Card>
      <p role="status" aria-live="polite" className="text-sm text-muted">{status}</p>
    </div>
  );
}
