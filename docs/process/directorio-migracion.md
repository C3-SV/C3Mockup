# Directorio · migración y puesta en producción (Fase 1)

- **Decisión:** [ADR-0020](../decisions/0020-directorio-usuarios-roles-y-tarjetas.md) · **Spec:** [`docs/superpowers/specs/2026-12-07-directorio-fase-1-design.md`](../superpowers/specs/2026-12-07-directorio-fase-1-design.md)
- **Estado:** procedimiento preparado. No ejecutado en producción. Pendiente la aprobación del responsable de C3.

Ningún paso de este documento se ha ejecutado contra un proyecto real. Los comandos usan credenciales de producción: pásalas por variables de entorno de la sesión, nunca en el repositorio, en el chat ni en el PR.

## 1. Requisitos previos a producción

No se pasa a producción hasta cumplir todos:

- [ ] `firestore.rules` desplegadas y verificadas (sección 4).
- [ ] Pruebas contra el emulador de Firestore: **pendientes**. Hoy solo hay pruebas con un Firestore simulado (`FakeFirestore`). La puerta de integración de `apps/admin/tests/event-page-repository.test.ts` se salta sin emulador y solo cubre reservas de slug de eventos. No hay pruebas de emulador para `users`, `authUids` ni `members`.
- [ ] Usuarios legacy revisados con `init:admins --include-legacy` (solo ensayo). Cada correo que hoy entra por `ADMIN_ALLOWED_EMAILS` y no es administrador inicial debe quedar en `users` (importado con aprobación del responsable) o asumir que perderá el acceso.
- [ ] Firebase Auth con **solo Google** habilitado (proveedor correo y contraseña deshabilitado) y el dominio del admin en dominios autorizados.
- [ ] Respaldo de `ADMIN_ALLOWED_EMAILS` guardado fuera del repositorio (paso 1 de la sección 2).
- [ ] Aprobación del responsable: ADR-0020, regla 8 de `PRODUCT.md` y la decisión sobre usuarios legacy.
- [ ] CI con salida pegada en el PR: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` y `pnpm test:e2e`.
- [ ] Tarea 6 (UI de miembros) cerrada. Tarea 8 (`import:members`) cerrada o declarada fuera de esta salida.

## 2. Secuencia de producción de `ADMIN_ALLOWED_EMAILS`

El vínculo del UID lo hace el código nuevo, en el primer acceso. Por eso el primer login de los administradores va **después** del despliegue. Si se hiciera antes, el código anterior entra sin vincular nada.

Antes de cada comando, en la sesión de la terminal: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` y `FIREBASE_PRIVATE_KEY` del proyecto de producción, y `ADMIN_ALLOWED_EMAILS` con el valor respaldado. Las variables ya definidas en el entorno tienen prioridad sobre `apps/admin/.env.local`, que es de desarrollo. El script imprime `proyecto <id>` al arrancar: confírmalo antes de seguir.

1. **Respaldar la configuración actual.**
   - Copia el valor de `ADMIN_ALLOWED_EMAILS` del proyecto Vercel de `apps/admin` (Production). Guárdalo en un almacén privado, fuera del repo.
   - En la consola de Firestore, confirma que la colección `users` está vacía o contiene solo lo esperado. Si hay registros inesperados, no sigas con `--apply` hasta revisarlos.

2. **Ensayo sin escritura** (solo lee):
   ```
   pnpm --filter @c3/admin init:admins
   pnpm --filter @c3/admin init:admins --include-legacy
   ```
   - Debe aparecer `create` para cada administrador inicial que no exista, y `skip` si ya es administrador activo.
   - Un `conflict` (correo que ya existe como miembro o inactivo) bloquea toda escritura. No se sobrescribe: se decide con el responsable y se cambia desde la pantalla Usuarios del admin.
   - Con `--include-legacy` aparecen los extras de `ADMIN_ALLOWED_EMAILS`. Solo se importan los aprobados.
   - La línea `auth <correo>: no existe` es normal antes del primer login.

3. **Aplicar** (escribe; es idempotente, una segunda ejecución muestra `skip`):
   ```
   pnpm --filter @c3/admin init:admins --apply --project <id-de-produccion> --confirm-production
   ```
   - `--project` debe coincidir con `FIREBASE_PROJECT_ID`.
   - `--confirm-production` hace falta salvo que el id contenga `dev`, `test`, `staging` o `local`.
   - Añade `--include-legacy` solo si el responsable aprobó los extras.

4. **Verificar administradores activos.**
   - La salida debe terminar con `Administradores activos ahora: N`, con N igual al número esperado (los dos iniciales más los legacy aprobados). El script sale con código 1 si hay conflictos o menos de un administrador.
   - En la consola, cada `users/{correo}` debe tener `role: "admin"`, `status: "active"`, `authUid: null` y `roleUpdatedBy: "init-admins script"`.

5. **Desplegar el código nuevo.** Fusionar `dev` a `main` (ADR-0007) y comprobar los despliegues de producción de `apps/admin` y `apps/web`.
   - Antes, confirma que las variables `FIREBASE_*` del proyecto Vercel de `apps/web` apuntan al mismo proyecto de Firebase. Web también lee `memberCards` con Admin SDK.
   - **No borres `ADMIN_ALLOWED_EMAILS` todavía.** Si hay que volver atrás, el despliegue anterior de Vercel la necesita.
   - Si el despliegue falla o nadie puede entrar, vuelve al despliegue anterior en Vercel. El paso 4 debe estar hecho antes; si no, el código nuevo deja fuera a todos.

6. **Primer login de cada administrador.** Cada uno entra al admin con Google, usando exactamente el correo de `users`.
   - El primer acceso vincula: `users/{correo}.authUid` pasa a ser el UID y se crea `authUids/{uid}`. Compruébalo en la consola.
   - Una cuenta sin acceso recibe 403 con un mensaje genérico, y no se vincula nada.

7. **Comprobar endpoints** (sección 3).

8. **Retirar la variable.** En Vercel (Production), elimina `ADMIN_ALLOWED_EMAILS` y vuelve a desplegar. Quítala también de `apps/admin/.env.local` en tu máquina.

9. **Confirmar que nada la usa.**
   - `grep -rn ADMIN_ALLOWED_EMAILS apps packages` debe dar solo `apps/admin/scripts/init-admins.ts`, `apps/admin/lib/init-admins.ts` y sus pruebas.
   - Repite el ensayo `init:admins --include-legacy` con la variable ya retirada. Debe mostrar cero extras y los administradores activos deben seguir entrando.

## 3. Comprobar endpoints tras desplegar

Obtén el ID token de una sesión activa (DevTools). Guárdalo en una variable de la terminal (`TOKEN`); no lo pegues en chat, PR ni logs.

| Llamada | Resultado esperado |
| --- | --- |
| `GET https://<dominio-admin>/api/session` sin `Authorization` | 401 |
| `GET /api/session` con token de administrador | 200, `role: "admin"` |
| `GET /api/session` con token de una cuenta sin acceso | 403 |
| `GET /api/users` con token de administrador | 200 |
| `GET /api/users` con token de miembro (si existe una cuenta de prueba) | 403 |
| `GET /api/members` con token de administrador | 200 |
| `GET https://c3.com.sv/directorio/<slug-que-no-existe>` | 404 con `X-Robots-Tag: noindex, nofollow, noarchive` |

## 4. Desplegar `firestore.rules`

`firestore.rules` (raíz) niega todo acceso de cliente. El código de servidor usa Admin SDK, que ignora estas reglas. Por eso desplegarlas no afecta al código actual, en ningún orden.

No hay `firebase.json` ni `.firebaserc` versionados en esta fase, así que no se usa la CLI. El despliegue es manual:

1. Consola de Firebase, proyecto de producción → Firestore Database → Reglas.
2. Pegar el contenido de `firestore.rules` y publicar.
3. Verificar con el simulador de reglas: una lectura sin autenticar de `users/{correo}`, `members/{id}` y `memberCards/{slug}` debe quedar **denegada**.
4. Verificar que el admin sigue operando: `GET /api/session` con token de administrador sigue dando 200.

Cuando exista `firebase.json`, el despliegue será `firebase deploy --only firestore:rules --project <id>`. Eso queda pendiente y no se versiona en esta fase.

## 5. Incorporar miembros

- **Desde el admin** (`/admin/members`, «Nuevo miembro»): nombre completo y correo de acceso son obligatorios. Al crear, en una sola transacción se crean el miembro, su tarjeta en **borrador** y su usuario con rol `member`. No se publica nada.
- **Publicar** es una acción explícita en el editor. Exige membresía activa. Solo se publica con autorización de la persona (regla 8 de `PRODUCT.md`). El código no comprueba esa autorización: la confirma quien administra.
- **Desactivar** la membresía despublica la tarjeta y desactiva el usuario, solo si es miembro. Nunca toca a un administrador. **Reactivar** reactiva el usuario, pero no republica la tarjeta.
- El miembro entra con Google, con el mismo correo, y ve `/mi-perfil` en solo lectura.
- **Importación masiva** (`import:members`, ADR-0023). Ver la sección 5.1.

### 5.1 Importación masiva por CSV (ADR-0023)

Columnas: `fullName,email,department,position` obligatorias; opcionales `membershipStatus` (vacío = `active`), `role`, `accessEnabled`, `published`, `contactEmailCandidate`, `phoneCandidate`, `whatsappUrlCandidate`, `linkedinUrlCandidate`, `contactPublicationApproved` (no se lee). Guarda el CSV real **fuera del repositorio**; nunca lo versiones.

Garantías: toda tarjeta queda en borrador; los contactos quedan como enlaces ocultos; `published=true` y `accessEnabled=true` en un miembro son errores; los administradores solo se crean con `role=admin`, `accessEnabled=true` y `--allow-admins`; un correo ya existente se omite (idempotente); con errores o conflictos no se escribe nada.

1. Ensayo (no escribe; solo lee Firestore para detectar existentes):
   ```
   pnpm --filter @c3/admin import:members --file <ruta.csv>
   ```
   Revisa `Crear / Omitir / Conflictos / Errores` y la columna `rol/estado` de cada línea. Confirma la línea `proyecto <id>`.
2. Aplicar (solo con autorización del responsable):
   ```
   pnpm --filter @c3/admin import:members --file <ruta.csv> --apply --project <id> --confirm-production --allow-admins
   ```
3. Repetir el ensayo: debe mostrar `Crear: 0`.
4. Con `DIRECTORY_MEMBER_ACCESS` vacío (sección 5.2), los miembros importados no pueden entrar aunque su usuario figure activo.

### 5.2 Acceso anticipado y lanzamiento (19-dic-2026)

El acceso de los miembros se abre **solo**, el sábado 19-dic-2026 a las 00:00 (El Salvador); no hay que desplegar ni cambiar nada ese día. `DIRECTORY_MEMBER_ACCESS` (Vercel, `apps/admin`, **Production y Preview**) debe estar **vacía** hasta entonces: solo los administradores entran. Para adelantar la apertura, ponla en `enabled` y vuelve a desplegar. Para cerrarlo de nuevo, vacíala. No se envían correos ni invitaciones: cada persona entra por su cuenta con Google.

## 6. Revertir acceso

- Para quitar acceso a alguien, pon su `users` en `inactive` desde la pantalla Usuarios. Para bloquearlo ya, deshabilita su cuenta en Firebase Auth: `verifyIdToken` con revocación la rechaza en la siguiente petición.
- Desactivar la membresía de un miembro también retira su tarjeta pública (sección 5).

## Soltar el vínculo UID ↔ usuario (procedimiento manual)

El vínculo se crea en el primer acceso y es permanente. Si alguien recrea su cuenta de Firebase Auth (UID distinto con el mismo correo), recibirá 403. La app no tiene acción de desvincular; hazlo en la consola de Firestore: borra `authUids/{uidViejo}` y pon `authUid: null` en `users/{correo}`. Si es el único admin y nadie más puede entrar, este es el único camino. Solo con aprobación del responsable.
