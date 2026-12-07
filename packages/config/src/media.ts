/** Imagen guardada en el bucket: la clave es la fuente de verdad; la URL pública se construye con buildMediaUrl. */
export type CardAvatar = {
  key: string;
  contentType: "image/webp";
  sizeBytes: number;
};

/** Tamaño máximo del archivo que llega al servidor, antes de procesarlo. */
export const MAX_AVATAR_INPUT_BYTES = 3 * 1024 * 1024;
/** Lado máximo de la imagen procesada, en píxeles. */
export const AVATAR_MAX_SIDE = 1024;

const MEMBER_ID = /^[A-Za-z0-9_-]{1,40}$/;
/** Nombre que genera el servidor: UUID o hexadecimal en minúsculas, más .webp. */
const AVATAR_FILE = /^[A-Za-z0-9-]+\.webp$/;

/** URL pública de una clave: base sin barra final, «/» y clave. Null si falta la base, no es https o la clave no es segura. */
export function buildMediaUrl(base: string | undefined, key: string): string | null {
  const origin = base?.trim().replace(/\/+$/, "");
  if (!origin || !/^https:\/\/./i.test(origin) || !isSafeKey(key)) {
    return null;
  }
  return `${origin}/${key}`;
}

/** Prefijo de las fotos de un miembro: members/{memberId}/avatar-. */
export function memberAvatarPrefix(memberId: string): string {
  return `members/${memberId}/avatar-`;
}

/** Clave de foto generada por el servidor para ese miembro. Otra carpeta, otro nombre o una ruta con «..» no cuentan. */
export function isMemberAvatarKey(memberId: string, key: string): boolean {
  const prefix = memberAvatarPrefix(memberId);
  return MEMBER_ID.test(memberId) && key.startsWith(prefix) && AVATAR_FILE.test(key.slice(prefix.length));
}

/** Clave relativa y sin rutas: no vacía, sin «/» inicial, sin «..» ni «//». */
function isSafeKey(key: string): boolean {
  return key.length > 0 && !key.startsWith("/") && !key.includes("..") && !key.includes("//");
}
