# Directorio C3 · networking privado

Implementación local de Fase 3. No confirma despliegue ni ajustes de producción.

## Recorrido y datos

- Las acciones `save-contact` y `leave-message` comparten el orden persistido de la tarjeta. Guardar contacto genera un vCard 3.0 a partir de campos públicos; no incluye el correo de autenticación, UID ni el identificador del miembro.
- Los mensajes entran por `apps/web/app/api/directorio/[slug]/connections`. La ruta limita el cuerpo a 8 KiB, valida consentimiento y campos, descarta señuelos y deriva HMAC-SHA256 para idempotencia y presupuestos. No guarda la IP original.
- Una transacción vuelve a comprobar tarjeta publicada, membresía, cuenta vinculada activa, acción visible y preferencia `members/{id}.networking.messagesEnabled`. Guarda el mensaje en `networkingMessages` y contadores en `networkingRateLimits`; cada registro tiene `expiresAt`.
- Presupuestos actuales: 3 mensajes por origen y tarjeta cada 10 minutos, 20 por tarjeta al día, 100 por directorio al día; 5 avisos por miembro y día y 50 avisos al día. Los límites diarios usan fecha UTC y la ventana de origen usa tiempo Unix. Son límites de abuso y costo, no un compromiso de disponibilidad.
- El aviso de Brevo solo se intenta si el miembro activó los avisos, el secreto y remitente están configurados y hay presupuesto. El correo contiene un texto genérico y el enlace a la bandeja; nunca el mensaje ni datos de contacto de quien lo envió. El registro del mensaje se confirma antes del aviso; una falla del proveedor no revierte el mensaje.
- `apps/admin` autentica cada operación, filtra por el `memberId` verificado, oculta mensajes vencidos y permite marcar como leído o borrar. Ningún admin obtiene una bandeja global.
- La bandeja marca los mensajes para expirar a los 180 días. La expiración lógica ya los oculta; falta habilitar la eliminación física automática en Firestore. Sin TTL o una ejecución operativa de purga, no se debe prometer borrado físico al cumplirse el plazo.

## Configuración local

- `apps/web/.env.example`: `DIRECTORY_RATE_LIMIT_SECRET` debe ser un secreto aleatorio de al menos 32 caracteres. Usar el mismo valor solo en instancias que deban compartir idempotencia y presupuesto; no reutilizarlo para otros propósitos.
- El aviso requiere `BREVO_API_KEY` y `BREVO_SENDER_EMAIL` verificados. Si faltan, el mensaje privado se guarda y no se envía correo.
- La web y el admin deben apuntar al proyecto Firebase esperado. No probar con el proyecto real en esta fase.

## Purga

`pnpm --filter @c3/admin networking:purge` consulta documentos vencidos de networking en modo ensayo y solo imprime cantidades. No se ejecutó durante esta fase. Para habilitar borrado automático en Firestore, configurar TTL por `expiresAt` para los grupos `networkingMessages`, `networkingIdempotency` y `networkingRateLimits`; verificar el proyecto y observar el retraso operativo de TTL antes de describir la purga como inmediata.

La ejecución manual destructiva exige `--execute --project <id>`; en proyectos cuyo nombre no indique dev/test/staging/local también exige `--confirm-production`. No usar esas banderas hasta que el responsable autorice una operación sobre el proyecto correcto.

Cuando una persona salga de C3, desactivar su membresía y cuenta con el flujo administrativo habitual; esto despublica la tarjeta y corta el acceso, pero conserva los mensajes. Si se aprueba eliminarlos, confirmar la identidad del miembro y la solicitud, ejecutar primero `pnpm --filter @c3/admin networking:purge -- --member <memberId>` en ensayo, revisar únicamente el conteo, y después repetir con `--execute --project <id> --member <memberId>` con autorización expresa. El comando no exporta ni imprime contenido. Los contadores asociados caducan por su `expiresAt` de 48 horas.

## Pendiente antes de producción

- Guardar el secreto HMAC y las credenciales Brevo en el entorno de producción; confirmar el remitente.
- Habilitar Firestore TTL para `expiresAt`, o acordar y programar una purga controlada. Ejecutar primero el ensayo y revisar los conteos.
- Revisar legalmente el texto de consentimiento y el aviso de privacidad actualizado; definir quién atiende solicitudes de acceso, corrección y eliminación.
- Confirmar índices requeridos por la bandeja y límites presupuestarios en el proyecto de destino.
- No desplegar reglas ni configurar proveedores como parte de esta fase local.
