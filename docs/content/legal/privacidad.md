# Privacidad · borrador base

- Versión: 0.3 propuesta.
- Fecha de actualización propuesta: 2026-12-07.
- Aprobador: pendiente de identificar.
- Estado: base explicativa 0.1 publicada con autorización del responsable el 2026-11-14; actualización 0.3 pendiente de aprobación, validación operativa y revisión jurídica.
- Inventario relacionado: [inventario-tratamientos.md](inventario-tratamientos.md).

> Esta página es una explicación inicial del uso de información en el sitio. Los responsables, los ajustes de proveedores, los plazos de conservación y el procedimiento de solicitudes siguen en revisión. No es asesoría legal ni una declaración de cumplimiento.

## Qué datos recibimos

Si escribes mediante el formulario de contacto, recibimos tu nombre, correo electrónico, tipo de consulta y mensaje. Puedes incluir una organización si aplica. El formulario también tiene un campo técnico antispam. No usamos ese formulario para inscripciones ni para suscribirte a una lista comercial.

## Para qué los usamos

La función observada del formulario es recibir tu consulta y permitir que C3 te responda. No afirmamos finalidades adicionales. Evita incluir información sensible que no sea necesaria para tu mensaje ni datos personales de otras personas.

## Cómo se entrega una consulta

La implementación actual remite el mensaje mediante el servicio de correo transaccional Brevo al buzón general de C3. El correo que escribes también se usa como dirección de respuesta. El sitio no guarda el envío en una base de datos propia observada en el repositorio.

Pendiente de confirmar: quién tiene acceso al buzón, cómo se administran las copias y respaldos, qué registros conserva Brevo en la cuenta de C3 y por cuánto tiempo. El DPA de Brevo indica que el cliente debe gestionar los plazos de retención de los datos que sube al servicio; no se ha verificado una regla concreta para C3.

## Mensajes del Directorio

Al enviar un mensaje desde una tarjeta del Directorio, la aplicación recibe la información de contacto que escribes, el mensaje y tu consentimiento para compartirlos con la persona vinculada a esa tarjeta. Un campo técnico ayuda a prevenir envíos automatizados. El contenido se guarda en Firebase en un espacio privado de esa persona; la aplicación no guarda la dirección de origen en el registro del mensaje y usa un resumen HMAC para controlar límites de envío.

Si la persona activó los avisos por correo, Brevo recibe su dirección y envía un aviso genérico con un enlace a la bandeja privada. El correo no contiene el mensaje ni los datos de contacto de quien lo envió.

El mensaje deja de mostrarse en la bandeja al cumplir 180 días. La eliminación física automática requiere habilitar la expiración en Firebase o ejecutar una purga aprobada; esa configuración de producción sigue pendiente. El plazo y el procedimiento deben verificarse antes de afirmar que todos los respaldos o copias del proveedor se eliminan en ese momento.

## Analítica del sitio

El sitio incorpora Vercel Web Analytics para conocer qué páginas se visitan y orientar mejoras. Según la documentación del proveedor, sus mediciones pueden incluir fecha y hora, página y ruta, referidor, parámetros de URL filtrados, ubicación aproximada, sistema operativo, navegador y tipo de dispositivo. Vercel describe el uso de un hash derivado de la solicitud para distinguir visitas, mediciones agregadas y ausencia de cookies.

La configuración del proyecto de C3 no se ha verificado. El código revisado no define una regla beforeSend para redactar direcciones o parámetros de URL. No compartas datos personales en la dirección de una página. Sigue pendiente confirmar si hay otras cookies o herramientas y si se necesita un aviso o control adicional.

## Servicios y enlaces de terceros

El formulario de contacto se entrega a Brevo; los avisos genéricos del Directorio también pueden enviarse mediante Brevo. Vercel sirve el sitio y la analítica; el catálogo público de eventos y la bandeja privada del Directorio usan Firebase desde el servidor; y algunas imágenes se sirven desde Cloudinary. La documentación de cada proveedor describe sus propias prácticas, pero no confirma la cuenta, ubicación, permisos o ajustes que usa C3.

El sitio también enlaza redes sociales, sitios de eventos y una comunidad de WhatsApp. Si abres uno de esos enlaces, el servicio correspondiente recibe la información técnica habitual de tu visita y aplica sus propias políticas de privacidad.

## Conservación y solicitudes

El plazo durante el que C3 conserva mensajes, registros y copias todavía no está confirmado. Tampoco se ha designado a una persona ni un canal específico para solicitudes sobre datos. Para una consulta general puedes escribir a competitivecodingclub.sv@gmail.com; el procedimiento de privacidad y su responsable siguen en definición. No se establece un plazo de respuesta ni una promesa de eliminación.

Queda pendiente decidir quién recibe y responde solicitudes, cómo verificará la identidad cuando sea necesario y qué procedimiento se aplicará. Mientras tanto, evita enviar información sensible al correo general.

## Menores y cambios

El sitio se dirige a talento joven, pero el repositorio no confirma edades, verificación de edad ni un procedimiento de atención a personas menores. Esta versión indica que la orientación para esos casos sigue en revisión.

La actualización propuesta 0.3 incorpora el flujo local de mensajes del Directorio, pero queda pendiente de aprobación del responsable y revisión factual y jurídica antes del despliegue. No afirma cumplimiento legal.

## Referencias internas

- [Inventario de tratamientos](inventario-tratamientos.md).
- [Decreto 144, Ley para la Protección de Datos Personales (Asamblea Legislativa)](https://www.asamblea.gob.sv/sites/default/files/documents/decretos/7A4FBD85-7E1B-46BE-9408-6FC549E53E00.pdf).
- [Decreto 659, reformas a la Ley para la Protección de Datos Personales (Asamblea Legislativa, 2026)](https://www.asamblea.gob.sv/leyes-y-decretos/view/7022).
- [Privacidad de Vercel Web Analytics](https://vercel.com/docs/analytics/privacy-policy).
- [Términos y DPA de Brevo](https://www.brevo.com/legal/termsofuse/).
- [Política de privacidad de WhatsApp](https://www.whatsapp.com/legal/privacy-policy).
