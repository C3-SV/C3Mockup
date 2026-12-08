import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { parseImportArgs, planMemberCsv, planMemberImport, type ImportRow } from "@/lib/import-members";
import { createMember, listMembers } from "@/lib/members-repository";
import { FakeFirestore } from "./helpers/fake-firestore";

/**
 * Importación de miembros desde CSV (spec 2026-12-07, tarea T8). Todo es sintético (dominio example.com) y las
 * altas pasan por createMember, igual que en el admin: nunca se publica una tarjeta.
 */

const ACTOR = "import-members script";
const ANA = "ana.ejemplo@example.com";
const NONE = new Set<string>();
const HEADER = "fullName,email,position,department,membershipStatus";
const FIXTURE = path.resolve(__dirname, "fixtures", "members-sintetico.csv");

const row = (over: Partial<ImportRow> = {}): ImportRow => ({
  line: 2,
  fullName: "Ana Ejemplo",
  email: ANA,
  position: "Ingeniera",
  department: "Compite",
  membershipStatus: "active",
  role: "",
  accessEnabled: "",
  published: "",
  contactEmail: "",
  phone: "",
  whatsapp: "",
  linkedin: "",
  ...over,
});

const linesOf = (items: { line: number }[]) => items.map(({ line }) => line);

describe("parseImportArgs", () => {
  it("por defecto solo ensaya", () => {
    expect(parseImportArgs(["--file", "a.csv"])).toEqual({
      apply: false,
      confirmProduction: false,
      project: undefined,
      file: "a.csv",
      allowAdmins: false,
    });
  });

  it("lee --apply, --project y --confirm-production", () => {
    expect(
      parseImportArgs(["--file", "a.csv", "--apply", "--project", "c3-dev", "--confirm-production"]),
    ).toEqual({ apply: true, confirmProduction: true, project: "c3-dev", file: "a.csv", allowAdmins: false });
  });

  it("una bandera desconocida falla en vez de ignorarse", () => {
    expect(() => parseImportArgs(["--fichero", "a.csv"])).toThrow("Bandera no reconocida: --fichero.");
  });
});

describe("planMemberImport", () => {
  it("crea cada fila válida normalizando el correo y derivando el enlace del nombre", () => {
    const plan = planMemberImport([row({ email: "  Ana.Ejemplo@Example.COM " })], NONE, NONE);

    expect(plan.create).toEqual([
      {
        line: 2,
        payload: {
          slug: "ana-ejemplo",
          fullName: "Ana Ejemplo",
          email: ANA,
          position: "Ingeniera",
          department: "Compite",
          membershipStatus: "active",
          links: [{ id: "imp-save-contact", kind: "action", action: "save-contact", visible: true }],
          access: { role: "member", status: "active" },
        },
      },
    ]);
    expect(plan.errors).toEqual([]);
    expect(plan.skip).toEqual([]);
    expect(plan.conflicts).toEqual([]);
  });

  it("añade -2 y -3 cuando el enlace ya existe en el directorio o se repite en el archivo", () => {
    const plan = planMemberImport(
      [
        row({ line: 2, email: "a1@example.com" }),
        row({ line: 3, email: "a2@example.com" }),
        row({ line: 4, email: "a3@example.com" }),
      ],
      NONE,
      new Set(["ana-ejemplo"]),
    );

    expect(plan.create.map(({ payload }) => payload.slug)).toEqual(["ana-ejemplo-2", "ana-ejemplo-3", "ana-ejemplo-4"]);
  });

  it("omite los correos que ya existen: un segundo ensayo no planea nada", () => {
    const plan = planMemberImport([row()], new Set([ANA]), NONE);

    expect(plan.create).toEqual([]);
    expect(plan.skip).toEqual([{ line: 2, reason: expect.stringContaining("ya existe") }]);
  });

  it("omite el repetido idéntico del archivo y nunca crea dos veces el mismo correo", () => {
    const plan = planMemberImport([row({ line: 2 }), row({ line: 3 })], NONE, NONE);

    expect(linesOf(plan.create)).toEqual([2]);
    expect(plan.skip).toEqual([{ line: 3, reason: expect.stringContaining("línea 2") }]);
  });

  it("un correo repetido con datos distintos es conflicto y ninguna de sus filas se crea", () => {
    const plan = planMemberImport(
      [row({ line: 2 }), row({ line: 3, position: "Otro cargo" }), row({ line: 4, email: "b@example.com" })],
      NONE,
      NONE,
    );

    expect(linesOf(plan.conflicts)).toEqual([2, 3]);
    expect(linesOf(plan.create)).toEqual([4]);
  });

  it("reporta cada fila inválida con su línea y no la crea", () => {
    const plan = planMemberImport(
      [
        row({ line: 2, email: "no-es-correo" }),
        row({ line: 3, email: "" }),
        row({ line: 4, position: "" }),
        row({ line: 5, membershipStatus: "pendiente" }),
        row({ line: 6, fullName: "???", email: "simbolos@example.com" }),
      ],
      NONE,
      NONE,
    );

    expect(linesOf(plan.errors)).toEqual([2, 3, 4, 5, 6]);
    expect(plan.create).toEqual([]);
  });
});

describe("planMemberCsv", () => {
  it("exige la cabecera con las columnas obligatorias y un archivo no vacío", () => {
    expect(() => planMemberCsv("nombre,correo\nAna,ana@example.com", NONE, NONE)).toThrow("Falta la columna");
    expect(() => planMemberCsv("", NONE, NONE)).toThrow("El archivo está vacío.");
  });

  it("localiza las columnas por nombre, en cualquier orden", () => {
    const csv = "email,fullName,membershipStatus,department,position\nana@example.com,Ana Ejemplo,active,Compite,Ingeniera";

    expect(planMemberCsv(csv, NONE, NONE).create[0]?.payload).toMatchObject({
      email: "ana@example.com",
      fullName: "Ana Ejemplo",
      position: "Ingeniera",
    });
  });

  it("entiende BOM, CRLF, comas entre comillas y comillas escapadas", () => {
    const csv = `﻿${HEADER}\r\n"Pérez, Ana",ana@example.com,"Diseña ""UX""",Crea,active\r\n`;
    const plan = planMemberCsv(csv, NONE, NONE);

    expect(plan.create[0]).toMatchObject({
      line: 2,
      payload: { fullName: "Pérez, Ana", position: 'Diseña "UX"', department: "Crea" },
    });
  });

  it("una fila con otro número de columnas es error de su línea y no corta el resto", () => {
    const csv = [
      HEADER,
      "Ana, Ejemplo,ana@example.com,Ingeniera,Compite,active",
      "Luis Prueba,luis@example.com,Analista,Crea,active",
    ].join("\n");
    const plan = planMemberCsv(csv, NONE, NONE);

    expect(linesOf(plan.errors)).toEqual([2]);
    expect(linesOf(plan.create)).toEqual([3]);
  });

  it("cuenta las líneas físicas: un campo con salto de línea no desplaza los números", () => {
    const csv = `${HEADER}\n"Ana\nEjemplo",ana@example.com,Ingeniera,Compite,active\nLuis Prueba,luis@example.com,Analista,Crea,active`;

    expect(linesOf(planMemberCsv(csv, NONE, NONE).create)).toEqual([2, 4]);
  });

  it("ignora las líneas en blanco", () => {
    const csv = `${HEADER}\n\nAna Ejemplo,ana@example.com,Ingeniera,Compite,active\n\n`;

    expect(linesOf(planMemberCsv(csv, NONE, NONE).create)).toEqual([3]);
  });

  it("una comilla sin cerrar invalida el archivo entero", () => {
    expect(() => planMemberCsv(`${HEADER}\n"Ana,ana@example.com,x,y,active`, NONE, NONE)).toThrow("Comilla sin cerrar");
  });

  it("el fichero sintético de ejemplo se planifica como se documenta", () => {
    const plan = planMemberCsv(readFileSync(FIXTURE, "utf8"), NONE, NONE);

    expect(plan.create.map(({ line, payload }) => [line, payload.slug])).toEqual([
      [2, "ana-ejemplo"],
      [3, "luis-prueba-jr"],
      [4, "marta-muestra"],
      [7, "ana-ejemplo-2"],
    ]);
    expect(linesOf(plan.skip)).toEqual([5]);
    expect(linesOf(plan.errors)).toEqual([6, 8]);
    expect(plan.conflicts).toEqual([]);
  });
});

describe("acceso, publicación y contactos del CSV", () => {
  const plan = (over: Partial<ImportRow>) => planMemberImport([row(over)], NONE, NONE);

  it("guarda teléfono, WhatsApp, LinkedIn y correo como enlaces ocultos, y createMember los acepta", async () => {
    const [created] = plan({
      contactEmail: "ana@example.com",
      phone: "50370000000",
      whatsapp: "https://wa.me/50370000000",
      linkedin: "https://www.linkedin.com/in/ana",
    }).create;
    const { access, ...member } = created.payload;

    const db = new FakeFirestore();
    const detail = await createMember(db, ACTOR, member, access);

    expect(detail.card.links).toEqual([
      { id: "imp-save-contact", kind: "action", action: "save-contact", visible: true },
      expect.objectContaining({ type: "email", url: "mailto:ana@example.com", visible: false }),
      expect.objectContaining({ type: "phone", url: "tel:+50370000000", visible: false }),
      expect.objectContaining({ type: "whatsapp", url: "https://wa.me/50370000000", visible: false }),
      expect.objectContaining({ type: "linkedin", visible: false }),
    ]);
    expect(detail.card.published).toBe(false);
  });

  it("un administrador con accessEnabled queda activo; sin accessEnabled, inactivo", () => {
    expect(plan({ role: "admin", accessEnabled: "true" }).create[0].payload.access).toEqual({ role: "admin", status: "active" });
    expect(plan({ role: "admin" }).create[0].payload.access).toEqual({ role: "admin", status: "inactive" });
  });

  it("rechaza published=true, accessEnabled de un miembro y valores que no son true/false", () => {
    for (const over of [{ published: "true" }, { accessEnabled: "true" }, { accessEnabled: "si" }, { role: "dios" }]) {
      const result = plan(over);
      expect(result.create).toEqual([]);
      expect(result.errors).toHaveLength(1);
    }
  });

  it("acepta el CSV de la junta (sin membershipStatus) con membresía activa", () => {
    const csv = "fullName,email,department,position,role,published,accessEnabled,contactEmailCandidate,phoneCandidate,whatsappUrlCandidate,linkedinUrlCandidate,contactPublicationApproved" +
      "\nAna Ejemplo,ana@example.com,Tecnología,Líder,admin,false,true,ana@example.com,50370000000,https://wa.me/50370000000,,false";
    const result = planMemberCsv(csv, NONE, NONE);
    expect(result.errors).toEqual([]);
    expect(result.create[0].payload).toMatchObject({ membershipStatus: "active", access: { role: "admin", status: "active" } });
  });
});

describe("importación contra el Firestore simulado", () => {
  it("crea borradores sin publicar y un segundo ensayo no planea escrituras", async () => {
    const db = new FakeFirestore();
    const csv = readFileSync(FIXTURE, "utf8");
    const first = planMemberCsv(csv, NONE, NONE);
    for (const item of first.create) {
      const { access, ...member } = item.payload;
      await createMember(db, ACTOR, member, access);
    }

    const members = await listMembers(db);
    expect(members).toHaveLength(first.create.length);
    expect(members.every((member) => member.published === false)).toBe(true);

    const second = planMemberCsv(
      csv,
      new Set(members.map((member) => member.email)),
      new Set(members.map((member) => member.cardSlug)),
    );
    expect(second.create).toEqual([]);
    expect(second.conflicts).toEqual([]);
    expect(linesOf(second.errors)).toEqual([6, 8]);
  });
});
