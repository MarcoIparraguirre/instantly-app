'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  Mail,
  Lock,
  User,
  Building2,
  ShieldCheck,
  Briefcase,
  ArrowRight,
  Eye,
  EyeOff,
} from 'lucide-react';
import { DismissibleBanner } from '@/components/ui/Notice';
import { useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';
import {
  WorkspacePlan,
  SAAS_PLANS,
  TRIAL_QUOTA_CAPS,
  ROLE_PERMISSIONS,
  getEffectiveWorkspaceLimits,
  normalizePlan,
  normalizeRole,
  TRIAL_DAYS,
} from '@/types';
import { BrandMark } from '@/components/ui/BrandMark';

export default function AuthModal() {
  const {
    user,
    visibleWorkspaces,
    currentWorkspace,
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

  // New Workspace (Agency) form state — shown ONLY inside the app for authenticated admins
  const [wsName, setWsName] = useState('');
  const [wsClientName, setWsClientName] = useState('');
  const [wsPlan, setWsPlan] = useState<WorkspacePlan>('growth');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isWorkspaceMode = authModalTab === 'workspace';
  const effectiveRole = normalizeRole(user?.role);
  const isSuperAdmin = effectiveRole === 'super_admin';
  const canCreateWorkspace = Boolean(user && ROLE_PERMISSIONS[effectiveRole].canManageWorkspaces);
  const effectiveLimits = getEffectiveWorkspaceLimits(currentWorkspace);
  const activePlanName = SAAS_PLANS[normalizePlan(currentWorkspace.plan)].name;
  const workspaceLimitReached =
    !isSuperAdmin && visibleWorkspaces.length >= effectiveLimits.maxWorkspaces;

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
      plan: 'starter',
    });
    setSubmitting(false);

    if (res.error) {
      setErrorMsg(res.error);
    } else if (res.needsEmailConfirmation) {
      setSuccessMsg(
        isEs
          ? 'Cuenta creada. Revisa tu bandeja de entrada para confirmar tu correo y luego inicia sesión.'
          : 'Account created. Check your inbox to confirm your email address, then sign in.'
      );
      setAuthModalTab('signin');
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

    if (workspaceLimitReached) {
      setErrorMsg(
        isEs
          ? `Límite de Workspaces alcanzado (${visibleWorkspaces.length}/${effectiveLimits.maxWorkspaces}). Mejora tu plan en Facturación.`
          : `Workspace limit reached (${visibleWorkspaces.length}/${effectiveLimits.maxWorkspaces}). Upgrade your plan in Billing.`
      );
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const res = await createWorkspace({
      name: wsName,
      clientName: wsClientName || 'Agency Client',
      plan: isSuperAdmin ? wsPlan : normalizePlan(currentWorkspace.plan),
    });

    setSubmitting(false);
    if (res.error) {
      setErrorMsg(res.error);
    } else if (res.workspace) {
      const wsPlanLabel = SAAS_PLANS[normalizePlan(res.workspace.plan)].name;
      setSuccessMsg(
        isEs
          ? `Workspace "${res.workspace.name}" creado y activado (${wsPlanLabel}).`
          : `Workspace "${res.workspace.name}" created and activated (${wsPlanLabel}).`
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-[#D6E2DC] text-[#14213D] rounded-2xl w-full max-w-lg shadow-md overflow-hidden flex flex-col"
      >
        {/* Modal Header */}
        <div className="px-6 py-5 border-b border-[#D6E2DC] flex items-center justify-between bg-[#F5F8F6]">
          <div className="flex items-center gap-3">
            {isWorkspaceMode ? (
              <div className="w-10 h-10 rounded-xl bg-[#E6F6EE] border border-[#B3E2CA] flex items-center justify-center text-[#14213D]">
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
                    ? 'Acceso a Sendípides SaaS'
                    : 'Sign in to Sendípides SaaS'}
              </h2>
              <p className="text-xs text-[#475D54]">
                {isWorkspaceMode
                  ? isEs
                    ? 'Crea un entorno aislado para cada cliente sin mezclar casillas ni leads'
                    : 'Isolate mailboxes, leads & campaigns for a specific client'
                  : user
                    ? isEs
                      ? `Sesión activa: ${user.email}`
                      : `Signed in as ${user.email}`
                    : isEs
                      ? `Accede a tu cuenta o crea tu cuenta de agencia (${TRIAL_DAYS} días gratis)`
                      : `Sign in or create your agency account (${TRIAL_DAYS}-day free trial)`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label={isEs ? 'Cerrar modal' : 'Close modal'}
            className="p-1.5 text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF] rounded-lg transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs: ONLY Sign In and Sign Up in auth mode; NO workspace tab in auth gate */}
        {!isWorkspaceMode && (
          <div className="px-6 pt-4">
            <div className="grid grid-cols-2 gap-1.5 bg-[#ECF2EF] border border-[#D6E2DC] p-1 rounded-xl">
              <button
                type="button"
                onClick={() => handleSwitchTab('signin')}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                  authModalTab === 'signin'
                    ? 'bg-[#14213D] text-white shadow-sm'
                    : 'text-[#475D54] hover:text-[#14213D]'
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
                    : 'text-[#475D54] hover:text-[#14213D]'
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
            <DismissibleBanner
              variant="error"
              onDismiss={() => setErrorMsg(null)}
              closeLabel={isEs ? 'Cerrar aviso' : 'Dismiss'}
            >
              {errorMsg}
            </DismissibleBanner>
          )}

          {successMsg && (
            <DismissibleBanner
              variant="success"
              onDismiss={() => setSuccessMsg(null)}
              autoDismissMs={5000}
              closeLabel={isEs ? 'Cerrar aviso' : 'Dismiss'}
            >
              {successMsg}
            </DismissibleBanner>
          )}

          {/* TAB 1: SIGN IN */}
          {authModalTab === 'signin' && (
            <div className="space-y-4">
              {/* Google OAuth Button */}
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2.5 bg-[#F5F8F6] hover:bg-[#ECF2EF] border border-[#D6E2DC] text-[#14213D] font-semibold py-2.5 px-4 rounded-lg text-xs transition cursor-pointer disabled:opacity-50"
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
                <span className="text-[10px] uppercase font-bold text-[#475D54]">
                  {isEs ? 'o con email' : 'or with email'}
                </span>
                <div className="h-px flex-1 bg-[#D6E2DC]" />
              </div>

              <form onSubmit={handleSignIn} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#475D54] mb-1 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-[#14213D]" />
                    <span>{isEs ? 'Correo Electrónico' : 'Email Address'}</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="founder@tuagencia.com"
                    className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3.5 py-2 text-xs text-[#14213D] placeholder-[#6E8279] focus:outline-none transition"
                  />
                </div>

                <div>
                  <label
                    htmlFor="modal-login-password"
                    className="block text-xs font-semibold text-[#475D54] mb-1 flex items-center gap-1.5"
                  >
                    <Lock className="w-3.5 h-3.5 text-[#475D54]" />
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
                      className="w-full min-h-[44px] bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg pl-3.5 pr-11 py-2 text-xs text-[#14213D] placeholder-[#6E8279] focus:outline-none transition"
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
                  className="w-full flex items-center justify-center gap-2 bg-[#14213D] hover:bg-[#1D2F54] text-white font-semibold py-2.5 rounded-lg text-xs shadow-sm transition cursor-pointer disabled:opacity-50"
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

          {/* TAB 2: CREATE SAAS ACCOUNT */}
          {authModalTab === 'signup' && (
            <form onSubmit={handleSignUp} className="space-y-3.5">
              <div className="bg-[#E6F6EE]/45 border border-[#B3E2CA] rounded-xl p-3 flex items-center gap-3">
                <ShieldCheck className="w-5 h-5 text-[#14213D] shrink-0" />
                <div className="text-[11px] text-[#475D54] leading-snug">
                  <span className="font-bold text-[#14213D]">
                    {isEs
                      ? `Crear Cuenta de Agencia (${TRIAL_DAYS} días gratis):`
                      : `Create Agency Account (${TRIAL_DAYS} days free):`}
                  </span>{' '}
                  {isEs
                    ? 'Tu primer Workspace principal se crea automáticamente al finalizar el registro.'
                    : 'Your primary workspace is created automatically once you sign up.'}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#475D54] mb-1 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-[#14213D]" />
                    <span>{isEs ? 'Nombre Completo' : 'Full Name'}</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Sofía Méndez"
                    className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] placeholder-[#6E8279] focus:outline-none transition"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#475D54] mb-1 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-[#475D54]" />
                    <span>{isEs ? 'Empresa / Agencia' : 'Company / Agency'}</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="Growth Agency"
                    className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] placeholder-[#6E8279] focus:outline-none transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#475D54] mb-1">
                  {isEs ? 'Email Corporativo' : 'Work Email'}
                </label>
                <input
                  type="email"
                  required
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                  placeholder="sofia@growthagency.io"
                  className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3.5 py-2 text-xs text-[#14213D] placeholder-[#6E8279] focus:outline-none transition"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="modal-signup-password"
                    className="block text-xs font-semibold text-[#475D54] mb-1"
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
                      className="w-full min-h-[44px] bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg pl-3.5 pr-11 py-2 text-xs text-[#14213D] placeholder-[#6E8279] focus:outline-none transition"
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

                <div className="bg-[#F5F8F6] border border-[#D6E2DC] rounded-lg px-3 py-2 flex flex-col justify-center">
                  <span className="text-[11px] font-semibold text-[#14213D]">
                    {isEs ? `Prueba Gratis ${TRIAL_DAYS} días (Base Starter)` : `${TRIAL_DAYS}-Day Free Trial (Starter Base)`}
                  </span>
                  <span className="text-[10px] text-[#475D54] font-mono tabular-nums mt-0.5">
                    {isEs
                      ? `${TRIAL_QUOTA_CAPS.maxAccounts} casillas · ${TRIAL_QUOTA_CAPS.maxLeads} leads · ${TRIAL_QUOTA_CAPS.credits} créditos · ${TRIAL_QUOTA_CAPS.maxWorkspaces} ${Number(TRIAL_QUOTA_CAPS.maxWorkspaces) === 1 ? 'workspace' : 'workspaces'}`
                      : `${TRIAL_QUOTA_CAPS.maxAccounts} mailboxes · ${TRIAL_QUOTA_CAPS.maxLeads} leads · ${TRIAL_QUOTA_CAPS.credits} credits · ${TRIAL_QUOTA_CAPS.maxWorkspaces} ${Number(TRIAL_QUOTA_CAPS.maxWorkspaces) === 1 ? 'workspace' : 'workspaces'}`}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 bg-[#14213D] hover:bg-[#1D2F54] text-white font-semibold py-2.5 rounded-lg text-xs shadow-sm transition cursor-pointer disabled:opacity-50"
              >
                <span>
                  {submitting
                    ? isEs
                      ? 'Creando Cuenta...'
                      : 'Creating Account...'
                    : isEs
                      ? `Comenzar Prueba Gratis (${TRIAL_DAYS} días)`
                      : `Start ${TRIAL_DAYS}-Day Free Trial`}
                </span>
              </button>
            </form>
          )}

          {/* INTERNAL MODAL MODE: CREATE CLIENT WORKSPACE FOR AGENCY */}
          {isWorkspaceMode && (
            <form onSubmit={handleCreateWorkspace} className="space-y-3.5">
              <div className="bg-[#E6F6EE]/45 border border-[#B3E2CA] rounded-xl p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Briefcase className="w-5 h-5 text-[#14213D] shrink-0" />
                  <div className="text-[11px] text-[#475D54] leading-snug">
                    <span className="font-bold text-[#14213D]">
                      {isEs ? 'Sub-espacio para Cliente:' : 'Client Sub-Workspace:'}
                    </span>{' '}
                    {isEs
                      ? 'Aísla casillas SMTP, campañas, CRM y métricas para este cliente específico.'
                      : 'Isolate SMTP mailboxes, campaigns, CRM & analytics for this client.'}
                  </div>
                </div>
                <span className="text-[11px] font-mono tabular-nums font-bold px-2 py-1 rounded bg-white border border-[#D6E2DC] text-[#14213D] shrink-0">
                  {visibleWorkspaces.length} / {isSuperAdmin ? '∞' : effectiveLimits.maxWorkspaces}
                </span>
              </div>

              {workspaceLimitReached && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-2">
                  <span>
                    {effectiveLimits.isTrial
                      ? isEs
                        ? `En la prueba gratuita puedes operar hasta ${TRIAL_QUOTA_CAPS.maxWorkspaces} workspaces. Activa Growth (hasta ${SAAS_PLANS.growth.maxWorkspaces}) o Agency (hasta ${SAAS_PLANS.agency.maxWorkspaces}) en Facturación.`
                        : `Free trial allows up to ${TRIAL_QUOTA_CAPS.maxWorkspaces} workspaces. Activate Growth (${SAAS_PLANS.growth.maxWorkspaces}) or Agency (${SAAS_PLANS.agency.maxWorkspaces}) in Billing.`
                      : isEs
                        ? `Alcanzaste el límite de ${effectiveLimits.maxWorkspaces} workspaces de tu plan ${activePlanName}.`
                        : `You reached the ${effectiveLimits.maxWorkspaces} workspace limit for ${activePlanName}.`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      handleClose();
                      window.dispatchEvent(new CustomEvent('misender:navigate-tab', { detail: 'billing' }));
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#14213D] text-white font-semibold text-[11px] shrink-0 cursor-pointer"
                  >
                    {isEs ? 'Ver planes' : 'View plans'}
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#475D54] mb-1">
                  {isEs ? 'Nombre del Workspace' : 'Workspace Name'}
                </label>
                <input
                  type="text"
                  required
                  value={wsName}
                  onChange={(e) => setWsName(e.target.value)}
                  placeholder={isEs ? 'Ej: Outbound Cliente FinTech' : 'e.g. FinTech Client Outbound'}
                  className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3.5 py-2 text-xs text-[#14213D] placeholder-[#6E8279] focus:outline-none transition"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#475D54] mb-1">
                  {isEs ? 'Cliente u Organización' : 'Client or Organization'}
                </label>
                <input
                  type="text"
                  value={wsClientName}
                  onChange={(e) => setWsClientName(e.target.value)}
                  placeholder="Ej: FinTech Labs S.A."
                  className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3.5 py-2 text-xs text-[#14213D] placeholder-[#6E8279] focus:outline-none transition"
                />
              </div>

              {isSuperAdmin ? (
                <div>
                  <label className="block text-xs font-semibold text-[#475D54] mb-1">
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
                              ? 'bg-[#E6F6EE]/50 border-[#14213D] text-[#14213D]'
                              : 'bg-[#F5F8F6] border-[#D6E2DC] text-[#475D54] hover:border-[#6E8279]'
                          }`}
                        >
                          <div className="text-xs font-bold text-[#14213D]">{cfg.name}</div>
                          <div className="text-[10px] text-[#475D54] font-mono tabular-nums">
                            ${cfg.monthlyPriceUsd}/m
                          </div>
                          <div className="text-[9px] text-[#143326] font-semibold font-mono tabular-nums mt-0.5">
                            {cfg.maxAccounts === 999 ? '∞' : cfg.maxAccounts}{' '}
                            {isEs ? 'casillas' : 'mailboxes'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="px-3 py-2 rounded-lg bg-[#F5F8F6] border border-[#D6E2DC] text-[11px] text-[#475D54]">
                  {isEs
                    ? `Hereda la suscripción activa de tu cuenta (${activePlanName} · ${effectiveLimits.maxAccounts >= 999 ? '∞' : effectiveLimits.maxAccounts} casillas en total).`
                    : `Inherits your active subscription (${activePlanName} · ${effectiveLimits.maxAccounts >= 999 ? '∞' : effectiveLimits.maxAccounts} mailboxes total).`}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !canCreateWorkspace || workspaceLimitReached}
                className="w-full flex items-center justify-center gap-2 bg-[#14213D] hover:bg-[#1D2F54] text-white font-semibold py-2.5 rounded-lg text-xs shadow-sm transition cursor-pointer disabled:opacity-50"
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
