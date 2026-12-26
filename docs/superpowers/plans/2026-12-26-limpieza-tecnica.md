# Plan de limpieza técnica de C3

**Objetivo.** Reducir deuda técnica a partir de la versión publicada, conservando las rutas, el contenido, el diseño y los contratos de ambas aplicaciones.

**Base.** `origin/main` en `8dec51b`. `main` local se actualizó por avance rápido. `origin/dev` quedó 33 commits por detrás, así que la rama local `fase-9-limpieza-tecnica` parte de `main` para incluir las funciones que ya están en producción.

## Diagnóstico y alcance

- `apps/web` usa Next.js App Router, eventos de Firestore con datos locales de respaldo, Brevo para contacto y Vercel Analytics. Verificar portada, catálogo, fichas, contacto, SEO y las tarjetas públicas del Directorio.
- `apps/admin` administra eventos, usuarios, perfiles y conexiones. Usa Firebase Auth y Firestore, y Cloudflare R2 para imágenes del Directorio. Verificar autorización, validación, proyecciones públicas y almacenamiento con las pruebas existentes.
- `@c3/config` concentra tipos y reglas de eventos y Directorio. `@c3/ui` contiene componentes compartidos. Turbo coordina las tareas y GitHub Actions las ejecuta con Node 22. Web y Admin se despliegan por separado en Vercel.
- Las rutas de App Router, los scripts operativos, las importaciones dinámicas y las URLs de archivos públicos también son puntos de entrada. Verificar estos usos antes de retirar recursos.
- La guía de CI describe un fallo de lint y un Dependabot históricos. `pnpm-workspace.yaml` aún autoriza scripts de `@tsparticles/engine` aunque la dependencia ya no aparece en el lockfile.

## Ejecución

- [x] Actualizar referencias y aislar el trabajo de `main`.
- [x] Establecer la línea base de lint, tipos, compilación, pruebas y Playwright.
- [x] Revisar las auditorías de Web (DeepSeek), Admin y Directorio (GLM) y monorepo (DeepSeek). Seleccionar cambios con beneficio verificable y revisar cada diff.
- [x] Aplicar la limpieza por bloques y ejecutar verificaciones de alcance reducido, con pruebas de regresión para las correcciones.
- [x] Comparar rutas y resultados finales, repetir los checks y pedir una segunda revisión independiente.
- [x] Registrar decisiones, métricas y deuda restante en la rama local.

## Línea base

| Verificación | Resultado en `8dec51b` |
| --- | --- |
| Lint, tipos y compilación | Pasaron en Web y Admin. La compilación enumeró 21 rutas Web y 28 Admin, incluido el 404 en cada aplicación. |
| Vitest | La ejecución concurrente con el build perdió tres workers de Admin. En Admin aparecía además `db.doc is not a function` en un doble que permitía que `/api/me` pasara por su valor de respaldo. |
| Playwright y axe | 266 aprobadas, 48 omitidas y 2 fallos del mismo selector de foco de Contacto, uno por viewport. Se guardaron 16 capturas base. |
| Caché | `turbo run build --dry=json` omitía `.env.local` y `FIREBASE_PROJECT_ID`. Los directorios locales `.next/cache` sumaban 112.3 MB antes de excluirlos del artefacto de Turbo. |

Las validaciones posteriores usan Node 22.22.2, mínimo de la rama 22 exigido por la versión de jsdom en el lockfile. Las pruebas locales usan dobles de Firestore y Brevo y los datos de respaldo del sitio donde corresponde.

## Decisiones y cambios

- **Admin y Directorio (GLM).** Se confirmó la duplicación del validador de URL del pie y se reutilizó la implementación de `@c3/config` en el editor. Se conservaron la validación del servidor, los mensajes y el formato de la respuesta. Se encargó una revisión de los símbolos sin consumidores.
- **Doble de Firestore (GLM).** La prueba de `/api/me` falló con un pie sembrado y pasó tras exponer `doc()` en el doble existente. La verificación del agente dio 15 de 15 aprobadas.
- **Eventos.** Se comparte la regla de slug entre el parser, el repositorio de Admin y la lectura pública. Las reservas del sitemap pasan de una solicitud por candidato a una por cada lote de hasta 500 slugs distintos. Se mantiene la exclusión de borradores, reservas retiradas y reservas ajenas, y se propagan los fallos de lectura. Las dos pruebas nuevas fallaron antes del cambio. Sitemap, detalle y validación de eventos sumaron 136 pruebas aprobadas después.
- **Imágenes.** El logo de cabecera, el de pie, el del cierre y el símbolo del hero declaran el tamaño de descarga correspondiente al ancho mostrado. Se conservan URLs, proporciones, textos alternativos y precargas.
- **Contacto.** El destinatario de Brevo sale de `siteConfig.contact.email`. El contenido de correo conserva el mismo texto. La prueba de foco sigue comprobando el destino del aviso de privacidad tras futuras revisiones de versión.
- **Monorepo.** Las entradas de entorno del build se reflejan en la caché. Se volvió a ejecutar `--dry=json` con dos proyectos ficticios y se obtuvieron claves distintas en ambas apps. Las E2E siempre se ejecutan para generar resultados y capturas. Se retiró el permiso de instalación de partículas. `pnpm install --frozen-lockfile --offline --lockfile-only` pasó.
- **Web (DeepSeek).** La cabecera comparte los enlaces con el pie desde un módulo de navegación, sin importar el contenido editorial. Se retiraron el alias de navegación, una nota sin uso, el generador duplicado de FAQ y el formateador de correo en texto plano sin llamadores. Los pesos de fuente revisados sí tienen consumidores.
- **Admin (GLM).** Se retiraron los wrappers de mutación sin llamadores en el cliente, un wrapper de carga masiva, funciones de analítica sin consumidores y un alias de tipo. Se verificó que las rutas, el proveedor y el script de carga masiva conservan sus funciones activas.
- **Paquetes (DeepSeek).** Se retiraron peers, tipos y subrutas de exportación sin consumo en paquetes privados. Admin usa los tipos oficiales que ya declara, con `@types/node` 22 alineado con el runtime y con el peer de Vitest. ESLint excluye el reporte y los resultados generados por Playwright. El comando E2E raíz se limita a Web.

## Decisiones aplazadas

- Conservar la URL pública de la foto local sin referencia interna, el SVG del icono y los archivos oficiales. La ausencia de importadores no prueba que la URL de la foto carezca de consumidores externos. Los logos se optimizan con variantes de Next Image a partir de los mismos originales.
- Conservar los jobs de CI y los aliases de shadcn. La fusión de jobs cambiaría los nombres de los checks y la retirada de los aliases requiere verificar el flujo de quienes usan el CLI.
- Los scripts de Firebase y las subidas de avatar y pie conservan sus límites, respuestas y rutas. La inicialización compartida de scripts y una eventual unificación de ambos editores requieren verificar cada operación y sus modos de fallo.
- Turbopack 16.2.5 puede fallar si Google Fonts devuelve una URL con parámetros en lugar de una ruta `.woff2`. Se observó el error durante la verificación y se reintentó el build con el mismo código. Una actualización de Next que incluya la corrección debe verificarse en ambas apps antes de adoptarse. [Incidencia de Next.js](https://github.com/vercel/next.js/issues/99114) · [Corrección publicada](https://github.com/vercel/next.js/pull/100158).

## Mediciones

| Recurso WebP | Antes | Después a 390 px | Después a 1280 px |
| --- | ---: | ---: | ---: |
| Logo de cabecera | 38.066 B | 7.030 B | 2.460 B |
| Logo en el pie | 102.212 B | 2.348 B | 1.128 B |
| Logo en el cierre de la portada | 102.212 B | 6.374 B | 1.476 B |
| Símbolo de la órbita | 12.652 B | 12.652 B | 10.042 B |

El antes procede de las variantes solicitadas por el HTML de la compilación base. El después procede de `currentSrc` y `encodedBodySize` en Chromium. El logo de pie y el de cierre compartían una respuesta en la portada anterior. Las cifras son por recurso, no se suman para estimar el ahorro de la página.

En `/faq`, los scripts referenciados en el HTML pasaron de 660.808 B a 656.688 B sin compresión. Se compararon los builds antes y después de separar la navegación, con las demás optimizaciones Web ya aplicadas. El objeto de configuración general dejó de aparecer en esos scripts.

## Validación de la versión candidata

- Instalación con lockfile congelado y dependencias entre paquetes verificadas con `pnpm peers check`, sin conflictos de peers.
- `pnpm lint`, `pnpm typecheck` y `pnpm build --concurrency=1` pasaron en ambas aplicaciones con Node 22.22.2. El primer intento de build encontró la incidencia de fuentes descrita arriba.
- `pnpm test --concurrency=2 -- --pool=threads --maxWorkers=3` pasó en los tres paquetes con suite, con 1.330 pruebas aprobadas (103 de Config, 601 de Admin y 626 de Web), una omitida por el guard del emulador y un fallo esperado preexistente.
- `pnpm --filter @c3/web test:e2e --workers=3` pasó las 268 pruebas aplicables a 390 y 1280 px, con 48 omitidas por configuración o viewport. La suite cubrió scroll horizontal, contraste y axe sin hallazgos graves ni críticos en las páginas verificadas.
- Admin sirvió `/admin`, `/admin/members`, `/admin/events`, `/mi-perfil` y `/mi-perfil/conexiones` con `200`. `/` redirigió a `/admin`. `/api/session`, `/api/events` y `/api/me` sin sesión devolvieron `401`. Todas esas respuestas mantuvieron `X-Robots-Tag: noindex`.
- La prueba de concurrencia de reserva de slug pasó con el emulador de Firestore en `127.0.0.1`, proyecto local `demo-c3-cleanup-admin`.
- Playwright con el emulador local en `demo-c3-cleanup` pasó las 32 pruebas de `event-detail.spec.ts`. Incluyen el sitemap y la exclusión de fichas en borrador y reservas retiradas en los dos viewports.
- En portada y en ambos viewports, el primer `Tab` enfocó «Saltar al contenido» con contorno de 3 px. Con movimiento reducido la órbita dejó de animarse. `scrollWidth` coincidió con el ancho de la ventana.
- Se compararon 16 capturas de ocho rutas a 390 y 1280 px. Todas conservaron sus dimensiones. Entre 0,003 % y 0,130 % de los píxeles cambiaron más de 12 niveles en algún canal RGB tras ajustar las variantes de imagen.
- La segunda auditoría independiente (GLM) comprobó rutas, semántica de publicación y privacidad, tipados, caché y tamaños de marca. Encontró tres detalles menores. Se quitó una marca BOM intercalada, se desacopló de la versión el segundo selector del aviso legal y se sustituyeron los dos `priority` restantes por `preload`. Next 16.2.5 aplica la misma precarga a ambas props.

## Consolidación antes de integrar · 26-dic-2026

**Cierre técnico aprobado para `20cc741`.** Las pruebas y la revisión visual respaldan el saneamiento. La preparación para publicar queda sujeta a resolver o evaluar los avisos de dependencias heredados. Se conservaron las verificaciones de la fase y se repitieron únicamente consultas de Git, dependencias y revisión de evidencia visual.

### Impacto de `8dec51b` a `20cc741`

| Medida | Resultado | Alcance |
| --- | --- | --- |
| Archivos versionados | 620 → 620 | 48 afectados. 44 modificados, dos añadidos y dos eliminados. |
| Líneas del diff | +318 / −519, neto −201 | TS/TSX de producción +115 / −252, neto −137. Los dos shims retirados aportan otras 169 bajas. Pruebas +57 / −22. El resto corresponde a documentación, manifiestos y configuración. |
| Declaraciones directas en cinco manifiestos | 62 → 57 | Cuatro peers y un tipo de desarrollo retirados. Las 20 declaraciones de runtime se conservan. Se retiraron cuatro subrutas de exportación sin uso y una autorización de build obsoleta. |
| Resoluciones en `packages` del lockfile | 776 → 777 | `@types/node` migra de 20 a 22 en Web, Admin y UI. La versión 20 sigue en el grafo transitivo. `pnpm peers check` pasó. |
| Duplicación | Tres copias de la regla de slug pasan a un predicado. Dos comprobaciones de la URL del pie pasan a un normalizador. Dos constructores de FAQ pasan a uno | La fuente del destinatario de Contacto y los datos de navegación también quedan identificados en sus módulos. Los botones Web/Admin mantienen variantes y consumidores propios. |
| Red y build | Hasta 500 reservas por llamada de Firestore. 112,3 MB medidos en directorios locales `.next/cache` quedan fuera del artefacto de Turbo | Se reduce el número de solicitudes de reservas, con las mismas reglas de publicación. El tamaño medido de caché es local y sin comprimir. |

Las mediciones por imagen y de `/faq` se conservan arriba. El logo de cabecera redujo su descarga un 81,5 % en móvil y un 93,5 % en escritorio. Los 4.120 B de `/faq` corresponden al cambio de navegación sobre un build con las demás optimizaciones Web ya aplicadas. Quedan fuera de esas cifras el bundle completo, los tiempos de producción y las métricas de usuarios reales.

### Capturas y auditoría independiente

La comparación original incluyó resolución y diferencia de píxeles. En esta consolidación se inspeccionaron además los 16 pares en paralelo, con recortes de cabecera y pie y mapas de diferencia. En las ocho rutas revisadas coinciden la geometría general, los saltos visibles de títulos, los formularios y el pie. Las diferencias se concentraron en el renderizado de marca y el símbolo de portada. Las miniaturas de eventos sin foto aparecen de la misma forma en ambos conjuntos. La muestra visual cubre Web pública con los datos de la captura. La evidencia de Admin y de los estados interactivos proviene de las pruebas ya registradas arriba.

Se comprobó en `20cc741` la ausencia de un BOM intercalado en `content.ts`, el selector del aviso por nombre y destino en `legal.spec.ts` y el uso de `preload` en `FeaturedRotation` y `LinePageTemplate`. Los tres hallazgos de GLM quedaron resueltos y constan en la validación de la candidata.

### Ramas y secuencia recomendada

- `main` local y `origin/main` coinciden en `8dec51b`. `dev` local en `9e0c41a` va ocho commits detrás de `origin/dev`, cuyo tip `2a58818` es ancestro de `main`. Entre `origin/main` y `origin/dev` hay 33 commits exclusivos de `main` y ninguno de `dev`. Incluyen SEO y el Directorio con R2, networking, perfiles, conexiones y ajustes de acceso.
- La fase añade solo `20cc741` sobre `main`. Entre `origin/dev` y la fase hay 34 commits exclusivos de la fase, de los cuales 33 proceden de `main`. Hay 13 rutas tocadas tanto por esos cambios como por la fase, entre ellas API de Admin, contrato del pie, manifiestos y lockfile. `git merge-tree --write-tree origin/dev 20cc741` produjo exactamente el árbol de la fase, `fb7f6194`, sin conflictos con las referencias observadas.
- Cuando se autorice, volver a hacer fetch y comprobar los ancestros. Avanzar `dev` primero a `origin/dev` y luego a `origin/main` mediante `--ff-only`. Fusionar la fase en `dev` con `--no-ff` según ADR-0007. Revisar el diff del candidato contra `main`, corregir las dependencias de publicación en un cambio separado y validar CI y preview del candidato. Mantener el PR `dev → main` como paso de publicación posterior.

### Dependencias y deuda ordenada

El registro de npm ofrecía Next y `eslint-config-next` 16.5.3 frente a 16.2.5, React/DOM 19.3.1 frente a 19.2.4, Sharp 0.35.6 frente a 0.34.5, Firebase 13.5.1 frente a 12.14.0 y Firebase Admin 14.7.0 frente a 13.10.0. Entre las herramientas aparecen Playwright 1.66.1, Vitest 5.1.2, jsdom 31.3.0, Tailwind y su plugin 4.3.5, PostCSS 8.5.35 y Turbo 2.11.17. `pnpm outdated -r` mantuvo `wanted` igual a `current` en la consulta. `latest` es una referencia de disponibilidad y las versiones se verifican en el cambio de actualización.

| Prioridad | Deuda y beneficio | Esfuerzo y criterio |
| --- | --- | --- |
| Alta, antes de publicar | Dependencias con avisos heredados. `pnpm audit --prod --json` devolvió los mismos 64 IDs en `8dec51b` y `20cc741`: 7 críticos, 26 altos, 25 moderados y 6 bajos. Cinco críticos corresponden a Next y dos a `websocket-driver` 0.7.4, transitivo de Firebase vía `faye-websocket`. | Medio. Probar Next y `eslint-config-next` juntos en ambas apps, alinear el peer de Next en `@c3/ui` y validar React/DOM dentro de los pares admitidos. `16.5.3` es candidato de prueba e incorpora una línea posterior a la corrección de fuentes de 16.4.3. Resolver el transitivo desde su dependencia padre o evaluar un override compatible. Repetir audit y revisar aplicabilidad y parches de los altos restantes, incluido Sharp. El conteo indica coincidencias del lockfile con avisos. [Advisory de Next.js](https://github.com/advisories/GHSA-673q-mjm6-r5xr) · [Advisory de websocket-driver](https://github.com/advisories/GHSA-v36f-rjg3-3v46) · [Next 16.5.3](https://github.com/vercel/next.js/releases/tag/v16.5.3) · [Corrección de fuentes](https://github.com/vercel/next.js/releases/tag/v16.4.3) |
| Alta para integración | Sincronizar `dev` y confirmar el árbol que irá a CI | Bajo para el avance rápido actual. Repetir la simulación si cambia alguna referencia. Mantener nombres de checks y la validación del candidato. |
| Media, inicio de Figma | Mapear variables semánticas y separar variantes públicas de variantes Admin | Medio. Empezar por tokens, marca y tarjeta del Directorio. Eliminar el acople por ruta relativa de los tokens solo si el futuro contrato de publicación lo justifica. [Inventario para Figma](../../design-system/inventario-figma.md) |
| Media | Actualizar tooling por grupos | Bajo a medio. Playwright con la instalación de Chromium y revisión de capturas, Vitest/jsdom con Node 22 y Tailwind con su plugin y PostCSS. Conservar por ahora `@types/node` 22, ESLint 9, TypeScript 5 y Testing Library 7 para evitar migraciones mayores durante el cierre. |
| Media | Verificar integraciones y subir SDKs de forma aislada | Medio. Mantener temporalmente los mayores de Firebase/Admin y probar Auth, reglas, emulador y operaciones R2 al cambiar esos SDK o AWS S3. Priorizar los parches identificados por el audit. |
| Baja | Confirmar consumidores externos de la foto pública, uso de aliases shadcn y valor de compartir scripts o editores | Bajo para inventariar, medio para unificar. Mantener rutas, aliases y separación hasta contar con evidencia de uso y beneficio. |

Se documentó la consolidación en el árbol de trabajo, sin cambios de código, commits, integración de ramas ni despliegue.
