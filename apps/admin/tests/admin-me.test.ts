import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isCardAction, OWNER_EDITABLE_FIELDS, type CardLink, type PublicMemberCard } from "@c3/config";
import {
  isSameDraft,
  removeOwnAvatar,
  saveOwnCard,
  toOwnDraft,
  toOwnPayload,
  toPreviewCard,
  uploadOwnAvatar,
} from "@/lib/admin-me";
import type { OwnCardView, OwnMemberView } from "@/lib/admin-types";

const CARD: OwnCardView = {
  slug: "ana-ruiz",
  published: false,
  displayName: "Ana R.",
  headline: "Programa",
  bio: "Bio",
  avatarUrl: null,
  appearance: { accent: "crea" },
  links: [
    { id: "l1", type: "email", label: "Correo", url: "mailto:ana@c3.com.sv", visible: true },
    { id: "l2", type: "website", label: "Web", url: "https://ana.dev", visible: false },
    { id: "l3", type: "phone", label: "Tel", url: "tel:+50370000000", visible: true },
  ],
};

const MEMBER: OwnMemberView = { fullName: "Ana Ruiz", position: "Coordinadora", department: "Compite", membershipStatus: "active", networking: { messagesEnabled: false, emailNotificationsEnabled: false } };

describe("borrador propio", () => {
  it("convierte los enlaces guardados en valores escritos (sin mailto: ni tel:)", () => {
    const draft = toOwnDraft(CARD, MEMBER);

    expect(draft.links[0]).toMatchObject({ type: "email", value: "ana@c3.com.sv" });
    expect(draft.links[2]).toMatchObject({ type: "phone", value: "+50370000000" });
    expect(draft.accent).toBe("crea");
  });

  it("el payload solo lleva los campos que el dueño puede editar", () => {
    const payload = toOwnPayload(toOwnDraft(CARD, MEMBER), MEMBER.position);

    expect(Object.keys(payload).sort()).toEqual(OWNER_EDITABLE_FIELDS.filter((field) => field !== "position").sort());
    expect(payload.links[0]).toEqual({ id: "l1", type: "email", label: "Correo", url: "ana@c3.com.sv", visible: true });
  });

  it("isSameDraft detecta cambios de texto, acento y orden de enlaces", () => {
    const base = toOwnDraft(CARD, MEMBER);

    expect(isSameDraft(base, toOwnDraft(CARD, MEMBER))).toBe(true);
    expect(isSameDraft(base, { ...base, accent: "conecta" })).toBe(false);
    expect(isSameDraft(base, { ...base, links: [base.links[1], base.links[0], base.links[2]] })).toBe(false);
  });
});

describe("vista previa", () => {
  it("refleja nombre, titular, acento, foto y solo los enlaces visibles en orden", () => {
    const draft = { ...toOwnDraft(CARD, MEMBER), displayName: "Ana", accent: "conecta" as const };
    const preview = toPreviewCard(draft, MEMBER, { slug: "ana-ruiz", avatarUrl: "https://foto.example/a.webp" });

    expect(preview.displayName).toBe("Ana");
    expect(preview.appearance.accent).toBe("conecta");
    expect(preview.links.filter((link): link is CardLink => !isCardAction(link)).map((link) => link.url)).toEqual(["mailto:ana@c3.com.sv", "tel:+50370000000"]);
    expect(preview.position).toBe("Coordinadora");
    expect(preview.avatarUrl).toBe("https://foto.example/a.webp");
  });

  it("sin nombre de presentación usa el completo y deja fuera los enlaces que no validan", () => {
    const draft = {
      ...toOwnDraft(CARD, MEMBER),
      displayName: "  ",
      links: [{ id: "x", type: "website" as const, label: "Web", value: "http://inseguro", visible: true }],
    };
    const preview: PublicMemberCard = toPreviewCard(draft, MEMBER, { slug: "ana-ruiz", avatarUrl: null });

    expect(preview.displayName).toBe("Ana Ruiz");
    expect(preview.links).toEqual([]);
  });
});

describe("llamadas a la API propia", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true, avatarUrl: "https://r2.example/members/m/avatar-1.webp" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("PATCH /api/me envía solo los campos permitidos", async () => {
    await saveOwnCard("token", { ...toOwnDraft(CARD, MEMBER), position: "  Mentora  " }, MEMBER.position);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe("/api/me");
    expect(init.method).toBe("PATCH");
    expect(Object.keys(JSON.parse(String(init.body))).sort()).toEqual([...OWNER_EDITABLE_FIELDS].sort());
    expect(JSON.parse(String(init.body)).position).toBe("Mentora");
  });

  it("subir la foto envía multipart con el campo file, sin Content-Type JSON", async () => {
    const result = await uploadOwnAvatar("token", new Blob(["x"], { type: "image/webp" }));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe("/api/me/avatar");
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get("file")).toBeInstanceOf(Blob);
    expect(init.headers).not.toHaveProperty("Content-Type");
    expect(result.avatarUrl).toBe("https://r2.example/members/m/avatar-1.webp");
  });

  it("quitar la foto hace DELETE /api/me/avatar", async () => {
    await removeOwnAvatar("token");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe("/api/me/avatar");
    expect(init.method).toBe("DELETE");
  });
});
