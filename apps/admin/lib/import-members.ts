import {
  isValidSlug,
  slugify,
  validateMemberInput,
  type MemberInput,
  type MembershipStatus,
  type Role,
  type UserStatus,
} from "@c3/config";

/**
 * Importación de miembros desde CSV (spec 2026-12-07, tarea T8). El planificador es puro: no lee ni escribe Firestore.
 * scripts/import-members.ts escribe con createMember, la misma transacción que usa el admin, y crear nunca publica:
 * toda tarjeta importada queda en borrador.
 */

// membershipStatus y el resto de columnas son opcionales (membershipStatus vacío = active).
const REQUIRED_COLUMNS = ["fullName", "email", "position", "department"];

export type ImportRow = {
  line: number;
  fullName: string;
  email: string;
  position: string;
  department: string;
  membershipStatus: string;
  role: string;
  accessEnabled: string;
  published: string;
  contactEmail: string;
  phone: string;
  whatsapp: string;
  linkedin: string;
};

/** Lo que se envía a createMember. Sin `published`: el alta siempre deja la tarjeta en borrador. */
export type ImportPayload = {
  slug: string;
  fullName: string;
  email: string;
  position: string;
  department: string;
  membershipStatus: MembershipStatus;
  links: unknown[];
  /** Acceso del usuario creado. Un miembro nunca recibe acceso por CSV: lo abre DIRECTORY_MEMBER_ACCESS. */
  access: { role: Role; status: UserStatus };
};

export type PlannedMember = { line: number; payload: ImportPayload };
export type ImportIssue = { line: number; reason: string };
export type ImportPlan = {
  create: PlannedMember[];
  skip: ImportIssue[];
  errors: ImportIssue[];
  conflicts: ImportIssue[];
};

type CsvRecord = { line: number; fields: string[] };
type ValidRow = {
  line: number;
  email: string;
  member: MemberInput;
  access: ImportPayload["access"];
  /** Enlaces tal como se leyeron: createMember los valida y normaliza él mismo (no se le pasan ya normalizados). */
  links: unknown[];
};

const byLine = (a: { line: number }, b: { line: number }) => a.line - b.line;

/** Lo que distingue a dos filas con el mismo correo (el correo ya es igual). */
const memberKey = (member: MemberInput) =>
  JSON.stringify([member.fullName, member.position, member.department, member.membershipStatus, member.links]);

/**
 * Planifica el alta de filas ya leídas. Un correo se crea una sola vez: si ya existe en el directorio se omite (ensayar
 * dos veces no duplica nada); si se repite en el archivo con los mismos datos se omite la copia; si se repite con datos
 * distintos, ninguna de sus filas se crea, para que alguien decida.
 */
export function planMemberImport(
  rows: ImportRow[],
  existingEmails: ReadonlySet<string>,
  existingSlugs: ReadonlySet<string>,
): ImportPlan {
  const plan: ImportPlan = { create: [], skip: [], errors: [], conflicts: [] };

  const valid: ValidRow[] = [];
  for (const { line, role, accessEnabled, published, contactEmail, phone, whatsapp, linkedin, ...base } of rows) {
    const links = contactLinks({ contactEmail, phone, whatsapp, linkedin });
    const result = validateMemberInput({ ...base, membershipStatus: base.membershipStatus || "active", links });
    const access = readAccess(role, accessEnabled, published);
    if (typeof access === "string") {
      plan.errors.push({ line, reason: access });
    } else if (!result.ok) {
      plan.errors.push({ line, reason: result.errors.join(" ") });
    } else if (result.member.email === null) {
      plan.errors.push({ line, reason: "Correo: obligatorio para importar." });
    } else {
      valid.push({ line, email: result.member.email, member: result.member, access, links });
    }
  }

  const groups = new Map<string, ValidRow[]>();
  for (const item of valid) {
    groups.set(item.email, [...(groups.get(item.email) ?? []), item]);
  }

  const pending: ValidRow[] = [];
  for (const group of groups.values()) {
    const [first, ...repeats] = group;
    if (existingEmails.has(first.email)) {
      for (const item of group) {
        plan.skip.push({ line: item.line, reason: "ya existe en el directorio" });
      }
    } else if (repeats.some((item) => memberKey(item.member) !== memberKey(first.member))) {
      const lines = group.map(({ line }) => line).join(", ");
      for (const item of group) {
        plan.conflicts.push({ line: item.line, reason: `correo repetido con datos distintos (líneas ${lines})` });
      }
    } else {
      for (const item of repeats) {
        plan.skip.push({ line: item.line, reason: `correo repetido en el archivo (línea ${first.line})` });
      }
      pending.push(first);
    }
  }

  // Los enlaces se asignan en el orden del archivo: el primero conserva el nombre base y los demás reciben -2, -3…
  const taken = new Set(existingSlugs);
  for (const item of pending.sort(byLine)) {
    const base = slugify(item.member.fullName);
    let slug = base;
    for (let n = 2; taken.has(slug); n += 1) {
      slug = `${base}-${n}`;
    }
    if (!isValidSlug(base) || !isValidSlug(slug)) {
      plan.errors.push({ line: item.line, reason: "No se puede generar un enlace válido a partir del nombre." });
      continue;
    }
    taken.add(slug);
    plan.create.push({
      line: item.line,
      payload: {
        slug,
        fullName: item.member.fullName,
        email: item.email,
        position: item.member.position,
        department: item.member.department,
        membershipStatus: item.member.membershipStatus,
        links: item.links,
        access: item.access,
      },
    });
  }

  for (const list of [plan.skip, plan.errors, plan.conflicts]) {
    list.sort(byLine);
  }
  return plan;
}

/**
 * Los contactos del CSV son candidatos: se guardan como enlaces OCULTOS (visible: false) en una tarjeta en borrador.
 * Mostrarlos es decisión posterior de la persona. Un valor no válido hace fallar la validación de enlaces de su fila.
 */
function contactLinks(c: { contactEmail: string; phone: string; whatsapp: string; linkedin: string }): unknown[] {
  const digits = (value: string) => value.replace(/^https?:\/\/wa\.me\//, "").replace(/\D/g, "");
  const number = (value: string) => (value ? `+${digits(value)}` : "");
  const items = [
    ["imp-email", "email", "Correo", c.contactEmail],
    ["imp-phone", "phone", "Teléfono", number(c.phone)],
    ["imp-whatsapp", "whatsapp", "WhatsApp", number(c.whatsapp || c.phone)],
    ["imp-linkedin", "linkedin", "LinkedIn", c.linkedin],
  ];
  const links = items.filter(([, , , url]) => url).map(([id, type, label, url]) => ({ id, type, label, url, visible: false }));
  // «Guardar contacto» va primero: es la acción principal de la tarjeta (solo usa lo que la persona muestre).
  return [{ id: "imp-save-contact", kind: "action", action: "save-contact", visible: true }, ...links];
}

/** role, accessEnabled y published del CSV: el acceso del usuario o el motivo del error de la fila. */
function readAccess(role: string, accessEnabled: string, published: string): ImportPayload["access"] | string {
  const flag = (value: string) => (value === "" || value === "false" ? false : value === "true" ? true : null);
  const [enabled, isPublished] = [flag(accessEnabled), flag(published)];
  if (role !== "" && role !== "member" && role !== "admin") return "Rol: usa admin o member.";
  if (enabled === null || isPublished === null) return "accessEnabled y published: usa true o false.";
  if (isPublished) return "published: no se importa publicado; publicar es una acción explícita en el editor.";
  if (role === "admin") return { role: "admin", status: enabled ? "active" : "inactive" };
  if (enabled) return "accessEnabled: un miembro no recibe acceso por CSV; se abre con DIRECTORY_MEMBER_ACCESS.";
  return { role: "member", status: "active" };
}

/**
 * Lee el CSV completo y lo planifica. Una cabecera incompleta o una comilla sin cerrar invalidan el archivo entero
 * (se lanza un error); una fila con otro número de columnas es un error de su línea y no corta el resto.
 */
export function planMemberCsv(
  text: string,
  existingEmails: ReadonlySet<string>,
  existingSlugs: ReadonlySet<string>,
): ImportPlan {
  const [header, ...body] = parseCsv(text);
  if (!header) {
    throw new Error("El archivo está vacío.");
  }
  const missing = REQUIRED_COLUMNS.filter((name) => !header.fields.includes(name));
  if (missing.length > 0) {
    throw new Error(`Falta la columna obligatoria: ${missing.join(", ")}.`);
  }

  const rows: ImportRow[] = [];
  const shape: ImportIssue[] = [];
  for (const record of body) {
    if (record.fields.length !== header.fields.length) {
      shape.push({
        line: record.line,
        reason: `La fila tiene ${record.fields.length} columnas y la cabecera ${header.fields.length}. Revisa las comas y las comillas.`,
      });
      continue;
    }
    const at = (name: string) => record.fields[header.fields.indexOf(name)] ?? "";
    rows.push({
      line: record.line,
      fullName: at("fullName"),
      email: at("email"),
      position: at("position"),
      department: at("department"),
      membershipStatus: at("membershipStatus"),
      role: at("role"),
      accessEnabled: at("accessEnabled"),
      published: at("published"),
      contactEmail: at("contactEmailCandidate"),
      phone: at("phoneCandidate"),
      whatsapp: at("whatsappUrlCandidate"),
      linkedin: at("linkedinUrlCandidate"),
    });
  }

  const plan = planMemberImport(rows, existingEmails, existingSlugs);
  plan.errors = [...shape, ...plan.errors].sort(byLine);
  return plan;
}

/**
 * Parser CSV mínimo: coma como separador, comillas dobles («""» dentro de comillas) y saltos de línea dentro de
 * comillas. Quita el BOM, acepta CRLF, ignora las líneas en blanco y recorta los campos.
 */
function parseCsv(text: string): CsvRecord[] {
  const source = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const records: CsvRecord[] = [];
  let fields: string[] = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let recordLine = 1;

  const endRecord = () => {
    fields.push(field);
    const values = fields.map((value) => value.trim());
    if (values.some((value) => value !== "")) {
      records.push({ line: recordLine, fields: values });
    }
    fields = [];
    field = "";
  };

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (inQuotes) {
      if (char === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        if (char === "\n") line += 1;
        field += char;
      }
    } else if (char === '"' && field.trim() === "") {
      inQuotes = true;
    } else if (char === ",") {
      fields.push(field);
      field = "";
    } else if (char === "\n") {
      endRecord();
      line += 1;
      recordLine = line;
    } else {
      field += char;
    }
  }
  if (inQuotes) {
    throw new Error(`Comilla sin cerrar: el registro que empieza en la línea ${recordLine} no termina.`);
  }
  endRecord();
  return records;
}

export type ImportArgs = {
  apply: boolean;
  confirmProduction: boolean;
  project: string | undefined;
  file: string | undefined;
  allowAdmins: boolean;
};

/** Banderas del script. Una bandera desconocida (o un typo) falla: nunca se ignora en silencio. */
export function parseImportArgs(argv: string[]): ImportArgs {
  const args: ImportArgs = { apply: false, confirmProduction: false, project: undefined, file: undefined, allowAdmins: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--apply") {
      args.apply = true;
    } else if (arg === "--confirm-production") {
      args.confirmProduction = true;
    } else if (arg === "--allow-admins") {
      args.allowAdmins = true;
    } else if (arg === "--project") {
      args.project = argv[index + 1];
      index += 1;
    } else if (arg === "--file") {
      args.file = argv[index + 1];
      index += 1;
    } else {
      throw new Error(`Bandera no reconocida: ${arg}.`);
    }
  }
  return args;
}
