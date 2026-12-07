import { NextResponse } from "next/server";
import { HttpError, toErrorBody, updateAdminUser, verifyAdminRequest } from "@/lib/firebase-admin";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await verifyAdminRequest(request);
    const { id } = await context.params;
    const body = await request.json().catch(() => null);
    const user = await updateAdminUser(id, actor.userId, body);
    return NextResponse.json({ ok: true, user });
  } catch (error) {
    // 400 (valores o campos no válidos), 404, 409 (último administrador activo), 401/403 (auth).
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to update user:", error);
    return NextResponse.json({ ok: false, message: "Unable to update user." }, { status: 500 });
  }
}
