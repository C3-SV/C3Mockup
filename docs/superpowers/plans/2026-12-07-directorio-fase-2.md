# Plan · Directorio C3 Fase 2

Spec: `docs/superpowers/specs/2026-12-07-directorio-fase-2-design.md`. TDD; commits convencionales.

- [ ] P1 `@c3/config`: accent-only, tipos de enlace, `avatar`, `buildMediaUrl`, campos editables, validador del footer + tests
- [ ] P2 `apps/admin/lib/storage` (r2, images, budget) + deps + env examples + tests
- [ ] P5 `MemberCard` y CSS a `packages/ui`; web lo usa; admin importa tokens y fuente
- [ ] P3 Servicios y rutas: `PATCH /api/me`, avatar (me y admin), límites, presupuesto, `GET /api/storage`; ajuste de `updateMember`
- [ ] P4 Footer: repositorio y rutas admin, lectura en web
- [ ] P6 UI `/mi-perfil` (editor, enlaces, acento, foto, vista previa, guardado)
- [ ] P7 UI admin: ajustes de footer, foto en ficha de miembro, aviso de almacenamiento
- [ ] P8 Script `storage:reconcile`
- [ ] P9 Docs: ADR 0021, guía R2, spec/plan, `.env.example`, PRODUCT/AGENTS
- [ ] P10 Verificación, revisión adversarial, R2 real (con autorización), tag `directorio-fase-2-completa`
