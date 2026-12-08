import { NextResponse } from "next/server";
import {
  getAdminMember,
  HttpError,
  toErrorBody,
  updateAdminMember,
  verifyAdminRequest,
} from "@/lib/firebase-admin";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(request: Request, context: RouteContext) {
  try {
    await verifyAdminRequest(request);
    const { id } = await context.params;
    const member = await getAdminMember(id);
    return NextResponse.json({ ok: true, member });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to load member:", error);
    return NextResponse.json({ ok: false, message: "Unable to load member." }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await verifyAdminRequest(request);
    const { id } = await context.params;
    const body = await request.json().catch(() => null);
    const member = await updateAdminMember(id, actor.userId, body);
    return NextResponse.json({ ok: true, member });
  } catch (error) {
    // 400 (valores o campos no válidos), 404, 409 (publicar una membresía inactiva), 401/403 (auth).
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to update member:", error);
    return NextResponse.json({ ok: false, message: "Unable to update member." }, { status: 500 });
  }
}
