import { NextResponse } from "next/server";
import { sendBrevoTransactionalEmail } from "@/lib/brevo";
import { getAdminFirestore } from "@/lib/events";
import {
  digestNetworkingValue,
  NetworkingError,
  setNetworkingNotificationStatus,
  submitNetworkingMessage,
  validateNetworkingMessage,
  type NetworkingStore,
} from "@/lib/networking";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const MAX_BODY_BYTES = 8 * 1024;

async function readBoundedBody(request: Request): Promise<string | null> {
  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const all = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(all);
}

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

function errorResponse(error: unknown) {
  if (error instanceof NetworkingError) return json({ ok: false, message: error.message }, error.status);
  console.error("Unable to process directory connection:", error instanceof Error ? error.name : "UnknownError");
  return json({ ok: false, message: "No pudimos procesar el mensaje." }, 500);
}

/** Guarda primero el mensaje privado; el aviso es secundario y nunca hace fallar la entrega del mensaje. */
export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const secret = process.env.DIRECTORY_RATE_LIMIT_SECRET?.trim();
  if (!secret || secret.length < 32) return json({ ok: false, message: "El servicio no está configurado." }, 503);

  const rawBody = await readBoundedBody(request);
  if (rawBody === null) return json({ ok: false, message: "La solicitud es demasiado grande." }, 413);
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return json({ ok: false, message: "Datos no válidos." }, 400);
  }
  const honeypot = typeof body === "object" && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>).honeypot
    : undefined;
  if (typeof honeypot === "string" && honeypot.trim()) {
    return json({ ok: true }, 202);
  }
  const checked = validateNetworkingMessage(body);
  if (!checked.ok) return json({ ok: false, message: checked.message }, 400);

  const key = request.headers.get("idempotency-key")?.trim() ?? "";
  if (!/^[A-Za-z0-9-]{16,100}$/.test(key)) return json({ ok: false, message: "Solicitud no válida." }, 400);
  const sourceHeader = process.env.VERCEL === "1" ? request.headers.get("x-vercel-forwarded-for") : "local-development";
  if (!sourceHeader) return json({ ok: false, message: "El servicio no está disponible." }, 503);
  const source = sourceHeader.split(",")[0].trim().slice(0, 100);
  const { slug } = await context.params;
  try {
    const db = getAdminFirestore() as unknown as NetworkingStore;
    const result = await submitNetworkingMessage(db, {
      ...checked.data,
      slug,
      idempotencyDigest: digestNetworkingValue(secret, `${slug}:${key}`),
      sourceDigest: digestNetworkingValue(secret, source),
      notificationsConfigured: Boolean(process.env.BREVO_API_KEY?.trim() && process.env.BREVO_SENDER_EMAIL?.trim()),
    });
    if (result.kind === "limited") return json({ ok: false, message: "Has alcanzado el límite de envíos." }, 429);
    if (result.kind === "duplicate") return json({ ok: true, duplicate: true });

    if (result.notificationStatus === "pending") {
      try {
        await sendBrevoTransactionalEmail({
          to: [{ email: result.recipientEmail, name: result.recipientName }],
          subject: "Recibiste una nueva conexión | C3",
          textContent: `Hola, ${result.recipientName}.\n\nAlguien te dejó un mensaje a través de tu tarjeta C3.\n\nIngresa a tu espacio personal para consultar la información y continuar la conversación.\n\nVer mi mensaje: ${(process.env.ADMIN_BASE_URL?.trim() || "https://c3.com.sv").replace(/\/$/, "")}/mi-perfil/conexiones`,
          tags: ["directory-connection"],
          signal: AbortSignal.timeout(8_000),
        });
        await setNetworkingNotificationStatus(db, result.messageId, "accepted");
      } catch (error) {
        await setNetworkingNotificationStatus(db, result.messageId, "failed").catch(() => undefined);
        console.error("Directory message notification failed:", error instanceof Error ? error.name : "UnknownError");
      }
    }
    return json({ ok: true }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
