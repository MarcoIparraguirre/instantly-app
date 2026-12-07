import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { BrandMark, BrandWordmark } from '@/components/ui/BrandMark';

export default function LandingPage() {
  return (
    <div className="min-h-screen flex flex-col justify-between bg-[#F5F8F6] text-[#14213D]">
      <header className="border-b border-[#D6E2DC] bg-white">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BrandMark size="md" variant="plain" />
            <BrandWordmark tone="dark" className="text-lg" />
          </div>

          <Link
            href="/app"
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-[#14213D] text-white text-sm font-semibold hover:bg-[#1D2F54] transition-colors"
          >
            Ir a la App
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center">
        <div className="max-w-4xl mx-auto px-6 py-16 sm:py-24 w-full">
          <p className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E6F6EE] border border-[#B3E2CA] font-mono text-[11px] uppercase tracking-widest text-[#143326] mb-5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#0D9E59]" />
            Infraestructura Outbound B2B · Multicanal y Trazabilidad
          </p>
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-[#14213D] leading-[1.08] max-w-2xl">
            Prospección comercial con control de bajas, warmup y secuencias en un solo lugar.
          </h1>
          <p className="mt-5 text-base sm:text-lg text-[#475D54] max-w-xl leading-relaxed">
            Organiza cuentas remitentes, importación de listas con contexto de origen, listas globales de supresión, envíos por ventana horaria y bandeja unificada de respuestas desde la consola operativa.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Link
              href="/app"
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-3 rounded-xl bg-[#0D9E59] text-white text-sm font-semibold hover:bg-[#0A844A] transition-colors"
            >
              Abrir Sendípides
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </main>

      <footer className="border-t border-[#D6E2DC] bg-white">
        <div className="max-w-4xl mx-auto px-6 h-12 flex items-center justify-between text-xs text-[#475D54]">
          <BrandWordmark tone="dark" className="text-xs" />
          <span>Vectra Systems</span>
        </div>
      </footer>
    </div>
  );
}
