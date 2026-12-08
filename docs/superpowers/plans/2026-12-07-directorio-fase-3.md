# Plan · Directorio C3 Fase 3

Spec: [`docs/superpowers/specs/2026-12-07-directorio-fase-3-design.md`](../specs/2026-12-07-directorio-fase-3-design.md). Base: tag `directorio-fase-2-completa` (`82c61ae`). Rama: `feat/c3-directory-phase-3`. Implementar cada bloque con TDD (test rojo observado antes del cambio), revisar seguridad y marcar la tarea al quedar verificada.

- [x] F1 Contratos compartidos: acciones internas en orden de enlaces, defaults de networking deshabilitados, validadores/límites e idempotencia; migración de lectura retrocompatible + tests.
- [x] F2 vCard: generador vCard 3.0 con escape/folding Unicode, descarga route handler con tarjeta publicada/activa/acción visible, cabeceras no-cache y pruebas de privacidad.
- [x] F3 Tarjeta pública: renderizar acciones en el orden persistido, compartir Web Share/copy fallback y formulario modal/expandible accesible; tests de componentes y responsive.
- [x] F4 Mi perfil: QR local bajo demanda (PNG/SVG) y copiar URL; editor común de enlaces reordenables para links/acciones, preferencias de recepción y correo; persistencia protegida + tests.
- [x] F5 Persistencia segura: repositorio de networking en web para validación del destino, mensaje privado, HMAC idempotencia/rate-limit en transacciones, cuotas y expiración + fake Firestore/tests de concurrencia.
- [x] F6 Envío público: route handler limitado por tamaño, honeypot, consentimiento, rate limit e idempotencia; estados HTTP claros; UI del formulario y pruebas completas.
- [x] F7 Avisos Brevo: timeout, correo destino desde usuario vinculado, aviso genérico sin datos de visitante, estados y reservas de presupuesto atomizadas, fallos no afectan persistencia, no duplica en reintento + tests.
- [x] F8 Mis conexiones: API paginada propia, marcar leído, copiar contacto y borrar, pruebas de aislamiento/vencimiento/propiedad; página sencilla, accesible y sin polling.
- [x] F9 Retención y privacidad: política 180 días propuesta, texto de privacidad actualizado, script de purga dry-run por defecto, procedimiento de salida de integrante y config/env documentados.
- [ ] F10 Auditoría y cierre: revisar seguridad/costos/rendimiento/accesibilidad y regresión; resolver fallos heredados que bloqueen; ejecutar lint, typecheck, tests, build y e2e cuando el entorno permita; checklist consolidado de producción; Ponytail final; commit y tag `directorio-fase-3-completa` únicamente si el contrato de cierre local se cumple. No merge, deploy ni infraestructura real.

## Dependencias y puertas

- F1 precede F3/F4; F2 independiente tras el contrato de publicación; F5 precede F6/F7/F8; F7 reutiliza la función de correo existente y no bloquea F6; F9 documenta todo lo que queda pendiente de infraestructura.
- Requisito: la conexión privada de Firestore debe permanecer servidor-servidor; nunca importar Admin SDK en componentes cliente.
- Dependencia externa QR: comprobar si existe una librería QR mantenida ya instalada. Si no, confirmar licencia/origen y añadir una sola librería ligera; no implementar un codificador QR propio.
- Bloqueo actual: baseline `pnpm build` falla al descargar fuentes Google con red restringida; por eso e2e heredado no se pudo reproducir en esta máquina. Antes de atribuir o arreglar esos fallos, repetir con fuentes disponibles.
- No hacer llamadas a servicios reales ni desplegar infraestructura sin autorización explícita.

## Resultados heredados de línea base

- `pnpm lint`: pasa.
- `pnpm typecheck`: pasa.
- `pnpm test`: pasa: config 98; admin 587 (1 omitida); web 605 (1 expected fail).
- `pnpm build`: falla en `next/font` por no descargar Montserrat/Poppins; no se atribuye al código de Fase 3.
- `pnpm test:e2e`: no ejecutado, depende de `next build`; el registro de Fase 2 informa 2 fallos del mismo test `content-preserved` para «Ir a la Copa» en `/`, viewports 390/1280.
- Firestore real/emulador y reglas: no verificados/no desplegadas. R2 real pendiente con aprobación explícita. Brevo real sin probar.

## Cierre de ejecución · 2026-12-07

- `pnpm lint`: pasa en el monorepo; el lint del admin también se repitió tras el ajuste del tamaño táctil.
- `pnpm typecheck`: pasa en el monorepo tras integrar el fake de Firestore en la prueba de concurrencia.
- `pnpm test`: pasa: config 103; admin 596 (1 omitida); web 623 (1 expected fail heredada). Además, la prueba del editor de acciones pasó con 5 casos y networking concurrente pasó contra el fake de Firestore.
- `pnpm build`: bloqueado dos veces al descargar Montserrat/Poppins desde Google Fonts, igual que la línea base. El intento con red ampliada también se bloqueó. Se canceló antes de recopilar/generar páginas para evitar cualquier lectura accidental de servicios configurados en `.env.local`.
- `pnpm test:e2e`: no ejecutado porque requiere un build completo. Los dos fallos heredados de `content-preserved` en 390/1280 px siguen sin reproducirse en esta sesión.
- Firebase real, reglas, R2, Brevo, TTL y Vercel: sin llamadas ni cambios.
- `F10` sigue abierto: build/e2e bloquean el cierre local y quedan revisión manual de teclado/foco/movimiento reducido y adjuntar capturas. No crear commit de cierre ni tag hasta completar el contrato local de salida.

## Cierre de integración y auditoría · 2026-12-07

Rama única `feat/c3-directory-phase-3` (contiene las Fases 1, 2 y 3, ya con `main` fusionado). Draft PR hacia `main`; sin merge ni despliegue.

Hallazgos corregidos: (1) importar miembros creaba usuarios `member` activos que podían entrar al admin antes del 19-dic: interruptor `DIRECTORY_MEMBER_ACCESS` (ADR-0023); (2) `import:members` no leía el CSV de la junta (rol, acceso, contactos): ahora sí, con tarjetas en borrador, contactos ocultos y `--allow-admins`; (3) el aviso de Brevo enlazaba a un dominio fijo: `ADMIN_BASE_URL`; (4) versión del aviso de privacidad 0.3 desfasada en el formulario y en las pruebas e2e.

Resultados reales (credenciales de `.env.local` neutralizadas con variables vacías; sin llamadas a Firebase, R2 ni Brevo):
- `pnpm lint`, `pnpm typecheck`: pasan.
- `pnpm test`: config 103; admin 602 (1 omitida); web 623 (1 expected fail heredada).
- `pnpm build`: pasa en ambas apps (la red ya llega a Google Fonts).
- `pnpm test:e2e` (solo web; admin no tiene e2e): primera corrida 261 pasadas, 7 fallos: 4 por la versión 0.3 (corregidos) y 3 (`content-preserved` de `/` y «texto al 200 %» de la guía, 390 px) que pasan al repetirlos de forma aislada (54/54): probable inestabilidad bajo carga, no atribuida.
- Sigue sin verificarse: Firestore real/emulador, reglas desplegadas, R2 real, Brevo real, TTL, Vercel y dispositivos para vCard/QR.
