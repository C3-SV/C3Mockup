import { describe, expect, it } from "vitest";
import { navigationFor } from "@/lib/admin-navigation";

/** Navegación del panel: el footer de tarjetas es solo de administración. */
describe("navegación del panel", () => {
  it("el administrador ve Footer de tarjetas con su ruta y un icono", () => {
    const item = navigationFor("admin").find((entry) => entry.href === "/admin/settings/footer");

    expect(item).toMatchObject({ label: "Footer de tarjetas" });
    expect(item?.icon).toBeDefined();
  });

  it("un miembro no ve Footer de tarjetas", () => {
    const hrefs = navigationFor("member").map((entry) => entry.href);

    expect(hrefs).not.toContain("/admin/settings/footer");
  });

  it("administradores y miembros ven Mi perfil y Mis conexiones", () => {
    for (const role of ["admin", "member"] as const) {
      const hrefs = navigationFor(role).map((entry) => entry.href);
      expect(hrefs).toEqual(expect.arrayContaining(["/mi-perfil", "/mi-perfil/conexiones"]));
    }
  });

  it("un miembro solo ve Mi perfil y Mis conexiones; el admin ve todo", () => {
    expect(navigationFor("member").map((entry) => entry.href)).toEqual(["/mi-perfil", "/mi-perfil/conexiones"]);
    expect(navigationFor("admin").map((entry) => entry.href)).toEqual(
      expect.arrayContaining(["/admin", "/admin/events", "/admin/members", "/admin/users", "/admin/settings/footer"]),
    );
  });
});
