"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card } from "@c3/ui";
import {
  deleteOwnConnectionApi,
  fetchOwnConnections,
  markOwnConnectionReadApi,
  type OwnConnectionView,
} from "@/lib/admin-api";
import { useAdminData } from "./admin-provider";
import { AdminMain, AdminTopbar } from "./admin-shell";
import { EmptyState, ErrorState, LoadingSkeleton } from "./admin-primitives";

/** Bandeja privada de conexiones. Sin refresco en segundo plano; carga páginas de 20 mensajes. */
export function MemberConnectionsPage() {
  const { getToken } = useAdminData();
  const [messages, setMessages] = useState<OwnConnectionView[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [workingId, setWorkingId] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const load = useCallback(async (cursor?: string) => {
    setLoading(true);
    setError("");
    try {
      const result = await fetchOwnConnections(await getToken(), cursor);
      setMessages((current) => cursor ? [...current, ...result.messages] : result.messages);
      setNextCursor(result.nextCursor);
    } catch {
      setError("No pudimos cargar tus conexiones.");
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const result = await fetchOwnConnections(await getToken());
        if (active) {
          setMessages(result.messages);
          setNextCursor(result.nextCursor);
        }
      } catch {
        if (active) setError("No pudimos cargar tus conexiones.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [getToken]);

  async function markRead(message: OwnConnectionView) {
    setWorkingId(message.id);
    setStatus("");
    try {
      await markOwnConnectionReadApi(await getToken(), message.id);
      setMessages((items) => items.map((item) => item.id === message.id ? { ...item, readAt: new Date().toISOString() } : item));
    } catch {
      setStatus("No pudimos marcar el mensaje como leído.");
    } finally { setWorkingId(""); }
  }

  async function remove(message: OwnConnectionView) {
    if (!window.confirm("¿Eliminar este mensaje de forma permanente?")) return;
    setWorkingId(message.id);
    setStatus("");
    try {
      await deleteOwnConnectionApi(await getToken(), message.id);
      setMessages((items) => items.filter((item) => item.id !== message.id));
      setStatus("Mensaje eliminado.");
    } catch {
      setStatus("No pudimos eliminar el mensaje.");
    } finally { setWorkingId(""); }
  }

  const unread = messages.filter((message) => !message.readAt).length;

  return (
    <AdminMain>
      <AdminTopbar
        breadcrumbs={[{ label: "Mi espacio" }, { label: "Mis conexiones" }]}
        title="Mis conexiones"
        description={unread > 0 ? `${unread} ${unread === 1 ? "mensaje nuevo" : "mensajes nuevos"} sin leer.` : undefined}
      />
      <p className="text-sm text-muted">Los mensajes y la información que comparten contigo se eliminan después de 180 días.</p>
      {error ? <ErrorState description={error} onRetry={() => void load()} /> : null}
      {loading && messages.length === 0 ? <Card className="grid gap-3 p-6"><LoadingSkeleton className="h-24 w-full" /></Card> : null}
      {!loading && messages.length === 0 && !error ? <EmptyState title="Todavía no has recibido conexiones" description="Comparte tu tarjeta para comenzar a conectar." /> : null}
      <div className="grid gap-4">
        {messages.map((message) => (
          <Card key={message.id} className="grid gap-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">{message.readAt ? "Mensaje recibido" : <Badge tone="brand">Nuevo</Badge>}</h2>
              <time className="text-xs text-muted" dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString("es-SV")}</time>
            </div>
            <div className="grid gap-2">
              <h3 className="text-sm font-semibold text-ink">Información de contacto</h3>
              <p className="whitespace-pre-wrap break-words text-sm text-ink">{message.contactInformation}</p>
              <Button variant="ghost" className="min-h-11 justify-self-start" onClick={() => {
                void navigator.clipboard.writeText(message.contactInformation)
                  .then(() => setStatus("Información de contacto copiada."))
                  .catch(() => setStatus("No pudimos copiar la información de contacto."));
              }}>Copiar información de contacto</Button>
            </div>
            <div className="grid gap-2">
              <h3 className="text-sm font-semibold text-ink">Mensaje</h3>
              <p className="whitespace-pre-wrap break-words text-sm text-ink">{message.message}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              {!message.readAt ? <Button variant="secondary" className="min-h-11" disabled={workingId === message.id} onClick={() => void markRead(message)}>Marcar como leído</Button> : null}
              <Button variant="ghost" className="min-h-11" disabled={workingId === message.id} onClick={() => void remove(message)}>Eliminar</Button>
            </div>
          </Card>
        ))}
      </div>
      {status ? <p role="status" aria-live="polite" className="text-sm text-muted">{status}</p> : null}
      {nextCursor ? <Button variant="secondary" className="min-h-11 justify-self-start" disabled={loading} onClick={() => void load(nextCursor)}>Cargar más</Button> : null}
    </AdminMain>
  );
}
