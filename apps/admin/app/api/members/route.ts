import { NextResponse } from "next/server";
import {
  createAdminMember,
  HttpError,
  listAdminMembers,
  toErrorBody,
  verifyAdminRequest,
} from "@/lib/firebase-admin";

export async function GET(request: Request) {
  try {
    await verifyAdminRequest(request);
    const members = await listAdminMembers();
    return NextResponse.json({ ok: true, members });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to list members:", error);
    return NextResponse.json({ ok: false, message: "Unable to load members." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const actor = await verifyAdminRequest(request);
    const body = await request.json().catch(() => null);
    const member = await createAdminMember(actor.userId, body);
    return NextResponse.json({ ok: true, member }, { status: 201 });
  } catch (error) {
    // 400 (datos inválidos o campos fuera de la lista), 409 (enlace en uso, correo ya vinculado), 401/403 (auth).
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to create member:", error);
    return NextResponse.json({ ok: false, message: "Unable to create member." }, { status: 500 });
  }
}
