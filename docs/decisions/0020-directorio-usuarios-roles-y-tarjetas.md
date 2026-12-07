# 0020 · Directorio: usuarios, roles y tarjetas públicas por enlace

- **Fecha:** 2026-12-07 · **Responsable:** pendiente de aprobación del responsable de C3 · **Estado:** propuesta. Implementada en la rama `feat/c3-directory-phase-1`; sin fusionar a `dev` ni desplegada
- **Spec:** [`docs/superpowers/specs/2026-12-07-directorio-fase-1-design.md`](../superpowers/specs/2026-12-07-directorio-fase-1-design.md) · **Plan:** [`docs/superpowers/plans/2026-12-07-directorio-fase-1.md`](../superpowers/plans/2026-12-07-directorio-fase-1.md) · **Migración:** [`docs/process/directorio-migracion.md`](../process/directorio-migracion.md)

## Contexto

1. El acceso al admin dependía solo de `ADMIN_ALLOWED_EMAILS`. No había roles, y cambiar quién entra exigía editar la variable en Vercel. La verificación del token no comprobaba revocación ni `email_verified`, y un token inválido devolvía 500 en vez de 401.
2. El sitio no tenía directorio de miembros. Una tarjeta pública necesita publicación controlada, despublicación inmediata y no debe aparecer en buscadores.
3. Las reglas de Firestore solo existían en la consola. No había `firestore.rules` versionado.

## Decisión

1. **Usuarios y roles en Firestore.** `users/{email}` es la fuente de verdad de acceso: rol `admin` o `member`, estado `active` o `inactive`. Se lee en cada petición, sin custom claims, así que un cambio o una revocación surte efecto en la siguiente petición. `ADMIN_ALLOWED_EMAILS` deja de autorizar; solo la lee la migración `init:admins --include-legacy`.
2. **Vínculo con Firebase Auth.** En el primer acceso el UID se vincula al usuario y se reserva en `authUids/{uid}` en la misma transacción. Un UID no puede vincularse a dos usuarios ni un usuario a dos UID.
3. **Verificación de identidad.** `verifyIdToken(token, true)` (con revocación) y `email_verified` obligatorio. Token inválido o revocado responde 401; cuenta sin acceso responde 403 con un mensaje genérico.
4. **Último administrador.** Degradar o desactivar al último administrador activo se rechaza dentro de la transacción, leyendo los administradores activos en ella.
5. **Miembros y tarjetas.** `members/{id}`, `memberCards/{slug}` y `users/{email}` se escriben en una sola transacción: no existe un miembro sin tarjeta ni sin usuario. El slug es el id de la tarjeta, no cambia tras crearla y no se borra. Crear nunca publica. Desactivar la membresía despublica la tarjeta en la misma transacción.
6. **Publicación pública.** `/directorio/[slug]` es dinámica (`force-dynamic`), sin `PageShell`, y responde 404 si la tarjeta no existe o no está publicada. Es `noindex` (metadata y cabecera `X-Robots-Tag`), no está en el sitemap y no hay listado: no existe `/directorio` general. El robots.txt no la bloquea, para que los rastreadores vean el `noindex`.
7. **Contrato público.** Solo sale lo que la tarjeta muestra: nombre, cargo, departamento, titular, biografía, avatar, enlaces visibles y apariencia. Nunca correo de acceso, UID, rol ni `memberId`.
8. **Enlaces de la tarjeta.** Tipos cerrados (`email`, `whatsapp`, `linkedin`, `github`, `website`, `phone`, `calendar`, `custom`), máximo 12. Solo `https:`, `mailto:` o `tel:` según el tipo. El orden del arreglo es el orden visual.
9. **Reglas de Firestore deny-all.** `firestore.rules` niega todo acceso de cliente. Todo pasa por el Admin SDK. Está versionado pero no desplegado; su despliegue y verificación son requisitos previos a producción.
10. **Alcance.** Solo roles `admin` y `member`, sin RBAC. Edición propia, subida de fotos, reordenar enlaces, temas, vCard, QR, mensajes y correo quedan para las fases 2 y 3.

## Relación con otros ADR

- **Amplía el alcance de [ADR-0003](0003-alcance-solo-paginas-existentes.md)** con una ruta pública nueva (`/directorio/[slug]`, sin listado) y con cambios funcionales del admin para usuarios y miembros. Mismo tratamiento que [ADR-0014](0014-fichas-y-memorias-por-edicion.md): cambio acotado, sin rediseño visual del admin. El resto del alcance de ADR-0003 sigue vigente.

## Consecuencias

- El acceso al admin depende de `users` y del Admin SDK. Si no hay ningún administrador activo, nadie entra. Por eso `init:admins` se aplica antes de desplegar el código nuevo (ver la guía de migración).
- Todo correo que hoy entra por `ADMIN_ALLOWED_EMAILS` y no quede en `users` pierde el acceso al retirar la variable.
- Despublicar una tarjeta surte efecto de inmediato en la página pública, porque la ruta es dinámica.
- Una tarjeta publicada no está indexada, pero su URL es accesible para quien la tenga. No es privacidad absoluta: por eso los datos se publican solo con autorización de la persona (regla 8 de `PRODUCT.md`).
- Hasta desplegar `firestore.rules`, la protección de cliente no existe en producción. Hoy no hay exposición conocida, porque ningún cliente lee Firestore.
- Las pruebas usan un Firestore simulado. No hay pruebas contra el emulador de Firestore para `users`, `authUids` ni `members`.

## Pendiente

- Aprobación del responsable de esta decisión y de la regla 8 de `PRODUCT.md`.
- Despliegue y verificación de `firestore.rules`.
- Pruebas contra el emulador de Firestore.
- Importación de miembros `import:members` (Tarea 8 del plan): no existe todavía.
- Decidir con el responsable qué usuarios legacy de `ADMIN_ALLOWED_EMAILS` se importan.

## Decisión adicional (2026-12-07): usuario y tarjeta son estados separados

Desactivar un usuario desde Usuarios **no** despublica su tarjeta ni cambia su membresía; despublicar y desactivar membresía se hacen desde Miembros. Reactivar un usuario con membresía inactiva se rechaza (409). Motivo: son operaciones relacionadas pero no equivalentes (spec §14); la fuente de la tarjeta pública es `published` y la de la membresía es `members`.
