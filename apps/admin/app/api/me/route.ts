import { NextResponse } from "next/server";
import { DEFAULT_DIRECTORY_FOOTER, validateDirectoryFooterInput } from "@c3/config";
import {
  getAdminDirectoryFooter,
  getAdminOwnMemberProfile,
  HttpError,
  toErrorBody,
  updateAdminOwnCard,
  verifyUserRequest,
} from "@/lib/firebase-admin";
import { toOwnProfileView } from "@/lib/members-profile";

/** Pie público de la tarjeta, como lo ve la web. No es crítico: sin lectura o con datos no válidos, los predeterminados. */
async function publicFooter() {
  const defaults = {
    text: DEFAULT_DIRECTORY_FOOTER.text,
    ctaLabel: DEFAULT_DIRECTORY_FOOTER.ctaLabel,
    ctaUrl: DEFAULT_DIRECTORY_FOOTER.ctaUrl,
    imageUrl: null as string | null,
  };
  try {
    const stored = await getAdminDirectoryFooter();
    const checked = validateDirectoryFooterInput(stored);
    return checked.ok ? { ...checked.footer, imageUrl: stored.imageUrl } : { ...defaults, imageUrl: stored.imageUrl };
  } catch (error) {
    console.error("Unable to read directory footer for preview:", error);
    return defaults;
  }
}

// Identidad del llamante y, si tiene ficha, su propio miembro y tarjeta. Nunca datos de otro miembro.
export async function GET(request: Request) {
  try {
    const { email, name, picture, role, memberId } = await verifyUserRequest(request);
    const profile = await getAdminOwnMemberProfile(memberId);
    const view = profile ? toOwnProfileView(profile) : null;

    return NextResponse.json({
      ok: true,
      user: { email, name, picture, role, memberId },
      member: view?.member ?? null,
      card: view?.card ?? null,
      footer: await publicFooter(),
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json({ ok: false, message: error.message }, { status: error.status });
    }

    console.error("Unable to load identity:", error);
    return NextResponse.json({ ok: false, message: "Unable to load identity." }, { status: 500 });
  }
}

// Edición de la tarjeta propia. Solo los campos del dueño; la identidad sale del token, nunca del cuerpo.
export async function PATCH(request: Request) {
  try {
    const { memberId } = await verifyUserRequest(request);
    const body = await request.json().catch(() => null);
    const view = await updateAdminOwnCard(memberId, body);

    return NextResponse.json({ ok: true, member: view.member, card: view.card });
  } catch (error) {
    // 400 (campo no permitido o valor no válido), 403 (sin ficha o membresía inactiva), 401/403 (auth).
    if (error instanceof HttpError) {
      return NextResponse.json(toErrorBody(error), { status: error.status });
    }

    console.error("Unable to update own card:", error);
    return NextResponse.json({ ok: false, message: "Unable to update card." }, { status: 500 });
  }
}
