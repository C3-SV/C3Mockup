# Inventario para Figma

Corte del 26-dic-2026 sobre `20cc741`. El inventario describe lo implementado y sirve de entrada a la próxima fase.

## Fundamentos

| Elemento | Fuente en ejecución | Preparación en Figma |
| --- | --- | --- |
| Variables C3 | [tokens.css](../../apps/web/app/ds/tokens.css) y [tokens-extra.css](../../apps/web/app/ds/tokens-extra.css), importados por ambos globales | Inventariar color, tipografía, espacio, radios y sombras. Separar acción, clasificación Compite/Crea/Conecta y estados. Registrar los alias y excepciones de contraste, como `--c3-crea-texto`. |
| Tipografía | Montserrat y Poppins en [layout Web](../../apps/web/app/layout.tsx) y [layout Admin](../../apps/admin/app/layout.tsx). [tokens.ts](../../apps/web/app/ds/tokens.ts) cubre valores necesarios fuera de CSS | Registrar familias, pesos y estilos efectivos. Tratar el espejo de TypeScript como referencia de implementación. |
| Web | [globals.css](../../apps/web/app/globals.css) monta Tailwind y el DS. [`app/ds`](../../apps/web/app/ds/) contiene `c3-public`, `home`, `line-pages`, `empieza-en-c3`, `event-detail`, `legal` y `spotlight` | Documentar jerarquía, foco, puntos de quiebre y movimiento reducido. Mantener orden y capas CSS como información de implementación. |
| Admin | [globals.css](../../apps/admin/app/globals.css) importa los tokens C3 desde Web y define además su paleta `@theme` para marca, superficies y estados propios | Mapear los nombres del panel a las variables de diseño con sus valores efectivos. Conservar como variantes propias las diferencias de superficie, densidad y estado. |
| Marca | [BrandMark](../../apps/web/components/brand/BrandMark.tsx) y [archivos oficiales](../../apps/web/public/brand/) | Usar los originales y anotar variantes de cabecera, pie y símbolo. |

## Componentes y patrones

| Familia | Fuente y alcance | Variantes y estados a capturar |
| --- | --- | --- |
| Tarjeta del Directorio | [`@c3/ui/directory`](../../packages/ui/src/directory/) con `MemberCard`, `DirectoryIcon` y `directory.css`. Web la usa en la tarjeta pública y Admin en [la vista previa](../../apps/admin/components/directory-card-preview.tsx) | Acento de las 3 líneas, con o sin foto, enlaces y acciones, contenido variable y pie. Documentar por separado los controles de edición de Admin y las acciones de Web. |
| Primitivas de Admin | [Exports de `@c3/ui`](../../packages/ui/src/index.ts). `Button`, `Badge`, `Card`, `Field`, `Input`, `Select`, `Textarea`, `Table`, `Th`, `Td`, `Tr`, y utilidad `cn` | Botón `primary/secondary/ghost/danger` y `md/sm`. Badge `neutral/brand/info/success/warning/danger`. Campos con etiqueta, ayuda y error. Documentar acciones y densidad de tabla. |
| Primitivas de Web | [`components/ui`](../../apps/web/components/ui/) con `Button` y `StatePill`. Comparten intención con las primitivas de Admin y tienen API y estilos propios | Botón `primario/contorno/blanco`, enlace y botón nativo. Píldora `neutro/info/exito/advertencia/error`. Especificar foco y deshabilitado donde aplican. |
| Eventos públicos | [`components/ds`](../../apps/web/components/ds/) con `CatalogCard`, `FeaturedGrid`, `FeaturedRotation`, `KindIcon` y `HomeOrbit`. [`lib/ds`](../../apps/web/lib/ds/) contiene tema, estado, filtros y presentación | Tarjeta con/sin portada, línea primaria/secundaria, tipo y estado. Cuadrícula, paginación y vacío. Rotación, pausa/reanudación y movimiento reducido. Órbita con foco y apertura/cierre de detalles de línea. |
| Patrones de página Web | [`components`](../../apps/web/components/) con `PageShell`, `SiteHeader`, `SiteFooter`, `LinePageTemplate`, `EventsCatalog`, `ContactForm`, `EventDetail`, `LegalPage` y secciones de inicio | Cabecera móvil/escritorio, navegación activa, filtros, acción primaria, estados del formulario y ficha con o sin secciones. |
| Patrones de trabajo Admin | [`apps/admin/components`](../../apps/admin/components/) con shell, dashboard, tablas, formularios, editores y gestión de imágenes | Listado vacío, carga, error y reintento, detalle y edición, confirmación y guardado pendiente. Usar como referencia para un flujo futuro de Admin. |
| Contratos compartidos | [Exports de `@c3/config`](../../packages/config/src/index.ts) para eventos, horarios, fichas, Directorio, pie, medios, vCard, SEO y revalidación | Usar los tipos y validadores para definir campos, combinaciones permitidas, estados y límites. Mantener las reglas de publicación y la proyección pública como contrato de implementación. |

## Orden de preparación

1. Crear la página de fundamentos y registrar para cada variable su nombre en código, su uso y su variante de superficie.
2. Modelar primero `MemberCard`, porque una sola implementación conecta la vista pública con la vista previa de Admin. Usar datos de muestra sin datos personales.
3. Crear las familias Web y Admin por separado y mapear equivalencias de intención antes de considerar la unificación.
4. Validar las variantes de Web con portada, catálogo, ficha y contacto a 390 y 1280 px. Anotar requisitos de teclado, áreas táctiles y movimiento reducido junto a cada interacción.

El [traspaso original](source/ACTUALIZACION-DS-C3.md) explica el diseño. Para el inventario de implementación, comprobar cada pieza contra su código y consumidor.
