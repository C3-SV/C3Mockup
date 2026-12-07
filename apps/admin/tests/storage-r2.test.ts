import { beforeEach, describe, expect, it, vi } from "vitest";
import { DeleteObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { ApiError } from "@/lib/event-page-repository";
import { createR2Store, mediaPublicUrl } from "@/lib/storage/r2";

/**
 * Almacenamiento R2 (spec 2026-12-07 §2). El cliente S3 se sustituye por uno que anota las órdenes: así se comprueba
 * qué se envía al bucket sin hablar con Cloudflare. Las credenciales de estas pruebas son de mentira.
 */

const fake = vi.hoisted(() => ({
  configs: [] as unknown[],
  sent: [] as unknown[],
  /** Respuesta de cada orden; sin definir, el SDK recibe un objeto vacío. */
  respond: undefined as ((command: unknown) => unknown) | undefined,
}));

vi.mock("@aws-sdk/client-s3", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@aws-sdk/client-s3")>();
  class FakeS3Client {
    constructor(config: unknown) {
      fake.configs.push(config);
    }
    async send(command: unknown) {
      fake.sent.push(command);
      return fake.respond?.(command) ?? {};
    }
  }
  return { ...actual, S3Client: FakeS3Client };
});

const ENV = {
  R2_ACCOUNT_ID: "acc123",
  R2_ACCESS_KEY_ID: "test-key-id",
  R2_SECRET_ACCESS_KEY: "test-secret",
  R2_BUCKET_NAME: "c3-media-test",
  R2_PUBLIC_BASE_URL: "https://pub.example.dev/",
};
const KEY = "members/m1/avatar-6f1c2a9e-0d4b-4c3a-9b8e-1a2b3c4d5e6f.webp";

beforeEach(() => {
  fake.configs.length = 0;
  fake.sent.length = 0;
  fake.respond = undefined;
});

function notFound() {
  return Object.assign(new Error("Not Found"), { name: "NotFound", $metadata: { httpStatusCode: 404 } });
}

describe("createR2Store · cliente", () => {
  it("no crea el cliente S3 hasta la primera operación", async () => {
    const store = createR2Store(ENV);

    expect(fake.configs).toHaveLength(0);
    await store.head(KEY);
    expect(fake.configs).toHaveLength(1);
  });

  it("apunta al endpoint de la cuenta con región auto y las credenciales del entorno", async () => {
    await createR2Store(ENV).head(KEY);

    expect(fake.configs[0]).toMatchObject({
      region: "auto",
      endpoint: "https://acc123.r2.cloudflarestorage.com",
      credentials: { accessKeyId: "test-key-id", secretAccessKey: "test-secret" },
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  });

  it.each(["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET_NAME"])(
    "responde 500 sin valores si falta %s",
    async (missing) => {
      const env = { ...ENV, [missing]: "   " };
      const error = await createR2Store(env)
        .put(KEY, Buffer.from("x"), { contentType: "image/webp", cacheControl: "no-cache" })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(500);
      expect((error as ApiError).message).toBe("Almacenamiento no configurado.");
      expect(JSON.stringify(error)).not.toContain("test-secret");
      expect(fake.configs).toHaveLength(0);
    },
  );
});

describe("createR2Store · operaciones", () => {
  it("put escribe en el bucket del entorno con tipo y caché", async () => {
    const body = Buffer.from("webp");
    const cacheControl = "public, max-age=31536000, immutable";

    await createR2Store(ENV).put(KEY, body, { contentType: "image/webp", cacheControl });

    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]).toBeInstanceOf(PutObjectCommand);
    expect((fake.sent[0] as PutObjectCommand).input).toEqual({
      Bucket: "c3-media-test",
      Key: KEY,
      Body: body,
      ContentType: "image/webp",
      CacheControl: cacheControl,
    });
  });

  it("delete borra la clave en el bucket del entorno", async () => {
    await createR2Store(ENV).delete(KEY);

    expect(fake.sent[0]).toBeInstanceOf(DeleteObjectCommand);
    expect((fake.sent[0] as DeleteObjectCommand).input).toEqual({ Bucket: "c3-media-test", Key: KEY });
  });

  it("head devuelve el tamaño del objeto", async () => {
    fake.respond = () => ({ ContentLength: 1234 });

    expect(await createR2Store(ENV).head(KEY)).toEqual({ sizeBytes: 1234 });
    expect(fake.sent[0]).toBeInstanceOf(HeadObjectCommand);
  });

  it("head devuelve null si el objeto no existe", async () => {
    fake.respond = () => {
      throw notFound();
    };

    expect(await createR2Store(ENV).head(KEY)).toBeNull();
  });

  it("head deja pasar cualquier otro error", async () => {
    fake.respond = () => {
      throw new Error("sin red");
    };

    await expect(createR2Store(ENV).head(KEY)).rejects.toThrow("sin red");
  });

  it("listPrefix recorre todas las páginas con el token de continuación y da la fecha de modificación", async () => {
    const modified = new Date("2026-12-01T08:00:00.000Z");
    fake.respond = (command) =>
      (command as ListObjectsV2Command).input.ContinuationToken === undefined
        ? {
            Contents: [
              { Key: "members/m1/a.webp", Size: 1, LastModified: modified },
              { Key: "members/m1/b.webp", Size: 2 },
            ],
            IsTruncated: true,
            NextContinuationToken: "t1",
          }
        : { Contents: [{ Key: "members/m1/c.webp", Size: 3, LastModified: modified }], IsTruncated: false };

    const items: Array<{ key: string; sizeBytes: number; lastModified: Date | null }> = [];
    for await (const item of createR2Store(ENV).listPrefix("members/m1/")) {
      items.push(item);
    }

    expect(items).toEqual([
      { key: "members/m1/a.webp", sizeBytes: 1, lastModified: modified },
      { key: "members/m1/b.webp", sizeBytes: 2, lastModified: null },
      { key: "members/m1/c.webp", sizeBytes: 3, lastModified: modified },
    ]);
    expect((fake.sent[1] as ListObjectsV2Command).input).toMatchObject({
      Bucket: "c3-media-test",
      Prefix: "members/m1/",
      ContinuationToken: "t1",
    });
  });
});

describe("mediaPublicUrl", () => {
  it("construye la URL pública con la base de R2 (sin barra doble)", () => {
    expect(mediaPublicUrl(KEY, ENV)).toBe(`https://pub.example.dev/${KEY}`);
  });

  it("devuelve null si no hay base pública configurada", () => {
    expect(mediaPublicUrl(KEY, { R2_PUBLIC_BASE_URL: "" })).toBeNull();
  });
});
