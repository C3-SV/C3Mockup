import { NextResponse } from "next/server";
import { HttpError, getAdminFirestore, toErrorBody, verifyUserRequest } from "@/lib/firebase-admin";
import { deleteOwnConnection, markOwnConnectionRead, type ConnectionStore } from "@/lib/connections-repository";

const response = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, {
  status,
  headers: { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" },
});
type RouteContext = { params: Promise<{ id: string }> };

async function context(request: Request, { params }: RouteContext) {
  const { memberId } = await verifyUserRequest(request);
  if (!memberId) throw new HttpError(403, "Necesitas una ficha de miembro para gestionar tus conexiones.");
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) throw new HttpError(404, "Conexión no encontrada.");
  return { memberId, id, db: getAdminFirestore() as unknown as ConnectionStore };
}

export async function PATCH(request: Request, route: RouteContext) {
  try {
    const { memberId, id, db } = await context(request, route);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 1 || (body as Record<string, unknown>).action !== "read") {
      throw new HttpError(400, "Acción no válida.");
    }
    await markOwnConnectionRead(db, memberId, id);
    return response({ ok: true });
  } catch (error) {
    if (error instanceof HttpError) return response(toErrorBody(error), error.status);
    console.error("Unable to mark own connection read:", error instanceof Error ? error.name : "UnknownError");
    return response({ ok: false, message: "No pudimos actualizar la conexión." }, 500);
  }
}

export async function DELETE(request: Request, route: RouteContext) {
  try {
    const { memberId, id, db } = await context(request, route);
    await deleteOwnConnection(db, memberId, id);
    return response({ ok: true });
  } catch (error) {
    if (error instanceof HttpError) return response(toErrorBody(error), error.status);
    console.error("Unable to delete own connection:", error instanceof Error ? error.name : "UnknownError");
    return response({ ok: false, message: "No pudimos eliminar la conexión." }, 500);
  }
}
