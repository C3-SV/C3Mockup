# 0023 · Directorio: acceso anticipado restringido e importación segura

- **Fecha:** 2026-12-07 · **Responsable:** pendiente de aprobación del responsable de C3 · **Estado:** propuesta. Implementada en `feat/c3-directory-phase-3`; sin fusionar ni desplegar

## Contexto

El Directorio es una sorpresa para el equipo hasta el **19 de diciembre de 2026**. Antes de esa fecha solo los siete fundadores autorizados y la cuenta institucional deben entrar al admin; el resto del equipo se prepara (datos, fotos, tarjetas, enlaces, QR) sin verlo ni recibir avisos. La importación original creaba cada miembro con un usuario `member` **activo**: cualquier integrante importado habría podido entrar con Google a `/mi-perfil`, editar su tarjeta y activar mensajes.

## Decisión

1. **Interruptor de lanzamiento `DIRECTORY_MEMBER_ACCESS`** (variable de `apps/admin`). Mientras no valga `enabled`, `resolveUserForAuth` rechaza con 403 genérico a todo usuario de rol `member`, esté activo o no, y no vincula su UID. Los administradores no dependen de él. Es un único punto de control, independiente de los datos: el 19 de diciembre se abre solo por fecha (`memberAccessOpen`, 00:00 hora de El Salvador), sin desplegar ni migrar documentos; la variable en `enabled` sigue sirviendo para adelantarlo. Actualización 2026-12-16.
2. **`import:members` acepta el CSV de la junta** (`fullName,email,department,position` obligatorias; `membershipStatus` vacío = `active`; opcionales `role`, `accessEnabled`, `published`, `contactEmailCandidate`, `phoneCandidate`, `whatsappUrlCandidate`, `linkedinUrlCandidate`, `contactPublicationApproved`):
   - Toda tarjeta queda en **borrador**. `published=true` es un error de la fila.
   - Los contactos candidatos se guardan como enlaces **ocultos** (`visible: false`); mostrarlos es decisión posterior de la persona. `contactPublicationApproved` no se lee.
   - Un miembro con `accessEnabled=true` es un error: su acceso lo abre el interruptor, no el CSV.
   - `role=admin` crea un administrador activo solo con `accessEnabled=true` y solo al aplicar con `--allow-admins` tras revisar el ensayo.
   - Se mantiene el ensayo por defecto, la puerta `--project`/`--confirm-production` y la idempotencia por correo.
3. El aviso de Brevo enlaza a `ADMIN_BASE_URL` (variable de `apps/web`, por defecto `https://c3.com.sv`), porque `apps/admin` es otra aplicación y su dominio no está fijado en el repositorio.

## Consecuencias

- Antes del lanzamiento no existe ruta por la que un miembro normal entre, edite, active mensajes o reciba un correo: sin sesión no hay `/api/me`, y sin tarjeta publicada ni usuario activo con interruptor abierto no hay destino de mensajes.
- Publicar sigue siendo una acción explícita de administración por tarjeta; el interruptor no publica nada.
- Los datos de contacto del CSV nunca llegan al repositorio ni al público.
