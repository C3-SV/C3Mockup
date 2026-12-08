import { NextResponse } from "next/server";
import { HttpError, toErrorBody, updateAdminOwnNetworking, verifyUserRequest } from "@/lib/firebase-admin";

export async function PATCH(request: Request) {
  try {
    const { memberId } = await verifyUserRequest(request);
    const body = await request.json().catch(() => null);
    const networking = await updateAdminOwnNetworking(memberId, body);
    return NextResponse.json({ ok: true, networking });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }
    console.error("Unable to update networking preferences:", error);
    return NextResponse.json({ ok: false, message: "No pudimos guardar tus preferencias." }, { status: 500 });
  }
}
