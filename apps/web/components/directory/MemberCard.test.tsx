import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { toPublicCard, type PublicMemberCard } from "@c3/config";
import { MemberCard } from "./MemberCard";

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
  appearance: { theme: "light", accent: "crea" },
};

/** Nodos hoja sin texto dentro de la tarjeta: un campo opcional vacío no debe dejar cajas huecas. */
function emptyNodes(container: HTMLElement): string[] {
  return [...container.querySelectorAll("*")]
    .filter((el) => el.tagName !== "IMG" && el.children.length === 0 && el.textContent?.trim() === "")
    .map((el) => el.tagName.toLowerCase());
}

describe("MemberCard", () => {
  it("muestra nombre como h1, cargo y departamento como etiqueta, titular y biografía", () => {
    render(<MemberCard card={CARD} />);

    expect(screen.getByRole("heading", { level: 1, name: "Ana López" })).toBeInTheDocument();
    expect(screen.getByText("Ingeniera de datos · Crea")).toBeInTheDocument();
    expect(screen.getByText("Compite y crea")).toBeInTheDocument();
    expect(screen.getByText("Biografía corta de la persona.")).toBeInTheDocument();
  });

  it("los campos opcionales vacíos no dejan nodos vacíos ni huecos", () => {
    const { container } = render(
      <MemberCard
        card={{ ...CARD, department: "", headline: "", bio: "", avatarUrl: null, links: [] }}
      />,
    );

    expect(emptyNodes(container)).toEqual([]);
    expect(container.querySelector("ul")).toBeNull();
    expect(screen.getByText("Ingeniera de datos")).toBeInTheDocument();
  });

  it("conserva el orden de los enlaces", () => {
    const { container } = render(<MemberCard card={CARD} />);
    const hrefs = [...(container.querySelector("ul")?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href"));

    expect(hrefs).toEqual(["https://ana.example.com", "mailto:ana@example.com", "tel:+50371234567"]);
  });

  it("los enlaces ocultos no aparecen (la proyección pública los descarta)", () => {
    const withHidden = {
      ...CARD,
      links: [...CARD.links, { id: "oculto", type: "custom" as const, label: "Secreto", url: "https://x.example.com", visible: false }],
    };
    render(<MemberCard card={toPublicCard(withHidden)} />);

    expect(screen.queryByText("Secreto")).toBeNull();
  });

  it("https abre en otra pestaña con rel seguro; mailto y tel son enlaces normales", () => {
    const { container } = render(<MemberCard card={CARD} />);
    const [web, mail, tel] = [...(container.querySelector("ul")?.querySelectorAll("a") ?? [])];

    expect(web).toHaveAttribute("target", "_blank");
    expect(web).toHaveAttribute("rel", "noopener noreferrer");
    expect(mail).not.toHaveAttribute("target");
    expect(tel).not.toHaveAttribute("target");
  });

  it("sin foto muestra las iniciales en un círculo, ocultas para lectores de pantalla", () => {
    const { container } = render(<MemberCard card={{ ...CARD, avatarUrl: null }} />);

    expect(screen.queryByRole("img", { name: "Ana López" })).toBeNull();
    const initials = container.querySelector(".c3-directorio__iniciales");
    expect(initials?.textContent).toBe("AL");
    expect(initials).toHaveAttribute("aria-hidden", "true");
  });

  it("con foto usa img con el nombre como alt, carga eager y sin referrer", () => {
    render(<MemberCard card={CARD} />);

    const photo = screen.getByRole("img", { name: "Ana López" });
    expect(photo).toHaveAttribute("src", "https://example.com/ana.jpg");
    expect(photo).toHaveAttribute("loading", "eager");
    expect(photo).toHaveAttribute("referrerpolicy", "no-referrer");
  });

  it("el acento de la línea se expone en data-accent", () => {
    const { container } = render(<MemberCard card={{ ...CARD, appearance: { theme: "light", accent: "conecta" } }} />);
    expect(container.querySelector("article")).toHaveAttribute("data-accent", "conecta");
  });

  it("el pie institucional lleva la línea, el lema y el enlace a C3", () => {
    const { container } = render(<MemberCard card={CARD} />);
    const footer = container.querySelector("footer") as HTMLElement;

    expect(footer).toHaveTextContent("Competitive Coding Club · El Salvador");
    expect(footer).toHaveTextContent("Compite · Crea · Conecta");
    const link = within(footer).getByRole("link", { name: /conoce c3/i });
    expect(link).toHaveAttribute("href", "https://c3.com.sv");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });
});
