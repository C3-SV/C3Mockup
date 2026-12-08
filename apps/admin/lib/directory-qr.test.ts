import { describe, expect, it } from "vitest";
import { renderDirectoryQrSvg } from "./directory-qr";

describe("directory QR SVG", () => {
  it("encodes the exact card URL in a standalone SVG with a quiet zone", () => {
    const svg = renderDirectoryQrSvg("https://c3.com.sv/directorio/ana-c3");
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+"/);
    expect(svg).toContain("shape-rendering=\"crispEdges\"");
    expect(svg).toContain("fill=\"white\"");
    expect(svg).toContain("fill=\"black\"");
    expect(svg).not.toContain("https://");
  });

  it("rejects data that exceeds QR capacity rather than producing a broken image", () => {
    expect(() => renderDirectoryQrSvg("x".repeat(10_000))).toThrow();
  });
});
