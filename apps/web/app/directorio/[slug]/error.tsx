"use client";

import { useEffect } from "react";
import { DEFAULT_DIRECTORY_FOOTER } from "@c3/config";
import { Button } from "@/components/ui/Button";

/**
 * Error recuperable de la tarjeta (fallo de Firestore u otro de infraestructura). No es un 404 y no muestra el error
 * interno; el detalle va a la consola con su `digest`. Sin PageShell, como la propia tarjeta.
 */
export default function DirectoryError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main id="contenido" className="c3-directorio">
      <section className="c3-directorio__error" aria-labelledby="directorio-error">
        <p className="c3-etiqueta">Error temporal</p>
        <h1 id="directorio-error">No pudimos cargar esta tarjeta</h1>
        <p>Ocurrió un problema de nuestro lado. Inténtalo de nuevo en unos segundos.</p>
        <div className="c3-directorio__error-acciones">
          <Button variant="primario" onClick={() => unstable_retry()}>
            Intentar de nuevo
          </Button>
          <Button variant="contorno" href={DEFAULT_DIRECTORY_FOOTER.ctaUrl} arrow>
            Conoce C3
          </Button>
        </div>
      </section>
    </main>
  );
}
