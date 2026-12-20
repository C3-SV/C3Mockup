# Directorio C3 · Fase 2 (autogestión, personalización y R2)

Fecha: 2026-12-07 · Rama: `feat/c3-directory-phase-2` (desde el tag `directorio-fase-1-completa`) · Sin merge ni despliegue.
Parte de `2026-12-07-directorio-fase-1-design.md`; aquí solo lo que cambia.

## 1. Estado verificado de la Fase 1

Commit `91b81bb`, tag `directorio-fase-1-completa`. Pasan lint, typecheck, build, tests (config 22, admin 335, web 574). e2e: 265 pasan, 1 falla en `/` («Ir a la Copa» ausente en `content-preserved`); la Fase 1 no tocó home ni contenido, así que se trata como preexistente y dependiente de fecha (no verificado en `main`). Pendientes heredados: reglas de Firestore sin desplegar, sin pruebas contra el emulador, ADR 0020 pendiente de aprobación.

## 2. Decisiones

| Decisión | Razón |
| --- | --- |
| Modelo: `appearance = { accent }`; se deja de escribir y leer `theme`; docs viejos con `theme` se leen sin error | Un solo tema, tres acentos |
| Tipos de enlace nuevos `instagram`, `portfolio` (https) | Lista pedida; `calendar` ya cubre la agenda |
| `avatar: { key, contentType, sizeBytes } \| null` en la tarjeta; `avatarUrl` (https externo) se conserva como compatibilidad | La clave es la fuente de verdad; la URL se construye con `R2_PUBLIC_BASE_URL` |
| `buildMediaUrl(base, key)` en `@c3/config`; la URL pública de la tarjeta = avatar R2 si existe, si no `avatarUrl` | Un solo lugar; cambiar de dominio sin migrar datos |
| Módulo `apps/admin/lib/storage/` (`r2.ts`, `images.ts`, `budget.ts`), sin lógica de miembros | Reutilizable para eventos después |
| `@aws-sdk/client-s3` y `sharp` como dependencias de admin | Pedidos/necesarias; `sharp` ya llega transitivo con Next |
| Subida por backend (`multipart/form-data`, ≤ 3 MB, bajo el límite de 4,5 MB de Vercel); sin URLs prefirmadas | Pedido |
| La foto se guarda **al subirla** (acción propia con vista previa local y botón «Subir foto»); el resto con «Guardar cambios» | Evita confundir vista previa local con persistido |
| Procesado: formato real con `sharp().metadata()` (jpeg/png/webp), `limitInputPixels` 16 MP, `rotate()`, recorte cuadrado centrado, máx. 1024, WebP q80→65→50 hasta ≤ 250 KB, sin metadata (EXIF) | Seguridad y peso |
| Clave generada por el servidor: `members/{memberId}/avatar-{uuid}.webp`; `Cache-Control: public, max-age=31536000, immutable` | Claves únicas = sin problemas de caché |
| Reemplazo: subir → transacción Firestore (guarda clave nueva + ajusta contador) → borrar la anterior solo si empieza por `members/{memberId}/`. Si falla la transacción, se borra lo recién subido | Nunca se borra antes de confirmar; nunca se borran externas |
| Límite de frecuencia: 10 subidas/hora por tarjeta, contadores en la misma transacción | Barato y seguro ante concurrencia |
| Presupuesto: doc `storageStats/c3-media {bytes, objects}` actualizado con la misma transacción; `R2_BUDGET_BYTES` (por defecto 2 GiB); ≥ 90 % aviso, ≥ 95 % bloquea subidas nuevas (borrar/reemplazar por algo menor sigue permitido) ; `GET /api/storage` (admin); script `storage:reconcile` (dry-run) recalcula desde R2 | Sin listar el bucket en cada subida. Es consumo del bucket, no de la cuenta Cloudflare: el consumo global no es verificable con estas credenciales |
| Editable por el dueño (lista explícita en `@c3/config`): `displayName, headline, bio, links, accent`. Escritura por campos (`tx.update`) sobre `memberCards/{slug}` | No pisa cambios administrativos; el contacto público se expresa como enlaces |
| Identidad siempre del token (`ctx.memberId`); membresía activa obligatoria; `published`, slug, área y rol de acceso: solo admin. El cargo es editable desde el 19-dic-2026 (ADR-0021) | Pedido |
| `updateMember` (admin) sincroniza `displayName` de la tarjeta solo si aún era igual al `fullName` anterior | No pisa el nombre de presentación elegido por el dueño |
| Tarjeta compartida: `MemberCard` + CSS pasan a `packages/ui` (presentacional, sin `next/image` ni `server-only`; recibe `logoSrc`); web y vista previa de admin usan el mismo componente. Admin importa los tokens `--c3-*` de `apps/web/app/ds/tokens*.css` y carga Montserrat | «Misma implementación» sin duplicar el DS. Riesgo: el build de admin depende de que Vercel incluya archivos fuera de su raíz (verificar) |
| Footer: doc único `siteSettings/directoryFooter {text, ctaLabel, ctaUrl, image\|null}`; `ctaUrl` solo `https://c3.com.sv` o `*.c3.com.sv`; defaults en código (“Conectamos talento, tecnología y oportunidades.”, “Conoce C3”, `https://c3.com.sv`); la web lo lee en cada petición y si falla usa los defaults; imagen en `brand/directory/{uuid}.webp` | Un solo origen; no es un CMS |
| `/api/me` se mantiene y se extiende (`PATCH`) | Base del editor propio |
| Modo oscuro, selector de tema, colores libres: **fuera** | Decisión definitiva |

## 3. Modelo (cambios)

```
memberCards/{slug}  + avatar:{key,contentType,sizeBytes}|null, uploadWindowStart, uploadCount
                    appearance:{accent}   (theme deprecado, ignorado)
storageStats/c3-media {bytes, objects, updatedAt}
siteSettings/directoryFooter {text, ctaLabel, ctaUrl, image, updatedAt, updatedBy}
```
Contrato público: igual que Fase 1 con `avatarUrl` resuelto y `footer` aparte.

## 4. API (nueva o cambiada)

`PATCH /api/me` · `POST|DELETE /api/me/avatar` · `POST|DELETE /api/members/[id]/avatar` (admin) · `GET|PUT /api/settings/directory-footer` y `POST|DELETE /api/settings/directory-footer/image` (admin) · `GET /api/storage` (admin). Todo con `verifyUserRequest`/`verifyAdminRequest`; el cliente nunca envía bucket, clave, ruta ni propietario.

## 5. UI

- `/mi-perfil`: una pantalla; escritorio editor + vista previa sticky; móvil columna única con la vista previa tras el editor y barra de guardado. Secciones: Información personal (cargo editable, área de solo lectura), Enlaces (editor existente con subir/bajar, ocultar, borrar), Apariencia (3 swatches con nombre accesible), Vista previa. Estados: cambios pendientes, guardando, guardado, error; aviso al salir con cambios.
- Admin: `/admin/settings/footer` (texto, CTA, imagen, aviso de almacenamiento) y subir/retirar foto en la ficha de miembro.

## 6. Fuera de alcance

Subida múltiple, galerías, biblioteca multimedia, migración de Cloudinary, imágenes de eventos, vCard, QR, mensajes, DNS/dominios.

## 7. Requisitos de producción nuevos

`R2_*` en Vercel (admin) y `R2_PUBLIC_BASE_URL` (web); `R2_BUDGET_BYTES` opcional; URL `r2.dev` solo para pruebas (dominio propio después); reglas de Firestore desplegadas; verificar Vercel con archivos fuera de la raíz; copias en caché de fotos borradas pueden persistir; el bucket es público: nada privado.
