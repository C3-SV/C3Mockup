# Plan · Directorio C3 Fase 2

Spec: `docs/superpowers/specs/2026-12-07-directorio-fase-2-design.md`. TDD; commits convencionales.

- [x] P1 `@c3/config`: accent-only, tipos de enlace, `avatar`, `buildMediaUrl`, campos editables, validador del footer + tests
- [x] P2 `apps/admin/lib/storage` (r2, images, budget) + deps + env examples + tests
- [x] P5 `MemberCard` y CSS a `packages/ui`; web lo usa; admin importa tokens y fuente
- [x] P3 Servicios y rutas: `PATCH /api/me`, avatar (me y admin), límites, presupuesto, `GET /api/storage`; ajuste de `updateMember`
- [x] P4 Footer: repositorio y rutas admin, lectura en web
- [x] P6 UI `/mi-perfil` (editor, enlaces, acento, foto, vista previa, guardado)
- [x] P7 UI admin: ajustes de footer, foto en ficha de miembro, aviso de almacenamiento
- [x] P8 Script `storage:reconcile`
- [x] P9 Docs: ADR 0021, guía R2, spec/plan, `.env.example`, PRODUCT/AGENTS
- [x] P10 Verificación (lint, typecheck, test, build, e2e), revisión adversarial (8 hallazgos corregidos), tag `directorio-fase-2-completa`
- [ ] **PENDIENTE, bloquea producción:** prueba contra R2 real (ver `docs/process/directorio-r2.md` §«Prueba real pendiente»). No se hizo: requiere autorización explícita del responsable.

## Cierre

Commit `1eb23f0`, tag `directorio-fase-2-completa`. e2e: 2 fallos (mismo test, 390 y 1280 px: «Ir a la Copa» en `/`), ajenos a esta fase, sin comprobar en `main`. Firestore solo probado con el fake; reglas sin desplegar. Entrada de la Fase 3: ver `docs/process/directorio-r2.md` §«Fase 3».

