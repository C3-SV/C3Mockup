import { describe, expect, it } from "vitest";
import { buildMediaUrl, isMemberAvatarKey, memberAvatarPrefix } from "./media";

const BASE = "https://pub.example.dev";
const AVATAR = "members/m1/avatar-6f1c2a9e-0d4b-4c3a-9b8e-1a2b3c4d5e6f.webp";

describe("buildMediaUrl", () => {
  it("une la base sin barra final con la clave", () => {
    expect(buildMediaUrl(`${BASE}/`, AVATAR)).toBe(`${BASE}/${AVATAR}`);
    expect(buildMediaUrl(`${BASE}///`, AVATAR)).toBe(`${BASE}/${AVATAR}`);
    expect(buildMediaUrl(BASE, "brand/directory/x.webp")).toBe(`${BASE}/brand/directory/x.webp`);
  });

  it.each([[undefined], [""], ["   "], ["/"]])("devuelve null sin base (%j)", (base) => {
    expect(buildMediaUrl(base, AVATAR)).toBeNull();
  });

  it.each([["pub.example.dev"], ["//pub.example.dev"], ["http://pub.example.dev"]])(
    "devuelve null si la base no es https (%j)",
    (base) => {
      expect(buildMediaUrl(base, AVATAR)).toBeNull();
    },
  );

  it.each([
    [""],
    ["/members/m1/avatar-a.webp"],
    ["members/../secreto.webp"],
    ["members/m1/../../secreto.webp"],
    ["members//avatar-a.webp"],
    ["members/m1/avatar-a.webp/.."],
  ])("devuelve null para la clave insegura %j", (key) => {
    expect(buildMediaUrl(BASE, key)).toBeNull();
  });
});

describe("memberAvatarPrefix", () => {
  it("es la carpeta del miembro más el prefijo de su foto", () => {
    expect(memberAvatarPrefix("m1")).toBe("members/m1/avatar-");
  });
});

describe("isMemberAvatarKey", () => {
  it("acepta la clave de foto generada para ese miembro", () => {
    expect(isMemberAvatarKey("m1", AVATAR)).toBe(true);
  });

  it.each([
    ["otro miembro", "m2", AVATAR],
    ["otra carpeta", "m1", "brand/directory/6f1c2a9e.webp"],
    ["otra extensión", "m1", "members/m1/avatar-6f1c.png"],
    ["otro nombre de archivo", "m1", "members/m1/logo.webp"],
    ["sin identificador", "m1", "members/m1/avatar-.webp"],
    ["subida de carpeta", "m1", "members/m1/avatar-../../m2/avatar-x.webp"],
    ["subcarpeta", "m1", "members/m1/avatar-x/y.webp"],
    ["prefijo parecido", "m1", "members/m1x/avatar-a.webp"],
  ])("rechaza la clave de %s", (_, memberId, key) => {
    expect(isMemberAvatarKey(memberId, key)).toBe(false);
  });

  it("rechaza un memberId que no es un id seguro", () => {
    expect(isMemberAvatarKey("../m1", "members/../m1/avatar-a.webp")).toBe(false);
  });
});
