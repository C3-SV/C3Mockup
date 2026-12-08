# Directorio C3 · salida a producción

Checklist consolidado de Fases 1–3. El código local no significa que la infraestructura esté validada. No marcar un bloque hasta enlazar evidencia para el proyecto y entorno correctos.

## Antes de cualquier cosa (confidencialidad hasta el 19-dic-2026)

- [ ] `DIRECTORY_MEMBER_ACCESS` **vacía** en Vercel `apps/admin`, Production **y Preview** (ADR-0023). Solo los administradores entran.
- [ ] `ADMIN_BASE_URL` definida en `apps/web` con el dominio real del admin.
- [ ] Los siete fundadores y la cuenta institucional son los únicos `admin` activos (pantalla Usuarios).
- [ ] Ninguna tarjeta publicada (`/admin/members`, columna publicada) hasta el lanzamiento; ningún correo ni invitación enviado.
- [ ] Previews de Vercel: confirmar que no apuntan al Firestore de producción con datos reales o, si lo hacen, que no hay tarjetas publicadas.
- [ ] El CSV real vive fuera del repositorio. Importación según `directorio-migracion.md` §5.1, solo con autorización.

## Funcionalidad local

- [ ] Revisión y aprobación de ADR-0020, ADR-0021 y ADR-0022 y de las reglas de contenido de `PRODUCT.md` relacionadas con el Directorio.
- [ ] Revisión factual y jurídica del aviso de privacidad 0.2 y del consentimiento del formulario.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm build` pasan con salida adjunta.
- [ ] `pnpm test:e2e` pasa a 390 px y 1280 px; axe no reporta infracciones serias o críticas.
- [ ] Resolver los dos fallos heredados `content-preserved` de «Ir a la Copa» en `/` a 390 px y 1280 px, o registrar evidencia actualizada de por qué ya no aplican.
- [ ] Prueba manual de teclado y foco visible en tarjeta, formulario, QR, preferencias y bandeja; confirmar movimiento reducido aunque esta fase no añade animaciones.
- [ ] Verificar descarga y lectura de vCard en Android, iOS y escritorio; registrar dispositivos/navegadores realmente comprobados.
- [ ] Verificar escaneo de QR descargado en PNG y SVG, y que el destino es la URL permanente.
- [ ] Revisar el formulario de contacto institucional y CRUD de usuarios, miembros y eventos después de los cambios.

## Firebase y Firestore

- [ ] Elegir y confirmar explícitamente el proyecto Firebase de destino; ejecutar pruebas de integración solo con un proyecto/emulador de prueba.
- [ ] Revisar `firestore.rules` deny-all, probar que los clientes no acceden a mensajes y aprobar/desplegar reglas antes de producción.
- [ ] Confirmar acceso Admin SDK solo desde servidor; no exponer documentos ni índices de mensajes en APIs públicas, metadata o logs.
- [ ] Confirmar índices requeridos por `networkingMessages` (`recipientMemberId` y `createdAt`) y observar la consulta de bandeja.
- [ ] Estimar cuotas/costos con el volumen real de C3; actualmente cada envío usa aproximadamente 7–9 lecturas y 5–7 escrituras al guardar, más una lectura/escritura al registrar el resultado del aviso cuando se intenta. No incluye lecturas de la página, consultas de bandeja, TTL ni diferencias de contención.
- [ ] Revisar los límites por tarjeta/origen/directorio y aviso, ajustar presupuestos con cuotas reales y monitoreo disponible.
- [ ] Verificar el TTL y su costo antes de habilitarlo para `networkingMessages`, `networkingIdempotency` y `networkingRateLimits`. La purga local no configura TTL.
- [ ] Ejecutar `pnpm --filter @c3/admin networking:purge` sin `--execute`, revisar el proyecto y conteos. Una purga real requiere autorización explícita y la puerta `--project`.
- [ ] Acordar cómo borrar los mensajes de una persona que sale de C3. La desactivación no borra mensajes; cualquier purga manual debe ser aprobada y operar solo sobre el miembro verificado.

## Proveedores y dominio

- [ ] Confirmar configuración de Vercel para monorepo, root/build settings y archivos compartidos fuera de `apps/admin`; verificar deploy preview antes de prod.
- [ ] Guardar `DIRECTORY_RATE_LIMIT_SECRET` (32+ caracteres, distinto por entorno) en Vercel; no añadirlo al repositorio.
- [ ] Confirmar `BREVO_API_KEY`, remitente verificado y remitente institucional autorizado; el correo de aviso nunca usa Reply-To ni datos del visitante.
- [ ] Enviar prueba controlada de Brevo solo a una cuenta de prueba autorizada; verificar timeout, presupuesto, estado `accepted/failed` y que no aparece información del visitante.
- [ ] Confirmar URLs públicas y privadas autorizadas, HTTPS, noindex, exclusión del sitemap y ausencia de listado público.
- [ ] Revisar la política de retención: la aplicación oculta mensajes al día 180; la eliminación física depende de TTL o purga operativa aprobada.

## Cloudflare R2 heredado

- [ ] Completar solo con autorización explícita la prueba real documentada en [`directorio-r2.md`](directorio-r2.md), usando prefijo `test/`, objeto desechable y miembro de prueba.
- [ ] No tocar `munet-attachments`.
- [ ] Confirmar presupuesto y acceso del bucket público sin subir información privada.

## Cierre

- [ ] Adjuntar capturas de 390 px y 1280 px, resultados de pruebas y salida de build/e2e.
- [ ] Marcar checklist §15.5 de [`ACTUALIZACION-DS-C3.md`](../design-system/source/ACTUALIZACION-DS-C3.md) y documentar cualquier excepción.
- [ ] Confirmar que no queda una tarea del plan, deuda sin registrar o dato privado en el repositorio.
- [ ] Crear commit y tag `directorio-fase-3-completa` solo cuando se cumpla el cierre local; mantener el PR `dev → main`, merge y despliegue para el proceso de release autorizado.
