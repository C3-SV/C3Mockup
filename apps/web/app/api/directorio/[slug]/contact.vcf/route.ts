import { buildMemberVCard } from "@c3/config";
import { isCardAction } from "@c3/config";
import { getDirectoryNetworkingTarget } from "@/lib/directory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { slug } = await params;
  try {
    const target = await getDirectoryNetworkingTarget(slug);
    const contactAction = target?.card.links.some(
      (entry) => isCardAction(entry) && entry.action === "save-contact" && entry.visible,
    );
    if (!target || !contactAction) return new Response("Tarjeta no disponible.", { status: 404 });

    const vcard = buildMemberVCard(target.card);
    return new Response(vcard, {
      status: 200,
      headers: {
        "Content-Type": "text/vcard; charset=utf-8",
        "Content-Disposition": `attachment; filename="c3-${slug}.vcf"`,
        "Cache-Control": "private, no-store, max-age=0",
        Pragma: "no-cache",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Unable to generate public vCard.", { name: error instanceof Error ? error.name : "UnknownError" });
    return new Response("No se pudo generar el contacto.", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
