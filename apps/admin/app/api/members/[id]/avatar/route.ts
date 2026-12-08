import { NextResponse } from "next/server";
import {
  HttpError,
  removeMemberAvatar,
  toErrorBody,
  uploadMemberAvatar,
  verifyAdminRequest,
} from "@/lib/firebase-admin";
import { readImageUpload } from "@/lib/storage/upload";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

// Foto de un miembro, subida por un administrador. El id es el de la ruta; el cuerpo solo puede traer `file`.
export async function POST(request: Request, context: RouteContext) {
  try {
    await verifyAdminRequest(request);
    const { id } = await context.params;
    const buffer = await readImageUpload(request);
    const avatarUrl = await uploadMemberAvatar(id, buffer);

    return NextResponse.json({ ok: true, avatarUrl });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to upload member avatar:", error);
    return NextResponse.json({ ok: false, message: "Unable to upload avatar." }, { status: 500 });
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    await verifyAdminRequest(request);
    const { id } = await context.params;
    // El administrador retira la foto aunque la membresía esté inactiva (si no, quedaría pública en R2).
    await removeMemberAvatar(id, { requireActive: false });

    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to remove member avatar:", error);
    return NextResponse.json({ ok: false, message: "Unable to remove avatar." }, { status: 500 });
  }
}
