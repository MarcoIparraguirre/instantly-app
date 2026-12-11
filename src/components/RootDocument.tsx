import '@fontsource-variable/outfit/index.css';
import '@fontsource-variable/plus-jakarta-sans/index.css';
import '@fontsource-variable/jetbrains-mono/index.css';
import '@/app/globals.css';
import { Providers } from '@/app/providers';

export default function RootDocument({ children, language }: { children: React.ReactNode; language?: 'es' | 'en' }) {
  return <html lang={language || 'es'} className="h-full antialiased"><body className="min-h-full flex flex-col bg-[#F5F8F6] text-[#14213D] font-sans">
    <Providers language={language}>{children}</Providers>
  </body></html>;
}
