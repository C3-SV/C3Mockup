# Directorio C3 · Fase 3 — Networking y conexiones

Fecha: 2026-12-07 · Base verificada: `82c61ae` / `directorio-fase-2-completa` · Rama: `feat/c3-directory-phase-3`.
Estado: propuesta de implementación local; pendiente de aprobación institucional; sin merge ni despliegue.

## 1. Contexto

Las Fases 1 y 2 ya están presentes en la base de esta rama: usuarios y tarjetas por enlace, autogestión, enlaces ordenables, R2 y pie institucional. El cierre de Fase 2 dejó dos fallos e2e heredados (el test `content-preserved` no encuentra «Ir a la Copa» en `/` a 390 y 1280 px), reglas de Firestore sin desplegar, sin prueba con Firestore real, y configuración de Vercel pendiente. En esta sesión `lint`, `typecheck` y `test` pasan; `build` está bloqueado al descargar Montserrat y Poppins por la red restringida, así que e2e aún no se pudo repetir.

## 2. Objetivo

Convertir cada tarjeta individual existente en una forma ligera de compartir datos públicos y recibir conexiones, sin cuentas para visitantes ni conversación bidireccional.

Incluye:

- Descargar vCard 3.0 solo con los datos públicos permitidos.
- Compartir la URL permanente con Web Share API y fallback de copia.
- Mostrar/descargar un QR local que codifica la URL permanente.
- Ordenar y ocultar «Guardar contacto» y «Dejar un mensaje» junto a los enlaces existentes, sin convertir acciones en URL editables.
- Preferencias voluntarias de recepción y de correo.
- Formulario público de dos campos, consentimiento, honeypot y límites persistentes.
- Bandeja privada «Mis conexiones» con paginación, marcar leído y eliminar.
- Notificación breve mediante el Brevo ya integrado; la persistencia nunca depende del correo.
- Retención inicial propuesta de 180 días y procedimiento manual de purga.

## 3. No objetivos

Chat, respuestas, cuentas para visitantes, CRM, adjuntos, HTML enriquecido, bandeja de salida, listado público, exportación masiva, CAPTCHA inicial, nuevos roles, SDKs de redes sociales, archivos QR/vCard persistentes, proveedor de correo nuevo, cambios visuales al sitio principal, despliegue, reglas nuevas publicadas, pruebas con credenciales/servicios reales y cambios a R2.

## 4. Enfoque y arquitectura

Se consideraron: (A) implementar API pública y privada en la app web, (B) enviar el formulario del sitio a la API autenticada de admin y exponerla públicamente, (C) mantener cada responsabilidad en la app que ya posee su contexto. Se adopta C: `apps/web` resuelve slug publicado, muestra tarjeta/formulario, genera vCard y recibe mensajes en route handlers del App Router; `apps/admin` reutiliza `verifyUserRequest` y el Admin SDK para preferencias y buzón privado. Así no se abre la API privada del admin ni se duplica la autenticación. Ambas apps siguen usando el proyecto Firebase existente y sus Firestore Admin SDK. `sendBrevoTransactionalEmail()` permanece en `apps/web`; su extensión es opcional y no cambia el formulario institucional.

El mensaje queda en una colección privada `networkingMessages/{id}`, nunca en `memberCards` ni en la proyección pública. El servidor resuelve al destinatario por slug y verifica tarjeta publicada, miembro activo, usuario asociado/activo y recepción habilitada. `recipientMemberId` procede de Firestore, no del body. Las consultas privadas siempre filtran por `recipientMemberId` del usuario verificado.

Los límites usan transacciones de Firestore y documentos contadores independientes: 3/10 min por origen HMAC + tarjeta, 20/día por tarjeta, 100/día global, 5 avisos/día por destinatario y 50/día global. El origen se obtiene de la cabecera confiable de la plataforma Vercel cuando corre allí; el valor almacenado es HMAC y requiere `DIRECTORY_RATE_LIMIT_SECRET`, nunca IP en claro. Se centralizan cuotas y ventanas. Límites de correo agotados solo marcan `skipped`; no impiden guardar un mensaje. Presupuesto de mensajes agotado responde 429 claro.

La idempotencia se reserva en la misma transacción que crea mensaje y contadores, usando un `Idempotency-Key` aleatorio del formulario y almacenando solo su HMAC. Un reintento devuelve el resultado ya guardado y no reenvía correo. Brevo se intenta después de persistir, con timeout razonable, sin retries automáticos ni destinatarios/Reply-To de visitantes. Estados `pending|accepted|failed|skipped`; `accepted` significa aceptación de la API. Un fallo al enviar o registrar el correo no borra el mensaje.

La retención configurada es 180 días, propuesta pendiente de aprobación. La bandeja excluye vencidos y un comando administrativo local ofrece ensayo por defecto y purga explícita. No se habilita TTL facturable ni se promete borrado automático.

## 5. Datos y contratos

- `members/{id}.networking` contiene `messagesEnabled` y `emailNotificationsEnabled`; documentos existentes sin preferencias se leen como `false`. No hay migración que active recepción.
- Los enlaces de tarjeta aceptan también acciones internas discriminadas por `kind: "action"`, con `action: "save-contact" | "leave-message"`, `id` y `visible`. Los campos URL, tipo de enlace y etiqueta no son válidos para una acción. Las acciones permanecen dentro del mismo arreglo ordenable; Compartir y QR no.
- `networkingMessages/{id}`: `recipientMemberId`, `contactInformation` (≤300), `message` (≤500), `createdAt`, `readAt`, `expiresAt`, `consentAt`, `consentVersion`, `notificationStatus`, y reserva de aviso sin datos de visitantes.
- Colecciones internas de idempotencia y límites no guardan IP ni texto de formulario. Retención corta de deduplicación y ventanas de contadores documentada.
- No incluir correo autenticado, UID, rol, `memberId`, preferencias, mensaje o datos de contacto en metadata, HTML público, errores o logs.

## 6. Interfaz y rutas

- Pública: `GET /api/directorio/[slug]/contact.vcf`; `POST /api/directorio/[slug]/connections`. La primera sirve `text/vcard`, `Content-Disposition: attachment`, `Cache-Control: private, no-store` y solo una tarjeta válida/publicada/activa con Guardar contacto visible.
- Privada admin: extensión de `GET|PATCH /api/me` para preferencias; `GET /api/me/connections?cursor=…` (20 máx., orden descendente); `PATCH /api/me/connections/[id]` para marcar lectura; `DELETE /api/me/connections/[id]` para borrar; además de la página `/mi-perfil/conexiones`.
- QR se genera en el navegador bajo demanda y ofrece PNG, SVG y copia de URL. Nunca usa servicio externo.
- El formulario muestra destinatario, dos campos de texto, consentimiento no premarcado, honeypot, privacidad, estados de envío, éxito, error y límite. Texto de éxito exacto: «¡Mensaje enviado! Tu información ha sido compartida correctamente.» No promete email.

## 7. Notificación

Reutilizar `sendBrevoTransactionalEmail()` y sus variables ya existentes. `BREVO_API_KEY` y `BREVO_SENDER_EMAIL` son necesarias para enviar; `BREVO_SENDER_NAME`, `BREVO_REPLY_TO_EMAIL` y `BREVO_REPLY_TO_NAME` tienen fallback/opcional según el módulo. Enviar al correo de `users/{email}` relacionado con el miembro desde Firestore, nunca a un correo recibido del visitante. Asunto: «Recibiste una nueva conexión | C3». El cuerpo institucional solo avisa que llegó un mensaje y enlaza a una URL privada fija; no copia contacto ni contenido.

## 8. Privacidad, seguridad y costos

Validación estricta de cuerpo de hasta 8 KiB, longitudes, texto plano, consentimiento booleano, honeypot y clave idempotente. El endpoint no acepta `recipientMemberId`, email de destino, Reply-To ni slug alternativo. No guardar IP ni user-agent. Limitar tamaño antes de parsear JSON. Respuestas sin datos privados.

Todas las rutas privadas verifican token revocado, correo verificado, cuenta activa, membresía activa y propiedad. Admin no obtiene vista global. El borrado es del documento real; vencidos se ocultan de lecturas y se purgan por procedimiento. El archivo de privacidad debe describir finalidad, datos, destinatario, 180 días propuestos, desactivación y canal de eliminación antes de producción.

Los contadores globales pueden convertirse en punto de contención si aumenta mucho el tráfico. La carga esperada inicial es pequeña; cuotas se centralizan y documentan. No se añade una base ni proveedor de rate limit.

## 9. Decisiones que requieren aprobación institucional antes de producción

- Aprobar la recepción voluntaria de mensajes y aviso al correo verificado de cuenta.
- Aprobar la finalidad, texto de consentimiento/aviso y retención propuesta de 180 días.
- Aprobar los límites iniciales (3/10 min, 20/día/tarjeta, 100/día global, 5/50 notificaciones diarias).
- Confirmar el portal fijo privado y la configuración productiva de Brevo.
- Validar el borrado a petición y el procedimiento cuando un integrante sale de C3.

## 10. Verificación

TDD; pruebas de unidad/componente y rutas con FakeFirestore/Firebase mocks. Cubrir vCard escaping/proyección privada, acciones ordenables/validadas, QR/URL, consentimiento, honeypot, validación y body, tarjeta/propietario/preferencias, idempotencia/concurrencia/límites, aislamiento, paginación/lectura/borrado/vencimiento, destinatario y fallo/timeout de Brevo, y regresiones. Ejecutar `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, e2e a 390/1280, axe y revisión manual de teclado/reduced-motion cuando el entorno permita build. Separar mocks y pendientes reales.

Sin autorización explícita no se envían correos reales ni se prueban Firestore, R2 o Brevo contra producción; no se despliegan reglas/infraestructura. La Fase 3 solo se declara completa con validación local disponible. La salida a producción queda bloqueada mientras siga cualquiera de los pendientes consolidados.
