export { cn } from "@c3/ui/utils";

/** Texto para comparar en búsquedas: sin mayúsculas, sin tildes y sin espacios sobrantes. */
export function normalizeSearchText(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}
