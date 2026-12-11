'use client';

import React, { createContext, useContext, useEffect, useSyncExternalStore, ReactNode } from 'react';
import { translations, Language } from '@/i18n/translations';

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  t: (path: string, fallback?: string) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

let selectedLanguage: Language = 'es';
function readLanguage(): Language {
  try {
    const saved = localStorage.getItem('instantly_lang');
    if (saved === 'en' || saved === 'es') return saved;
  } catch { /* Storage can be unavailable in private browsing. */ }
  return selectedLanguage;
}
function subscribeLanguage(listener: () => void) {
  window.addEventListener('storage', listener);
  window.addEventListener('sendipides-language', listener);
  return () => {
    window.removeEventListener('storage', listener);
    window.removeEventListener('sendipides-language', listener);
  };
}

export function LanguageProvider({ children, initialLanguage }: { children: ReactNode; initialLanguage?: Language }) {
  const savedLanguage = useSyncExternalStore(subscribeLanguage, readLanguage, () => initialLanguage || 'es' as Language);
  const language = initialLanguage || savedLanguage;
  useEffect(() => {
    if (!initialLanguage) return;
    selectedLanguage = initialLanguage;
    try { localStorage.setItem('instantly_lang', initialLanguage); } catch { /* In-memory preference remains available. */ }
  }, [initialLanguage]);
  const setLanguage = (lang: Language) => {
    selectedLanguage = lang;
    try { localStorage.setItem('instantly_lang', lang); } catch { /* Use the in-memory preference. */ }
    window.dispatchEvent(new Event('sendipides-language'));
  };

  const toggleLanguage = () => {
    setLanguage(language === 'en' ? 'es' : 'en');
  };

  // Helper function to resolve nested dot-notation paths like "nav.campaigns"
  const t = (path: string, fallback?: string): string => {
    const keys = path.split('.');
    let current: unknown = translations[language];

    for (const key of keys) {
      if (current && typeof current === 'object' && key in current) {
        current = (current as Record<string, unknown>)[key];
      } else {
        return fallback || path;
      }
    }

    return typeof current === 'string' ? current : fallback || path;
  };

  return (
    <LanguageContext.Provider value={{ language, setLanguage, toggleLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
}
