import { NextResponse } from "next/server";
import { HttpError, verifyUserRequest } from "@/lib/firebase-admin";

// Cualquier usuario activo (admin o miembro) puede iniciar sesión; el rol decide a qué pantallas llega el cliente.
export async function GET(request: Request) {
  try {
    const { email, name, picture, role, memberId } = await verifyUserRequest(request);

    return NextResponse.json({ ok: true, user: { email, name, picture, role, memberId } });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json({ ok: false, message: error.message }, { status: error.status });
    }

    console.error("Session verification failed:", error);
    return NextResponse.json({ ok: false, message: "Unable to verify session." }, { status: 500 });
  }
}
