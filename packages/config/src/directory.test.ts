import { describe, expect, it } from "vitest";
import {
  DEFAULT_APPEARANCE,
  MAX_LINKS,
  isValidSlug,
  normalizeEmail,
  slugify,
  toPublicCard,
  validateLinks,
  validateMemberInput,
} from "./directory";

/** Enlace crudo tal como llega en una petición: la validación debe aceptar cualquier forma. */
const rawLink = (overrides: Record<string, unknown> = {}) => ({
  id: "l1",
  type: "website",
  label: "Web",
  url: "https://c3.com.sv",
  visible: true,
  ...overrides,
});

describe("validateLinks", () => {
  it.each([
    ["javascript:alert(1)"],
    ["data:text/html;base64,PHNjcmlwdD4="],
    ["vbscript:msgbox(1)"],
    ["http://c3.com.sv"],
    ["ftp://c3.com.sv"],
    ["https://admin:secreto@c3.com.sv"],
  ])("rechaza la URL peligrosa %s", (url) => {
    expect(validateLinks([rawLink({ url })]).ok).toBe(false);
  });

  it("guarda mailto:, tel: y wa.me según el tipo", () => {
    const result = validateLinks([
      rawLink({ id: "m", type: "email", url: " Ana@C3.com.sv " }),
      rawLink({ id: "t", type: "phone", url: "+50377778888" }),
      rawLink({ id: "w", type: "whatsapp", url: "+50377778888" }),
    ]);

    expect(result.ok && result.links.map((link) => link.url)).toEqual([
      "mailto:ana@c3.com.sv",
      "tel:+50377778888",
      "https://wa.me/50377778888",
    ]);
  });

  it("rechaza teléfonos con separadores o letras", () => {
    expect(validateLinks([rawLink({ type: "phone", url: "7777-8888" })]).ok).toBe(false);
    expect(validateLinks([rawLink({ type: "whatsapp", url: "llamame" })]).ok).toBe(false);
  });

  it("conserva el orden del arreglo, que es el orden visual", () => {
    const result = validateLinks([
      rawLink({ id: "b", label: "B" }),
      rawLink({ id: "a", label: "A" }),
      rawLink({ id: "c", label: "C" }),
    ]);

    expect(result.ok && result.links.map((link) => link.id)).toEqual(["b", "a", "c"]);
  });

  it("acepta hasta 12 enlaces y rechaza el decimotercero", () => {
    const twelve = Array.from({ length: MAX_LINKS }, (_, index) => rawLink({ id: `l${index}` }));

    expect(validateLinks(twelve).ok).toBe(true);
    expect(validateLinks([...twelve, rawLink({ id: "extra" })]).ok).toBe(false);
  });

  it.each([
    [{ type: "tiktok" }],
    [{ label: "   " }],
    [{ visible: "si" }],
    [{ id: "" }],
  ])("rechaza un enlace inválido %o", (override) => {
    expect(validateLinks([rawLink(override)]).ok).toBe(false);
  });
});

describe("slugify", () => {
  it("quita acentos y separa las palabras con guiones", () => {
    expect(slugify("Christopher Marroquín")).toBe("christopher-marroquin");
  });

  it("no deja guiones en los extremos ni pasa de 60 caracteres", () => {
    const slug = slugify(`  ¡${"ñandú ".repeat(20)}!  `);

    expect(slug.length).toBeLessThanOrEqual(60);
    expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });

  it("exige al menos 3 caracteres para ser un slug válido", () => {
    expect(isValidSlug(slugify("Al"))).toBe(false);
    expect(isValidSlug(slugify("¿?"))).toBe(false);
    expect(isValidSlug("ana-ruiz")).toBe(true);
  });
});

describe("normalizeEmail", () => {
  it("normaliza y rechaza caracteres que no deben llegar a un id ni a mailto:", () => {
    expect(normalizeEmail("  Ana.Ruiz@C3.com.sv ")).toBe("ana.ruiz@c3.com.sv");
    expect(normalizeEmail("ana@c3.com.sv/../x")).toBeNull();
    expect(normalizeEmail("ana@c3.com.sv?subject=hola")).toBeNull();
    expect(normalizeEmail("sin-arroba.sv")).toBeNull();
    expect(normalizeEmail(42)).toBeNull();
  });
});

describe("toPublicCard", () => {
  it("solo copia los campos públicos y deja los enlaces visibles", () => {
    const record = {
      slug: "ana-ruiz",
      displayName: "Ana Ruiz",
      position: "Desarrolladora",
      department: "Compite",
      headline: "",
      bio: "",
      avatarUrl: null,
      links: [
        { id: "a", type: "website" as const, label: "Web", url: "https://c3.com.sv", visible: true },
        { id: "b", type: "email" as const, label: "Correo", url: "mailto:ana@c3.com.sv", visible: false },
      ],
      appearance: { theme: "light" as const, accent: "crea" as const },
      email: "ana@c3.com.sv",
      authUid: "uid-123",
      memberId: "member-1",
      role: "admin",
      published: true,
    };

    const card = toPublicCard(record);

    expect(Object.keys(card).sort()).toEqual([
      "appearance",
      "avatarUrl",
      "bio",
      "department",
      "displayName",
      "headline",
      "links",
      "position",
      "slug",
    ]);
    expect(card.links.map((link) => link.id)).toEqual(["a"]);
  });
});

describe("validateMemberInput", () => {
  it("acepta solo los campos obligatorios y deja vacíos los opcionales", () => {
    const result = validateMemberInput({
      fullName: "Ana Ruiz",
      position: "Desarrolladora",
      department: "Compite",
      membershipStatus: "active",
      email: "",
      avatarUrl: "",
    });

    expect(result).toEqual({
      ok: true,
      member: {
        fullName: "Ana Ruiz",
        email: null,
        position: "Desarrolladora",
        department: "Compite",
        membershipStatus: "active",
        headline: "",
        bio: "",
        avatarUrl: null,
        links: [],
        appearance: DEFAULT_APPEARANCE,
      },
    });
  });

  it("rechaza avatar que no sea https y enlaces peligrosos", () => {
    const base = {
      fullName: "Ana Ruiz",
      position: "Desarrolladora",
      department: "Compite",
      membershipStatus: "active",
    };

    expect(validateMemberInput({ ...base, avatarUrl: "http://c3.com.sv/foto.png" }).ok).toBe(false);
    expect(validateMemberInput({ ...base, links: [rawLink({ url: "javascript:alert(1)" })] }).ok).toBe(false);
  });

  it("devuelve errores y no un miembro cuando faltan datos", () => {
    const result = validateMemberInput({ fullName: "   ", membershipStatus: "suspendido" });

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.errors.length).toBeGreaterThanOrEqual(2);
  });
});
