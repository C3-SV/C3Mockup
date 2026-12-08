// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NetworkingAction } from "./NetworkingAction";

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
let keyNumber = 0;

beforeEach(() => {
  keyNumber = 0;
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("crypto", { randomUUID: () => `idempotency-key-${++keyNumber}` });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function openForm() {
  render(<NetworkingAction action="leave-message" slug="ana-ruiz" displayName="Ana Ruiz" />);
  fireEvent.click(screen.getByText("Dejar un mensaje"));
}

describe("NetworkingAction form", () => {
  it("asks for two text fields and unselected consent", () => {
    openForm();
    expect(screen.getByLabelText("¿Quién eres y cómo puedo contactarte?")).toHaveAttribute("maxlength", "300");
    expect(screen.getByLabelText("¿Qué te gustaría decirme?")).toHaveAttribute("maxlength", "500");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByText(/Deja tu información para Ana Ruiz/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "aviso de privacidad" })).toHaveAttribute("href", "/privacidad");
  });

  it("sends consented plain text and reports the saved-message success", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 201, json: async () => ({ ok: true }) } as Response);
    openForm();
    fireEvent.change(screen.getByLabelText("¿Quién eres y cómo puedo contactarte?"), { target: { value: "Marta; marta@example.net" } });
    fireEvent.change(screen.getByLabelText("¿Qué te gustaría decirme?"), { target: { value: "Hola, conectemos." } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensaje" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/directorio/ana-ruiz/connections");
    expect(init.headers).toMatchObject({ "Idempotency-Key": "idempotency-key-1" });
    expect(JSON.parse(String(init.body))).toMatchObject({
      contactInformation: "Marta; marta@example.net", message: "Hola, conectemos.", consent: true,
    });
    expect(await screen.findByText("¡Mensaje enviado! Tu información ha sido compartida correctamente.")).toBeInTheDocument();
  });

  it("shows the rate-limit state without claiming a notification was delivered", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429, json: async () => ({ ok: false }) } as Response);
    openForm();
    fireEvent.change(screen.getByLabelText("¿Quién eres y cómo puedo contactarte?"), { target: { value: "Marta" } });
    fireEvent.change(screen.getByLabelText("¿Qué te gustaría decirme?"), { target: { value: "Hola" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensaje" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Has alcanzado el límite de envíos.");
  });

  it("reuses the same idempotency key when a network response is lost", async () => {
    fetchMock.mockRejectedValueOnce(new Error("connection reset"));
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, duplicate: true }) } as Response);
    openForm();
    fireEvent.change(screen.getByLabelText("¿Quién eres y cómo puedo contactarte?"), { target: { value: "Marta" } });
    fireEvent.change(screen.getByLabelText("¿Qué te gustaría decirme?"), { target: { value: "Hola" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensaje" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensaje" }));
    await screen.findByRole("status");
    const firstKey = (fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>)["Idempotency-Key"];
    const retryKey = (fetchMock.mock.calls[1]?.[1]?.headers as Record<string, string>)["Idempotency-Key"];
    expect(firstKey).toBe(retryKey);
  });
});
