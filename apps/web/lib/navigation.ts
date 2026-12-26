/** Enlaces legales del pie; no forman parte de la navegación principal. */
export const legalNavigation = [
  { href: "/privacidad", label: "Privacidad" },
  { href: "/terminos", label: "Términos" },
  { href: "/codigo-de-conducta", label: "Convivencia" },
] as const;

export const mainNavigation = [
  { href: "/", label: "Inicio" },
  { href: "/que-es-c3", label: "Quiénes somos" },
  { href: "/eventos", label: "Eventos" },
  { href: "/faq", label: "FAQ" },
  { href: "/empieza-en-c3", label: "Empieza en C3" },
  { href: "/contacto", label: "Contacto" },
] as const;

export const ecosystemNavigation = [
  {
    href: "/compite",
    label: "Compite",
    description: "Programación competitiva y excelencia técnica.",
  },
  {
    href: "/crea",
    label: "Crea",
    description: "Hackathons, software y proyectos reales.",
  },
  {
    href: "/conecta",
    label: "Conecta",
    description: "Comunidad, industria y oportunidades.",
  },
] as const;

/** Cabecera: sin «Inicio», que lo hace el logo (enlace a la portada, con su nombre accesible). */
export const headerNavigation = [
  { href: "/que-es-c3", label: "Quiénes somos" },
  { label: "Ecosistema", items: ecosystemNavigation },
  { href: "/eventos", label: "Eventos" },
  { href: "/empieza-en-c3", label: "Empieza en C3" },
  { href: "/contacto", label: "Contacto" },
] as const;
