import type { Metadata } from "next";
import "@fontsource-variable/outfit/index.css";
import "@fontsource-variable/plus-jakarta-sans/index.css";
import "@fontsource-variable/jetbrains-mono/index.css";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "Sendípides — Prospección por email para agencias, cliente por cliente",
  description: "Organiza campañas de prospección por email en espacios separados por cliente, con tus propias casillas, control DNS y portal de solo lectura.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="es"
      className="h-full antialiased"
    >
      <body className="min-h-full flex flex-col bg-[#F5F8F6] text-[#14213D] font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
