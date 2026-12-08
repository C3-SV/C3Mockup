import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { toPublicCard, type PublicMemberCard } from "@c3/config";
import { MemberCard, type DirectoryCardFooter } from "@c3/ui/directory";

const CARD: PublicMemberCard = {
  slug: "ana-lopez",
  displayName: "Ana López",
  position: "Ingeniera de datos",
  department: "Crea",
  headline: "Compite y crea",
  bio: "Biografía corta de la persona.",
  avatarUrl: "https://example.com/ana.jpg",
  links: [
    { id: "web", type: "website", label: "Mi sitio", url: "https://ana.example.com", visible: true },
    { id: "correo", type: "email", label: "Escribir", url: "mailto:ana@example.com", visible: true },
    { id: "tel", type: "phone", label: "Llamar", url: "tel:+50371234567", visible: true },
  ],
  appearance: { accent: "crea" },
};

const FOOTER: DirectoryCardFooter = {
  text: "Conectamos talento, tecnología y oportunidades.",
  ctaLabel: "Conoce C3",
  ctaUrl: "https://c3.com.sv",
  imageUrl: null,
};
const LOGO_PIE = "/brand/logo-c3-blanco-monocromatico.png";
const LOGO_CABECERA = "/brand/c3/c3-sim-azul.png";

function renderCard(card: PublicMemberCard, footer: DirectoryCardFooter = FOOTER) {
  return render(<MemberCard card={card} footer={footer} logoSrc={LOGO_PIE} headerLogoSrc={LOGO_CABECERA} />);
}

/** Nodos hoja sin texto dentro de la tarjeta: un campo opcional vacío no debe dejar cajas huecas. */
function emptyNodes(container: HTMLElement): string[] {
  return [...container.querySelectorAll("*")]
    .filter((el) => el.tagName !== "IMG" && !el.closest("svg") && el.children.length === 0 && el.textContent?.trim() === "")
    .map((el) => el.tagName.toLowerCase());
}

describe("MemberCard compartida", () => {
  it("muestra nombre como h1, cargo y departamento como etiqueta, titular y biografía", () => {
    renderCard(CARD);

    expect(screen.getByRole("heading", { level: 1, name: "Ana López" })).toBeInTheDocument();
    expect(screen.getByText("Ingeniera de datos · Crea")).toBeInTheDocument();
    expect(screen.getByText("Compite y crea")).toBeInTheDocument();
    expect(screen.getByText("Biografía corta de la persona.")).toBeInTheDocument();
  });

  it("los campos opcionales vacíos no dejan nodos vacíos ni huecos", () => {
    const { container } = renderCard({ ...CARD, department: "", headline: "", bio: "", avatarUrl: null, links: [] });

    expect(emptyNodes(container)).toEqual([]);
    expect(container.querySelector("ul")).toBeNull();
    expect(screen.getByText("Ingeniera de datos")).toBeInTheDocument();
  });

  it("cada enlace lleva su ícono de trazo decorativo y Guardar contacto es la acción principal", () => {
    const { container } = renderCard({
      ...CARD,
      links: [{ id: "g", kind: "action", action: "save-contact", visible: true }, ...CARD.links],
    });

    const items = [...container.querySelectorAll("ul li a")];
    expect(items.length).toBeGreaterThan(1);
    for (const link of items) {
      expect(link.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    }
    expect(container.querySelector("[data-card-action='save-contact'] a")).toHaveClass("c3-directorio__enlace--primario");
    expect(container.querySelector("ul")?.textContent).not.toContain("↗");
  });

  it("conserva el orden de los enlaces", () => {
    const { container } = renderCard(CARD);
    const hrefs = [...(container.querySelector("ul")?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href"));

    expect(hrefs).toEqual(["https://ana.example.com", "mailto:ana@example.com", "tel:+50371234567"]);
  });

  it("los enlaces ocultos no aparecen (la proyección pública los descarta)", () => {
    const withHidden = {
      ...CARD,
      links: [...CARD.links, { id: "oculto", type: "custom" as const, label: "Secreto", url: "https://x.example.com", visible: false }],
    };
    renderCard(toPublicCard(withHidden));

    expect(screen.queryByText("Secreto")).toBeNull();
  });

  it("https abre en otra pestaña con rel seguro; mailto y tel son enlaces normales", () => {
    const { container } = renderCard(CARD);
    const [web, mail, tel] = [...(container.querySelector("ul")?.querySelectorAll("a") ?? [])];

    expect(web).toHaveAttribute("target", "_blank");
    expect(web).toHaveAttribute("rel", "noopener noreferrer");
    expect(mail).not.toHaveAttribute("target");
    expect(tel).not.toHaveAttribute("target");
  });

  it("sin foto muestra las iniciales en un círculo, ocultas para lectores de pantalla", () => {
    const { container } = renderCard({ ...CARD, avatarUrl: null });

    expect(screen.queryByRole("img", { name: "Ana López" })).toBeNull();
    const initials = container.querySelector(".c3-directorio__iniciales");
    expect(initials?.textContent).toBe("AL");
    expect(initials).toHaveAttribute("aria-hidden", "true");
  });

  it("con foto usa img con el nombre como alt, carga eager y sin referrer", () => {
    renderCard(CARD);

    const photo = screen.getByRole("img", { name: "Ana López" });
    expect(photo).toHaveAttribute("src", "https://example.com/ana.jpg");
    expect(photo).toHaveAttribute("loading", "eager");
    expect(photo).toHaveAttribute("referrerpolicy", "no-referrer");
  });

  it.each(["compite", "crea", "conecta"] as const)("la variante %s se expone en data-accent", (accent) => {
    const { container } = renderCard({ ...CARD, appearance: { accent } });

    expect(container.querySelector("article")).toHaveAttribute("data-accent", accent);
  });

  it("el pie muestra el texto, el botón y el logo blanco que recibe por props", () => {
    const { container } = renderCard(CARD);
    const footer = container.querySelector("footer") as HTMLElement;

    expect(footer).toHaveTextContent("Conectamos talento, tecnología y oportunidades.");
    const link = within(footer).getByRole("link", { name: /conoce c3/i });
    expect(link).toHaveAttribute("href", "https://c3.com.sv");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(footer.querySelector("img")).toHaveAttribute("src", LOGO_PIE);
  });

  it("el pie usa la etiqueta y el destino del botón que recibe", () => {
    const { container } = renderCard(CARD, {
      text: "Texto propio del pie.",
      ctaLabel: "Ir al sitio",
      ctaUrl: "https://copa.c3.com.sv",
      imageUrl: null,
    });
    const footer = container.querySelector("footer") as HTMLElement;

    expect(footer).toHaveTextContent("Texto propio del pie.");
    expect(within(footer).getByRole("link", { name: /ir al sitio/i })).toHaveAttribute("href", "https://copa.c3.com.sv");
  });

  it("sin imagen de pie no hay img extra; con imagen se muestra decorativa (alt vacío)", () => {
    const { container: sinImagen } = renderCard(CARD);
    expect(sinImagen.querySelectorAll("footer img")).toHaveLength(1);

    const { container: conImagen } = renderCard(CARD, { ...FOOTER, imageUrl: "https://example.com/banner.webp" });
    const images = conImagen.querySelectorAll("footer img");
    expect(images).toHaveLength(2);
    expect(images[1]).toHaveAttribute("src", "https://example.com/banner.webp");
    expect(images[1]).toHaveAttribute("alt", "");
  });

  it("la cabecera usa su logo azul y el pie el logo blanco; ninguno se recrea", () => {
    const { container } = renderCard(CARD);

    expect(container.querySelector("header img")).toHaveAttribute("src", LOGO_CABECERA);
    expect(container.querySelector("footer img")).toHaveAttribute("src", LOGO_PIE);
  });
});
