# Directorio C3 · Fase 1 (usuarios, roles, miembros y tarjetas)

Fecha: 2026-12-07 · Rama: `feat/c3-directory-phase-1` · Estado: implementación (sin merge a `main`, sin despliegue).

## 1. Diagnóstico (auditoría)

- Autorización actual: solo `ADMIN_ALLOWED_EMAILS` (`apps/admin/lib/firebase-admin.ts`). No hay roles. `verifyIdToken` sin `checkRevoked` ni `email_verified`; un token inválido devuelve 500 en vez de 401.
- `AdminProvider` carga sesión **y** eventos en `Promise.all`: un `member` no puede entrar sin pedir datos de admin. Si el bootstrap falla, `signOut` resetea el mensaje y el usuario no ve el motivo.
- No existen `firestore.rules`, `firebase.json` ni `.firebaserc`: las reglas viven solo en la consola. El cliente web de Firebase solo usa Auth.
- Web: sin `/directorio`; páginas con ISR (`revalidate = 60`); layout raíz indexable; shell (`PageShell`) opt-in por página; tokens `--c3-*` solo en claro; `lib/events.ts` ya inicializa Admin SDK en el servidor.
- `packages/config` ya lo usan web y admin (tipos y lógica compartidos): ahí van contratos y validadores.
- Tests: Vitest (admin en node, `FakeFirestore` en `event-page-repository.test.ts`); Playwright 390/1280 + axe en web. Sin tests de auth hoy.
- Usuarios en `ADMIN_ALLOWED_EMAILS` distintos a los dos iniciales: no visibles desde el repo; el script de migración los reporta y exige `--include-legacy` para importarlos.

## 2. Decisiones

| Decisión | Razón |
| --- | --- |
| Colecciones `users`, `members`, `memberCards` + índice `authUids` | Separa identidad, membresía y publicación; mínimo viable |
| `users/{normalizedEmail}` como id | Unicidad de correo por construcción, sin consulta previa |
| `authUids/{uid}` creado en la misma transacción que el vínculo | Un UID no puede vincularse a dos usuarios |
| Rol y estado se leen de Firestore en cada petición; sin custom claims | Una sola fuente de verdad; revocación inmediata |
| `verifyIdToken(token, true)` + `email_verified` | Revocación efectiva y correo verificado |
| Último admin: transacción que lee los admin activos antes de degradar/desactivar | Seguro ante concurrencia (Firestore bloquea lo leído) |
| `memberCards/{slug}` con slug = id; slug inmutable tras crear; nunca se borra | URL estable, sin reutilización |
| Desactivar membresía despublica la tarjeta en la misma transacción | La web solo lee `published === true` (1 lectura) |
| Web: `dynamic = "force-dynamic"`, sin PageShell, noindex | Despublicar tiene efecto inmediato; volumen bajo |
| Componente de tarjeta en `apps/web/components/directory/` | YAGNI: la vista previa de Fase 2 puede moverlo a `packages/ui` |
| `firestore.rules` deny-all para clientes (versionado, no desplegado) | Todo pasa por Admin SDK; despliegue es requisito previo a producción |
| Roles `admin`/`member` solamente | Pedido; sin RBAC |

## 3. Modelo de datos

```
users/{email}      { email, normalizedEmail, authUid|null, role:'admin'|'member', status:'active'|'inactive',
                     memberId|null, displayName, createdAt, updatedAt, lastLoginAt, roleUpdatedBy, roleUpdatedAt }
authUids/{uid}     { email, createdAt }
members/{id}       { fullName, department, position, membershipStatus:'active'|'inactive', userId(email)|null,
                     cardSlug, createdAt, updatedAt }
memberCards/{slug} { slug, memberId, displayName, position, department, headline, bio, avatarUrl|null,
                     links:[{id,type,label,url,visible}], appearance:{theme:'light',accent:'compite'|'crea'|'conecta'},
                     published, createdAt, updatedAt }
```

Contrato público (lo único que sale al navegador): `slug, displayName, position, department, headline, bio, avatarUrl, links(visible), appearance`. Sin correo de acceso, UID, rol ni memberId.

Enlaces: tipos `email|whatsapp|linkedin|github|website|phone|calendar|custom`; máx. 12; etiqueta ≤ 40; URL ≤ 500; solo `https:`, `mailto:` y `tel:` (según tipo); el orden del arreglo es el orden visual.

## 4. Autorización

`verifyAuthenticatedRequest` (token válido, no revocado, correo verificado) → `verifyUserRequest` (usuario activo en Firestore, vincula UID en primer acceso por transacción) → `verifyAdminRequest` (role admin). `/api/me` usa `verifyUserRequest`. Errores: 401 token, 403 sin acceso.

## 5. Rutas y API

- Admin: `/admin` (admin), `/admin/users`, `/admin/members`, `/admin/members/new`, `/admin/members/[id]`, `/mi-perfil` (member/admin, solo lectura). Un `member` en `/admin/*` se redirige a `/mi-perfil`.
- API: `GET /api/session`, `GET|POST /api/users`, `PATCH /api/users/[id]`, `GET|POST /api/members`, `GET|PATCH /api/members/[id]`, `GET /api/me`. Respuestas `{ok, ...}` o `{ok:false,message}` como las de eventos.
- Web: `/directorio/[slug]` (404 si no existe o no publicada; `error.tsx` para fallo de infraestructura). `/directorio` sin slug no existe. Fuera del sitemap; `X-Robots-Tag: noindex, nofollow` en `next.config.ts`; `robots.txt` no la bloquea.

## 6. Migración de `ADMIN_ALLOWED_EMAILS`

Script `apps/admin/scripts/init-admins.ts`: dry-run por defecto, `--apply` escribe, idempotente, no sobrescribe silenciosamente (reporta conflictos), exige `--project` igual al `FIREBASE_PROJECT_ID` y `--i-know-this-is-production` si el id contiene `prod`/coincide con producción configurada. Admins iniciales: `chris.marroquin2309@gmail.com`, `competitivecodingclub.sv@gmail.com` (datos del script, no lista de autorización). El código ya no lee la variable. Secuencia de producción en `docs/process/directorio-migracion.md`.

## 7. Fuera de alcance (Fases 2 y 3)

Edición propia, subida de fotos, reordenar enlaces, temas, vCard, QR, mensajes, correo.

## 8. Aceptación

Los 20 criterios del encargo; verificables con `pnpm lint`, `typecheck`, `test`, `build` y e2e de `/directorio`. Reglas de Firestore no desplegadas ni verificadas = pendiente previo a producción.
