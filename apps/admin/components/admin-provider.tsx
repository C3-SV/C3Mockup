"use client";

import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { AdminEventRecord } from "@c3/config";
import {
  AdminApiError,
  fetchAdminEvent,
  fetchAdminEvents,
  fetchAdminSession,
  fetchAdminApi,
  getRefreshPending,
  type RefreshPending,
  type SiteRevalidationStatus,
} from "@/lib/admin-api";
import { getFirebaseClient, isFirebaseConfigured } from "@/lib/firebase-client";
import type { AdminFeedback, AdminSession } from "@/lib/admin-types";

/** "unauthorized": la cuenta de Google es válida pero el servidor no le da acceso (403). */
type AdminAuthState = "loading" | "authenticated" | "unauthenticated" | "unauthorized" | "config-missing";

type AdminContextValue = {
  firebaseReady: boolean;
  authState: AdminAuthState;
  session: AdminSession | null;
  events: AdminEventRecord[];
  eventsLoading: boolean;
  feedback: AdminFeedback;
  setFeedback: (feedback: AdminFeedback) => void;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Token de la sesión actual, para páginas que piden sus propios datos. */
  getToken: () => Promise<string>;
  reloadEvents: () => Promise<void>;
  getEventById: (eventId: string) => Promise<AdminEventRecord>;
  /** El guardado ya está confirmado cuando resuelve; `refreshPending` avisa de que el sitio aún no se refrescó. */
  createEvent: (payload: unknown) => Promise<AdminEventRecord & RefreshPending>;
  updateEvent: (eventId: string, payload: unknown) => Promise<AdminEventRecord & RefreshPending>;
  deleteEvent: (eventId: string) => Promise<RefreshPending | void>;
};

const AdminContext = createContext<AdminContextValue | null>(null);

async function getAuthToken(currentUser: User | null) {
  if (!currentUser) {
    throw new Error("No active session found.");
  }

  return currentUser.getIdToken();
}

function buildFriendlyMessage(error: unknown, fallback: string) {
  if (error instanceof Error) {
    return error.message;
  }

  return fallback;
}

/** Solo marca el aviso cuando hace falta: un refresco confirmado deja el registro tal cual. */
function withRefreshState(
  event: AdminEventRecord,
  response: { revalidation?: SiteRevalidationStatus },
): AdminEventRecord & RefreshPending {
  return getRefreshPending(response) ? { ...event, refreshPending: true } : event;
}

export function AdminProvider({ children }: { children: ReactNode }) {
  const firebaseReady = isFirebaseConfigured();
  const [authState, setAuthState] = useState<AdminAuthState>(firebaseReady ? "loading" : "config-missing");
  const [session, setSession] = useState<AdminSession | null>(null);
  const [events, setEvents] = useState<AdminEventRecord[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [feedback, setFeedback] = useState<AdminFeedback>({ kind: "idle", text: "" });
  // Verdadero mientras se muestra un rechazo. El cierre de sesión que provoca el propio rechazo no debe borrar el
  // motivo; se limpia al cerrar sesión a propósito o al iniciar otra sesión.
  const rejectedRef = useRef(false);

  useEffect(() => {
    if (!firebaseReady) {
      return;
    }

    const { auth } = getFirebaseClient();

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (!currentUser) {
        if (rejectedRef.current) {
          return;
        }
        setSession(null);
        setEvents([]);
        setAuthState("unauthenticated");
        setFeedback({ kind: "idle", text: "" });
        return;
      }

      rejectedRef.current = false;
      try {
        const token = await getAuthToken(currentUser);
        // Solo la sesión: los datos de eventos llegan únicamente a un administrador.
        const { user } = await fetchAdminSession(token);
        const eventsResponse = user.role === "admin" ? await fetchAdminEvents(token) : null;

        setSession(user);
        setEvents(eventsResponse?.events ?? []);
        setAuthState("authenticated");
        setFeedback({ kind: "idle", text: "" });
      } catch (error) {
        console.error("Admin session bootstrap failed:", error);
        const forbidden = error instanceof AdminApiError && error.status === 403;
        rejectedRef.current = true;
        setSession(null);
        setEvents([]);
        setAuthState(forbidden ? "unauthorized" : "unauthenticated");
        setFeedback(
          forbidden
            ? { kind: "idle", text: "" }
            : { kind: "error", text: buildFriendlyMessage(error, "No pudimos validar la sesión de administración.") },
        );

        await signOut(auth).catch(() => undefined);
      }
    });

    return () => unsubscribe();
  }, [firebaseReady]);

  // Estable: las páginas lo usan como dependencia de sus cargas.
  const getToken = useCallback(async () => {
    const { auth } = getFirebaseClient();
    return getAuthToken(auth.currentUser);
  }, []);

  async function withAuthenticatedToken<T>(handler: (token: string) => Promise<T>) {
    return handler(await getToken());
  }

  async function reloadEvents() {
    setEventsLoading(true);

    try {
      const response = await withAuthenticatedToken((token) => fetchAdminEvents(token));
      setEvents(response.events);
      setFeedback({ kind: "success", text: "Eventos recargados correctamente." });
    } catch (error) {
      setFeedback({
        kind: "error",
        text: buildFriendlyMessage(error, "No pudimos recargar los eventos."),
      });
    } finally {
      setEventsLoading(false);
    }
  }

  async function getEventById(eventId: string) {
    const response = await withAuthenticatedToken((token) => fetchAdminEvent(token, eventId));
    return response.event;
  }

  async function createEvent(payload: unknown) {
    const response = await withAuthenticatedToken((token) =>
      fetchAdminApi<{ ok: true; event: AdminEventRecord; revalidation?: SiteRevalidationStatus }>("/api/events", token, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    );

    await reloadEvents();
    return withRefreshState(response.event, response);
  }

  async function updateEvent(eventId: string, payload: unknown) {
    const response = await withAuthenticatedToken((token) =>
      fetchAdminApi<{ ok: true; event: AdminEventRecord; revalidation?: SiteRevalidationStatus }>(
        `/api/events/${encodeURIComponent(eventId)}`,
        token,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      ),
    );

    await reloadEvents();
    return withRefreshState(response.event, response);
  }

  async function deleteEvent(eventId: string) {
    const response = await withAuthenticatedToken((token) =>
      fetchAdminApi<{ ok: true; revalidation?: SiteRevalidationStatus }>(
        `/api/events/${encodeURIComponent(eventId)}`,
        token,
        { method: "DELETE" },
      ),
    );

    await reloadEvents();
    return { refreshPending: getRefreshPending(response) };
  }

  async function signIn() {
    try {
      const { auth, googleProvider } = getFirebaseClient();
      googleProvider.setCustomParameters({ prompt: "select_account" });
      await signInWithPopup(auth, googleProvider);
      setFeedback({ kind: "idle", text: "" });
    } catch (error) {
      setFeedback({
        kind: "error",
        text: buildFriendlyMessage(error, "No pudimos iniciar sesión con Google."),
      });
    }
  }

  async function handleSignOut() {
    try {
      const { auth } = getFirebaseClient();
      rejectedRef.current = false;
      await signOut(auth);
      // Tras un rechazo Firebase ya cerró la sesión y el listener no vuelve a avisar: el estado se limpia aquí.
      setSession(null);
      setEvents([]);
      setAuthState("unauthenticated");
      setFeedback({ kind: "idle", text: "" });
    } catch (error) {
      setFeedback({
        kind: "error",
        text: buildFriendlyMessage(error, "No pudimos cerrar la sesión."),
      });
    }
  }

  const value: AdminContextValue = {
    firebaseReady,
    authState,
    session,
    events,
    eventsLoading,
    feedback,
    setFeedback,
    signIn,
    signOut: handleSignOut,
    getToken,
    reloadEvents,
    getEventById,
    createEvent,
    updateEvent,
    deleteEvent,
  };

  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}

export function useAdminData() {
  const context = useContext(AdminContext);

  if (!context) {
    throw new Error("useAdminData must be used within AdminProvider.");
  }

  return context;
}
