# Decisiones (ADRs)

Una decisión por archivo: `NNNN-titulo.md`. Estado: `propuesta`, `aceptada`, `reemplazada`. Plantilla al final.

| # | Fecha | Decisión | Estado |
| --- | --- | --- | --- |
| [0001](0001-ds-nov-2026-reemplaza-al-anterior.md) | 2026-11-11 | El DS de nov-2026 reemplaza al anterior | aceptada |
| [0002](0002-estilos-tokens-y-clases-c3.md) | 2026-11-11 | Estilos con tokens `--c3-*` y clases `c3-*`; Tailwind solo layout | aceptada |
| [0003](0003-alcance-solo-paginas-existentes.md) | 2026-11-11 | Alcance: solo páginas existentes; admin fuera | aceptada |
| [0004](0004-calidad-vitest-playwright-gha.md) | 2026-11-11 | Calidad: Vitest, Playwright + axe, GitHub Actions, Vercel | aceptada |
| [0005](0005-decisiones-heredadas-del-ds.md) | 2026-11-05 a 11-11 | Decisiones heredadas del paquete (parcialmente reemplazadas por 0006) | aceptada |
| [0006](0006-vocabulario-y-color-del-sitio-principal.md) | 2026-11-11 | Vocabulario (eventos y experiencias, sin «challenge») y violeta de acción del sitio principal | aceptada |
| [0007](0007-rama-dev-y-un-pr-a-main.md) | 2026-11-11 | Rama `dev` de release y un solo PR a `main` | aceptada |
| [0008](0008-tokens-info-sombra-gradientes.md) | 2026-11-11 | Excepciones de tokens: info = Compite, sombra de tarjeta, 4 gradientes, modo oscuro no activo, puente de fuentes | aceptada |
| [0010](0010-panel-admin-estilo-dashboard.md) | 2026-11-12 | Panel admin con estilo de dashboard | aceptada |
| [0011](0011-destacado-rotativo-y-tipos-de-evento.md) | 2026-11-12 | Destacado rotativo en el home y tipo de experiencia como respaldo visual | aceptada |
| [0013](0013-entradilla-de-seccion-mas-ancha.md) | 2026-11-13 | Entradilla bajo el titular de sección: 62 caracteres (el DS dice 34) | aceptada |
| [0014](0014-fichas-y-memorias-por-edicion.md) | 2026-11-13 | Fichas y memorias por edición (`/eventos/{slug}`): ampliación de alcance de ADR-0003 y cambio funcional acotado del admin | propuesta (aceptada el 13-nov-2026; implementada en la rama `eventos-memorias`, ver el ADR) |
| [0015](0015-publicar-documentos-legales-base-01.md) | 2026-11-14 | Publicar la base explicativa legal 0.1 con pendientes visibles | aceptada |
| [0016](0016-renombre-quienes-somos.md) | 2026-11-14 | Renombre de «Qué es C3» a «Quiénes somos» (la ruta `/que-es-c3` no cambia) | aceptada |
| [0017](0017-titulos-sin-punto-final.md) | 2026-11-17 | Los títulos no llevan punto final | aceptada |
| [0018](0018-fotos-de-edicion-y-host-libre.md) | 2026-11-17 | Fotos de la edición fuera de la memoria (`page.gallery`, máx. 20) y host libre por https para imágenes | aceptada |
| [0019](0019-regla-unica-de-tiempo-y-event-jsonld.md) | 2026-11-17 | Regla única de tiempo (El Salvador, 24:00 del último día), canonical sin barra, Event JSON-LD verificado y campos de logística | aceptada (en rama) |
| [0020](0020-directorio-usuarios-roles-y-tarjetas.md) | 2026-12-07 | Directorio: usuarios y roles en Firestore, miembros y tarjetas públicas por enlace (amplía ADR-0003) | propuesta (pendiente de aprobación del responsable) |
| [0021](0021-directorio-fase-2-r2-autogestion.md) | 2026-12-07 | Directorio fase 2: autogestión, un tema con tres acentos y R2 como almacenamiento de medios (amplía ADR-0020) | propuesta (pendiente de aprobación del responsable) |
| [0022](0022-directorio-networking-retencion.md) | 2026-12-07 | Directorio fase 3: acciones de networking, bandeja privada y retención | propuesta (pendiente de aprobación del responsable) |
| [0023](0023-directorio-acceso-anticipado-e-importacion.md) | 2026-12-07 | Directorio: acceso anticipado restringido (interruptor) e importación segura | propuesta (pendiente de aprobación del responsable) |

## Plantilla

```markdown
# NNNN · Título
- **Fecha:** AAAA-MM-DD · **Responsable:** … · **Estado:** …
## Contexto
## Decisión
## Consecuencias
```
