import { TRIAL_DAYS } from '@/types';
import type { Metadata } from 'next';
import Landing from '@/components/landing/Landing';
import './landing.css';
import './legal/legal.css';

export const metadata: Metadata = {
  publisher: 'Vectra Systems',
  title: 'Sendípides | Prospección por email para agencias, cliente por cliente',
  description: `Un espacio por cliente para gestionar campañas de prospección con tus propias casillas, control DNS y portal de solo lectura. Prueba Sendípides durante ${TRIAL_DAYS} días sin tarjeta.`,
};

export default function Page() {
  return <Landing />;
}
