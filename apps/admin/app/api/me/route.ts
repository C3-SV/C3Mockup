import { NextResponse } from "next/server";
import { getAdminOwnMemberProfile, HttpError, verifyUserRequest } from "@/lib/firebase-admin";

// Identidad del llamante y, si tiene ficha, su propio miembro y tarjeta. Nunca datos de otro miembro.
export async function GET(request: Request) {
  try {
    const { email, name, picture, role, memberId } = await verifyUserRequest(request);
    const profile = await getAdminOwnMemberProfile(memberId);

    return NextResponse.json({
      ok: true,
      user: { email, name, picture, role, memberId },
      member: profile?.member ?? null,
      card: profile?.card ?? null,
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json({ ok: false, message: error.message }, { status: error.status });
    }

    console.error("Unable to load identity:", error);
    return NextResponse.json({ ok: false, message: "Unable to load identity." }, { status: 500 });
  }
}
