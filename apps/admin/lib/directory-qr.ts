import { Byte, Encoder } from "@nuintun/qrcode";

/** Genera un SVG autocontenido; el llamante carga este módulo al pedir el QR. */
export function renderDirectoryQrSvg(url: string) {
  const qr = new Encoder({ level: "M" }).encode(new Byte(url));
  const quietZone = 4;
  const size = qr.size + quietZone * 2;
  const cells: string[] = [];
  for (let y = 0; y < qr.size; y += 1) {
    for (let x = 0; x < qr.size; x += 1) {
      if (qr.get(x, y) === 1) cells.push(`M${x + quietZone},${y + quietZone}h1v1h-1z`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="${cells.join("")}" fill="black"/></svg>`;
}
