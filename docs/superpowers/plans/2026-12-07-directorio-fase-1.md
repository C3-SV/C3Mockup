# Plan · Directorio C3 Fase 1

Spec: `docs/superpowers/specs/2026-12-07-directorio-fase-1-design.md`. TDD en cada tarea; commits convencionales. Marcar al terminar.

- [x] T1 `packages/config`: tipos, constantes, `normalizeEmail`, `slugify`, validadores de enlaces/tarjeta/miembro/usuario + tests
- [x] T2 Admin: `users-repository` (vínculo transaccional, último admin), verificadores de auth (401/403, revoked, email_verified), `/api/session`, `/api/users`, `/api/me`; migrar rutas de eventos; eliminar `ADMIN_ALLOWED_EMAILS` + tests
- [x] T3 Script `init-admins` (dry-run/apply, idempotente, conflictos) + tests
- [ ] T4 Admin UI: separar sesión de datos de eventos, guardas por rol, `/mi-perfil`, módulo Usuarios, navegación
- [ ] T5 Admin: `members-repository` (miembro+usuario+tarjeta atómicos, publicar/despublicar), `/api/members*` + tests
- [ ] T6 Admin UI: Miembros (lista, crear, editar, copiar enlace, publicar)
- [ ] T7 Web: `/directorio/[slug]`, tarjeta, metadata noindex, header X-Robots-Tag, error.tsx, tests + e2e
- [ ] T8 Script `import-members` (CSV, dry-run) + fixture sintético + tests
- [ ] T9 Docs: ADR 0020, `docs/process/directorio-migracion.md`, `PRODUCT.md`/AGENTS si aplica, `firestore.rules`, `.env.example`
- [ ] T10 Verificación (lint, typecheck, test, build, e2e) y auditoría final (Ponytail)
