import { NextResponse } from "next/server";
import { getAdminStorageReport, HttpError, toErrorBody, verifyAdminRequest } from "@/lib/firebase-admin";

// Uso del bucket de medios y su estado (ok, warning o blocked). Solo administración.
export async function GET(request: Request) {
  try {
    await verifyAdminRequest(request);
    const report = await getAdminStorageReport();

    return NextResponse.json({ ok: true, ...report });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to read storage report:", error);
    return NextResponse.json({ ok: false, message: "Unable to read storage." }, { status: 500 });
  }
}
