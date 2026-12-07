# Directorio · almacenamiento de fotos en R2 (Fase 2)

- **Decisión:** [ADR-0021](../decisions/0021-directorio-fase-2-r2-autogestion.md) · **Spec:** [`docs/superpowers/specs/2026-12-07-directorio-fase-2-design.md`](../superpowers/specs/2026-12-07-directorio-fase-2-design.md) · **Plan:** [`docs/superpowers/plans/2026-12-07-directorio-fase-2.md`](../superpowers/plans/2026-12-07-directorio-fase-2.md)
- **Migración de la fase 1:** [`docs/process/directorio-migracion.md`](directorio-migracion.md) (no cambia en esta fase)
- **Estado:** procedimiento preparado. No ejecutado contra un bucket real. Pendiente la aprobación del responsable de C3.

Este documento describe cómo se guardan las fotos del directorio, cómo se configuran y qué hacer para ponerlas en producción. Los valores reales de las credenciales nunca van en el repositorio, en el chat ni en el PR.

## 1. Qué hay en el bucket

El bucket de R2 es **público**: cualquiera que conozca la URL de un objeto puede verlo. Solo guarda:

- fotos de las tarjetas del directorio;
- la imagen del pie del directorio.

**Nada privado va al bucket:** ni documentos, ni exportaciones, ni datos de miembros, ni correos. Si una función nueva necesita algo privado, no puede usar este bucket.

## 2. Variables de entorno

| App | Variable | Obligatoria | Uso |
| --- | --- | --- | --- |
| `apps/admin` | `R2_ACCOUNT_ID` | Sí | Identificador de la cuenta de Cloudflare. Endpoint `https://<cuenta>.r2.cloudflarestorage.com`. |
| `apps/admin` | `R2_ACCESS_KEY_ID` | Sí | Clave de acceso del token de R2. |
| `apps/admin` | `R2_SECRET_ACCESS_KEY` | Sí | Secreto del token de R2. Solo en el servidor. |
| `apps/admin` | `R2_BUCKET_NAME` | Sí | Nombre del bucket del directorio. |
| `apps/admin` | `R2_PUBLIC_BASE_URL` | Sí | Base pública del bucket, sin barra final. Para construir las URL que se guardan y se muestran. |
| `apps/admin` | `R2_BUDGET_BYTES` | No | Presupuesto del bucket en bytes. Por defecto 2 GiB (2147483648). |
| `apps/web` | `R2_PUBLIC_BASE_URL` | Sí | Misma base pública que admin. La web solo lee; no tiene credenciales de R2. |

Reglas:

- Las cuatro variables `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` y `R2_BUCKET_NAME` solo van en el proyecto Vercel de `apps/admin` y en `apps/admin/.env.local`.
- `R2_PUBLIC_BASE_URL` debe tener el **mismo valor** en admin y en web. Si no coinciden, la foto que ve el público no es la que sube el administrador.
- Sin las variables de credenciales, la subida responde «Almacenamiento no configurado». El mensaje no muestra ningún valor.
- Sin `R2_PUBLIC_BASE_URL` en web, la tarjeta muestra la URL externa de compatibilidad (`avatarUrl`) o ninguna foto, y el pie no muestra imagen.
- `R2_BUDGET_BYTES` debe ser un número positivo. Un valor no válido hace fallar las subidas con un error de configuración.
- **Recomendado:** crear el token de R2 con permiso de lectura y escritura de objetos **solo sobre el bucket del directorio**. Cloudflare permite acotar los tokens R2 a buckets concretos. No verificado en esta sesión: confirmarlo al crear el token.

## 3. Prefijos y claves

| Prefijo | Qué guarda | Quién escribe | Quién borra | Caché |
| --- | --- | --- | --- | --- |
| `members/{memberId}/avatar-{uuid}.webp` | Foto de una tarjeta | `POST /api/me/avatar` (dueño) y `POST /api/members/[id]/avatar` (admin) | Mismas rutas `DELETE`, o el reemplazo | `public, max-age=31536000, immutable` |
| `brand/directory/{uuid}.webp` | Imagen del pie del directorio | `POST /api/settings/directory-footer/image` (admin) | Mismas rutas `DELETE`, o el reemplazo | `public, max-age=31536000, immutable` |

- La clave la genera el servidor. El nombre del archivo que envía el cliente nunca influye.
- Cada foto nueva tiene una clave nueva. La URL cambia, así que la caché nunca sirve una foto vieja en su lugar.
- El formato es siempre WebP.
- **Ningún borrado toca una clave que no siga estos patrones.** Una clave ajena se deja en su sitio.
- La cuenta de Cloudflare comparte otros buckets (por ejemplo, `munet-attachments`). El directorio no los toca. Por eso el token de la sección 2 debe estar acotado al bucket del directorio.

## 4. Flujos

### 4.1 Subida de una foto de tarjeta

1. Se verifica la sesión, la identidad y la membresía activa (dueño) o el rol de administrador.
2. Se comprueba el límite de 10 subidas por hora y tarjeta.
3. Se comprueba el tamaño: hasta 3 MB en el archivo recibido.
4. Se procesa la imagen: formato real con `sharp`, máximo 16 MP de entrada, `rotate()` según EXIF, recorte cuadrado centrado, máximo 1024 px, WebP con calidad 80, 65 y 50 hasta quedar en 250 KB o menos. Sin metadatos.
5. Comprobación previa del presupuesto, sin escribir nada. Si está bloqueado, se rechaza.
6. Se sube el objeto a R2 con su clave nueva.
7. Una transacción de Firestore guarda la clave nueva, ajusta `storageStats/c3-media` y el contador de subidas.
8. Solo después de confirmar la transacción, se borra la foto anterior si su clave es propia.

### 4.2 Reemplazo

Es la subida anterior con un paso más. La foto anterior se borra **después** de confirmar la transacción. Nunca se borra antes.

### 4.3 Retirada

1. La transacción quita la referencia (`avatar: null`) y resta el tamaño del presupuesto.
2. Después se borra el objeto, si su clave es propia.

### 4.4 Fallos

| Qué falla | Qué pasa | Qué hacer |
| --- | --- | --- |
| Validación o procesado de la imagen | Nada se escribe. Se responde el error. | Corregir el archivo y repetir. |
| Subida a R2 | No hay transacción. Se responde error y Firestore no cambia. | Repetir. Si persiste, revisar credenciales y `R2_BUCKET_NAME`. |
| Transacción de Firestore | Se borra el objeto recién subido. La foto anterior sigue. | Repetir. |
| Borrado de la foto anterior, después de confirmar | La tarjeta ya apunta a la foto nueva y el contador ya descontó la anterior. El objeto anterior sigue en R2 como huérfano, ocupa espacio y el error se registra en el log del servidor como «Objeto de medios huérfano en R2». | Localizar la clave en el log y borrarla a mano en R2 (solo si empieza por un prefijo propio). Después, `storage:reconcile` (sección 6). |
| Límite de presupuesto alcanzado | Se rechaza la subida nueva con un error de almacenamiento al límite. Reemplazar por algo más pequeño o borrar sigue permitido. | Retirar fotos que sobren o subir el `R2_BUDGET_BYTES` (sección 5). |

## 5. Presupuesto

- `storageStats/c3-media` guarda `bytes` y `objects`. Cada alta, reemplazo o baja lo actualiza en su misma transacción.
- Umbrales sobre el presupuesto (`R2_BUDGET_BYTES`, por defecto 2 GiB):
  - **90 % o más:** aviso.
  - **95 % o más:** se rechazan las subidas nuevas. Reemplazar por algo más pequeño o borrar sigue permitido.
- Consulta: `GET /api/storage` (solo administración). Devuelve bytes, objetos, presupuesto, porcentaje y estado (`ok`, `warning`, `blocked`). El aviso en el panel de admin llega con la tarea P7.

### Qué mide y qué no

- **Mide** lo que el directorio ha escrito en el bucket, según sus contadores.
- **No mide** la cuenta de Cloudflare. La cuenta comparte otros buckets, y el consumo global no se puede verificar con las credenciales del directorio. Un 95 % del presupuesto no significa que la cuenta esté llena, y una cuenta llena no se ve desde aquí.
- Para ver el consumo global hay que mirar el panel de Cloudflare R2 con una cuenta de titular. Esto no se automatiza.
- **Límite:** si alguien sube o borra objetos del bucket a mano, o si queda un huérfano (sección 4.4), los contadores se desvían. Para corregirlos, usar `storage:reconcile`.

## 6. Reconciliación

Comando previsto: `pnpm --filter @c3/admin storage:reconcile`.

- Recalcula `bytes` y `objects` desde R2 y los compara con `storageStats/c3-media`.
- **Cuenta todo el bucket.** Por eso el bucket debe ser exclusivo del directorio (sección 2).
- Por defecto solo ensaya y no escribe. La forma de aplicar el cambio se define en la tarea P8 del plan.
- **Pendiente:** el script todavía no existe (tarea P8). Hasta entonces, la desviación de los contadores no se puede corregir con una herramienta.

## 7. Política de borrado y copias en caché

- **Al reemplazar o retirar una foto**, el objeto se intenta borrar de R2 de inmediato (solo si su clave es propia). Si el borrado funciona, R2 ya no lo sirve.
- **Las copias en caché no se borran.** El navegador y las redes de caché pueden seguir sirviendo la foto retirada durante hasta un año, porque el objeto se publica con `max-age=31536000, immutable`. No verificado en esta sesión: el comportamiento exacto depende de la red que sirva el bucket.
- **Purgar la caché** de una URL concreta solo es posible si el bucket se sirve con dominio propio en Cloudflare. Con `r2.dev` no hay forma de purgar desde el directorio.
- **Despublicar una tarjeta no borra la foto.** La página `/directorio/{slug}` devuelve 404 de inmediato, pero la URL directa de la imagen sigue accesible mientras el objeto exista.
- **Recomendación operativa:** al retirar a alguien del directorio (desactivar la membresía o despublicar), retirar también su foto. Si la persona lo pide, la retirada la hace el propio integrante desde `/mi-perfil` o la administración desde la ficha.
- **Comunicar a los integrantes** que una foto retirada puede seguir viéndose en algunos navegadores hasta que caduque la caché.

## 8. Bucket público: qué implica

- Todo objeto es legible por cualquiera que tenga la URL. No hay control de acceso por objeto.
- La URL de una foto solo aparece en la página de una tarjeta publicada. Pero una vez vista, puede guardarse o compartirse.
- Por eso el bucket no debe contener nada que no se pueda hacer público.

## 9. Pasar de `r2.dev` a dominio propio

`r2.dev` sirve para pruebas. Para producción se usa un dominio propio. El cambio es solo de configuración:

1. En Cloudflare, conectar el dominio propio al bucket del directorio (R2 → bucket → Custom domains).
2. En Vercel, cambiar `R2_PUBLIC_BASE_URL` a `https://<dominio>` (sin barra final) en `apps/admin` y en `apps/web`. El valor debe ser el mismo en ambos.
3. Volver a desplegar ambas apps. Las variables de entorno se aplican en los despliegues nuevos.
4. Comprobar que una foto carga desde la nueva base.

No hay que migrar claves ni objetos. La URL pública se construye en cada petición con `buildMediaUrl(base, key)`, y la clave guardada en Firestore es la fuente de verdad. Los objetos no se mueven. Las URL antiguas siguen sirviendo mientras el objeto exista en el bucket, pero la aplicación ya no las construye.

## 10. CORS

No es necesario. La subida la hace el backend con las credenciales de R2. El navegador solo muestra las imágenes con `<img>`, que no necesita CORS. No hace falta configurarlo en el bucket.

## 11. Checklist de producción de la Fase 2

- [ ] Bucket del directorio creado y exclusivo para el directorio. No se toca ningún otro bucket de la cuenta.
- [ ] Token de R2 acotado a ese bucket, con lectura y escritura de objetos.
- [ ] `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` y `R2_BUCKET_NAME` en el proyecto Vercel de admin (Production).
- [ ] `R2_PUBLIC_BASE_URL` con el mismo valor en admin y en web (Production). Sin barra final.
- [ ] `R2_BUDGET_BYTES` revisado. Si no se define, rige 2 GiB.
- [ ] Dominio propio para el bucket, o `r2.dev` aceptado solo para pruebas (sección 9).
- [ ] Reglas de Firestore desplegadas y verificadas (ver `directorio-migracion.md`, sección 4). Deben cubrir `storageStats` y `siteSettings`, además de `users`, `authUids`, `members` y `memberCards`.
- [ ] El build de admin en Vercel incluye los tokens de `apps/web/app/ds/`. Verificar el directorio raíz del proyecto y que Vercel lee archivos fuera de `apps/admin`.
- [ ] `sharp` funciona en el runtime de Vercel. Verificarlo con una subida de prueba en el preview.
- [ ] Subida de prueba en preview: la foto aparece en `/mi-perfil` y en `/directorio/{slug}` de una tarjeta de prueba. Después, retirarla y comprobar que la URL ya no se sirve desde R2.
- [ ] Salida real pegada en el PR de `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` y `pnpm test:e2e`.
- [ ] Revisión manual de foco por teclado y de movimiento reducido en lo que cambió.
- [ ] Aprobación del responsable de C3: ADR-0021, ADR-0020 y la regla 8 de `PRODUCT.md`.
- [ ] Subida con R2 real, solo con autorización explícita del responsable (plan, tarea P10).

## 12. Pendientes

**Fase 3 (fuera de la fase 2):**

- vCard.
- QR.
- Compartir la tarjeta.
- Mensajes a la persona.
- Orden de las acciones junto a los enlaces.

**Eventos:** portadas y galerías usarán el mismo módulo `apps/admin/lib/storage/`. Hoy las imágenes de eventos son URL https externas ([ADR-0018](../decisions/0018-fotos-de-edicion-y-host-libre.md)). La fase 2 no migra nada de eventos. Decidir si se migran las URL existentes es tarea aparte.

**Operación:**

- `storage:reconcile` (tarea P8) y su modo de aplicar cambios.
- Limpieza de huérfanos. Hoy un fallo al borrar la foto anterior solo se registra en el log; decidir cómo se limpia queda pendiente.
- Dominio propio para el bucket.

## Prueba real pendiente (bloquea producción)

Todas las pruebas de R2 de la fase 2 usan mocks. Antes de producción hay que ejecutar, **con autorización explícita del responsable**, una prueba contra el bucket real `c3-media`:

1. Usar solo un prefijo de prueba (`test/`), nunca `members/` ni `brand/`, y nunca el bucket `munet-attachments`.
2. Subir un objeto desechable, comprobar que `R2_PUBLIC_BASE_URL` + clave responde con `Cache-Control` y tipo WebP, y borrarlo en el mismo paso.
3. Con un miembro de prueba (no real): subir foto por `POST /api/me/avatar`, reemplazarla, retirarla y verificar `GET /api/storage` (contador y huérfanos). Correr `storage:reconcile` en ensayo.
4. Confirmar que `R2_*` no llega al bundle de la web (solo `R2_PUBLIC_BASE_URL`).
5. Registrar el resultado en el ADR 0021 y marcar el pendiente en el plan.

## Estado al cerrar la fase 2 y entrada de la Fase 3

- Verificado: lint, typecheck, build, tests unitarios. e2e con 2 fallos ajenos (home, «Ir a la Copa»).
- No verificado: R2 real, emulador de Firestore, build de Vercel con archivos fuera de `apps/admin` (tokens y CSS de `apps/web` importados por ruta relativa), reglas de Firestore desplegadas.
- Limitación conocida: el presupuesto es del bucket, no de la cuenta de Cloudflare.
- Fase 3 parte del tag `directorio-fase-2-completa`: vCard, QR, compartir, mensajes, orden de acciones. Tomar de nuevo la lista de «Fase 3» de arriba y abrir spec y plan nuevos.
