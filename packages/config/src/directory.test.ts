import { describe, expect, it } from "vitest";
import {
  DEFAULT_APPEARANCE,
  MAX_BIO,
  MAX_HEADLINE,
  MAX_LINKS,
  MAX_NAME,
  OWNER_EDITABLE_FIELDS,
  isValidSlug,
  linkTypes,
  normalizeEmail,
  slugify,
  toPublicCard,
  validateLinks,
  validateCardEntries,
  validateMemberInput,
  validateOwnerCardInput,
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

  it("incluye los tipos instagram y portfolio", () => {
    expect(linkTypes).toContain("instagram");
    expect(linkTypes).toContain("portfolio");
  });

  it.each(["instagram", "portfolio"] as const)("el tipo %s solo acepta https", (type) => {
    const result = validateLinks([rawLink({ type, url: "https://c3.com.sv/x" })]);

    expect(result.ok && result.links[0].url).toBe("https://c3.com.sv/x");
    expect(validateLinks([rawLink({ type, url: "http://c3.com.sv/x" })]).ok).toBe(false);
    expect(validateLinks([rawLink({ type, url: "javascript:alert(1)" })]).ok).toBe(false);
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

  it("ignora el theme de los documentos antiguos y proyecta solo el acento", () => {
    const legacy = {
      slug: "ana-ruiz",
      displayName: "Ana Ruiz",
      position: "Desarrolladora",
      department: "Compite",
      headline: "",
      bio: "",
      avatarUrl: null,
      links: [],
      appearance: { theme: "light", accent: "crea" } as const,
    };

    expect(toPublicCard(legacy).appearance).toEqual({ accent: "crea" });
  });
});

describe("apariencia", () => {
  it("el modelo solo tiene acento: el valor por defecto no lleva theme", () => {
    expect(DEFAULT_APPEARANCE).toEqual({ accent: "compite" });
  });

  it("validateMemberInput ignora theme y guarda solo el acento", () => {
    const result = validateMemberInput({
      fullName: "Ana Ruiz",
      position: "Desarrolladora",
      department: "Compite",
      membershipStatus: "active",
      accent: "conecta",
      theme: "dark",
    });

    expect(result.ok && result.member.appearance).toEqual({ accent: "conecta" });
  });
});

describe("validateOwnerCardInput", () => {
  it("acepta un cargo válido, lo recorta y rechaza cargos vacíos o fuera del límite", () => {
    expect(validateOwnerCardInput({ position: "  Mentora técnica  " })).toEqual({ ok: true, fields: { position: "Mentora técnica" } });
    expect(validateOwnerCardInput({ position: " " }).ok).toBe(false);
    expect(validateOwnerCardInput({ position: "a".repeat(MAX_NAME + 1) }).ok).toBe(false);
  });
  it("solo permite los campos editables por el dueño, en ese orden", () => {
    expect(OWNER_EDITABLE_FIELDS).toEqual(["displayName", "position", "headline", "bio", "links", "accent"]);
  });

  it("permite ordenar acciones internas con enlaces, pero nunca convertirlas en URL", () => {
    const action = { id: "action-save-contact", kind: "action", action: "save-contact", visible: true };
    const result = validateCardEntries([action, rawLink({ id: "linkedin", type: "linkedin" }), {
      id: "action-leave-message", kind: "action", action: "leave-message", visible: false,
    }]);
    expect(result).toEqual({
      ok: true,
      entries: [action, rawLink({ id: "linkedin", type: "linkedin", url: "https://c3.com.sv/" }), {
        id: "action-leave-message", kind: "action", action: "leave-message", visible: false,
      }],
    });
    expect(validateCardEntries([{ ...action, url: "https://evil.test" }]).ok).toBe(false);
    expect(validateCardEntries([{ ...action, action: "javascript:alert(1)" }]).ok).toBe(false);
  });

  it("rechaza acciones duplicadas, ids repetidos y más de 12 enlaces externos", () => {
    const action = { id: "save", kind: "action", action: "save-contact", visible: true };
    expect(validateCardEntries([action, { ...action, id: "save-2" }]).ok).toBe(false);
    expect(validateCardEntries([rawLink(), rawLink()]).ok).toBe(false);
    expect(validateCardEntries(Array.from({ length: 13 }, (_, i) => rawLink({ id: `l${i}` }))).ok).toBe(false);
  });

  it("devuelve únicamente los campos presentes, con el nombre recortado", () => {
    expect(validateOwnerCardInput({ displayName: "  Ana R.  ", accent: "crea" })).toEqual({
      ok: true,
      fields: { displayName: "Ana R.", accent: "crea" },
    });
  });

  it("acepta un objeto vacío sin devolver campos", () => {
    expect(validateOwnerCardInput({})).toEqual({ ok: true, fields: {} });
  });

  it.each([
    "slug",
    "published",
    "department",
    "avatarUrl",
    "avatar",
    "appearance",
    "theme",
    "role",
    "memberId",
    "email",
    "authUid",
    "fullName",
    "membershipStatus",
  ])("rechaza el campo %s con «Campo no permitido»", (field) => {
    expect(validateOwnerCardInput({ displayName: "Ana", [field]: "x" })).toEqual({
      ok: false,
      errors: ["Campo no permitido"],
    });
  });

  it("el nombre de presentación es obligatorio y llega hasta MAX_NAME", () => {
    expect(validateOwnerCardInput({ displayName: "   " }).ok).toBe(false);
    expect(validateOwnerCardInput({ displayName: "" }).ok).toBe(false);
    expect(validateOwnerCardInput({ displayName: null }).ok).toBe(false);
    expect(validateOwnerCardInput({ displayName: "a".repeat(MAX_NAME) }).ok).toBe(true);
    expect(validateOwnerCardInput({ displayName: "a".repeat(MAX_NAME + 1) }).ok).toBe(false);
  });

  it("titular y biografía son opcionales, con límite, y null las vacía", () => {
    expect(validateOwnerCardInput({ headline: "", bio: null })).toEqual({
      ok: true,
      fields: { headline: "", bio: "" },
    });
    expect(validateOwnerCardInput({ headline: "h".repeat(MAX_HEADLINE + 1) }).ok).toBe(false);
    expect(validateOwnerCardInput({ bio: "b".repeat(MAX_BIO + 1) }).ok).toBe(false);
  });

  it("los enlaces pasan por validateLinks: https y sin javascript:", () => {
    const result = validateOwnerCardInput({
      links: [rawLink({ type: "instagram", url: "https://instagram.com/c3" })],
    });

    expect(result.ok && result.fields.links).toEqual([
      { id: "l1", type: "instagram", label: "Web", url: "https://instagram.com/c3", visible: true },
    ]);
    expect(validateOwnerCardInput({ links: [rawLink({ url: "javascript:alert(1)" })] }).ok).toBe(false);
    expect(validateOwnerCardInput({ links: "https://c3.com.sv" }).ok).toBe(false);
    expect(validateOwnerCardInput({ links: null }).ok).toBe(false);
  });

  it("el acento debe ser una línea válida; vacío no vuelve al valor por defecto", () => {
    expect(validateOwnerCardInput({ accent: "rojo" }).ok).toBe(false);
    expect(validateOwnerCardInput({ accent: "" }).ok).toBe(false);
    expect(validateOwnerCardInput({ accent: null }).ok).toBe(false);
  });

  it("rechaza datos que no son un objeto, incluido un arreglo", () => {
    expect(validateOwnerCardInput(null).ok).toBe(false);
    expect(validateOwnerCardInput("ana").ok).toBe(false);
    expect(validateOwnerCardInput([]).ok).toBe(false);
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
