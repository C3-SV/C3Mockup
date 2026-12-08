import type { Metadata } from "next";
import { Montserrat, Poppins } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

// Mismas fuentes y variables que la web: los tokens del DS (--c3-font-titulo y --c3-font-texto) apuntan a ellas.
const montserrat = Montserrat({
  variable: "--font-heading",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
});

const poppins = Poppins({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "C3 Admin",
  description: "Panel interno de C3 para administrar eventos.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="es" className={`${montserrat.variable} ${poppins.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
