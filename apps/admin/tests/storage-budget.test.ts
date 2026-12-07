import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/event-page-repository";
import {
  applyDelta,
  assertUploadAllowed,
  evaluateUsage,
  getBudgetBytes,
  readStorageStats,
  STATS_DOC,
  type BudgetDocRef,
  type BudgetTransaction,
} from "@/lib/storage/budget";

/**
 * Presupuesto del bucket (spec 2026-12-07 §2, «Presupuesto»). Es consumo del bucket de R2, no de la cuenta Cloudflare.
 */

const GIB = 1024 ** 3;
const NOW = "2026-12-07T12:00:00.000Z";
const DOC_REF: BudgetDocRef = { path: STATS_DOC };

/** Transacción simulada: `increment` devuelve una marca para verificar qué se escribió. */
function fakeTransaction(stored?: Record<string, unknown>) {
  const writes: Array<{ ref: BudgetDocRef; data: Record<string, unknown>; options: unknown }> = [];
  const tx: BudgetTransaction = {
    get: async () => ({ exists: stored !== undefined, data: () => stored }),
    set(ref, data, options) {
      writes.push({ ref, data, options });
      return tx;
    },
    increment: (amount) => ({ increment: amount }),
  };
  return { tx, writes };
}

describe("STATS_DOC", () => {
  it("es el documento único de estadísticas de medios", () => {
    expect(STATS_DOC).toBe("storageStats/c3-media");
  });
});

describe("getBudgetBytes", () => {
  it("usa 2 GiB cuando la variable no está o está vacía", () => {
    expect(getBudgetBytes({})).toBe(2 * GIB);
    expect(getBudgetBytes({ R2_BUDGET_BYTES: "   " })).toBe(2 * GIB);
  });

  it("acepta un número positivo de bytes", () => {
    expect(getBudgetBytes({ R2_BUDGET_BYTES: "500000000" })).toBe(500_000_000);
  });

  it.each([["0"], ["-1"], ["abc"], ["Infinity"], ["NaN"]])("rechaza el valor %j sin repetirlo", (value) => {
    let error: unknown;
    try {
      getBudgetBytes({ R2_BUDGET_BYTES: value });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(500);
    expect((error as ApiError).message).not.toContain(value);
  });
});

describe("evaluateUsage", () => {
  it.each([
    [0, "ok"],
    [89, "ok"],
    [90, "warning"],
    [94, "warning"],
    [95, "blocked"],
    [120, "blocked"],
  ])("con %i de 100 bytes queda en %s", (bytes, state) => {
    expect(evaluateUsage(bytes, 100).state).toBe(state);
  });

  it("devuelve el porcentaje usado", () => {
    expect(evaluateUsage(25, 100).percent).toBe(25);
  });
});

describe("assertUploadAllowed", () => {
  it("permite subir mientras no esté bloqueado", () => {
    expect(() => assertUploadAllowed({ bytes: 89, objects: 1 }, 10, 100)).not.toThrow();
    expect(() => assertUploadAllowed({ bytes: 94, objects: 1 }, 1, 100)).not.toThrow();
  });

  it("rechaza una subida nueva con 507 cuando el estado es bloqueado", () => {
    let error: unknown;
    try {
      assertUploadAllowed({ bytes: 95, objects: 3 }, 1, 100);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(507);
    expect((error as ApiError).message).toBe("Almacenamiento al límite; avisa a un administrador.");
  });

  it("deja pasar un delta cero o negativo aunque esté bloqueado (reemplazar por algo menor o borrar)", () => {
    expect(() => assertUploadAllowed({ bytes: 100, objects: 3 }, 0, 100)).not.toThrow();
    expect(() => assertUploadAllowed({ bytes: 100, objects: 3 }, -40, 100)).not.toThrow();
  });
});

describe("readStorageStats", () => {
  it("devuelve ceros si el documento no existe", () => {
    const snapshot = { exists: false, data: () => undefined };
    expect(readStorageStats(snapshot)).toEqual({ bytes: 0, objects: 0 });
  });

  it("ignora valores que no son números positivos", () => {
    const snapshot = { exists: true, data: () => ({ bytes: -5, objects: "x" }) };
    expect(readStorageStats(snapshot)).toEqual({ bytes: 0, objects: 0 });
  });

  it("lee bytes y objetos guardados", () => {
    const snapshot = { exists: true, data: () => ({ bytes: 1234, objects: 2 }) };
    expect(readStorageStats(snapshot)).toEqual({ bytes: 1234, objects: 2 });
  });
});

describe("applyDelta", () => {
  it("suma con increment el delta de bytes y de objetos dentro de la transacción", async () => {
    const { tx, writes } = fakeTransaction({ bytes: 500, objects: 2 });

    await applyDelta(tx, DOC_REF, 1000, 1, NOW);

    expect(writes).toEqual([
      {
        ref: DOC_REF,
        data: { bytes: { increment: 1000 }, objects: { increment: 1 }, updatedAt: NOW },
        options: { merge: true },
      },
    ]);
  });

  it("nunca deja valores negativos: acota el decremento al total guardado", async () => {
    const { tx, writes } = fakeTransaction({ bytes: 300, objects: 1 });

    await applyDelta(tx, DOC_REF, -1000, -2, NOW);

    expect(writes[0].data).toMatchObject({ bytes: { increment: -300 }, objects: { increment: -1 } });
  });

  it("parte de cero si el documento no existe", async () => {
    const { tx, writes } = fakeTransaction(undefined);

    await applyDelta(tx, DOC_REF, -5, 0, NOW);

    expect(writes[0].data).toMatchObject({ bytes: { increment: 0 }, objects: { increment: 0 } });
  });
});
