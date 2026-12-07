import { NextResponse } from "next/server";
import { HttpError, getAdminFirestore, toErrorBody, verifyUserRequest } from "@/lib/firebase-admin";
import { listOwnConnections, type ConnectionStore } from "@/lib/connections-repository";

const response = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, {
  status,
  headers: { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" },
});

export async function GET(request: Request) {
  try {
    const { memberId } = await verifyUserRequest(request);
    if (!memberId) throw new HttpError(403, "Necesitas una ficha de miembro para ver tus conexiones.");
    const cursor = new URL(request.url).searchParams.get("cursor") ?? undefined;
    const page = await listOwnConnections(getAdminFirestore() as unknown as ConnectionStore, memberId, cursor);
    return response({ ok: true, ...page });
  } catch (error) {
    if (error instanceof HttpError) return response(toErrorBody(error), error.status);
    console.error("Unable to list own connections:", error instanceof Error ? error.name : "UnknownError");
    return response({ ok: false, message: "No pudimos cargar tus conexiones." }, 500);
  }
}
