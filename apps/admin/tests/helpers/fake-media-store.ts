import type { MediaStore } from "@/lib/storage/r2";

/**
 * Bucket de medios en memoria para las pruebas (sustituye a R2). Guarda cada objeto con sus cabeceras y deja anotados
 * los borrados, en orden, para comprobar qué se borró y cuándo. Los fallos se activan por clave o en bloque.
 */
/** lastModified es opcional: sin él, el listado la da como null (como si R2 no la devolviera). */
export type StoredObject = { body: Buffer; contentType: string; cacheControl: string; lastModified?: Date | null };

export class FakeMediaStore implements MediaStore {
  readonly objects = new Map<string, StoredObject>();
  /** Claves cuyo borrado falla a propósito. */
  readonly failDelete = new Set<string>();
  /** Si es true, cualquier escritura falla como si R2 no respondiera. */
  failPut = false;
  /** Claves borradas con éxito, en orden. */
  readonly deleted: string[] = [];

  async put(key: string, body: Buffer, options: { contentType: string; cacheControl: string }): Promise<void> {
    if (this.failPut) {
      throw new Error("R2 no responde.");
    }
    this.objects.set(key, { body, lastModified: new Date(), ...options });
  }

  async delete(key: string): Promise<void> {
    if (this.failDelete.has(key)) {
      throw new Error("R2 no responde.");
    }
    this.objects.delete(key);
    this.deleted.push(key);
  }

  async head(key: string): Promise<{ sizeBytes: number } | null> {
    const object = this.objects.get(key);
    return object ? { sizeBytes: object.body.length } : null;
  }

  async *listPrefix(prefix: string): AsyncIterable<{ key: string; sizeBytes: number; lastModified: Date | null }> {
    for (const [key, object] of this.objects) {
      if (key.startsWith(prefix)) {
        yield { key, sizeBytes: object.body.length, lastModified: object.lastModified ?? null };
      }
    }
  }
}
