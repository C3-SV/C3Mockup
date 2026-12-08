import { describe, expect, it } from "vitest";
import { buildMemberVCard } from "./vcard";

const card = {
  slug: "ana-ruiz",
  displayName: "Ana; Ruiz, Jr.",
  position: "Mentora",
  department: "Crea",
  headline: "",
  bio: "",
  avatarUrl: null,
  links: [
    { id: "email", type: "email" as const, label: "Correo", url: "mailto:ana@c3.com.sv", visible: true },
    { id: "phone", type: "phone" as const, label: "Teléfono", url: "tel:+50377778888", visible: true },
    { id: "site", type: "website" as const, label: "Web", url: "https://ana.example.sv/", visible: true },
    { id: "secret", type: "email" as const, label: "Privado", url: "mailto:secret@example.com", visible: false },
  ],
  appearance: { accent: "crea" as const },
  email: "auth@example.com",
  authUid: "secret-uid",
  role: "admin",
  memberId: "secret-member",
};

describe("buildMemberVCard", () => {
  it("genera vCard 3.0 con solo contacto público y la URL permanente", () => {
    const result = buildMemberVCard(card);
    expect(result).toContain("BEGIN:VCARD\r\nVERSION:3.0\r\n");
    expect(result).toContain("FN:Ana\\; Ruiz\\, Jr.");
    expect(result).toContain("ORG:Competitive Coding Club");
    expect(result).toContain("TITLE:Mentora");
    expect(result).toContain("EMAIL;TYPE=INTERNET:ana@c3.com.sv");
    expect(result).toContain("TEL;TYPE=CELL:+50377778888");
    expect(result).toContain("URL:https://ana.example.sv/");
    expect(result).toContain("URL:https://c3.com.sv/directorio/ana-ruiz");
    expect(result).not.toContain("auth@example.com");
    expect(result).not.toContain("secret-uid");
    expect(result).not.toContain("secret@example.com");
    expect(result.endsWith("END:VCARD\r\n")).toBe(true);
  });

  it("escapa CR/LF y separadores para impedir que texto cree propiedades nuevas", () => {
    const result = buildMemberVCard({ ...card, displayName: "Ana\r\nEMAIL:atacante@example.com" });
    expect(result).toContain("FN:Ana\\nEMAIL:atacante@example.com");
    expect(result.split("\r\n").every((line) => !line.startsWith("EMAIL:atacante"))).toBe(true);
  });

  it("pliega líneas largas en el límite UTF-8 sin partir un carácter", () => {
    const result = buildMemberVCard({ ...card, displayName: `José ${"á".repeat(70)}` });
    const lines = result.split("\r\n").filter(Boolean);
    expect(lines.some((line) => line.startsWith(" "))).toBe(true);
    expect(lines.every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
  });
});
