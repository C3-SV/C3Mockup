import { isCardAction, type CardEntry, type CardLink, type PublicMemberCard } from "./directory";

const PUBLIC_DIRECTORY = "https://c3.com.sv/directorio";

function utf8Length(value: string): number {
  let bytes = 0;
  for (const character of value) {
    const codePoint = character.codePointAt(0)!;
    bytes += codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;
  }
  return bytes;
}

function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

/** RFC 2425 line folding: max 75 UTF-8 octets, and never split a Unicode code point. */
function foldLine(line: string): string {
  const lines: string[] = [];
  let current = "";
  let bytes = 0;
  for (const character of line) {
    const characterBytes = utf8Length(character);
    if (bytes + characterBytes > 75) {
      lines.push(current);
      current = ` ${character}`;
      bytes = 1 + characterBytes;
    } else {
      current += character;
      bytes += characterBytes;
    }
  }
  lines.push(current);
  return lines.join("\r\n");
}

function firstPublicLink(links: CardEntry[], type: "email" | "phone" | "website") {
  return links.find((entry): entry is CardLink => !isCardAction(entry) && entry.visible && entry.type === type);
}

/** vCard 3.0 dinámica: acepta solo los datos del contrato público, nunca correo de acceso ni IDs internos. */
export function buildMemberVCard(card: PublicMemberCard): string {
  const name = card.displayName.trim();
  const nameParts = name.split(/\s+/).filter(Boolean);
  const familyName = nameParts.length > 1 ? nameParts.pop()! : "";
  const givenName = nameParts.join(" ") || name;
  const email = firstPublicLink(card.links, "email")?.url.replace(/^mailto:/i, "");
  const phone = firstPublicLink(card.links, "phone")?.url.replace(/^tel:/i, "");
  const website = firstPublicLink(card.links, "website")?.url;
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${escapeText(familyName)};${escapeText(givenName)};;;`,
    `FN:${escapeText(name)}`,
    "ORG:Competitive Coding Club",
    card.position ? `TITLE:${escapeText(card.position)}` : null,
    email ? `EMAIL;TYPE=INTERNET:${escapeText(email)}` : null,
    phone ? `TEL;TYPE=CELL:${escapeText(phone)}` : null,
    website?.startsWith("https://") ? `URL:${escapeText(website)}` : null,
    `URL:${PUBLIC_DIRECTORY}/${encodeURIComponent(card.slug)}`,
    "END:VCARD",
  ].filter((line): line is string => line !== null);

  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}
