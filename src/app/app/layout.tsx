import type { Metadata } from 'next';
import RootDocument from '@/components/RootDocument';
export const metadata: Metadata = { title: 'Sendípides', robots: { index: false, follow: false } };
export default function Layout({ children }: { children: React.ReactNode }) { return <RootDocument>{children}</RootDocument>; }
