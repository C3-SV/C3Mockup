import { describe, expect, it } from "vitest";
import {
  createMember,
  getMember,
  getOwnMemberProfile,
  listMembers,
  updateMember,
} from "@/lib/members-repository";
import { createUser, resolveUserForAuth } from "@/lib/users-repository";
import { FakeFirestore } from "./helpers/fake-firestore";

/**
 * Miembros, tarjetas y su usuario (spec 2026-12-07 §3 y §5). Corre contra el Firestore simulado: cada alta o cambio
 * debe ser una sola confirmación con todas sus escrituras, o ninguna.
 */

const ACTOR = "chris@c3.com.sv";
const ANA = "ana@c3.com.sv";
const LUIS = "luis@c3.com.sv";
const CONFLICT_SLUG = "Ese enlace ya está en uso; elige otro.";

const payload = (over: Record<string, unknown> = {}) => ({
  fullName: "Ana Pérez",
  email: ANA,
  position: "Ingeniera de software",
  department: "Compite",
  membershipStatus: "active",
  headline: "",
  bio: "",
  avatarUrl: null,
  links: [],
  accent: "compite",
  ...over,
});

const writesOf = (db: FakeFirestore, index: number) => db.commits[index]?.writes.map((write) => write.path).sort();

describe("createMember", () => {
  it("crea miembro, usuario y tarjeta borrador en una sola transacción, y nunca publica", async () => {
    const db = new FakeFirestore();

    const member = await createMember(db, ACTOR, payload());

    expect(db.commits).toHaveLength(1);
    expect(writesOf(db, 0)).toEqual([`members/${member.id}`, "memberCards/ana-perez", `users/${ANA}`].sort());
    expect(member).toMatchObject({
      id: expect.any(String),
      fullName: "Ana Pérez",
      email: ANA,
      cardSlug: "ana-perez",
      membershipStatus: "active",
      user: { role: "member", status: "active", linked: false },
      card: {
        slug: "ana-perez",
        memberId: member.id,
        displayName: "Ana Pérez",
        published: false,
        appearance: { accent: "compite" },
      },
    });
    expect(db.read("memberCards", "ana-perez")).not.toHaveProperty("appearance.theme");
    expect(db.read("members", member.id)).toMatchObject({ userId: ANA, cardSlug: "ana-perez" });
    expect(db.read("users", ANA)).toMatchObject({
      role: "member",
      status: "active",
      authUid: null,
      memberId: member.id,
      roleUpdatedBy: ACTOR,
    });
  });

  it("usa el slug indicado; sin él, el derivado del nombre", async () => {
    const db = new FakeFirestore();

    const member = await createMember(db, ACTOR, payload({ slug: "ana-c3" }));

    expect(member.cardSlug).toBe("ana-c3");
    expect(db.read("memberCards", "ana-c3")).toMatchObject({ slug: "ana-c3", memberId: member.id });
  });

  it("un slug ya usado es un 409 y no escribe nada", async () => {
    const db = new FakeFirestore();
    await createMember(db, ACTOR, payload());

    const duplicate = createMember(db, ACTOR, payload({ email: "otra@c3.com.sv", slug: "ana-perez" }));
    await expect(duplicate).rejects.toMatchObject({ status: 409, message: CONFLICT_SLUG });
    expect(db.ids("members")).toHaveLength(1);
    expect(db.ids("users")).toEqual([ANA]);
    expect(db.commits).toHaveLength(1);
  });

  it("dos altas concurrentes con el mismo slug: solo una tiene éxito", async () => {
    const db = new FakeFirestore();
    // Las dos transacciones leen antes de que cualquiera confirme.
    let arrived = 0;
    let release!: () => void;
    const opened = new Promise<void>((resolve) => {
      release = resolve;
    });
    db.beforeCommit = async ({ attempt }) => {
      if (attempt !== 1) return;
      arrived += 1;
      if (arrived === 2) release();
      await opened;
    };

    const results = await Promise.allSettled([
      createMember(db, ACTOR, payload()),
      createMember(db, ACTOR, payload({ email: "otra@c3.com.sv", fullName: "Otra Persona", slug: "ana-perez" })),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(results.find((result) => result.status === "rejected")).toMatchObject({
      reason: { status: 409, message: CONFLICT_SLUG },
    });
    expect(db.ids("members")).toHaveLength(1);
  });

  it("un correo ya vinculado a otro miembro es un 409 y no escribe nada", async () => {
    const db = new FakeFirestore();
    await createMember(db, ACTOR, payload());

    await expect(createMember(db, ACTOR, payload({ fullName: "Ana Lopez" }))).rejects.toMatchObject({ status: 409 });
    expect(db.ids("members")).toHaveLength(1);
    expect(db.commits).toHaveLength(1);
  });

  it("un usuario existente sin miembro recibe el memberId sin cambiar su rol ni su estado", async () => {
    const db = new FakeFirestore();
    await createUser(db, ACTOR, { email: ANA, role: "admin" });

    const member = await createMember(db, ACTOR, payload());

    expect(db.read("users", ANA)).toMatchObject({ role: "admin", status: "active", memberId: member.id });
    expect(member.user).toMatchObject({ role: "admin", status: "active" });
  });

  it("un alta con membresía inactiva crea al usuario inactivo, sin acceso", async () => {
    const db = new FakeFirestore();

    const member = await createMember(db, ACTOR, payload({ membershipStatus: "inactive" }));

    expect(member.user).toMatchObject({ role: "member", status: "inactive" });
    expect(db.read("users", ANA)).toMatchObject({ status: "inactive" });
    await expect(resolveUserForAuth(db, { uid: "uid-ana", email: ANA })).rejects.toMatchObject({ status: 403 });
  });

  it("un usuario existente sin miembro toma el estado de la membresía si es miembro, pero no si es administrador", async () => {
    const db = new FakeFirestore();
    await createUser(db, ACTOR, { email: ANA, role: "member" });
    await createUser(db, ACTOR, { email: LUIS, role: "admin" });

    await createMember(db, ACTOR, payload({ membershipStatus: "inactive" }));
    await createMember(
      db,
      ACTOR,
      payload({ fullName: "Luis Mena", email: LUIS, slug: "luis-mena", membershipStatus: "inactive" }),
    );

    expect(db.read("users", ANA)).toMatchObject({ role: "member", status: "inactive" });
    expect(db.read("users", LUIS)).toMatchObject({ role: "admin", status: "active" });
  });

  it("nombre sin caracteres útiles, slug inválido, enlace peligroso o campos no permitidos son un 400 sin escribir", async () => {
    const db = new FakeFirestore();
    const rejected = [
      payload({ fullName: "AB" }),
      payload({ slug: "Ana Perez" }),
      payload({ links: [{ id: "l1", type: "website", label: "Web", url: "javascript:alert(1)", visible: true }] }),
      payload({ email: undefined }),
      payload({ published: true }),
      payload({ role: "admin" }),
      payload({ userId: "otra@c3.com.sv" }),
      payload({ memberId: "m-1" }),
    ];

    for (const input of rejected) {
      await expect(createMember(db, ACTOR, input)).rejects.toMatchObject({ status: 400 });
    }
    expect(db.commits).toEqual([]);
    expect(db.ids("members")).toEqual([]);
  });
});

describe("updateMember", () => {
  it("publicar exige membresía activa: un 409 y la tarjeta queda igual", async () => {
    const db = new FakeFirestore();
    const member = await createMember(db, ACTOR, payload({ membershipStatus: "inactive" }));

    await expect(updateMember(db, member.id, ACTOR, { published: true })).rejects.toMatchObject({ status: 409 });
    expect(db.read("memberCards", "ana-perez")).toMatchObject({ published: false });
  });

  it("publicar una membresía activa publica la tarjeta; despublicar la deja en borrador", async () => {
    const db = new FakeFirestore();
    const member = await createMember(db, ACTOR, payload());

    const published = await updateMember(db, member.id, ACTOR, { published: true });
    expect(published.card.published).toBe(true);

    const draft = await updateMember(db, member.id, ACTOR, { published: false });
    expect(draft.card.published).toBe(false);
  });

  it("desactivar la membresía despublica la tarjeta y desactiva al usuario miembro en la misma transacción", async () => {
    const db = new FakeFirestore();
    const member = await createMember(db, ACTOR, payload());
    await updateMember(db, member.id, ACTOR, { published: true });
    const commits = db.commits.length;

    await updateMember(db, member.id, ACTOR, { membershipStatus: "inactive" });

    expect(db.commits).toHaveLength(commits + 1);
    expect(writesOf(db, commits)).toEqual([`members/${member.id}`, "memberCards/ana-perez", `users/${ANA}`].sort());
    expect(db.read("memberCards", "ana-perez")).toMatchObject({ published: false });
    expect(db.read("members", member.id)).toMatchObject({ membershipStatus: "inactive" });
    expect(db.read("users", ANA)).toMatchObject({ role: "member", status: "inactive" });
  });

  it("desactivar la membresía de un administrador no toca su usuario", async () => {
    const db = new FakeFirestore();
    await createUser(db, ACTOR, { email: ANA, role: "admin" });
    const member = await createMember(db, ACTOR, payload());
    await updateMember(db, member.id, ACTOR, { published: true });

    await updateMember(db, member.id, ACTOR, { membershipStatus: "inactive" });

    expect(db.read("users", ANA)).toMatchObject({ role: "admin", status: "active", memberId: member.id });
    expect(db.read("memberCards", "ana-perez")).toMatchObject({ published: false });
  });

  it("reactivar la membresía reactiva al usuario miembro, pero no republica la tarjeta", async () => {
    const db = new FakeFirestore();
    const member = await createMember(db, ACTOR, payload());
    await updateMember(db, member.id, ACTOR, { published: true });
    await updateMember(db, member.id, ACTOR, { membershipStatus: "inactive" });

    const reactivated = await updateMember(db, member.id, ACTOR, { membershipStatus: "active" });

    expect(reactivated.membershipStatus).toBe("active");
    expect(reactivated.card.published).toBe(false);
    expect(db.read("users", ANA)).toMatchObject({ status: "active" });
    expect(db.read("memberCards", "ana-perez")).toMatchObject({ published: false });
  });

  it("slug, correo, usuario, miembro, rol y cualquier otro campo fuera de la lista son un 400 sin escribir", async () => {
    const db = new FakeFirestore();
    const member = await createMember(db, ACTOR, payload());
    const commits = db.commits.length;

    for (const input of [
      { slug: "otra-tarjeta" },
      { email: "otra@c3.com.sv" },
      { userId: "otra@c3.com.sv" },
      { memberId: "m-1" },
      { cardSlug: "otra-tarjeta" },
      { role: "admin" },
    ]) {
      await expect(updateMember(db, member.id, ACTOR, input)).rejects.toMatchObject({ status: 400 });
    }
    expect(db.commits).toHaveLength(commits);
    expect(db.read("users", ANA)).toMatchObject({ role: "member" });
  });

  it("nombre, cargo y departamento se sincronizan entre miembro y tarjeta; el slug no cambia", async () => {
    const db = new FakeFirestore();
    const member = await createMember(db, ACTOR, payload());

    await updateMember(db, member.id, ACTOR, { fullName: "Ana Lopez", position: "Líder técnica" });

    expect(db.read("members", member.id)).toMatchObject({ fullName: "Ana Lopez", position: "Líder técnica" });
    expect(db.read("memberCards", "ana-perez")).toMatchObject({
      displayName: "Ana Lopez",
      position: "Líder técnica",
      department: "Compite",
    });
  });

  it("un enlace guardado sigue válido al editar otro campo; un enlace nuevo se valida", async () => {
    const db = new FakeFirestore();
    const member = await createMember(
      db,
      ACTOR,
      payload({ links: [{ id: "mail", type: "email", label: "Correo", url: ANA, visible: true }] }),
    );

    await updateMember(db, member.id, ACTOR, { position: "Líder técnica" });
    expect(db.read("memberCards", "ana-perez")).toMatchObject({
      links: [{ id: "mail", type: "email", label: "Correo", url: `mailto:${ANA}`, visible: true }],
    });

    await expect(
      updateMember(db, member.id, ACTOR, {
        links: [{ id: "x", type: "website", label: "Web", url: "javascript:alert(1)", visible: true }],
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("un valor no válido o un miembro inexistente son un 400 o un 404 sin escribir", async () => {
    const db = new FakeFirestore();
    const member = await createMember(db, ACTOR, payload());
    const commits = db.commits.length;

    await expect(updateMember(db, member.id, ACTOR, { published: "sí" })).rejects.toMatchObject({ status: 400 });
    await expect(updateMember(db, "no-existe", ACTOR, { published: true })).rejects.toMatchObject({ status: 404 });
    expect(db.commits).toHaveLength(commits);
  });
});

describe("nombre de presentación y apariencia", () => {
  it("el nombre de presentación sigue al nombre completo solo si aún era igual a él", async () => {
    const db = new FakeFirestore();
    const ana = await createMember(db, ACTOR, payload());
    const luis = await createMember(db, ACTOR, payload({ fullName: "Luis Mena", email: LUIS, slug: "luis-mena" }));
    // El dueño eligió otro nombre de presentación para Ana: no debe pisarse.
    db.put("memberCards", "ana-perez", { ...db.read("memberCards", "ana-perez"), displayName: "Ani" });

    await updateMember(db, ana.id, ACTOR, { fullName: "Ana Lopez" });
    await updateMember(db, luis.id, ACTOR, { fullName: "Luis M." });

    expect(db.read("memberCards", "ana-perez")).toMatchObject({ displayName: "Ani" });
    expect(db.read("memberCards", "luis-mena")).toMatchObject({ displayName: "Luis M." });
  });

  it("una tarjeta con theme de Fase 1 se lee con solo el acento y se guarda sin theme", async () => {
    const db = new FakeFirestore();
    const ana = await createMember(db, ACTOR, payload());
    db.put("memberCards", "ana-perez", {
      ...db.read("memberCards", "ana-perez"),
      appearance: { theme: "dark", accent: "crea" },
    });

    const detail = await getMember(db, ana.id);
    expect(detail.card.appearance).toEqual({ accent: "crea" });

    await updateMember(db, ana.id, ACTOR, { published: true });
    expect(db.read("memberCards", "ana-perez")).toMatchObject({ appearance: { accent: "crea" } });
    expect(db.read("memberCards", "ana-perez")?.appearance).not.toHaveProperty("theme");
  });
});

describe("lectura de miembros", () => {
  it("la lista y el detalle marcan si hay usuario vinculado y nunca exponen el UID", async () => {
    const db = new FakeFirestore();
    const member = await createMember(db, ACTOR, payload());
    await resolveUserForAuth(db, { uid: "uid-secreto", email: ANA });

    const list = await listMembers(db);
    const detail = await getMember(db, member.id);

    expect(list).toEqual([
      {
        id: member.id,
        fullName: "Ana Pérez",
        department: "Compite",
        position: "Ingeniera de software",
        membershipStatus: "active",
        email: ANA,
        cardSlug: "ana-perez",
        published: false,
        avatarUrl: null,
        linked: true,
      },
    ]);
    expect(detail.user).toEqual({ role: "member", status: "active", linked: true });
    expect(JSON.stringify(list)).not.toContain("uid-secreto");
    expect(JSON.stringify(detail)).not.toContain("uid-secreto");
  });

  it("un miembro inexistente es un 404", async () => {
    await expect(getMember(new FakeFirestore(), "no-existe")).rejects.toMatchObject({ status: 404 });
  });

  it("un id que Firestore no admite (., .., __x__) es un 404 o un perfil vacío, nunca un error de Firestore", async () => {
    const db = new FakeFirestore();
    await createMember(db, ACTOR, payload());

    for (const id of [".", "..", "__x__", "a/b"]) {
      await expect(getMember(db, id), id).rejects.toMatchObject({ status: 404 });
      await expect(updateMember(db, id, ACTOR, { published: true }), id).rejects.toMatchObject({ status: 404 });
      expect(await getOwnMemberProfile(db, id), id).toBeNull();
    }
    expect(db.commits).toHaveLength(1);
  });

  it("el perfil propio solo contiene el miembro y la tarjeta del llamante", async () => {
    const db = new FakeFirestore();
    const ana = await createMember(db, ACTOR, payload());
    await createMember(db, ACTOR, payload({ fullName: "Luis Mena", email: "luis@c3.com.sv", slug: "luis-mena" }));

    const profile = await getOwnMemberProfile(db, ana.id);

    expect(profile).toEqual({
      member: {
        fullName: "Ana Pérez",
        position: "Ingeniera de software",
        department: "Compite",
        membershipStatus: "active",
        networking: { messagesEnabled: false, emailNotificationsEnabled: false },
      },
      card: {
        slug: "ana-perez",
        published: false,
        displayName: "Ana Pérez",
        headline: "",
        bio: "",
        avatar: null,
        avatarUrl: null,
        links: [],
        appearance: { accent: "compite" },
      },
    });
    expect(JSON.stringify(profile)).not.toContain("Luis");
    expect(await getOwnMemberProfile(db, null)).toBeNull();
  });
});
