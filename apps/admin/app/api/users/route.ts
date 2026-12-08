import { NextResponse } from "next/server";
import {
  createAdminUser,
  HttpError,
  listAdminUsers,
  toErrorBody,
  verifyAdminRequest,
} from "@/lib/firebase-admin";

export async function GET(request: Request) {
  try {
    await verifyAdminRequest(request);
    const users = await listAdminUsers();
    return NextResponse.json({ ok: true, users });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to list users:", error);
    return NextResponse.json({ ok: false, message: "Unable to load users." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const actor = await verifyAdminRequest(request);
    const body = await request.json().catch(() => null);
    const user = await createAdminUser(actor.userId, body);
    return NextResponse.json({ ok: true, user }, { status: 201 });
  } catch (error) {
    // 400 (datos inválidos o campos fuera de la lista), 409 (correo ya existente), 401/403 (auth).
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to create user:", error);
    return NextResponse.json({ ok: false, message: "Unable to create user." }, { status: 500 });
  }
}
