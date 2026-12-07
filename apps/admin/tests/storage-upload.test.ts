import { describe, expect, it } from "vitest";
import { MAX_AVATAR_INPUT_BYTES } from "@c3/config";
import { readImageUpload } from "@/lib/storage/upload";

/** Lectura del multipart: sin Content-Length válido no se llega a leer el cuerpo (evita cargarlo entero en memoria). */

const body = () => {
  const form = new FormData();
  form.set("file", new File(["abc"], "a.jpg", { type: "image/jpeg" }));
  return form;
};
const req = (headers: Record<string, string>) => new Request("https://admin.test/x", { method: "POST", headers, body: body() });
const statusOf = async (request: Request) => readImageUpload(request).then(() => 0, (error: { status: number }) => error.status);

describe("readImageUpload", () => {
  it("sin Content-Length responde 411", async () => {
    expect(await statusOf(req({}))).toBe(411);
  });

  it("con Content-Length no numérico responde 411", async () => {
    expect(await statusOf(req({ "content-length": "abc" }))).toBe(411);
    expect(await statusOf(req({ "content-length": "-5" }))).toBe(411);
    expect(await statusOf(req({ "content-length": "1e3" }))).toBe(411);
  });

  it("con Content-Length mayor que el tope más el margen responde 413", async () => {
    expect(await statusOf(req({ "content-length": String(MAX_AVATAR_INPUT_BYTES + 1024 * 1024 + 1) }))).toBe(413);
  });

  it("con Content-Length válido lee el archivo", async () => {
    const buffer = await readImageUpload(req({ "content-length": "200" }));
    expect(buffer.toString()).toBe("abc");
  });
});
