import { NextResponse } from "next/server";
import { HttpError, removeMemberAvatar, toErrorBody, uploadMemberAvatar, verifyUserRequest } from "@/lib/firebase-admin";
import { readImageUpload } from "@/lib/storage/upload";

// Foto propia: el miembro sube o retira su foto. La identidad sale del token; el cuerpo solo puede traer `file`.
export async function POST(request: Request) {
  try {
    const { memberId } = await verifyUserRequest(request);
    const buffer = await readImageUpload(request);
    const avatarUrl = await uploadMemberAvatar(memberId, buffer);

    return NextResponse.json({ ok: true, avatarUrl });
  } catch (error) {
    // 400 (formulario), 403 (sin ficha o membresía inactiva), 404, 413, 415/422 (imagen), 429 (límite), 507 (presupuesto).
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to upload avatar:", error);
    return NextResponse.json({ ok: false, message: "Unable to upload avatar." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { memberId } = await verifyUserRequest(request);
    await removeMemberAvatar(memberId);

    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to remove avatar:", error);
    return NextResponse.json({ ok: false, message: "Unable to remove avatar." }, { status: 500 });
  }
}
