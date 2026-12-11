import { TRIAL_DAYS } from '@/types';
import type { Metadata } from 'next';
import Landing from '@/components/landing/Landing';
import './landing.css';
import './legal/legal.css';

export const metadata: Metadata = {
  publisher: 'Vectra Systems',
  title: 'Sendípides | Campañas de email para agencias',
  description: `Un espacio por cliente para gestionar campañas de prospección, casillas y respuestas. Probá Sendípides durante ${TRIAL_DAYS} días.`,
};

export default function Page() {
  return <Landing />;
}
