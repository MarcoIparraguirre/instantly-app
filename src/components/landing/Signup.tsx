'use client';

import { useEffect, useRef, useState } from 'react';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';
import { ArrowRight, X } from 'lucide-react';
import { BrandMark } from '@/components/ui/BrandMark';
import { TRIAL_DAYS, SAAS_PLANS, type WorkspacePlan } from '@/types';
import { trackLanding } from './tracking';
import { submitLandingRegistration } from './registration';

export type Choice = WorkspacePlan | 'trial';
type Props = { choice: Choice; close: () => void };

export function AgencyForm({ choice }: { choice: Choice }) {
  const { language } = useLanguage();
  const es = language === 'es';
  const { user, signUp, loading, currentWorkspace, createWorkspace } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const hasSpace = !!user && !!currentWorkspace.id;
  const needsClient = !!user && !hasSpace;
  useEffect(() => {
    if (user && !loading && !hasSpace) trackLanding('account_created', { language, plan: choice });
  }, [user, loading, hasSpace, language, choice]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || loading) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      if (!user) trackLanding('signup_submitted', { language, plan: choice });
      const result = await submitLandingRegistration({ authenticated: !!user, hasWorkspace: hasSpace, language, choice,
        fields: Object.fromEntries(['name', 'company', 'email', 'password', 'clientName'].map(key => [key, String(form.get(key) || '')])),
      }, { signUp, createWorkspace });
      if (result.step === 'confirmation') { setConfirm(true); trackLanding('confirmation_required', { language, plan: choice }); }
      if (result.step === 'ready') window.location.assign(result.destination);
    } catch (cause) {
      trackLanding('signup_error', { language, plan: choice });
      setError(cause instanceof Error ? cause.message : (es ? 'Intenta nuevamente.' : 'Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <BrandMark variant="plain" />
    <p className="land-signup-steps">{es ? '1. Cuenta de agencia → 2. Primer cliente' : '1. Agency account → 2. First client'}</p>
    <h2 id="signup-title">{confirm ? (es ? 'Revisa tu correo' : 'Check your email') : needsClient ? (es ? 'Crea el espacio de tu primer cliente' : 'Create your first client’s workspace') : hasSpace ? (es ? 'Tu cuenta está lista' : 'Your account is ready') : (es ? 'Crea tu cuenta de agencia' : 'Create your agency account')}</h2>
    {confirm ? <p role="status">{es ? 'Abre el enlace de confirmación para continuar con el alta de tu cuenta.' : 'Open your confirmation link to finish setting up your account.'}</p> : <>
      {needsClient && <p>{es ? `La cuenta pertenece a ${user.company || 'tu agencia'}. Este espacio llevará el nombre del cliente cuyas campañas, casillas y respuestas vas a gestionar.` : `The account belongs to ${user.company || 'your agency'}. Name this workspace after the client whose campaigns, mailboxes and replies you will manage.`}</p>}
      <p>{choice === 'trial' ? (es ? `Prueba Sendípides durante ${TRIAL_DAYS} días sin tarjeta.` : `Try Sendípides free for ${TRIAL_DAYS} days without a card.`) :
        hasSpace ? (es ? 'En Facturación puedes revisar el precio y elegir cómo pagar. El plan se activa cuando se confirma el pago.' : 'Review the price and choose how to pay in Billing. The plan activates once payment is confirmed.') :
        (es ? `Primero creas tu cuenta con ${TRIAL_DAYS} días de prueba sin tarjeta. Después, en Facturación, puedes pagar para activar ${SAAS_PLANS[choice].name}.` :
          `First, create your account with a ${TRIAL_DAYS}-day trial and no card. Then you can pay in Billing to activate ${SAAS_PLANS[choice].name}.`)}</p>
      {loading ? <p role="status">{es ? 'Comprobando tu sesión…' : 'Checking your session…'}</p> : <form onSubmit={submit}>
        {!user && <label>{es ? 'Tu nombre' : 'Your name'}<input name="name" autoComplete="name" required maxLength={100}/></label>}
        {!user && <label>{es ? 'Nombre de tu agencia o empresa' : 'Agency or company name'}<input name="company" autoComplete="organization" required pattern=".*\S.*" maxLength={120}/></label>}
        {needsClient && <label>{es ? 'Nombre de tu primer cliente' : 'Your first client’s name'}<input name="clientName" autoComplete="off" required pattern=".*\S.*" maxLength={120} placeholder={es ? 'Por ejemplo, Estudio Sur' : 'For example, Estudio Sur'}/></label>}
        {!user && <>
          <label>{es ? 'Correo de trabajo' : 'Work email'}<input name="email" type="email" autoComplete="email" required/></label>
          <label>{es ? 'Contraseña (mínimo 6 caracteres)' : 'Password (at least 6 characters)'}<input name="password" type="password" autoComplete="new-password" minLength={6} required/></label>
        </>}
        {error && <p role="alert">{error}</p>}
        {!user && <p className="land-legal-consent">{es ? 'Al crear la cuenta aceptas los ' : 'By creating an account, you accept the '}<a href={'/legal/' + (es ? 'terminos' : 'terms')} target="_blank" rel="noopener">{es ? 'Términos de uso' : 'Terms of use'}</a>{es ? '. Consulta cómo tratamos tus datos en la ' : '. Read how we handle your data in our '}<a href={'/legal/' + (es ? 'privacidad' : 'privacy')} target="_blank" rel="noopener">{es ? 'Política de privacidad' : 'Privacy policy'}</a>.</p>}
        <button className="land-action" type="submit" disabled={loading || busy}>{busy ? (es ? 'Un momento…' : 'One moment…') : hasSpace ? (choice !== 'trial' ? (es ? 'Ir a Facturación' : 'Go to Billing') : (es ? 'Continuar a la app' : 'Continue to the app')) : needsClient ? (es ? 'Crear espacio de cliente' : 'Create client workspace') : (es ? 'Crear cuenta de agencia' : 'Create agency account')} <ArrowRight size={17}/></button>
      </form>}
    </>}
  </>;
}

export default function Signup({ choice, close }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const { language } = useLanguage();
  useEffect(() => {
    const dialog = ref.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog?.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { dialog?.close(); document.body.style.overflow = previous; previousFocus?.focus(); };
  }, []);
  return <dialog className="land-dialog" ref={ref} aria-labelledby="signup-title" onCancel={close}
    onClick={event => { if (event.target === ref.current) close(); }}>
    <div><button className="land-dismiss" onClick={close} aria-label={language === 'es' ? 'Cerrar' : 'Close'}><X/></button>
    <AuthProvider><AgencyForm choice={choice}/></AuthProvider></div>
  </dialog>;
}
