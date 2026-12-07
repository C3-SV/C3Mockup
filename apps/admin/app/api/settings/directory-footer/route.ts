import { NextResponse } from "next/server";
import {
  getAdminDirectoryFooter,
  HttpError,
  toErrorBody,
  updateAdminDirectoryFooter,
  verifyAdminRequest,
} from "@/lib/firebase-admin";

// Pie del directorio: texto y botón. La imagen tiene su propia ruta. Solo administración.
export async function GET(request: Request) {
  try {
    await verifyAdminRequest(request);
    const footer = await getAdminDirectoryFooter();
    return NextResponse.json({ ok: true, footer });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to read directory footer:", error);
    return NextResponse.json({ ok: false, message: "Unable to read directory footer." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const actor = await verifyAdminRequest(request);
    const body = await request.json().catch(() => null);
    const footer = await updateAdminDirectoryFooter(actor.userId, body);
    return NextResponse.json({ ok: true, footer });
  } catch (error) {
    // 400 (datos inválidos, enlace fuera de c3.com.sv), 401/403 (auth).
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to update directory footer:", error);
    return NextResponse.json({ ok: false, message: "Unable to update directory footer." }, { status: 500 });
  }
}
