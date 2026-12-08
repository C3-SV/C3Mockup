import { NextResponse } from "next/server";
import {
  HttpError,
  removeAdminDirectoryFooterImage,
  setAdminDirectoryFooterImage,
  toErrorBody,
  verifyAdminRequest,
} from "@/lib/firebase-admin";
import { readImageUpload } from "@/lib/storage/upload";

// Imagen del pie, subida por un administrador. El cuerpo solo puede traer `file`.
export async function POST(request: Request) {
  try {
    const actor = await verifyAdminRequest(request);
    const buffer = await readImageUpload(request);
    const footer = await setAdminDirectoryFooterImage(actor.userId, buffer);

    return NextResponse.json({ ok: true, footer });
  } catch (error) {
    // 400 (formulario), 413, 415/422 (imagen), 507 (presupuesto), 401/403 (auth).
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to upload directory footer image:", error);
    return NextResponse.json({ ok: false, message: "Unable to upload image." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const actor = await verifyAdminRequest(request);
    const footer = await removeAdminDirectoryFooterImage(actor.userId);

    return NextResponse.json({ ok: true, footer });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to remove directory footer image:", error);
    return NextResponse.json({ ok: false, message: "Unable to remove image." }, { status: 500 });
  }
}
