# Spec: integración de ImageKit para medios del admin de C3

Fecha: 2026-11-17 · Estado: **borrador pendiente de aprobación** · Alcance: `apps/admin` (funcional acotado, ADR-0014), con entrega en `apps/web`.

> Convención: **[V]** verificado en código o documentación leída; **[S]** supuesto; **[C]** conflicto entre fuentes sin resolver. Nada de esto se ha implementado.

## 1. Intención

Subir, reemplazar, eliminar y ordenar imágenes desde `admin.c3.com.sv` para portadas, galerías de 20 a 100 fotos por evento, fotos del equipo, logos de aliados y otros recursos, y entregarlas en `c3.com.sv` optimizadas, usando el plan gratuito de ImageKit. Cada imagen se conecta con su registro existente (evento, ficha, memoria).

**Objetivos:** subida sin pasar fotos pesadas por el servidor de Vercel; clave privada solo en servidor; entrega optimizada (WebP/AVIF, `srcset`); cero imágenes sin permiso de uso ni sin texto alternativo.

**No objetivos:** edición de imagen, video, descargas públicas, biblioteca de medios general (ADR-0014 la excluye).

**Anti-objetivos:** no crear una segunda fuente de verdad para los eventos; no subir sin registro; no publicar fotos sin `rightsConfirmed`.

## 2. Estado actual [V]

- **Auth:** Firebase Auth con Google. Estado al 2026-11-17: `verifyAdminRequest` (`apps/admin/lib/firebase-admin.ts:94-113`) llamaba `verifyIdToken(token)` sin `checkRevoked` y comparaba el email con `ADMIN_ALLOWED_EMAILS` (`:58-65`); no había roles. **Actualizado 2026-12-07:** el acceso se decide por `users/{email}` con rol (ADR-0020) y `ADMIN_ALLOWED_EMAILS` se retira en la migración. Hay `firestore.rules` versionado, sin desplegar. No hay `storage.rules` ni `firebase.json`.
- **Sin subida de archivos.** La galería dice «Desde aquí no se suben archivos» (`apps/admin/components/admin-event-page-fields.tsx:801`). Firebase Storage no se usa; solo aparece la variable `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` sin uso (`apps/admin/lib/firebase-client.ts:10`).
- **Imágenes como URL.** Portada `cover: {url, alt}` (`packages/config/src/events.ts:58`) y galería `memory.gallery[]` `{url, alt, caption, rightsConfirmed}` embebida en el evento (`packages/config/src/event-page.ts`). El formulario no edita la portada (`apps/admin/lib/event-draft.ts:83-84,104-105`).
- **Host restringido:** `C3_HOST = /(^|\.)c3\.com\.sv$/` (`packages/config/src/events.ts:172`), reutilizado por `readImageUrl` (`event-page.ts:270-291`). **Una URL de ImageKit se rechaza hoy.**
- **Límites que chocan con el requisito:** `galleryItems: 12` (`event-page.ts:68`), `documentBytes` 500 KiB (`event-page.ts:73`), URL máxima 2048 caracteres.
- **Web:** `unoptimized` en `CatalogCard.tsx:28`, `FeaturedRotation.tsx:151` y `EventDetail.tsx:118,251`, así que `sizes` y `srcSet` no tienen efecto. `remotePatterns` solo permite `res.cloudinary.com` (`apps/web/next.config.ts:9-18`). Una foto de equipo sigue en Cloudinary (`apps/web/lib/content.ts:147`).
- **Lectura pública:** `getPublicEvents` trae el documento completo, incluida la galería (`apps/web/lib/events.ts:63`).
- **Escrituras:** cada PATCH reescribe el evento completo y dispara revalidación del sitio (`apps/admin/app/api/events/[id]/route.ts`).
- **Pruebas:** no hay pruebas directas de `verifyAdminRequest`. No hay e2e en `apps/admin`.

## 3. Decisiones vigentes que esta spec modifica

| Documento | Dice hoy | Cambio necesario |
| --- | --- | --- |
| ADR-0005 (fila 2026-11-04) | Portadas solo de hosts C3; sin subida de archivos | Nuevo ADR-0012 la reemplaza para medios |
| ADR-0014 | Excluye biblioteca de medios; reserva 0012 | ADR-0012 registra la excepción acotada |
| Spec destacado rotativo §8 (2026-11-12) | Storage privado o `media.c3.com.sv` | Se reemplaza por ImageKit; **decisión del responsable** |
| PRODUCT.md regla 4 | Portadas de hosts de C3 | Actualizar a «hosts autorizados de medios» |
| Guía editorial §2 y §4 | Galería opcional, «hasta 12» | Requiere decisión del responsable (ver §11) |
| Política de privacidad y inventario (`docs/content/legal/*`, `apps/web/lib/legal-content.ts:58`) | Cloudinary como proveedor | Actualizar; P5 sigue abierto, no declarar cumplimiento |

**[C] Estado de ADR-0014:** `docs/decisions/0014-…` dice «Aceptada»; `docs/design-system/pendientes.md:43,67` y `docs/decisions/README.md` dicen «Propuesta». Confirmar antes de implementar.

## 4. Enfoque y alternativas

| Opción | Descripción | Veredicto |
| --- | --- | --- |
| **A. Subida directa con firma (recomendada)** | El admin pide una firma a `/api/imagekit/auth` (con sesión de admin). El navegador sube directo a ImageKit. El servidor registra el `fileId` tras verificarlo. | **Elegida.** No depende del límite de cuerpo de Vercel. |
| B. Proxy por ruta de Vercel | El archivo pasa por la función y luego a ImageKit | Descartada: límite de cuerpo de funciones [S, ~4,5 MB; el critic lo cita como documentación oficial de Vercel, pendiente de confirmar en el proyecto]. |
| C. Firebase Storage | Subir a Storage y servir por `media.c3.com.sv` | Descartada por decisión del responsable (ImageKit). Requiere cerrar la decisión de la spec de destacado. |

## 5. Arquitectura

**Archivos nuevos**
- `apps/admin/lib/imagekit-server.ts`: `import "server-only"`; lee variables al llamar, nunca al cargar el módulo (el build de CI no tiene credenciales, `ci.yml:15-21`); firma `token + expire` con la clave privada.
- `apps/admin/app/api/imagekit/auth/route.ts` (GET): `verifyAdminRequest` + `checkRevoked`; devuelve `token`, `expire`, `signature`, `publicKey`; `Cache-Control: no-store`.
- `apps/admin/app/api/images/route.ts`: registra, reemplaza y borra. Verifica en la API de ImageKit que el archivo existe, su carpeta, tipo y tamaño.
- `apps/admin/components/admin-image-picker.tsx`: subida con progreso, reemplazo, orden con botones de ≥44 px, operable por teclado.
- `packages/config/src/media.ts`: tipos, validación y `buildImageUrl(path, endpoint, transform)`.
- `apps/web/lib/imagekit-loader.ts` y `apps/web/components/media/`: loader de `next/image`, galería y logos de aliados.

**Archivos modificados:** `packages/config/src/event-page.ts` (límite, `fileId`), `packages/config/src/events.ts` (validación de host por lista exacta de medios), `CatalogCard`, `FeaturedRotation`, `EventDetail` (quitar `unoptimized`), `apps/web/next.config.ts` (loader propio), `apps/web/lib/events.ts` (proyección sin galería para listados), `apps/admin/lib/event-draft.ts` (editar portada).

**Modelo de datos.** Portada: `cover: {fileId, path, alt, width, height}`. Galería: se mantiene embebida en `memory.gallery[]` con `{fileId, path, alt, caption, rightsConfirmed, order}`, **mientras 100 entradas quepan en `documentBytes`**. Un test lo fija. Si no caben, se pasa a subcolección `events/{id}/gallery/{fileId}`. La URL se deriva de `path` y del endpoint, así que reemplazar un archivo no reescribe el evento.

**Registro de medios:** `mediaAssets/{fileId}` con `kind` (cover, gallery, team, ally), `folder`, `status` (`pending` | `active`). Sirve para equipo y aliados, que no son eventos.

## 6. Seguridad

- `IMAGEKIT_PRIVATE_KEY` solo en el servidor de admin (Vercel y `.env.local`). Nunca `NEXT_PUBLIC_`, nunca en `apps/web`, nunca en GitHub Actions.
- La firma se emite solo tras `verifyAdminRequest` con `checkRevoked`. Mismo helper para todas las rutas de escritura. Verificar `email_verified` [S, a confirmar en la consola de Firebase].
- Expiración corta de la firma [S, ≤ 1 h; confirmar valor máximo en la documentación].
- Validación de tipo (jpeg, png, webp) y tamaño máximo (decisión §11) en cliente y en `POST /api/images`. La firma no restringe carpeta ni tipo, así que la comprobación va en el registro.
- **Registro en dos pasos:** antes de subir se crea `mediaAssets/{tmpId}` con `status: pending`; tras la subida se pasa a `active`. Un job de reconciliación borra archivos `pending` huérfanos. Así un fallo de Firestore no deja fotos públicas sin registro. Confirmar si ImageKit acepta `customId`.
- Reemplazo: sube un `fileId` nuevo, guarda la referencia y borra el original después. Nunca sobrescribe.
- Borrado: solo si ninguna ficha ni memoria referencia el `fileId`.
- Quitar EXIF y GPS en el navegador antes de subir (fotos de personas) [S, recomendación].

## 7. Rendimiento

- Miniaturas de 400 px en rejilla (`tr:w-400`), original de 1600 px solo en el visor. Transformación `tr:w-{w}` [V]; los parámetros `q` y `f` no están confirmados [S].
- Quitar `unoptimized` y usar `srcSet` con anchos 400, 800 y 1200 (`sizes` real). `loading="lazy"`. Paginar de 24 en 24.
- Listados sin galería (proyección en `getPublicEvents`).
- **Presupuesto [S, no medido]:** con compresión a 2048 px (≈0,5–1 MB por foto) un evento de 100 fotos pesa ≈50–100 MB. Cada visita completa a una galería de miniaturas de 100 KB ×100 ≈ 10 MB.

## 8. Plan gratuito y riesgo

- **Cifras del plan gratuito** (página oficial imagekit.io/plans, consultada 2026-11-17): 20 GB de ancho de banda al mes, 3 GB de almacenamiento, 500 solicitudes de purga al mes. Páginas de marketing antiguas citan 25 GB y 5 GB; se toman las de la página oficial.
- Límite de procesamiento del plan gratuito citado en 20 MB por archivo y 25 megapíxeles (búsqueda, no confirmado). Afecta a fotos grandes; la compresión previa lo evita.
- **Riesgo alto:** según fuentes de terceros (no confirmadas en la documentación oficial), al agotar el ancho de banda del plan gratuito la entrega se detiene hasta el mes siguiente. Eso rompería las imágenes de **c3.com.sv**. Mitigación: alerta de uso (70%) y plan de contingencia (§8.1).

## 8.1 Ahorro de llamadas a la API y de ancho de banda

- **Sin llamadas a la API para leer imágenes.** El sitio y el admin no consultan ImageKit para mostrar nada. Las URLs se construyen desde `fileId`, `path`, `width` y `height`, guardados en Firestore. La API solo se usa para subir, borrar y reconciliar. Que la entrega por URL no cuente contra los límites de la API REST es una inferencia, no confirmada.
- **Caché del CDN y del navegador.** ImageKit cachea en su CDN hasta un año y envía `max-age=31536000` (búsqueda, documentación de caché). Como el `fileId` nunca cambia (reemplazar crea uno nuevo), cada URL puede cachearse un año sin riesgo. Cada visitante descarga cada imagen una sola vez.
- **Sin purgas.** Reemplazar o borrar no requiere purga, así que no se gastan las 500 solicitudes mensuales.
- **Menos bytes.** Miniaturas en la rejilla (ancho 400, calidad y formato automáticos), original solo en el visor, `loading="lazy"`, y listados sin galería.
- **Cálculo aproximado:** con 20 fotos de ~100 KB por galería completa, 20 GB dan para unas 10 000 visitas completas al mes antes de caché. Con caché del navegador, las visitas repetidas no descargan nada.
- **Qué pasa si ImageKit se detiene:** los visitantes con la imagen en caché la siguen viendo; los nuevos no. Un espejo propio o una caché de Next serían la siguiente capa, pero tienen costo (almacenamiento o cuota de Vercel) y no están verificados. Se decide solo si el uso se acerca al tope.
- Huérfanos y consumo de cuota: mitigados por el registro en dos pasos (§6).
- Dependencia de proveedor: los `fileId` y `path` son lo único que se guarda, para poder migrar.

## 9. Variables de entorno (solo nombres; los valores los define el responsable)

| Variable | Dónde | Notas |
| --- | --- | --- |
| `IMAGEKIT_PUBLIC_KEY` | admin servidor | Se devuelve al cliente en la firma; no hace falta `NEXT_PUBLIC_` |
| `IMAGEKIT_PRIVATE_KEY` | admin servidor | Nunca en cliente, web ni CI |
| `IMAGEKIT_URL_ENDPOINT` | admin servidor | Para construir URLs |
| `NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT` | web | El loader de `next/image` corre en el navegador; no es secreto |

Los nombres son los habituales del SDK y no están confirmados contra la documentación vigente [S]. Se agregan a `apps/admin/.env.example` (sin valores) y a `apps/web/.env.example`. Ningún valor se versiona.

## 10. Fases de implementación

Cada fase sigue AGENTS.md §5: pruebas antes del cambio (TDD), `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`. Fases de UI: e2e a 390 y 1280 px y axe.

- **F0. Decisiones y documentos.** ADR-0012; actualizar ADR-0005, ADR-0014 (estado), PRODUCT.md regla 4, spec de destacado §8, textos legales. Resolver §11.
- **F1. Modelo y validación** (`packages/config`). Pruebas que fallan primero: `event-page.test.ts:221-223` (límite 12 → nuevo límite), `events-model.test.ts:55-73` (host), `destacado-rotativo.test.ts:155`. Prueba de 100 entradas dentro de `documentBytes`.
- **F2. Servidor.** Firma, registro en dos pasos, borrado y reconciliación. Pruebas de `verifyAdminRequest` (401 sin token, 403 email fuera de lista, 403 sin email, 403 sin `email_verified`, éxito, token revocado) — hoy no existen.
- **F3. Admin.** Picker de portada y galería, orden, reemplazo, validación y derechos por imagen.
- **F4. Web.** Loader, quitar `unoptimized`, galería con `srcSet`, proyección sin galería en listados, logos de aliados. Probar en 390 y 1280 px.
- **F5. Equipo y aliados.** Decidir si la foto de Cloudinary (`content.ts:147`) migra. Sin aliados sin autorización (guía §3).

## 11. Decisiones abiertas para el responsable (con recomendación)

1. **Límite de galería.** Decidido por el responsable (2026-11-17): máximo **20 por evento** ahora, configurable (`GALLERY_MAX`), diseñado para subir a 100 cuando haya subida colaborativa. **Sin mínimo** para publicar. La guía editorial («hasta 12») se actualiza en F0.
2. **Host de entrega.** Decidido: `https://ik.imagekit.io/c3content`, sin dominio propio por ahora. `C3_HOST` no basta: hay que añadir un prefijo exacto para ese endpoint (ruta fija, nunca un comodín). Requiere ADR-0012.
3. **Galería embebida o subcolección.** *Recomiendo* embebida mientras la prueba de 100 entradas pase; si no, subcolección.
4. **Tamaño máximo de archivo.** *Recomiendo* 2048 px de lado y ≤ 1,5 MB tras compresión, sin EXIF.
5. **Derechos.** Sin `rightsConfirmed` no se publica (guía §3). *Confirmar* que se exige por imagen, no por evento.
6. **Foto del equipo en Cloudinary.** Migrar o dejar.
7. **Estado de ADR-0014.** Aceptada o propuesta.
8. **Plan.** Empezar en gratuito y pagar solo si se supera el límite, tras confirmar cifras (§8).

## 12. Riesgos (resumen)

| Riesgo | Severidad | Mitigación |
| --- | --- | --- |
| Plan agotado rompe el sitio público | Alta | Monitoreo de cuota, alerta, contingencia (§8) |
| Huérfanos o fotos sin registro | Alta | Registro en dos pasos y reconciliación (§6) |
| Firma sin revocación ni verificación de email | Alta | `checkRevoked` y `email_verified` en el helper común |
| Límite de cuerpo de Vercel | Media | Subida directa; confirmar en el proyecto |
| Documento del evento crece | Media | Prueba de 500 KiB; subcolección si no cabe |
| Incumplir derechos o alt | Alta | `rightsConfirmed` y alt obligatorios en validación |
| Cifras de plan incorrectas | Media | Confirmar en página oficial antes de F0 |

## 13. Lo que no pude verificar

- Documentación oficial de ImageKit: planes, límites, dominio propio, `customId`, parámetros `q`/`f`, expiración máxima de la firma, nombres de variables. El recon no abrió `imagekit.io/pricing` (404).
- Límite de cuerpo real del proyecto de admin en Vercel.
- Configuración de Firebase Auth (proveedores, `email_verified`) y reglas de Firestore en la consola.
- Documentación de loaders de Next 16 (`node_modules/next/dist/docs`, según AGENTS.md).
- Ejecución de lint, typecheck, build y pruebas: no se ejecutó nada en esta fase.
