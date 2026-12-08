"use client";

import { useEffect, useState } from "react";
import { cn } from "@c3/ui";
import { fetchStorageReport, type StorageReport } from "@/lib/admin-media";
import { useAdminData } from "./admin-provider";
import { LoadingSkeleton } from "./admin-primitives";

const SCOPE = "Consumo del bucket de C3, no de toda la cuenta de Cloudflare";

/** Tamaño legible con la misma base que el presupuesto (1024). Una cifra con una decimal, en español. */
function formatBytes(bytes: number): string {
  const gib = bytes / 1024 ** 3;
  if (gib >= 1) {
    return `${gib.toLocaleString("es", { maximumFractionDigits: 1 })} GB`;
  }
  return `${(bytes / 1024 ** 2).toLocaleString("es", { maximumFractionDigits: 1 })} MB`;
}

/** Colores por estado. El estado lo decide el servidor (evaluateUsage): aquí solo se pinta. */
const TONES = {
  ok: { box: "border-line bg-surface", bar: "bg-brand" },
  warning: { box: "border-warning/25 bg-warning-soft", bar: "bg-warning" },
  blocked: { box: "border-danger/25 bg-danger-soft", bar: "bg-danger" },
} as const;

/**
 * Consumo del bucket de medios (GET /api/storage). Desde el 90 % avisa en ámbar; desde el 95 % en rojo y las subidas
 * nuevas quedan bloqueadas. Solo informa: no cambia nada.
 */
export function StorageUsageNotice() {
  const { getToken } = useAdminData();
  const [report, setReport] = useState<StorageReport | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;

    async function load() {
      try {
        const token = await getToken();
        const next = await fetchStorageReport(token);
        if (current) {
          setReport(next);
        }
      } catch {
        if (current) {
          setFailed(true);
        }
      }
    }

    void load();
    return () => {
      current = false;
    };
  }, [getToken]);

  if (failed) {
    return <p className="text-sm text-muted">No pudimos leer el consumo de almacenamiento.</p>;
  }
  if (!report) {
    return <LoadingSkeleton className="h-20" />;
  }

  const tone = TONES[report.state];
  const shown = Math.floor(report.percent);

  return (
    <div data-state={report.state} className={cn("grid gap-3 rounded-lg border p-4", tone.box)}>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="font-medium text-ink">Almacenamiento de medios</span>
        <span className="font-semibold text-ink">{`${shown} %`}</span>
      </div>

      <div
        role="progressbar"
        aria-label="Uso del almacenamiento de medios"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={shown}
        className="h-2 overflow-hidden rounded-full bg-subtle"
      >
        <div className={cn("h-full rounded-full", tone.bar)} style={{ width: `${Math.min(report.percent, 100)}%` }} />
      </div>

      <p className="text-xs text-muted">{`${formatBytes(report.bytes)} de ${formatBytes(report.budgetBytes)} usados`}</p>
      <p className="text-xs text-muted">{SCOPE}</p>

      {report.state === "warning" ? (
        <p className="text-sm font-medium text-warning">Queda poco espacio en el bucket de medios.</p>
      ) : null}
      {report.state === "blocked" ? (
        <>
          <p role="alert" className="text-sm font-semibold text-danger">
            Las nuevas subidas están bloqueadas
          </p>
          <p className="text-sm text-danger">Borrar o reemplazar por algo más pequeño sigue permitido.</p>
        </>
      ) : null}
    </div>
  );
}
