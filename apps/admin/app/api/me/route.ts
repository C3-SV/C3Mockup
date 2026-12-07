import { NextResponse } from "next/server";
import { HttpError, verifyUserRequest } from "@/lib/firebase-admin";

// Identidad del llamante. El registro de miembro y su tarjeta se añaden cuando existan sus repositorios.
export async function GET(request: Request) {
  try {
    const { email, name, picture, role, memberId } = await verifyUserRequest(request);

    return NextResponse.json({ ok: true, user: { email, name, picture, role, memberId } });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json({ ok: false, message: error.message }, { status: error.status });
    }

    console.error("Unable to load identity:", error);
    return NextResponse.json({ ok: false, message: "Unable to load identity." }, { status: 500 });
  }
}
