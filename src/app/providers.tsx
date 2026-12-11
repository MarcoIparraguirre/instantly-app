'use client';

import React from 'react';
import { LanguageProvider } from '@/context/LanguageContext';
import { AdminProfileProvider } from '@/context/AdminProfileContext';
import { FeedbackProvider } from '@/context/FeedbackContext';

export function Providers({ children, language }: { children: React.ReactNode; language?: 'es' | 'en' }) {
  return (
    <LanguageProvider initialLanguage={language}>
      <AdminProfileProvider>
        <FeedbackProvider>
          {children}
        </FeedbackProvider>
      </AdminProfileProvider>
    </LanguageProvider>
  );
}
