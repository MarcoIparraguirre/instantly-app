'use client';

import React from 'react';
import { Globe } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';

interface LanguageToggleProps {
  className?: string;
  variant?: 'compact' | 'full';
}

export default function LanguageToggle({
  className = '',
  variant = 'compact',
}: LanguageToggleProps) {
  const { language, setLanguage } = useLanguage();
  const isFull = variant === 'full';

  return (
    <div
      role="group"
      aria-label={language === 'es' ? 'Selector de idioma' : 'Language selector'}
      className={`inline-flex items-center gap-0.5 bg-[#ECF2EF] border border-[#D6E2DC] rounded-xl p-1 text-xs shrink-0 ${className}`}
    >
      <span
        aria-hidden="true"
        className="flex items-center justify-center pl-1.5 pr-1 text-[#475D54]"
      >
        <Globe className="w-3.5 h-3.5" />
      </span>

      <button
        type="button"
        onClick={() => setLanguage('en')}
        aria-pressed={language === 'en'}
        className={`flex items-center justify-center min-h-[44px] md:min-h-0 md:h-7 ${
          isFull ? 'px-3.5 py-1.5 md:py-0' : 'px-2.5 py-1.5 md:py-0'
        } rounded-lg transition font-mono font-bold tracking-wider cursor-pointer ${
          language === 'en'
            ? 'bg-[#14213D] text-white shadow-sm'
            : 'text-[#475D54] hover:text-[#14213D] hover:bg-white'
        }`}
        title="Switch to English"
      >
        EN
      </button>

      <button
        type="button"
        onClick={() => setLanguage('es')}
        aria-pressed={language === 'es'}
        className={`flex items-center justify-center min-h-[44px] md:min-h-0 md:h-7 ${
          isFull ? 'px-3.5 py-1.5 md:py-0' : 'px-2.5 py-1.5 md:py-0'
        } rounded-lg transition font-mono font-bold tracking-wider cursor-pointer ${
          language === 'es'
            ? 'bg-[#14213D] text-white shadow-sm'
            : 'text-[#475D54] hover:text-[#14213D] hover:bg-white'
        }`}
        title="Cambiar a Español"
      >
        ES
      </button>
    </div>
  );
}
