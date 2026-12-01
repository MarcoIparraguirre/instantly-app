'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  Mail,
  Lock,
  User,
  Building2,
  Sparkles,
  ShieldCheck,
  Briefcase,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';
import { WorkspacePlan, SAAS_PLANS, ROLE_PERMISSIONS, normalizeRole } from '@/types';
import { BrandMark } from '@/components/ui/BrandMark';

export default function AuthModal() {
  const {
    user,
    isAuthModalOpen,
    authModalTab,
    setAuthModalTab,
    closeAuthModal,
    signIn,
    signUp,
    signInWithGoogle,
    createWorkspace,
  } = useAuth();
  const { language } = useLanguage();
  const isEs = language === 'es';

  // Sign In form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Sign Up SaaS form state
  const [fullName, setFullName] = useState('');
  const [company, setCompany] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [signupPlan, setSignupPlan] = useState<WorkspacePlan>('growth');

  // New Workspace (Agency) form state — shown ONLY inside the app for authenticated admins
  const [wsName, setWsName] = useState('');
  const [wsClientName, setWsClientName] = useState('');
  const [wsPlan, setWsPlan] = useState<WorkspacePlan>('growth');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isWorkspaceMode = authModalTab === 'workspace';
  const effectiveRole = normalizeRole(user?.role);
  const canCreateWorkspace = Boolean(user && ROLE_PERMISSIONS[effectiveRole].canManageWorkspaces);

  // Escape key listener for accessible dismissal
  useEffect(() => {
    if (!isAuthModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setErrorMsg(null);
        setSuccessMsg(null);
        closeAuthModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAuthModalOpen, closeAuthModal]);

  const handleClose = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    closeAuthModal();
  };

  const handleSwitchTab = (tab: 'signin' | 'signup') => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setAuthModalTab(tab);
  };

  if (!isAuthModalOpen) return null;

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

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
    setSuccessMsg(null);

    const res = await signUp(signupEmail, signupPassword, {
      fullName,
      company,
      workspaceName: company || fullName || 'Mi Espacio SaaS',
      plan: signupPlan,
    });
    setSubmitting(false);

    if (res.error) {
      setErrorMsg(res.error);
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
          ? `Google OAuth: ${res.error}. Ingresa con email y contraseña.`
          : `Google OAuth: ${res.error}. Sign in with email & password.`
      );
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateWorkspace) {
      setErrorMsg(
        isEs
          ? 'Solo el Administrador de la Agencia o el Super Admin puede crear nuevos Workspaces.'
          : 'Only Agency Admins or Super Admins can create new workspaces.'
      );
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const res = await createWorkspace({
      name: wsName,
      clientName: wsClientName || 'Agency Client',
      plan: wsPlan,
    });

    setSubmitting(false);
    if (res.error) {
      setErrorMsg(res.error);
    } else if (res.workspace) {
      setSuccessMsg(
        isEs
          ? `Workspace "${res.workspace.name}" creado y activado con 7 días de prueba.`
          : `Workspace "${res.workspace.name}" created and activated with 7-day trial.`
      );
      setWsName('');
      setWsClientName('');
      setTimeout(() => {
        closeAuthModal();
      }, 650);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={handleClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-[#DCE3DF] text-[#14213D] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col"
      >
        {/* Modal Header */}
        <div className="px-6 py-5 border-b border-[#DCE3DF] flex items-center justify-between bg-[#F4F7F5]">
          <div className="flex items-center gap-3">
            {isWorkspaceMode ? (
              <div className="w-10 h-10 rounded-xl bg-[#D5ECD4] border border-[#C3DAC3] flex items-center justify-center text-[#14213D]">
                <Building2 className="w-5 h-5" />
              </div>
            ) : (
              <BrandMark size="md" />
            )}
            <div>
              <h2 id="auth-modal-title" className="text-base font-bold text-[#14213D] leading-tight">
                {isWorkspaceMode
                  ? isEs
                    ? 'Nuevo Workspace para Cliente de tu Agencia'
                    : 'New Workspace for Agency Client'
                  : isEs
                    ? 'Acceso a MiSender SaaS'
                    : 'Sign in to MiSender SaaS'}
              </h2>
              <p className="text-xs text-[#5C6F68]">
                {isWorkspaceMode
                  ? isEs
                    ? 'Crea un entorno aislado para cada cliente sin mezclar casillas ni leads'
                    : 'Isolate mailboxes, leads & campaigns for a specific client'
                  : user
                    ? isEs
                      ? `Sesión activa: ${user.email}`
                      : `Signed in as ${user.email}`
                    : isEs
                      ? 'Accede a tu cuenta o crea tu cuenta de agencia (7 días gratis)'
                      : 'Sign in or create your agency account (7-day free trial)'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label={isEs ? 'Cerrar modal' : 'Close modal'}
            className="p-1.5 text-[#5C6F68] hover:text-[#14213D] hover:bg-[#EEF3F0] rounded-lg transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs: ONLY Sign In and Sign Up in auth mode; NO workspace tab in auth gate */}
        {!isWorkspaceMode && (
          <div className="px-6 pt-4">
            <div className="grid grid-cols-2 gap-1.5 bg-[#EEF3F0] border border-[#DCE3DF] p-1 rounded-xl">
              <button
                type="button"
                onClick={() => handleSwitchTab('signin')}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                  authModalTab === 'signin'
                    ? 'bg-[#14213D] text-white shadow-sm'
                    : 'text-[#5C6F68] hover:text-[#14213D]'
                }`}
              >
                {isEs ? 'Iniciar Sesión' : 'Sign In'}
              </button>
              <button
                type="button"
                onClick={() => handleSwitchTab('signup')}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                  authModalTab === 'signup'
                    ? 'bg-[#14213D] text-white shadow-sm'
                    : 'text-[#5C6F68] hover:text-[#14213D]'
                }`}
              >
                {isEs ? 'Crear Cuenta (7d)' : 'Create Account (7d)'}
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-[#D5ECD4]/60 border border-[#C3DAC3] text-[#14213D] text-xs">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#14213D]" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* TAB 1: SIGN IN */}
          {authModalTab === 'signin' && (
            <div className="space-y-4">
              {/* Google OAuth Button */}
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2.5 bg-[#F4F7F5] hover:bg-[#EEF3F0] border border-[#DCE3DF] text-[#14213D] font-semibold py-2.5 px-4 rounded-lg text-xs transition cursor-pointer disabled:opacity-50"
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
                <div className="h-px flex-1 bg-[#DCE3DF]" />
                <span className="text-[10px] uppercase font-bold text-[#5C6F68]">
                  {isEs ? 'o con email' : 'or with email'}
                </span>
                <div className="h-px flex-1 bg-[#DCE3DF]" />
              </div>

              <form onSubmit={handleSignIn} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5C6F68] mb-1 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-[#14213D]" />
                    <span>{isEs ? 'Correo Electrónico' : 'Email Address'}</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="founder@tuagencia.com"
                    className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg px-3.5 py-2 text-xs text-[#14213D] placeholder-[#A1B0AB] focus:outline-none transition"
                  />
                </div>

                <div>
                  <label
                    htmlFor="modal-login-password"
                    className="block text-xs font-semibold text-[#5C6F68] mb-1 flex items-center gap-1.5"
                  >
                    <Lock className="w-3.5 h-3.5 text-[#5C6F68]" />
                    <span>{isEs ? 'Contraseña' : 'Password'}</span>
                  </label>
                  <div className="relative">
                    <input
                      id="modal-login-password"
                      type={showLoginPassword ? 'text' : 'password'}
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full min-h-[44px] bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg pl-3.5 pr-11 py-2 text-xs text-[#14213D] placeholder-[#A1B0AB] focus:outline-none transition"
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
                      className="absolute right-0 top-0 h-full min-w-[44px] min-h-[44px] flex items-center justify-center text-[#5C6F68] hover:text-[#14213D] transition cursor-pointer"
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
                  className="w-full flex items-center justify-center gap-2 bg-[#14213D] hover:bg-[#1E3158] text-white font-semibold py-2.5 rounded-lg text-xs shadow-sm transition cursor-pointer disabled:opacity-50"
                >
                  <span>
                    {submitting
                      ? isEs
                        ? 'Ingresando...'
                        : 'Signing in...'
                      : isEs
                        ? 'Iniciar Sesión'
                        : 'Sign In'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          )}

          {/* TAB 2: CREATE SAAS ACCOUNT (7 DAYS FREE) */}
          {authModalTab === 'signup' && (
            <form onSubmit={handleSignUp} className="space-y-3.5">
              <div className="bg-[#D5ECD4]/45 border border-[#C3DAC3] rounded-xl p-3 flex items-center gap-3">
                <ShieldCheck className="w-5 h-5 text-[#14213D] shrink-0" />
                <div className="text-[11px] text-[#5C6F68] leading-snug">
                  <span className="font-bold text-[#14213D]">
                    {isEs
                      ? 'Crear Cuenta de Agencia (7 días gratis):'
                      : 'Create Agency Account (7 days free):'}
                  </span>{' '}
                  {isEs
                    ? 'Tu primer Workspace principal se crea automáticamente al finalizar el registro.'
                    : 'Your primary workspace is created automatically once you sign up.'}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5C6F68] mb-1 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-[#14213D]" />
                    <span>{isEs ? 'Nombre Completo' : 'Full Name'}</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Sofía Méndez"
                    className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg px-3 py-2 text-xs text-[#14213D] placeholder-[#A1B0AB] focus:outline-none transition"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5C6F68] mb-1 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-[#5C6F68]" />
                    <span>{isEs ? 'Empresa / Agencia' : 'Company / Agency'}</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="Growth Agency"
                    className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg px-3 py-2 text-xs text-[#14213D] placeholder-[#A1B0AB] focus:outline-none transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5C6F68] mb-1">
                  {isEs ? 'Email Corporativo' : 'Work Email'}
                </label>
                <input
                  type="email"
                  required
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                  placeholder="sofia@growthagency.io"
                  className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg px-3.5 py-2 text-xs text-[#14213D] placeholder-[#A1B0AB] focus:outline-none transition"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="modal-signup-password"
                    className="block text-xs font-semibold text-[#5C6F68] mb-1"
                  >
                    {isEs ? 'Contraseña (mín. 6)' : 'Password (min 6)'}
                  </label>
                  <div className="relative">
                    <input
                      id="modal-signup-password"
                      type={showSignupPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={signupPassword}
                      onChange={(e) => setSignupPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full min-h-[44px] bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg pl-3.5 pr-11 py-2 text-xs text-[#14213D] placeholder-[#A1B0AB] focus:outline-none transition"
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
                      className="absolute right-0 top-0 h-full min-w-[44px] min-h-[44px] flex items-center justify-center text-[#5C6F68] hover:text-[#14213D] transition cursor-pointer"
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
                  <label className="block text-xs font-semibold text-[#5C6F68] mb-1">
                    {isEs ? 'Plan Trial (7 días)' : 'Trial Plan (7 days)'}
                  </label>
                  <select
                    value={signupPlan}
                    onChange={(e) => setSignupPlan(e.target.value as WorkspacePlan)}
                    className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none cursor-pointer"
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
                className="w-full flex items-center justify-center gap-2 bg-[#14213D] hover:bg-[#1E3158] text-white font-semibold py-2.5 rounded-lg text-xs shadow-sm transition cursor-pointer disabled:opacity-50"
              >
                <span>
                  {submitting
                    ? isEs
                      ? 'Creando Cuenta...'
                      : 'Creating Account...'
                    : isEs
                      ? 'Comenzar Prueba Gratis (7 días)'
                      : 'Start 7-Day Free Trial'}
                </span>
                <Sparkles className="w-3.5 h-3.5" />
              </button>
            </form>
          )}

          {/* INTERNAL MODAL MODE: CREATE CLIENT WORKSPACE FOR AGENCY */}
          {isWorkspaceMode && (
            <form onSubmit={handleCreateWorkspace} className="space-y-3.5">
              <div className="bg-[#D5ECD4]/45 border border-[#C3DAC3] rounded-xl p-3 flex items-center gap-3">
                <Briefcase className="w-5 h-5 text-[#14213D] shrink-0" />
                <div className="text-[11px] text-[#5C6F68] leading-snug">
                  <span className="font-bold text-[#14213D]">
                    {isEs ? 'Sub-espacio para Cliente:' : 'Client Sub-Workspace:'}
                  </span>{' '}
                  {isEs
                    ? 'Aísla casillas SMTP, campañas, CRM y métricas para este cliente específico.'
                    : 'Isolate SMTP mailboxes, campaigns, CRM & analytics for this client.'}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5C6F68] mb-1">
                  {isEs ? 'Nombre del Workspace' : 'Workspace Name'}
                </label>
                <input
                  type="text"
                  required
                  value={wsName}
                  onChange={(e) => setWsName(e.target.value)}
                  placeholder={isEs ? 'Ej: Outbound Cliente FinTech' : 'e.g. FinTech Client Outbound'}
                  className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg px-3.5 py-2 text-xs text-[#14213D] placeholder-[#A1B0AB] focus:outline-none transition"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5C6F68] mb-1">
                  {isEs ? 'Cliente u Organización' : 'Client or Organization'}
                </label>
                <input
                  type="text"
                  value={wsClientName}
                  onChange={(e) => setWsClientName(e.target.value)}
                  placeholder="Ej: FinTech Labs S.A."
                  className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg px-3.5 py-2 text-xs text-[#14213D] placeholder-[#A1B0AB] focus:outline-none transition"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5C6F68] mb-1">
                  {isEs ? 'Plan Inicial del Workspace' : 'Initial Workspace Plan'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['starter', 'growth', 'agency'] as WorkspacePlan[]).map((p) => {
                    const cfg = SAAS_PLANS[p];
                    const selected = wsPlan === p;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setWsPlan(p)}
                        className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                          selected
                            ? 'bg-[#D5ECD4]/50 border-[#14213D] text-[#14213D]'
                            : 'bg-[#F4F7F5] border-[#DCE3DF] text-[#5C6F68] hover:border-[#A1B0AB]'
                        }`}
                      >
                        <div className="text-xs font-bold text-[#14213D]">{cfg.name}</div>
                        <div className="text-[10px] text-[#5C6F68] font-mono tabular-nums">
                          ${cfg.monthlyPriceUsd}/m
                        </div>
                        <div className="text-[9px] text-emerald-700 font-semibold font-mono tabular-nums mt-0.5">
                          {cfg.maxAccounts === 999 ? '∞' : cfg.maxAccounts}{' '}
                          {isEs ? 'casillas' : 'mailboxes'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || !canCreateWorkspace}
                className="w-full flex items-center justify-center gap-2 bg-[#14213D] hover:bg-[#1E3158] text-white font-semibold py-2.5 rounded-lg text-xs shadow-sm transition cursor-pointer disabled:opacity-50"
              >
                <span>
                  {submitting
                    ? isEs
                      ? 'Creando Workspace...'
                      : 'Creating Workspace...'
                    : isEs
                      ? 'Crear Workspace y Activar'
                      : 'Create & Switch Workspace'}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
