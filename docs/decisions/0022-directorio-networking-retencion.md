# 0022 · Directorio: acciones de networking, bandeja privada y retención

- **Fecha:** 2026-12-07 · **Responsable:** pendiente de aprobación del responsable de C3 · **Estado:** propuesta. Implementación local en `feat/c3-directory-phase-3`; sin fusionar ni desplegar
- **Spec:** [`docs/superpowers/specs/2026-12-07-directorio-fase-3-design.md`](../superpowers/specs/2026-12-07-directorio-fase-3-design.md) · **Plan:** [`docs/superpowers/plans/2026-12-07-directorio-fase-3.md`](../superpowers/plans/2026-12-07-directorio-fase-3.md)

## Contexto

La tarjeta pública puede ofrecer guardar un contacto vCard y enviar un mensaje al integrante. El primero se compone solo con información pública; el segundo necesita guardar datos de contacto del visitante y su mensaje de forma privada, permitir que su destinatario los gestione y limitar abuso y costo.

## Decisión propuesta

1. Guardar las acciones internas en la lista ordenada de entradas de la tarjeta. Sus etiquetas y destinos son de sistema; el dueño solo puede ordenarlas, ocultarlas o quitarlas. Los documentos anteriores sin `networking` se leen con ambas opciones desactivadas.
2. Generar el QR localmente bajo demanda con [`@nuintun/qrcode` 5.1.0](https://github.com/nuintun/qrcode), paquete MIT con salida SVG; crear PNG desde el SVG en el navegador. No usar un servicio externo ni guardar archivos.
3. Guardar los mensajes en `networkingMessages` a través de Admin SDK en servidor. Cada mensaje guarda destinatario, información de contacto, contenido, consentimiento/versionado, estado de lectura, estado de aviso y `expiresAt`. La bandeja permite leer, marcar como leído y borrar solo al miembro vinculado que autenticó la solicitud.
4. Omitir la IP original. Derivar HMAC-SHA256 de la clave de idempotencia y del origen confiable `x-vercel-forwarded-for` para deduplicación y presupuestos atómicos en Firestore.
5. Límite actual: 3 mensajes por origen y tarjeta cada diez minutos, 20 por tarjeta y día, 100 por directorio y día; 5 avisos por integrante y día y 50 avisos al día. Estos valores son controles operativos locales y deben revisarse antes de producción.
6. Si el integrante habilitó los avisos, enviar por Brevo un correo genérico sin información del visitante. Guardar primero el mensaje; una falla de correo no lo revierte y el registro de idempotencia evita reintentos de aviso.
7. Marcar mensajes para expirar a los 180 días. La bandeja los oculta al vencer. La eliminación física requiere activar Firestore TTL para `expiresAt` o ejecutar la purga manual con revisión de proyecto; esta decisión no habilita ninguna configuración de producción.
8. Mantener `firestore.rules` deny-all para clientes. Toda lectura y escritura privada pasa por rutas verificadas en servidor. No usar R2 para mensajes.

## Consecuencias

- El visitante acepta compartir explícitamente su información con el destinatario; la versión del consentimiento queda en el registro.
- Brevo solo recibe el correo del destinatario y un aviso genérico, nunca el contenido del mensaje ni los datos del visitante.
- El presupuesto global serializa solicitudes durante la transacción; su volumen máximo diario acota el costo y el efecto de contención.
- La política pública debe dejar claro que la expiración lógica está implementada y que el borrado físico depende de activar TTL/purga.
- Antes de producción siguen pendientes aprobación de esta decisión, revisión jurídica y factual del aviso, secretos/proveedor, índices, TTL y checklist de infraestructura.
