# 0021 · Directorio fase 2: autogestión, un tema con tres acentos y R2 como almacenamiento de medios

- **Fecha:** 2026-12-07 · **Responsable:** pendiente de aprobación del responsable de C3 · **Estado:** propuesta. Se implementa en la rama `feat/c3-directory-phase-2`; sin fusionar a `dev` ni desplegada
- **Spec:** [`docs/superpowers/specs/2026-12-07-directorio-fase-2-design.md`](../superpowers/specs/2026-12-07-directorio-fase-2-design.md) · **Plan:** [`docs/superpowers/plans/2026-12-07-directorio-fase-2.md`](../superpowers/plans/2026-12-07-directorio-fase-2.md) · **Guía operativa:** [`docs/process/directorio-r2.md`](../process/directorio-r2.md)

## Contexto

1. La fase 1 ([ADR-0020](0020-directorio-usuarios-roles-y-tarjetas.md)) deja las tarjetas en manos de la administración: cada dato lo cambia alguien del equipo y ningún integrante puede mantener su propia tarjeta ni subir una foto.
2. El directorio necesita fotos. Una URL externa no permite controlar quién sube, cuánto ocupa ni cuándo se retira.
3. Hay un borrador de ImageKit para medios del admin ([spec 2026-11-17](../superpowers/specs/2026-11-17-imagekit-media-design.md), sin aprobar). Su subida con firma y su registro en dos pasos son más piezas de las que pide el directorio.
4. El DS define tres líneas (Compite, Crea, Conecta). Un tema oscuro, un selector de tema o colores libres no están aprobados y no hacen falta para la tarjeta.

## Decisión

1. **Un tema, tres acentos.** La apariencia es `appearance = { accent }`, con `compite`, `crea` o `conecta`. Se deja de escribir y de leer `theme`; los documentos que todavía tengan `theme` se leen sin error y el campo se ignora. Modo oscuro, selector de tema y colores libres quedan fuera. Es decisión definitiva.
2. **Enlaces nuevos.** Se añaden los tipos `instagram` y `portfolio`, solo con `https:`. `calendar` ya cubre la agenda.
3. **Foto en la tarjeta.** `avatar: { key, contentType, sizeBytes } | null`. La clave es la fuente de verdad. `avatarUrl` (https externo) se conserva como compatibilidad. La URL pública la construye `buildMediaUrl(R2_PUBLIC_BASE_URL, key)` en `@c3/config`: si hay foto de R2 se usa esa; si no, `avatarUrl`. Cambiar de dominio no exige migrar datos.
4. **R2 como único almacenamiento de medios nuevos.** Las URLs externas ya existentes se conservan tal cual. El código de almacenamiento vive en `apps/admin/lib/storage/` (`r2.ts`, `images.ts`, `budget.ts`) sin lógica de miembros, para reutilizarlo en eventos más adelante. Dependencias nuevas de admin: `@aws-sdk/client-s3` y `sharp` (que ya llega como dependencia transitiva de Next).
5. **Subida por el backend.** `multipart/form-data`, hasta 3 MB, por debajo del límite de 4,5 MB de Vercel. No hay URLs prefirmadas ni CORS.
6. **La foto se guarda al subirla.** Tiene su propio botón «Subir foto» con vista previa local. Los demás campos se guardan con «Guardar cambios». Así una vista previa nunca se confunde con algo persistido.
7. **Procesado de la imagen.** Se detecta el formato real con `sharp().metadata()` (jpeg, png o webp), con un límite de 16 MP de entrada. Se aplica `rotate()` según la orientación EXIF y luego se quitan los metadatos. Recorte cuadrado centrado, máximo 1024 px, WebP con calidad 80, 65 y 50 hasta quedar en 250 KB o menos.
8. **Claves generadas por el servidor.** `members/{memberId}/avatar-{uuid}.webp` para fotos de tarjeta y `brand/directory/{uuid}.webp` para la imagen del pie. Cada objeto se sirve con `Cache-Control: public, max-age=31536000, immutable`. Una foto nueva tiene otra URL, así que la caché nunca devuelve una vieja. El nombre del archivo que envía el cliente no influye.
9. **Reemplazo y retirada.** Primero se sube el objeto. Después, una transacción de Firestore guarda la clave nueva y ajusta los contadores. Solo entonces se borra la foto anterior, y únicamente si su clave pertenece al propio miembro (`members/{memberId}/`) o al pie (`brand/directory/`). Si la transacción falla, se borra lo recién subido. Nunca se borra un objeto ajeno.
10. **Límite de frecuencia.** 10 subidas por hora y por tarjeta. El contador va en la misma transacción que la foto.
11. **Presupuesto.** `storageStats/c3-media {bytes, objects, updatedAt}` se actualiza en la misma transacción que cada alta o baja, así no hace falta listar el bucket en cada subida. `R2_BUDGET_BYTES` fija el presupuesto (por defecto 2 GiB). Al 90 % o más hay aviso. Al 95 % o más se rechazan las subidas nuevas; reemplazar por algo más pequeño o borrar sigue permitido. Se consulta con `GET /api/storage` (solo admin). Mide el bucket, no la cuenta de Cloudflare.
12. **Reconciliación.** El script `storage:reconcile` recalcula el presupuesto desde R2 y lo compara con `storageStats`. Por defecto solo ensaya. Su forma de aplicar cambios se define en la tarea P8 del plan.
13. **Edición propia.** El integrante edita solo `displayName`, `headline`, `bio`, `links` y `accent`. La lista vive en `@c3/config` (`OWNER_EDITABLE_FIELDS`) y la escritura va campo a campo (`tx.update`) sobre `memberCards/{slug}`. La identidad siempre sale del token, y se exige membresía activa. El área, el rol de acceso, `published` y el slug son solo de administración.

    **Actualización del 19-dic-2026.** El integrante también puede editar su cargo (`position`) desde Mi perfil. Cuando se solicita un cambio de cargo, se actualizan `members/{id}` y `memberCards/{slug}` en la misma transacción.
14. **Nombre de presentación.** Al editar un miembro, el admin actualiza el `displayName` de la tarjeta solo si aún era igual al `fullName` anterior. Así no pisa el nombre que el propio integrante eligió.
15. **Tarjeta compartida.** `MemberCard` y su CSS pasan a `packages/ui` como componente presentacional que recibe `logoSrc`. Web y la vista previa del admin usan el mismo componente. El admin importa los tokens `--c3-*` de `apps/web/app/ds/` (`tokens.css`, `tokens-extra.css`) y carga Montserrat. Las tarjetas siguen [ADR-0002](0002-estilos-tokens-y-clases-c3.md): tokens, sin valores hexadecimales sueltos.
16. **Pie del directorio.** Un único documento, `siteSettings/directoryFooter {text, ctaLabel, ctaUrl, image | null}`. `ctaUrl` solo admite `https://c3.com.sv` y subdominios `*.c3.com.sv`. Sin documento, o si la lectura falla, valen los predeterminados de código. La web lo lee en cada petición. No es un CMS.
17. **API.** `/api/me` se mantiene y se amplía con `PATCH`. El cliente nunca envía bucket, clave, ruta ni propietario.

## Alternativas descartadas

- **Borrador de ImageKit (2026-11-17).** Subida con firma y registro en dos pasos. Para el directorio añade piezas que no se necesitan; R2 basta.
- **URLs prefirmadas.** La subida pasa por el backend, como se pidió.
- **Modo oscuro, selector de tema o colores libres.** Decisión definitiva: fuera.

## Relación con otros ADR

- **Amplía [ADR-0020](0020-directorio-usuarios-roles-y-tarjetas.md)**, punto 10: edición propia, subida de fotos y reordenar enlaces pasan a la fase 2. El resto de ADR-0020 sigue vigente: contrato público, `noindex`, sin listado y deny-all en Firestore.
- No cambia la regla de host de [ADR-0018](0018-fotos-de-edicion-y-host-libre.md) para las fotos de eventos. Los medios de eventos quedan para una decisión posterior.

## Consecuencias

- La subida depende de cuatro variables `R2_*` en admin. Sin ellas responde «Almacenamiento no configurado». Sin `R2_PUBLIC_BASE_URL` en web, la tarjeta muestra la URL externa de compatibilidad o ninguna foto, y el pie no muestra imagen.
- **El bucket es público.** Quien conozca la URL de un objeto lo puede ver, esté o no publicada la tarjeta. Nada privado puede guardarse en él.
- Retirar una foto no garantiza que deje de verse de inmediato: las copias en la caché del navegador o de la red pueden seguir sirviéndola (ver la guía operativa).
- El presupuesto mide el bucket, no la cuenta de Cloudflare, que comparte otros buckets. El consumo global no se verifica con estas credenciales.
- El build de admin depende de archivos de `apps/web` (tokens del DS). Vercel debe incluirlos; hay que verificarlo antes de producción.
- Las reglas de Firestore deny-all, versionadas pero no desplegadas, deben cubrir también `storageStats` y `siteSettings`. Su despliegue sigue siendo requisito previo.
- Las pruebas usan un Firestore y un almacenamiento simulados. No hay pruebas contra R2 real ni contra el emulador de Firestore: eso queda para la verificación de producción.

## Pendiente

- Aprobación del responsable de esta decisión, de [ADR-0020](0020-directorio-usuarios-roles-y-tarjetas.md) y de la regla 8 de `PRODUCT.md`.
- Implementación y verificación de las tareas P1 a P8 y P10 del plan.
- `storage:reconcile` (P8) y su modo de aplicar cambios.
- Prueba con R2 real, con autorización explícita (P10).
- Dominio propio para el bucket, en lugar de `r2.dev`.
