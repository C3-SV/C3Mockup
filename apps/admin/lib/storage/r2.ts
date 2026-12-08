import { DeleteObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { buildMediaUrl } from "@c3/config";
import { ApiError } from "../event-page-repository";

/**
 * Almacenamiento de medios en Cloudflare R2 (spec 2026-12-07 §2, «Almacenamiento»).
 *
 * - Las funciones de dominio reciben un MediaStore, para poder sustituirlo en las pruebas.
 * - El bucket sale solo de R2_BUCKET_NAME; ningún llamador puede elegir otro.
 * - El cliente S3 se crea en la primera operación. Sin configuración, cada operación responde 500 sin imprimir valores.
 * - No importa «server-only»: scripts/storage-reconcile.ts lo carga con tsx, donde ese paquete no existe. Solo lo usa
 *   lib/firebase-admin.ts, que sí es de servidor.
 */

export interface MediaStore {
  put(key: string, body: Buffer, options: { contentType: string; cacheControl: string }): Promise<void>;
  delete(key: string): Promise<void>;
  /** Tamaño del objeto, o null si no existe. */
  head(key: string): Promise<{ sizeBytes: number } | null>;
  /** Objetos bajo el prefijo. lastModified es null si R2 no la devuelve. */
  listPrefix(prefix: string): AsyncIterable<{ key: string; sizeBytes: number; lastModified: Date | null }>;
}

type R2Settings = { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string };
type Session = { client: S3Client; bucket: string };

const NOT_CONFIGURED = "Almacenamiento no configurado.";

function readSettings(env: Record<string, string | undefined>): R2Settings {
  const accountId = env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = env.R2_BUCKET_NAME?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    throw new ApiError(500, NOT_CONFIGURED);
  }
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

function openSession(settings: R2Settings): Session {
  return {
    bucket: settings.bucket,
    client: new S3Client({
      region: "auto",
      endpoint: `https://${settings.accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey },
      // Sin esto, el SDK (3.729 y posteriores) añade sumas de integridad que R2 no siempre acepta.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    }),
  };
}

function isNotFound(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const { name, $metadata } = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return name === "NotFound" || $metadata?.httpStatusCode === 404;
}

export function createR2Store(env: Record<string, string | undefined> = process.env): MediaStore {
  let session: Session | undefined;
  const connect = (): Session => (session ??= openSession(readSettings(env)));

  return {
    async put(key, body, { contentType, cacheControl }) {
      const { client, bucket } = connect();
      await client.send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType, CacheControl: cacheControl }),
      );
    },

    async delete(key) {
      const { client, bucket } = connect();
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },

    async head(key) {
      const { client, bucket } = connect();
      try {
        const object = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return { sizeBytes: object.ContentLength ?? 0 };
      } catch (error) {
        if (isNotFound(error)) {
          return null;
        }
        throw error;
      }
    },

    async *listPrefix(prefix) {
      const { client, bucket } = connect();
      let token: string | undefined;
      do {
        const page = await client.send(
          new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }),
        );
        for (const item of page.Contents ?? []) {
          if (item.Key) {
            yield { key: item.Key, sizeBytes: item.Size ?? 0, lastModified: item.LastModified ?? null };
          }
        }
        token = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (token);
    },
  };
}

/** URL pública de una clave del bucket, con R2_PUBLIC_BASE_URL. Null si la base no está configurada. */
export function mediaPublicUrl(key: string, env: Record<string, string | undefined> = process.env): string | null {
  return buildMediaUrl(env.R2_PUBLIC_BASE_URL, key);
}
