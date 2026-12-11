'use client';

import { useEffect, useRef, useState } from 'react';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';
import { ArrowRight, X } from 'lucide-react';
import { BrandMark } from '@/components/ui/BrandMark';
import { TRIAL_DAYS, SAAS_PLANS, type WorkspacePlan } from '@/types';

export type Choice = WorkspacePlan | 'trial';
type Props = { choice: Choice; close: () => void };

function AgencyForm({ choice }: { choice: Choice }) {
  const { language } = useLanguage();
  const es = language === 'es';
  const { user, signUp, loading, currentWorkspace, createWorkspace } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const destination = choice === 'trial' ? '/app' : '/app?tab=billing#plan-' + choice;
  const hasSpace = !!user && !!currentWorkspace.id;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || loading) return;
    const form = new FormData(event.currentTarget);
    const agency = String(form.get('company') || '').trim();
    setBusy(true);
    setError('');
    try {
      if (!user) {
        const result = await signUp(String(form.get('email')), String(form.get('password')), {
          fullName: String(form.get('name')).trim(), company: agency, workspaceName: agency,
          plan: 'starter', landingChoice: choice,
        });
        if (result.error) throw new Error(result.error);
        if (result.needsEmailConfirmation) { setConfirm(true); return; }
      } else if (!hasSpace) {
        const result = await createWorkspace({ name: agency, clientName: agency, plan: 'starter' });
        if (!result.workspace) throw new Error(result.error || (es ? 'No se pudo crear tu espacio.' : 'Could not create your workspace.'));
      }
      window.location.assign(destination);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : (es ? 'Intenta nuevamente.' : 'Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <BrandMark variant="plain" />
    <h2 id="signup-title">{confirm ? (es ? 'Revisa tu correo' : 'Check your email') : choice !== 'trial' ? (es ? 'Elegiste ' : 'You chose ') + SAAS_PLANS[choice].name : hasSpace ? (es ? 'Tu espacio de trabajo' : 'Your workspace') : (es ? 'Crea tu cuenta' : 'Create your account')}</h2>
    {confirm ? <p role="status">{es ? 'Abre el enlace de confirmación para continuar con el alta de tu cuenta.' : 'Open your confirmation link to finish setting up your account.'}</p> : <>
      <p>{choice === 'trial' ? (es ? `Prueba Sendípides durante ${TRIAL_DAYS} días sin tarjeta.` : `Try Sendípides free for ${TRIAL_DAYS} days without a card.`) :
        hasSpace ? (es ? 'En Facturación puedes revisar el precio y elegir cómo pagar. El plan se activa cuando se confirma el pago.' : 'Review the price and choose how to pay in Billing. The plan activates once payment is confirmed.') :
        (es ? `Primero creas tu cuenta con ${TRIAL_DAYS} días de prueba sin tarjeta. Después, en Facturación, puedes pagar para activar ${SAAS_PLANS[choice].name}.` :
          `First, create your account with a ${TRIAL_DAYS}-day trial and no card. Then you can pay in Billing to activate ${SAAS_PLANS[choice].name}.`)}</p>
      <form onSubmit={submit}>
        {!user && <label>{es ? 'Tu nombre' : 'Your name'}<input name="name" autoComplete="name" required maxLength={100}/></label>}
        {!hasSpace && <label>{es ? 'Nombre de tu agencia o empresa' : 'Agency or company name'}<input name="company" autoComplete="organization" required pattern=".*\S.*" defaultValue={user?.company || ''} maxLength={120}/></label>}
        {!user && <>
          <label>{es ? 'Correo de trabajo' : 'Work email'}<input name="email" type="email" autoComplete="email" required/></label>
          <label>{es ? 'Contraseña (mínimo 6 caracteres)' : 'Password (at least 6 characters)'}<input name="password" type="password" autoComplete="new-password" minLength={6} required/></label>
        </>}
        {error && <p role="alert">{error}</p>}
        <button className="land-action" type="submit" disabled={loading || busy}>{busy ? (es ? 'Un momento…' : 'One moment…') : hasSpace ? (choice !== 'trial' ? (es ? 'Ir a Facturación' : 'Go to Billing') : (es ? 'Continuar a la app' : 'Continue to the app')) : (es ? 'Crear cuenta' : 'Create account')} <ArrowRight size={17}/></button>
      </form>
    </>}
  </>;
}

export default function Signup({ choice, close }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const { language } = useLanguage();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { dialog?.close(); document.body.style.overflow = previous; };
  }, []);
  return <dialog className="land-dialog" ref={ref} aria-labelledby="signup-title" onCancel={close}
    onClick={event => { if (event.target === ref.current) close(); }}>
    <div><button className="land-dismiss" onClick={close} aria-label={language === 'es' ? 'Cerrar' : 'Close'}><X/></button>
    <AuthProvider><AgencyForm choice={choice}/></AuthProvider></div>
  </dialog>;
}
