// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AdminApp } from "@/components/admin-app";
import { AdminProvider, useAdminData } from "@/components/admin-provider";

/**
 * Sesión y guardas del panel (spec 2026-12-07 §4–§5): un miembro no pide datos de administración, un miembro que entra
 * a /admin va a /mi-perfil y un rechazo del servidor muestra el motivo en vez de borrarlo al cerrar la sesión.
 */

const firebase = vi.hoisted(() => {
  const state = {
    listener: null as null | ((user: unknown) => unknown),
    currentUser: null as null | { getIdToken: () => Promise<string> },
  };
  return {
    state,
    onAuthStateChanged: vi.fn((_auth: unknown, callback: (user: unknown) => unknown) => {
      state.listener = callback;
      return () => undefined;
    }),
    // Como Firebase: cerrar sesión borra el usuario actual y avisa al listener con null.
    signOut: vi.fn(async () => {
      state.currentUser = null;
      await state.listener?.(null);
    }),
    signInWithPopup: vi.fn(async () => undefined),
  };
});

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }));

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: firebase.onAuthStateChanged,
  signOut: firebase.signOut,
  signInWithPopup: firebase.signInWithPopup,
}));

vi.mock("@/lib/firebase-client", () => ({
  isFirebaseConfigured: () => true,
  getFirebaseClient: () => ({
    auth: {
      get currentUser() {
        return firebase.state.currentUser;
      },
    },
    googleProvider: { setCustomParameters: () => undefined },
  }),
}));

vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/admin" }));

type Reply = { status: number; body: unknown };
const api: { replies: Record<string, Reply> } = { replies: {} };

function respond(url: string) {
  const reply = api.replies[url] ?? { status: 500, body: { ok: false, message: `Sin respuesta para ${url}.` } };
  return { ok: reply.status < 400, status: reply.status, json: async () => reply.body } as unknown as Response;
}

const fetchMock = vi.fn(async (input: string | URL) => respond(String(input)));

const member = { email: "ana@c3.com.sv", name: "Ana", picture: "", role: "member", memberId: null };
const admin = { email: "chris@c3.com.sv", name: "Chris", picture: "", role: "admin", memberId: null };
const fakeUser = { getIdToken: async () => "token-de-prueba" };

const requestedPaths = () => fetchMock.mock.calls.map(([url]) => String(url));

function serveSession(user: typeof member | typeof admin) {
  api.replies["/api/session"] = { status: 200, body: { ok: true, user } };
  api.replies["/api/events"] = { status: 200, body: { ok: true, events: [] } };
}

async function signInAs() {
  firebase.state.currentUser = fakeUser;
  await act(async () => {
    await firebase.state.listener?.(fakeUser);
  });
}

function Probe() {
  const { authState, session } = useAdminData();
  return <p>{`estado:${authState}:${session?.role ?? "ninguno"}`}</p>;
}

function renderPanel() {
  return render(
    <AdminProvider>
      <AdminApp>
        <p>Contenido del panel</p>
      </AdminApp>
    </AdminProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.replies = {};
  firebase.state.currentUser = null;
  firebase.state.listener = null;
  vi.stubGlobal("fetch", fetchMock);
  // El proveedor registra cada rechazo con console.error; en estas pruebas el rechazo es el caso esperado.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("AdminProvider: la sesión no pide datos de administración a un miembro", () => {
  it("un miembro solo pide /api/session y no llega a ningún dato de eventos", async () => {
    serveSession(member);
    render(
      <AdminProvider>
        <Probe />
      </AdminProvider>,
    );

    await signInAs();

    expect(await screen.findByText("estado:authenticated:member")).toBeInTheDocument();
    expect(requestedPaths()).toEqual(["/api/session"]);
  });

  it("un administrador carga sus eventos después de confirmar el rol", async () => {
    serveSession(admin);
    render(
      <AdminProvider>
        <Probe />
      </AdminProvider>,
    );

    await signInAs();

    expect(await screen.findByText("estado:authenticated:admin")).toBeInTheDocument();
    expect(requestedPaths()).toEqual(["/api/session", "/api/events"]);
  });
});

describe("guardas de /admin", () => {
  it("un miembro que entra a /admin se redirige a /mi-perfil y no ve nada del panel", async () => {
    serveSession(member);
    renderPanel();

    await signInAs();

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/mi-perfil"));
    expect(screen.queryByText("Contenido del panel")).not.toBeInTheDocument();
    expect(requestedPaths()).not.toContain("/api/events");
  });

  it("un administrador entra al panel sin redirección", async () => {
    serveSession(admin);
    renderPanel();

    await signInAs();

    expect(await screen.findByText("Contenido del panel")).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe("sesión rechazada por el servidor", () => {
  it("un 403 muestra la pantalla de no autorizado aunque Firebase cierre la sesión sola", async () => {
    api.replies["/api/session"] = { status: 403, body: { ok: false, message: "Esta cuenta no tiene acceso autorizado." } };
    renderPanel();

    await signInAs();

    expect(await screen.findByRole("heading", { name: "Tu cuenta no tiene acceso autorizado." })).toBeInTheDocument();
    expect(firebase.signOut).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Usar otra cuenta" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cerrar sesión" })).toBeInTheDocument();
    expect(screen.queryByText("Contenido del panel")).not.toBeInTheDocument();
  });

  it("«Usar otra cuenta» abre el selector de cuenta de Google", async () => {
    api.replies["/api/session"] = { status: 403, body: { ok: false, message: "Esta cuenta no tiene acceso autorizado." } };
    renderPanel();
    await signInAs();

    fireEvent.click(await screen.findByRole("button", { name: "Usar otra cuenta" }));

    await waitFor(() => expect(firebase.signInWithPopup).toHaveBeenCalledTimes(1));
  });

  it("«Cerrar sesión» vuelve a la pantalla de inicio de sesión", async () => {
    api.replies["/api/session"] = { status: 403, body: { ok: false, message: "Esta cuenta no tiene acceso autorizado." } };
    renderPanel();
    await signInAs();

    fireEvent.click(await screen.findByRole("button", { name: "Cerrar sesión" }));

    expect(await screen.findByRole("button", { name: "Iniciar sesión con Google" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Tu cuenta no tiene acceso autorizado." })).not.toBeInTheDocument();
  });

  it("un fallo distinto de 403 conserva el mensaje en la pantalla de inicio de sesión", async () => {
    api.replies["/api/session"] = { status: 500, body: { ok: false, message: "Fallo al validar la sesión." } };
    renderPanel();

    await signInAs();

    expect(await screen.findByText("Fallo al validar la sesión.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Iniciar sesión con Google" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Tu cuenta no tiene acceso autorizado." })).not.toBeInTheDocument();
  });
});
