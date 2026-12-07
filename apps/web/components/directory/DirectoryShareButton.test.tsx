// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DirectoryShareButton } from "./DirectoryShareButton";

describe("DirectoryShareButton", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shares the permanent URL, public name and short context when Web Share is available", async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share });
    render(<DirectoryShareButton displayName="Ana Ruiz" url="https://c3.com.sv/directorio/ana-ruiz" />);
    await fireEvent.click(screen.getByRole("button", { name: "Compartir tarjeta" }));
    expect(share).toHaveBeenCalledWith({
      title: "Ana Ruiz · C3", text: "Conoce la tarjeta de Ana Ruiz en C3.", url: "https://c3.com.sv/directorio/ana-ruiz",
    });
  });

  it("copies the permanent URL when Web Share is not available", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(<DirectoryShareButton displayName="Ana Ruiz" url="https://c3.com.sv/directorio/ana-ruiz" />);
    await fireEvent.click(screen.getByRole("button", { name: "Compartir tarjeta" }));
    expect(writeText).toHaveBeenCalledWith("https://c3.com.sv/directorio/ana-ruiz");
    expect(await screen.findByRole("status")).toHaveTextContent("Enlace copiado.");
  });
});
