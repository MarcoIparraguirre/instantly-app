'use client';

import React, { useState } from 'react';
import {
  Building2,
  Mail,
  Lock,
  User,
  ArrowRight,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';
import { TRIAL_DAYS, WorkspacePlan } from '@/types';
import LanguageToggle from './LanguageToggle';
import { BrandMark, BrandWordmark } from '@/components/ui/BrandMark';
import { DismissibleBanner } from '@/components/ui/Notice';

export default function LoginGateView() {
  const { signIn, signUp, signInWithGoogle } = useAuth();
  const { language } = useLanguage();
  const isEs = language === 'es';

  const [showSignUp, setShowSignUp] = useState(false);

  // Sign In form
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Sign Up form
  const [fullName, setFullName] = useState('');
  const [company, setCompany] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [signupPlan, setSignupPlan] = useState<WorkspacePlan>('growth');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);
    const res = await signIn(loginEmail, loginPassword);
    setSubmitting(false);
    if (res.error) {
      setErrorMsg(res.error);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);
    const res = await signUp(signupEmail, signupPassword, {
      fullName,
      company,
      workspaceName: company || fullName || 'Espacio Principal',
      plan: signupPlan,
    });
    setSubmitting(false);
    if (res.error) {
      setErrorMsg(res.error);
    } else if (res.needsEmailConfirmation) {
      setInfoMsg(
        isEs
          ? 'Cuenta creada. Revisa tu bandeja de entrada para confirmar tu correo y luego inicia sesión.'
          : 'Account created. Check your inbox to confirm your email address, then sign in.'
      );
      setShowSignUp(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    const res = await signInWithGoogle();
    setSubmitting(false);
    if (res.error) {
      setErrorMsg(
        isEs
          ? `Google OAuth no está disponible en este entorno: ${res.error}. Ingresa con tu email y contraseña.`
          : `Google OAuth: ${res.error}. Please sign in with email & password.`
      );
    }
  };

  return (
    <div className="min-h-screen w-screen bg-[#F5F8F6] text-[#14213D] flex flex-col justify-between overflow-y-auto">
      {/* Minimal Header Bar */}
      <header className="px-6 py-3.5 flex items-center justify-between border-b border-[#D6E2DC] bg-white shrink-0">
        <div className="flex items-center gap-2.5">
          <BrandMark size="md" variant="plain" />
          <div className="flex items-center gap-2">
            <BrandWordmark tone="dark" className="text-base" />
          </div>
        </div>

        <LanguageToggle />
      </header>

      {/* Centered Login Card */}
      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="max-w-md w-full bg-white border border-[#D6E2DC] rounded-xl shadow-sm overflow-hidden">
          {/* Prussian Blue Top Header Band */}
          <div className="bg-[#14213D] text-white px-6 py-5 flex items-center gap-3.5">
            <BrandMark size="md" variant="on-dark" />
            <div>
              <h1 className="text-lg font-bold tracking-tight text-white leading-snug">
                {showSignUp
                  ? isEs
                    ? 'Crear Cuenta'
                    : 'Create Account'
                  : isEs
                    ? 'Iniciar Sesión'
                    : 'Sign In'}
              </h1>
              <p className="text-xs text-[#94A6B8] mt-0.5">
                {showSignUp
                  ? isEs
                    ? `Activa tu espacio de trabajo con ${TRIAL_DAYS} días de prueba gratis`
                    : `Activate your workspace with a ${TRIAL_DAYS}-day free trial`
                  : isEs
                    ? 'Accede a tu plataforma de prospección y entregabilidad'
                    : 'Access your B2B outreach & deliverability workspace'}
              </p>
            </div>
          </div>

          <div className="p-6 space-y-4">
            {errorMsg && (
              <DismissibleBanner
                variant="error"
                onDismiss={() => setErrorMsg(null)}
                closeLabel={isEs ? 'Cerrar aviso' : 'Dismiss'}
              >
                {errorMsg}
              </DismissibleBanner>
            )}

            {infoMsg && (
              <DismissibleBanner
                variant="success"
                onDismiss={() => setInfoMsg(null)}
                closeLabel={isEs ? 'Cerrar aviso' : 'Dismiss'}
              >
                {infoMsg}
              </DismissibleBanner>
            )}

            {!showSignUp ? (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={submitting}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2.5 bg-[#F5F8F6] hover:bg-[#ECF2EF] border border-[#D6E2DC] text-[#14213D] font-semibold py-2.5 px-4 rounded-lg text-xs transition cursor-pointer disabled:opacity-50"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M12 5c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.09 14.97 0 12 0 7.31 0 3.26 2.69 1.29 6.61l3.67 2.84C5.83 6.87 8.67 5 12 5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.72 2.88c2.18-2.01 3.7-4.96 3.7-8.7z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M4.96 14.55c-.22-.66-.35-1.36-.35-2.05s.13-1.39.35-2.05L1.29 7.61C.47 9.23 0 11.06 0 12.5s.47 3.27 1.29 4.89l3.67-2.84z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.72-2.88c-1.08.72-2.45 1.16-4.21 1.16-3.33 0-6.17-1.87-7.04-4.45l-3.67 2.84C3.26 21.31 7.31 24 12 24z"
                    />
                  </svg>
                  <span>{isEs ? 'Continuar con Google' : 'Continue with Google'}</span>
                </button>

                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-[#D6E2DC]" />
                  <span className="text-[10px] uppercase font-bold tracking-wider text-[#475D54]">
                    {isEs ? 'o ingresa con tu correo' : 'or sign in with email'}
                  </span>
                  <div className="h-px flex-1 bg-[#D6E2DC]" />
                </div>

                <form onSubmit={handleSignIn} className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="login-email"
                      className="block text-xs font-semibold text-[#14213D] mb-1.5 flex items-center gap-1.5"
                    >
                      <Mail className="w-3.5 h-3.5 text-[#475D54]" />
                      <span>{isEs ? 'Correo Electrónico' : 'Email Address'}</span>
                    </label>
                    <input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="nombre@tuempresa.com"
                      className="w-full min-h-[44px] bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3.5 py-2.5 text-xs text-[#14213D] placeholder-[#475D54]/60 focus:outline-none transition"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-semibold text-[#14213D] mb-1.5 flex items-center gap-1.5"
                    >
                      <Lock className="w-3.5 h-3.5 text-[#475D54]" />
                      <span>{isEs ? 'Contraseña' : 'Password'}</span>
                    </label>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showLoginPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full min-h-[44px] bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg pl-3.5 pr-11 py-2.5 text-xs text-[#14213D] placeholder-[#475D54]/60 focus:outline-none transition"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((prev) => !prev)}
                        aria-label={
                          isEs
                            ? showLoginPassword
                              ? 'Ocultar contraseña'
                              : 'Mostrar contraseña'
                            : showLoginPassword
                              ? 'Hide password'
                              : 'Show password'
                        }
                        aria-pressed={showLoginPassword}
                        className="absolute right-0 top-0 h-full min-w-[44px] min-h-[44px] flex items-center justify-center text-[#475D54] hover:text-[#14213D] transition cursor-pointer"
                      >
                        {showLoginPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[44px] flex items-center justify-center gap-2 bg-[#0D9E59] hover:bg-[#0A844A] text-white font-semibold py-2.5 rounded-lg text-xs shadow-sm transition cursor-pointer disabled:opacity-50"
                  >
                    <span>
                      {submitting
                        ? isEs
                          ? 'Verificando acceso...'
                          : 'Signing in...'
                        : isEs
                          ? 'Ingresar a Sendípides'
                          : 'Sign In'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>
            ) : (
              <form onSubmit={handleSignUp} className="space-y-3.5">
                <div className="bg-[#E6F6EE] border border-[#B3E2CA] rounded-xl p-3 text-[11px] text-[#143326] leading-snug">
                  <span className="font-bold">
                    {isEs ? `Prueba gratis de ${TRIAL_DAYS} días:` : `${TRIAL_DAYS}-day free trial:`}
                  </span>{' '}
                  {isEs
                    ? 'Crea tu cuenta y activamos tu espacio de trabajo principal automáticamente.'
                    : 'Create your account and we provision your primary workspace automatically.'}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="signup-fullname"
                      className="block text-xs font-semibold text-[#14213D] mb-1 flex items-center gap-1.5"
                    >
                      <User className="w-3.5 h-3.5 text-[#475D54]" />
                      <span>{isEs ? 'Nombre Completo' : 'Full Name'}</span>
                    </label>
                    <input
                      id="signup-fullname"
                      type="text"
                      autoComplete="name"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={isEs ? 'Tu nombre' : 'Your name'}
                      className="w-full min-h-[44px] bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3 py-2 text-xs text-[#14213D] placeholder-[#475D54]/60 focus:outline-none transition"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="signup-company"
                      className="block text-xs font-semibold text-[#14213D] mb-1 flex items-center gap-1.5"
                    >
                      <Building2 className="w-3.5 h-3.5 text-[#475D54]" />
                      <span>{isEs ? 'Empresa / Agencia' : 'Company / Agency'}</span>
                    </label>
                    <input
                      id="signup-company"
                      type="text"
                      autoComplete="organization"
                      required
                      value={company}
                      onChange={(e) => setCompany(e.target.value)}
                      placeholder={isEs ? 'Nombre de tu empresa' : 'Your company'}
                      className="w-full min-h-[44px] bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3 py-2 text-xs text-[#14213D] placeholder-[#475D54]/60 focus:outline-none transition"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="signup-email"
                    className="block text-xs font-semibold text-[#14213D] mb-1"
                  >
                    {isEs ? 'Correo Corporativo' : 'Work Email'}
                  </label>
                  <input
                    id="signup-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={signupEmail}
                    onChange={(e) => setSignupEmail(e.target.value)}
                    placeholder="nombre@tuempresa.com"
                    className="w-full min-h-[44px] bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3.5 py-2 text-xs text-[#14213D] placeholder-[#475D54]/60 focus:outline-none transition"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="signup-password"
                      className="block text-xs font-semibold text-[#14213D] mb-1"
                    >
                      {isEs ? 'Contraseña (mín. 6)' : 'Password (min 6)'}
                    </label>
                    <div className="relative">
                      <input
                        id="signup-password"
                        type={showSignupPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        minLength={6}
                        value={signupPassword}
                        onChange={(e) => setSignupPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full min-h-[44px] bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg pl-3.5 pr-11 py-2 text-xs text-[#14213D] placeholder-[#475D54]/60 focus:outline-none transition"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSignupPassword((prev) => !prev)}
                        aria-label={
                          isEs
                            ? showSignupPassword
                              ? 'Ocultar contraseña'
                              : 'Mostrar contraseña'
                            : showSignupPassword
                              ? 'Hide password'
                              : 'Show password'
                        }
                        aria-pressed={showSignupPassword}
                        className="absolute right-0 top-0 h-full min-w-[44px] min-h-[44px] flex items-center justify-center text-[#475D54] hover:text-[#14213D] transition cursor-pointer"
                      >
                        {showSignupPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="signup-plan"
                      className="block text-xs font-semibold text-[#14213D] mb-1"
                    >
                      {isEs ? 'Plan Inicial (7d)' : 'Initial Plan (7d)'}
                    </label>
                    <select
                      id="signup-plan"
                      value={signupPlan}
                      onChange={(e) => setSignupPlan(e.target.value as WorkspacePlan)}
                      className="w-full min-h-[44px] bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none cursor-pointer"
                    >
                      <option value="starter">Starter ($39/m)</option>
                      <option value="growth">Growth ($79/m — Popular)</option>
                      <option value="agency">Agency ($149/m)</option>
                    </select>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 bg-[#0D9E59] hover:bg-[#0A844A] text-white font-semibold py-2.5 rounded-lg text-xs shadow-sm transition cursor-pointer disabled:opacity-50"
                >
                  <span>
                    {submitting
                      ? isEs
                        ? 'Creando cuenta...'
                        : 'Creating account...'
                      : isEs
                        ? 'Crear Cuenta y Entrar'
                        : 'Create Account & Enter'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </form>
            )}

            {/* Quiet link to toggle Sign Up / Sign In */}
            <div className="pt-3 border-t border-[#D6E2DC] text-center">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setInfoMsg(null);
                  setShowSignUp((prev) => !prev);
                }}
                className="min-h-[44px] px-3 py-2 text-xs text-[#475D54] hover:text-[#14213D] transition cursor-pointer"
              >
                {!showSignUp ? (
                  <>
                    {isEs ? '¿No tienes cuenta? ' : "Don't have an account? "}
                    <span className="font-semibold text-[#143326] underline underline-offset-2">
                      {isEs ? 'Crear cuenta' : 'Create account'}
                    </span>
                  </>
                ) : (
                  <>
                    {isEs ? '¿Ya tienes cuenta? ' : 'Already have an account? '}
                    <span className="font-semibold text-[#143326] underline underline-offset-2">
                      {isEs ? 'Iniciar sesión' : 'Sign in'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Vectra Systems Footer */}
      <footer className="px-6 py-3.5 border-t border-[#D6E2DC] bg-white text-center text-[11px] text-[#475D54] shrink-0">
        <span>
          {isEs
            ? 'Software creado por Vectra Systems · '
            : 'Software created by Vectra Systems · '}
        </span>
        <a
          href="https://www.vectrasystems.com.ar"
          target="_blank"
          rel="noopener noreferrer"
          className="font-mono font-semibold text-[#14213D] hover:underline"
        >
          www.vectrasystems.com.ar
        </a>
      </footer>
    </div>
  );
}
