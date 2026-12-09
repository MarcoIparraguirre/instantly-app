import type { Metadata } from "next";
import "@fontsource-variable/outfit/index.css";
import "@fontsource-variable/plus-jakarta-sans/index.css";
import "@fontsource-variable/jetbrains-mono/index.css";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "Sendípides — Cold Email & Deliverability Platform",
  description: "Plataforma de prospección en frío, secuencias automatizadas y entregabilidad B2B.",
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
