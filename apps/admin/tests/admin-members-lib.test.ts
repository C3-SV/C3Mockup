import { describe, expect, it } from "vitest";
import { isCardAction, validateLinks, type CardLink } from "@c3/config";
import {
  filterMembers,
  linkRowError,
  memberInitials,
  publicMemberUrl,
  toCreatePayload,
  toLinkDraft,
  toLinkInput,
  toListItem,
  toMemberDraft,
  toUpdatePayload,
} from "@/lib/admin-members";
import type { AdminMemberDetail, AdminMemberListItem, CardLinkDraft, MemberDraft } from "@/lib/admin-types";

/** Helpers puros del módulo Miembros: conversión enlace guardado ↔ fila del editor, payloads y búsqueda. */

const ana: AdminMemberDetail = {
  id: "m-1",
  fullName: "Ana Ruiz",
  department: "Compite",
  position: "Coordinadora",
  membershipStatus: "active",
  email: "ana@c3.com.sv",
  cardSlug: "ana-ruiz",
  card: {
    slug: "ana-ruiz",
    displayName: "Ana Ruiz",
    position: "Coordinadora",
    department: "Compite",
    headline: "Programa en Python",
    bio: "Bio",
    avatarUrl: null,
    links: [
      { id: "l1", type: "email", label: "Correo", url: "mailto:ana@c3.com.sv", visible: true },
      { id: "l2", type: "phone", label: "Teléfono", url: "tel:+50370000000", visible: false },
      { id: "l3", type: "whatsapp", label: "WhatsApp", url: "https://wa.me/50370000000", visible: true },
      { id: "l4", type: "website", label: "Web", url: "https://ana.example.org/", visible: true },
    ],
    appearance: { accent: "crea" },
    memberId: "m-1",
    published: true,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-02T10:00:00.000Z",
  },
  user: { role: "member", status: "active", linked: true },
};

const draft: MemberDraft = {
  fullName: "Luis Pérez",
  email: "luis@c3.com.sv",
  position: "Mentor",
  department: "Conecta",
  membershipStatus: "active",
  slug: "luis-perez",
  headline: "",
  bio: "",
  avatarUrl: "",
  accent: "compite",
  links: [{ id: "a", type: "website", label: "Web", value: "https://luis.example.org", visible: true }],
};

describe("enlaces guardados y filas del editor", () => {
  it("quita el prefijo de mailto:, tel: y wa.me para que el campo muestre lo que escribió el admin", () => {
    const values = ana.card.links.filter((link): link is CardLink => !isCardAction(link)).map((link) => toLinkDraft(link).value);
    expect(values).toEqual(["ana@c3.com.sv", "+50370000000", "50370000000", "https://ana.example.org/"]);
  });

  it("una fila guardada vuelve a validarse y a guardarse sin errores (ida y vuelta)", () => {
    const rows = ana.card.links.filter((link): link is CardLink => !isCardAction(link)).map(toLinkDraft);
    expect(rows.map(linkRowError)).toEqual([null, null, null, null]);
    const result = validateLinks(rows.map(toLinkInput));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.links.map((link: CardLink) => link.url)).toEqual(ana.card.links.filter((link): link is CardLink => !isCardAction(link)).map((link) => link.url));
    }
  });

  it("rechaza un enlace javascript: con un mensaje de fila", () => {
    const row: CardLinkDraft = { id: "x", type: "website", label: "Web", value: "javascript:alert(1)", visible: true };
    expect(linkRowError(row)).toContain("Revisa tipo, etiqueta y dirección");
  });
});

describe("payloads de alta y edición", () => {
  it("el alta lleva slug y correo, y nunca published", () => {
    const payload = toCreatePayload(draft);
    expect(payload).toMatchObject({ slug: "luis-perez", email: "luis@c3.com.sv", fullName: "Luis Pérez" });
    expect(payload).not.toHaveProperty("published");
  });

  it("la edición nunca lleva slug, correo ni published", () => {
    const payload = toUpdatePayload(toMemberDraft(ana));
    expect(Object.keys(payload).sort()).toEqual(
      ["accent", "avatarUrl", "bio", "department", "fullName", "headline", "links", "membershipStatus", "position"].sort(),
    );
  });

  it("la edición envía los enlaces en la forma que acepta el servidor", () => {
    const payload = toUpdatePayload(toMemberDraft(ana));
    expect(payload.links).toEqual([
      expect.objectContaining({ type: "email", url: "ana@c3.com.sv" }),
      expect.objectContaining({ type: "phone", url: "+50370000000", visible: false }),
      expect.objectContaining({ type: "whatsapp", url: "50370000000" }),
      expect.objectContaining({ type: "website", url: "https://ana.example.org/" }),
    ]);
  });
});

describe("lista y búsqueda", () => {
  const list: AdminMemberListItem[] = [
    { id: "1", fullName: "Ana Pérez", department: "Compite", position: "Coordinadora", membershipStatus: "active", email: "ana@c3.com.sv", cardSlug: "ana-perez", published: true, avatarUrl: null, linked: true },
    { id: "2", fullName: "Luis Ruiz", department: "Crea", position: "Mentor", membershipStatus: "inactive", email: "luis@c3.com.sv", cardSlug: "luis-ruiz", published: false, avatarUrl: null, linked: false },
  ];

  it("busca por nombre, correo o cargo sin distinguir mayúsculas ni tildes", () => {
    expect(filterMembers(list, "PÉREZ", "all").map((m) => m.id)).toEqual(["1"]);
    expect(filterMembers(list, "luis@", "all").map((m) => m.id)).toEqual(["2"]);
    expect(filterMembers(list, "mentor", "all").map((m) => m.id)).toEqual(["2"]);
  });

  it("filtra por estado de membresía", () => {
    expect(filterMembers(list, "", "inactive").map((m) => m.id)).toEqual(["2"]);
    expect(filterMembers(list, "", "active").map((m) => m.id)).toEqual(["1"]);
  });

  it("filtra por área y por publicación de la tarjeta", () => {
    expect(filterMembers(list, "", "all", "Crea").map((m) => m.id)).toEqual(["2"]);
    expect(filterMembers(list, "", "all", "", "published").map((m) => m.id)).toEqual(["1"]);
    expect(filterMembers(list, "", "all", "", "draft").map((m) => m.id)).toEqual(["2"]);
    expect(filterMembers(list, "compite", "all").map((m) => m.id)).toEqual(["1"]);
  });

  it("convierte el detalle guardado en fila de la lista", () => {
    expect(toListItem(ana)).toEqual({
      id: "m-1",
      fullName: "Ana Ruiz",
      department: "Compite",
      position: "Coordinadora",
      membershipStatus: "active",
      email: "ana@c3.com.sv",
      cardSlug: "ana-ruiz",
      published: true,
      avatarUrl: null,
      linked: true,
    });
  });

  it("forma el enlace público con el slug de la tarjeta", () => {
    expect(publicMemberUrl("ana-ruiz")).toMatch(/\/directorio\/ana-ruiz$/);
  });

  it("las iniciales usan las dos primeras palabras", () => {
    expect(memberInitials("Ana María Pérez")).toBe("AM");
    expect(memberInitials("  luis ")).toBe("L");
  });
});
