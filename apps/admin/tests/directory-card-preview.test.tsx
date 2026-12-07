// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PublicMemberCard } from "@c3/config";
import { DirectoryCardPreview } from "@/components/directory-card-preview";

const CARD: PublicMemberCard = {
  slug: "ana-lopez",
  displayName: "Ana López",
  position: "Ingeniera de datos",
  department: "Crea",
  headline: "",
  bio: "",
  avatarUrl: null,
  links: [],
  appearance: { accent: "conecta" },
};

describe("vista previa de la tarjeta en el admin", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("muestra la tarjeta compartida con el logo del sitio público", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://pruebas.example");
    const { container } = render(<DirectoryCardPreview card={CARD} />);

    expect(screen.getByRole("heading", { level: 1, name: "Ana López" })).toBeInTheDocument();
    expect(container.querySelector("article")).toHaveAttribute("data-accent", "conecta");
    expect(container.querySelector("footer img")).toHaveAttribute(
      "src",
      "https://pruebas.example/brand/logo-c3-blanco-monocromatico.png",
    );
    expect(container.querySelector("header img")).toHaveAttribute("src", "https://pruebas.example/brand/c3/c3-sim-azul.png");
  });

  it("sin NEXT_PUBLIC_SITE_URL usa el dominio de C3", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    const { container } = render(<DirectoryCardPreview card={CARD} />);

    expect(container.querySelector("footer img")).toHaveAttribute(
      "src",
      "https://c3.com.sv/brand/logo-c3-blanco-monocromatico.png",
    );
  });
});
