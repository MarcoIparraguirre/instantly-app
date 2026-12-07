'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Building2,
  Search,
  ChevronDown,
  Check,
  Sparkles,
  Settings,
  Mail,
  Users,
  Inbox,
  Server,
  Kanban,
  BarChart3,
  ShieldBan,
  CreditCard,
  LogIn,
  LogOut,
  Compass,
  ShieldCheck,
  RotateCcw,
  Menu,
} from 'lucide-react';
import {
  Workspace,
  Campaign,
  SAAS_PLANS,
  UserRole,
  ROLE_PERMISSIONS,
  normalizePlan,
  normalizeRole,
  canAccessTab,
} from '@/types';
import { useLanguage } from '@/context/LanguageContext';
import { useAdminProfile } from '@/context/AdminProfileContext';
import { useAuth, isFounderEmail } from '@/context/AuthContext';
import LanguageToggle from './LanguageToggle';
import AdminProfileModal from './AdminProfileModal';
import WorkspaceManagerModal from './WorkspaceManagerModal';

interface TopbarProps {
  currentTab?: string;
  currentWorkspace: Workspace;
  workspaces: Workspace[];
  onSelectWorkspace: (ws: Workspace) => void;
  onUpdateWorkspaces?: (workspaces: Workspace[]) => void;
  openCopilot: () => void;
  onOpenTour?: () => void;
  onOpenMobileMenu?: () => void;
  onNavigate?: (tab: string, campaignId?: string) => void;
  campaigns?: Campaign[];
}

export default function Topbar({
  currentTab,
  currentWorkspace,
  workspaces,
  onSelectWorkspace,
  onUpdateWorkspaces,
  openCopilot,
  onOpenTour,
  onOpenMobileMenu,
  onNavigate,
  campaigns = [],
}: TopbarProps) {
  const { t, language } = useLanguage();
  const { profile, setIsProfileModalOpen } = useAdminProfile();
  const {
    user,
    openAuthModal,
    signOut,
    switchRole,
    isFounderSession,
    restoreFounderSession,
  } = useAuth();
  const [isWorkspaceMenuOpen, setIsWorkspaceMenuOpen] = useState(false);
  const [isWorkspaceManagerOpen, setIsWorkspaceManagerOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [trialDaysLeft, setTrialDaysLeft] = useState<number>(7);

  const workspaceMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  const userRole: UserRole = normalizeRole(user?.role);
  const isSuperAdmin = userRole === 'super_admin';
  const perms = ROLE_PERMISSIONS[userRole];
  const roleLabel = language === 'es' ? perms.labelEs : perms.labelEn;
  const canSwitchOrManageWorkspaces = !isSuperAdmin && (perms.canManageWorkspaces || workspaces.length > 1);
  const isFounder = isFounderSession || isFounderEmail(user?.email);

  const activePlan = normalizePlan(currentWorkspace.plan);
  const planConfig = SAAS_PLANS[activePlan];
  const subStatus = currentWorkspace.subscriptionStatus || 'trialing';

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!currentWorkspace.trialEndsAt) {
        setTrialDaysLeft(7);
        return;
      }
      const diff = new Date(currentWorkspace.trialEndsAt).getTime() - Date.now();
      setTrialDaysLeft(
        Number.isNaN(diff) ? 7 : Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)))
      );
    }, 0);
    return () => clearTimeout(timer);
  }, [currentWorkspace.trialEndsAt]);

  // Close dropdown menus when clicking outside
  useEffect(() => {
    if (!isWorkspaceMenuOpen && !isProfileMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        isWorkspaceMenuOpen &&
        workspaceMenuRef.current &&
        !workspaceMenuRef.current.contains(target)
      ) {
        setIsWorkspaceMenuOpen(false);
      }
      if (
        isProfileMenuOpen &&
        profileMenuRef.current &&
        !profileMenuRef.current.contains(target)
      ) {
        setIsProfileMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    return () => window.removeEventListener('mousedown', handlePointerDown);
  }, [isWorkspaceMenuOpen, isProfileMenuOpen]);

  // Global shortcut (Cmd+K / Ctrl+K) and Escape handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => {
          if (!prev) {
            setSearchQuery('');
            setSelectedIndex(0);
          }
          return !prev;
        });
      } else if (e.key === 'Escape') {
        if (isCommandPaletteOpen) {
          setIsCommandPaletteOpen(false);
          setSearchQuery('');
        }
        if (isWorkspaceMenuOpen) setIsWorkspaceMenuOpen(false);
        if (isProfileMenuOpen) setIsProfileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCommandPaletteOpen, isWorkspaceMenuOpen, isProfileMenuOpen]);

  const navItems = [
    {
      id: 'accounts',
      tab: 'accounts',
      label: t('nav.accounts'),
      icon: Server,
      desc:
        language === 'es'
          ? 'Casillas SMTP, warmup, límites y auditor DNS'
          : 'SMTP mailboxes, warmup, daily limits & DNS audit',
    },
    {
      id: 'leads',
      tab: 'finder',
      label: t('nav.finder'),
      icon: Users,
      desc:
        language === 'es'
          ? 'Base de prospectos, contexto de origen e importación'
          : 'Prospect list, origin context & CSV import',
    },
    {
      id: 'suppression',
      tab: 'suppression',
      label: t('nav.suppression'),
      icon: ShieldBan,
      desc:
        language === 'es'
          ? 'Lista global de exclusión por email y dominio'
          : 'Global email & domain suppression list',
    },
    {
      id: 'campaigns',
      tab: 'campaigns',
      label: t('nav.campaigns'),
      icon: Mail,
      desc:
        language === 'es'
          ? 'Gestionar secuencias, ventanas horarias y envíos'
          : 'Manage sequences, schedules & outbound outreach',
    },
    {
      id: 'unibox',
      tab: 'unibox',
      label: t('nav.unibox'),
      icon: Inbox,
      desc:
        language === 'es'
          ? 'Bandeja unificada de respuestas y clasificación'
          : 'Unified inbox & reply classification',
    },
    {
      id: 'crm',
      tab: 'crm',
      label: t('nav.crm'),
      icon: Kanban,
      desc:
        language === 'es'
          ? 'Pipeline y flujo de tratos comerciales'
          : 'Sales pipeline & dealflow kanban',
    },
    {
      id: 'analytics',
      tab: 'analytics',
      label: t('nav.analytics'),
      icon: BarChart3,
      desc:
        language === 'es'
          ? 'Métricas de aperturas, respuestas y entregabilidad'
          : 'Open rates, replies & deliverability metrics',
    },
    {
      id: 'team',
      tab: 'team',
      label: t('nav.team'),
      icon: Users,
      desc:
        language === 'es'
          ? 'Usuarios de la agencia y roles (SDR / Cliente)'
          : 'Agency users & role permissions',
    },
    {
      id: 'billing',
      tab: 'billing',
      label: t('nav.billing'),
      icon: CreditCard,
      desc:
        language === 'es'
          ? 'Plan SaaS activo, límites de casillas, Stripe y MercadoPago'
          : 'Active SaaS plan, usage limits, Stripe & MercadoPago',
    },
    {
      id: 'backoffice',
      tab: 'backoffice',
      label: t('nav.backoffice'),
      icon: ShieldCheck,
      desc:
        language === 'es'
          ? 'Panel Super Admin para dar de alta agencias y planes'
          : 'Super Admin backoffice to onboard agencies & plans',
    },
  ];

  const tabTitles: Record<string, string> = {
    accounts: t('nav.accounts'),
    finder: t('nav.finder'),
    suppression: t('nav.suppression'),
    campaigns: t('nav.campaigns'),
    unibox: t('nav.unibox'),
    crm: t('nav.crm'),
    analytics: t('nav.analytics'),
    team: t('nav.team'),
    billing: t('nav.billing'),
    backoffice: t('nav.backoffice'),
  };
  const currentTabLabel = currentTab ? tabTitles[currentTab] || t('nav.campaigns') : t('nav.campaigns');

  const filteredNavItems = navItems.filter(
    (item) =>
      canAccessTab(userRole, item.tab) &&
      (!searchQuery.trim() ||
        item.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.desc.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const filteredCampaigns = (campaigns || []).filter(
    (c) => !searchQuery.trim() || c.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleTriggerTour = () => {
    onOpenTour?.();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('misender:open-tour'));
    }
  };

  const actionItems = isSuperAdmin
    ? []
    : [
        {
          id: 'action-tour',
          label:
            language === 'es'
              ? 'Iniciar Tour Guiado Interactivo'
              : 'Start Interactive Guided Tour',
          desc:
            language === 'es'
              ? 'Recorrido paso a paso por las 7 estaciones de Sendípides'
              : 'Step-by-step walkthrough across all 7 Sendípides stations',
          icon: Compass,
          onSelect: () => {
            handleTriggerTour();
            setIsCommandPaletteOpen(false);
            setSearchQuery('');
          },
        },
        {
          id: 'action-copilot',
          label:
            language === 'es'
              ? 'Abrir Sendípides Copilot con IA'
              : 'Open Sendípides Copilot AI',
          desc:
            language === 'es'
              ? 'Consultar optimizaciones o crear secuencias'
              : 'Ask optimizations or draft sequences',
          icon: Sparkles,
          onSelect: () => {
            openCopilot();
            setIsCommandPaletteOpen(false);
            setSearchQuery('');
          },
        },
        ...(user && !perms.canManageWorkspaces
          ? []
          : [
              {
                id: 'action-workspace-or-auth',
                label: user
                  ? language === 'es'
                    ? 'Gestionar / Crear Workspaces'
                    : 'Manage / Create Workspaces'
                  : language === 'es'
                    ? 'Iniciar Sesión / Prueba 7 días gratis'
                    : 'Sign In / 7-Day Free Trial',
                desc:
                  language === 'es'
                    ? 'Espacios multi-cliente y configuración de agencia'
                    : 'Multi-client spaces & agency workspace management',
                icon: user ? Building2 : LogIn,
                onSelect: () => {
                  if (user) {
                    setIsWorkspaceManagerOpen(true);
                  } else {
                    openAuthModal('signin');
                  }
                  setIsCommandPaletteOpen(false);
                  setSearchQuery('');
                },
              },
            ]),
      ];

  const filteredActions = actionItems.filter(
    (a) =>
      !searchQuery.trim() ||
      a.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
      a.desc.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const selectableItems = [
    ...filteredNavItems.map((item) => ({
      id: `nav-${item.id}`,
      onSelect: () => {
        if (onNavigate) onNavigate(item.tab);
        setIsCommandPaletteOpen(false);
        setSearchQuery('');
      },
    })),
    ...filteredCampaigns.slice(0, 5).map((camp) => ({
      id: `camp-${camp.id}`,
      onSelect: () => {
        if (onNavigate) onNavigate('campaigns', camp.id);
        setIsCommandPaletteOpen(false);
        setSearchQuery('');
      },
    })),
    ...filteredActions.map((action) => ({
      id: action.id,
      onSelect: action.onSelect,
    })),
  ];

  const workspaceBadgeContent = (
    <>
      <Building2 className="w-3.5 h-3.5 text-[#0D9E59] shrink-0" />
      <span className="text-[#14213D] leading-tight font-semibold max-w-[110px] sm:max-w-[160px] 2xl:max-w-[200px] truncate">
        {currentWorkspace.id
          ? currentWorkspace.name
          : language === 'es'
            ? 'Sin Workspace'
            : 'No Workspace'}
      </span>
    </>
  );

  return (
    <header className="h-14 md:h-12 border-b border-[#D6E2DC] bg-white text-[#14213D] px-3 sm:px-5 flex items-center justify-between gap-3 shrink-0 select-none z-30 min-w-0">
      {/* Left Area: Mobile Menu + Active Module Title + Light Command Palette Trigger */}
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label={language === 'es' ? 'Abrir menú de navegación' : 'Open navigation menu'}
            className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-[#F5F8F6] border border-[#D6E2DC] text-[#14213D] hover:bg-[#ECF2EF] transition cursor-pointer shrink-0"
          >
            <Menu className="w-4 h-4" />
          </button>
        )}

        <span className="text-sm font-semibold text-[#14213D] truncate">
          {isSuperAdmin
            ? language === 'es'
              ? 'Backoffice SaaS'
              : 'SaaS Backoffice'
            : currentTabLabel}
        </span>

        {/* Light Command Palette Trigger (⌘K) */}
        <button
          type="button"
          onClick={() => {
            setIsCommandPaletteOpen(true);
            setSearchQuery('');
            setSelectedIndex(0);
          }}
          className="hidden sm:inline-flex items-center gap-2 bg-[#F5F8F6] hover:bg-[#ECF2EF] border border-[#D6E2DC] hover:border-[#0D9E59]/50 rounded-lg px-2.5 py-1 text-xs text-[#475D54] transition cursor-pointer shrink-0"
        >
          <Search className="w-3.5 h-3.5 text-[#6E8279]" />
          <span className="hidden lg:inline">{language === 'es' ? 'Ir a vista o buscar...' : 'Jump to view...'}</span>
          <kbd className="text-[10px] bg-white text-[#475D54] px-1.5 py-0.2 rounded border border-[#D6E2DC] font-mono">
            ⌘K
          </kbd>
        </button>
      </div>

      {/* Right Area: Workspace Switcher & Consolidated Profile Menu */}
      <div className="flex items-center gap-2 shrink-0">
        {!isSuperAdmin && (
          <div ref={workspaceMenuRef} className="relative min-w-0">
            {canSwitchOrManageWorkspaces ? (
              <button
                type="button"
                onClick={() => setIsWorkspaceMenuOpen((prev) => !prev)}
                className="flex items-center gap-2 bg-[#F5F8F6] hover:bg-[#ECF2EF] text-[#14213D] border border-[#D6E2DC] px-2.5 py-1.5 rounded-lg transition text-xs font-semibold cursor-pointer max-w-[180px] sm:max-w-[230px]"
              >
                {workspaceBadgeContent}
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[#475D54] shrink-0 transition-transform ${
                    isWorkspaceMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            ) : (
              <div className="flex items-center gap-2 bg-[#F5F8F6] text-[#14213D] border border-[#D6E2DC] px-2.5 py-1.5 rounded-lg text-xs font-semibold max-w-[180px]">
                {workspaceBadgeContent}
              </div>
            )}

            {/* Workspace Dropdown Menu */}
            {canSwitchOrManageWorkspaces && isWorkspaceMenuOpen && (
              <div className="absolute top-full right-0 mt-2 w-72 bg-white border border-[#D6E2DC] rounded-xl shadow-md p-2 z-50 space-y-1">
                <div className="px-3 py-1.5 text-[10px] font-semibold text-[#475D54] uppercase tracking-wider">
                  {t('topbar.switchWorkspace')}
                </div>
                {workspaces.length === 0 ? (
                  <div className="px-3 py-2.5 text-[11px] text-[#475D54]">
                    {language === 'es'
                      ? 'Aún no creaste Workspaces para clientes de tu agencia.'
                      : 'No client workspaces created yet.'}
                  </div>
                ) : (
                  workspaces.map((ws) => {
                    const wsPlan = SAAS_PLANS[normalizePlan(ws.plan)].name;
                    return (
                      <button
                        key={ws.id}
                        type="button"
                        onClick={() => {
                          onSelectWorkspace(ws);
                          setIsWorkspaceMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs transition cursor-pointer ${
                          currentWorkspace.id === ws.id
                            ? 'bg-[#E6F6EE]/65 text-[#14213D] border border-[#B3E2CA]'
                            : 'text-[#475D54] hover:bg-[#F5F8F6] hover:text-[#14213D] border border-transparent'
                        }`}
                      >
                        <div className="text-left truncate pr-2">
                          <div className="font-semibold text-[#14213D] flex items-center gap-1.5">
                            <span className="truncate">{ws.name}</span>
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#ECF2EF] text-[#475D54] border border-[#D6E2DC] font-mono shrink-0">
                              {wsPlan}
                            </span>
                          </div>
                          <div className="text-[10px] text-[#475D54]">{ws.clientName}</div>
                        </div>
                        {currentWorkspace.id === ws.id && (
                          <Check className="w-4 h-4 text-[#0D9E59] shrink-0" />
                        )}
                      </button>
                    );
                  })
                )}

                {perms.canManageWorkspaces ? (
                  <div className="pt-1.5 border-t border-[#D6E2DC]">
                    <button
                      type="button"
                      onClick={() => {
                        setIsWorkspaceMenuOpen(false);
                        setIsWorkspaceManagerOpen(true);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-[#14213D] hover:bg-[#ECF2EF] rounded-lg transition cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>
                        {language === 'es'
                          ? 'Gestionar Espacios de Trabajo...'
                          : 'Manage Workspaces...'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="pt-2 px-3 py-1.5 border-t border-[#D6E2DC] text-[10px] text-[#475D54]">
                    {language === 'es'
                      ? 'Solo el Admin de la Agencia crea Workspaces.'
                      : 'Only Agency Admins manage workspaces.'}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Auth / Sign In Button when unauthenticated */}
        {!user && (
          <button
            type="button"
            onClick={() => openAuthModal('signin')}
            title={language === 'es' ? 'Iniciar Sesión / Registro' : 'Sign In / Sign Up'}
            className="flex items-center gap-1 bg-[#ECF2EF] hover:bg-[#E6F6EE] border border-[#D6E2DC] text-[#14213D] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer shrink-0"
          >
            <LogIn className="w-3.5 h-3.5 text-[#14213D] shrink-0" />
            <span>{language === 'es' ? 'Acceder' : 'Sign In'}</span>
          </button>
        )}

        {/* User Profile / Auth Avatar + Consolidated Account Controls */}
        <div
          ref={profileMenuRef}
          className="relative flex items-center gap-1.5 pl-1.5 border-l border-[#D6E2DC]"
        >
          {user && isFounder && !isFounderEmail(user.email) && (
            <span className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold shrink-0">
              {roleLabel}
            </span>
          )}

          <button
            type="button"
            onClick={() => setIsProfileMenuOpen((prev) => !prev)}
            title={
              user
                ? `${user.fullName || user.email} (${user.email})`
                : `${profile.name} (${profile.role}) - ${profile.initials}`
            }
            className="w-8 h-8 rounded-lg bg-[#14213D] hover:bg-[#1D2F54] border border-[#14213D] flex items-center justify-center text-white font-bold text-xs transition cursor-pointer"
          >
            {user ? user.avatarInitials : profile.initials}
          </button>

          {isProfileMenuOpen && (
            <div className="absolute right-0 top-full mt-2 w-72 bg-white border border-[#D6E2DC] rounded-xl shadow-md p-3.5 z-50 space-y-2.5 text-[#14213D]">
              <div className="border-b border-[#D6E2DC] pb-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-[#14213D] text-xs truncate max-w-[140px]">
                    {user ? user.fullName || user.email : profile.name}
                  </div>
                  <span
                    className={`text-[9px] px-1.5 py-0.5 rounded uppercase font-semibold shrink-0 border ${
                      userRole === 'super_admin'
                        ? 'bg-[#14213D] text-white border-[#14213D]'
                        : userRole === 'admin'
                          ? 'bg-[#E6F6EE] text-[#143326] border-[#B3E2CA]'
                          : userRole === 'campaign_manager'
                            ? 'bg-[#ECF2EF] text-[#14213D] border-[#D6E2DC]'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {roleLabel}
                  </span>
                </div>
                <div className="text-[11px] text-[#475D54] font-mono truncate mt-0.5">
                  {user ? user.email : profile.email}
                </div>
                <div className="text-[10px] text-[#475D54] mt-1 flex items-center justify-between gap-2">
                  <span className="truncate">
                    {isSuperAdmin
                      ? language === 'es'
                        ? 'Plataforma Global SaaS'
                        : 'Global SaaS Platform'
                      : currentWorkspace.name || (language === 'es' ? 'Sin Workspace' : 'No Workspace')}
                  </span>
                  {!isSuperAdmin && Boolean(currentWorkspace.id) && (
                    <span className="font-mono tabular-nums font-semibold text-[#143326] shrink-0">
                      {planConfig.name} ·{' '}
                      {subStatus === 'trialing'
                        ? `Trial ${trialDaysLeft}d`
                        : subStatus === 'active'
                          ? language === 'es'
                            ? 'Activo'
                            : 'Active'
                          : subStatus}
                    </span>
                  )}
                </div>
              </div>

              {/* Language & Credits row (moved cleanly from topbar) */}
              <div className="flex items-center justify-between gap-2 py-1 border-b border-[#D6E2DC]">
                {!isSuperAdmin && Boolean(currentWorkspace.id) ? (
                  <div className="text-[11px] text-[#475D54]">
                    <span>{t('common.credits')}: </span>
                    <span className="font-mono tabular-nums font-semibold text-[#14213D]">
                      {currentWorkspace.credits.toLocaleString()}
                    </span>
                  </div>
                ) : (
                  <span className="text-[11px] text-[#475D54]">{t('common.language')}</span>
                )}
                <LanguageToggle />
              </div>

              {!isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    handleTriggerTour();
                  }}
                  className="w-full flex items-center justify-center gap-2 bg-[#F5F8F6] hover:bg-[#ECF2EF] text-[#14213D] border border-[#D6E2DC] rounded-lg py-2 text-xs font-semibold transition cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5 text-[#0D9E59]" />
                  <span>{language === 'es' ? 'Tour guiado (7 estaciones)' : 'Guided tour (7 stations)'}</span>
                </button>
              )}

              {!user ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    openAuthModal('signin');
                  }}
                  className="w-full flex items-center justify-center gap-2 bg-[#14213D] hover:bg-[#1D2F54] text-white rounded-lg py-2 text-xs font-semibold transition cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>
                    {language === 'es'
                      ? 'Iniciar Sesión / Crear Cuenta'
                      : 'Sign In / Create Account'}
                  </span>
                </button>
              ) : (
                <>
                  {perms.canAccessBackoffice && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileMenuOpen(false);
                        onNavigate?.('backoffice');
                      }}
                      className="w-full flex items-center justify-center gap-2 bg-[#14213D] hover:bg-[#1D2F54] text-white rounded-lg py-2 text-xs font-semibold transition cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-[#5EE8A5]" />
                      <span>
                        {language === 'es'
                          ? 'Backoffice SaaS (Agencias)'
                          : 'Founder Backoffice'}
                      </span>
                    </button>
                  )}

                  {!isSuperAdmin && perms.canManageTeam && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileMenuOpen(false);
                        onNavigate?.('team');
                      }}
                      className="w-full flex items-center justify-center gap-2 bg-[#F5F8F6] hover:bg-[#ECF2EF] text-[#14213D] border border-[#D6E2DC] rounded-lg py-2 text-xs font-semibold transition cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5 text-[#14213D]" />
                      <span>
                        {language === 'es' ? 'Mi Equipo y Usuarios' : 'Team & Users'}
                      </span>
                    </button>
                  )}

                  {!isSuperAdmin && perms.canManageWorkspaces && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileMenuOpen(false);
                        setIsWorkspaceManagerOpen(true);
                      }}
                      className="w-full flex items-center justify-center gap-2 bg-[#F5F8F6] hover:bg-[#ECF2EF] text-[#14213D] border border-[#D6E2DC] rounded-lg py-2 text-xs font-semibold transition cursor-pointer"
                    >
                      <Building2 className="w-3.5 h-3.5 text-[#475D54]" />
                      <span>
                        {language === 'es'
                          ? 'Gestionar Workspaces'
                          : 'Manage Workspaces'}
                      </span>
                    </button>
                  )}
                </>
              )}

              {!isSuperAdmin && perms.canManageBilling && (
                <button
                  type="button"
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    onNavigate?.('billing');
                  }}
                  className="w-full flex items-center justify-center gap-2 bg-[#F5F8F6] hover:bg-[#ECF2EF] text-[#14213D] border border-[#D6E2DC] rounded-lg py-2 text-xs font-semibold transition cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5 text-[#475D54]" />
                  <span>
                    {language === 'es' ? 'Facturación y Planes' : 'Billing & Plans'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setIsProfileMenuOpen(false);
                  setIsProfileModalOpen(true);
                }}
                className="w-full flex items-center justify-center gap-2 bg-[#F5F8F6] hover:bg-[#ECF2EF] text-[#14213D] border border-[#D6E2DC] rounded-lg py-2 text-xs font-semibold transition cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 text-[#475D54]" />
                <span>
                  {language === 'es' ? 'Mi Perfil y Permisos' : 'My Profile & Role'}
                </span>
              </button>

              {/* Post-login Role Switcher reserved exclusively for Founder session */}
              {user && isFounder && (
                <div className="pt-2 border-t border-[#D6E2DC] space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#475D54]">
                    {language === 'es'
                      ? 'Vista de Rol (Modo Fundador)'
                      : 'Preview Role (Founder Mode)'}
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      ['super_admin', 'admin', 'campaign_manager', 'viewer'] as UserRole[]
                    ).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => {
                          if (r === 'super_admin' && !isFounderEmail(user.email)) {
                            setIsProfileMenuOpen(false);
                            void restoreFounderSession();
                          } else {
                            switchRole(r);
                          }
                        }}
                        className={`px-2 py-1 rounded-lg text-[10px] font-semibold border transition cursor-pointer truncate ${
                          userRole === r
                            ? 'bg-[#14213D] text-white border-[#14213D]'
                            : 'bg-[#F5F8F6] text-[#475D54] border-[#D6E2DC] hover:text-[#14213D] hover:bg-[#ECF2EF]'
                        }`}
                      >
                        {language === 'es'
                          ? ROLE_PERMISSIONS[r].labelEs
                          : ROLE_PERMISSIONS[r].labelEn}
                      </button>
                    ))}
                  </div>
                  {!isFounderEmail(user.email) && isFounderSession && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileMenuOpen(false);
                        void restoreFounderSession();
                      }}
                      className="w-full flex items-center justify-center gap-1.5 bg-[#E6F6EE] hover:bg-[#B3E2CA]/55 text-[#14213D] border border-[#6E8279]/50 rounded-lg py-1.5 px-2 text-[11px] font-semibold transition cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3 shrink-0" />
                      <span>
                        {language === 'es'
                          ? 'Volver a mi cuenta Super Admin'
                          : 'Return to Super Admin account'}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {user && (
                <button
                  type="button"
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    signOut();
                  }}
                  className="w-full flex items-center justify-center gap-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg py-2 text-xs font-semibold transition cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{language === 'es' ? 'Cerrar Sesión' : 'Sign Out'}</span>
                </button>
              )}

              <div className="pt-2 border-t border-[#D6E2DC] flex items-center justify-between text-[10px] text-[#6E8279]">
                <span className="font-brand font-bold text-[#143326]">sendípides</span>
                <a
                  href="https://www.vectrasystems.com.ar"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono hover:text-[#14213D] hover:underline"
                >
                  Vectra Systems
                </a>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Admin Profile Edit Modal */}
      <AdminProfileModal />

      {/* Workspace Management Modal */}
      <WorkspaceManagerModal
        isOpen={isWorkspaceManagerOpen}
        onClose={() => setIsWorkspaceManagerOpen(false)}
        workspaces={workspaces}
        currentWorkspace={currentWorkspace}
        onSelectWorkspace={onSelectWorkspace}
        onUpdateWorkspaces={(updated) => {
          if (onUpdateWorkspaces) {
            onUpdateWorkspaces(updated);
          }
        }}
      />

      {/* Command Palette Modal (⌘K / Ctrl+K) */}
      {isCommandPaletteOpen && (
        <div
          onClick={() => {
            setIsCommandPaletteOpen(false);
            setSearchQuery('');
          }}
          className="fixed inset-0 z-50 flex items-start justify-center pt-20 p-4 bg-black/75"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-[#D6E2DC] text-[#14213D] rounded-2xl w-full max-w-xl overflow-hidden shadow-md flex flex-col"
          >
            {/* Search Input */}
            <div className="px-4 py-3.5 border-b border-[#D6E2DC] flex items-center gap-3 bg-[#F5F8F6]">
              <Search className="w-4 h-4 text-[#475D54] shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSelectedIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (selectableItems.length > 0) {
                      setSelectedIndex((prev) => (prev + 1) % selectableItems.length);
                    }
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    if (selectableItems.length > 0) {
                      setSelectedIndex(
                        (prev) => (prev - 1 + selectableItems.length) % selectableItems.length
                      );
                    }
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    if (selectableItems[selectedIndex]) {
                      selectableItems[selectedIndex].onSelect();
                    }
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setIsCommandPaletteOpen(false);
                    setSearchQuery('');
                  }
                }}
                placeholder={
                  language === 'es'
                    ? 'Escribe o busca una vista (Campañas, Leads, Casillas, Unibox, CRM, Calentamiento)...'
                    : 'Type or search a view (Campaigns, Leads, Mailboxes, Unibox, CRM, Warmup)...'
                }
                className="flex-1 bg-transparent text-sm text-[#14213D] placeholder-[#475D54]/70 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setIsCommandPaletteOpen(false);
                  setSearchQuery('');
                }}
                className="text-[#475D54] hover:text-[#14213D] p-1 rounded-lg hover:bg-[#ECF2EF] transition cursor-pointer"
              >
                <kbd className="text-[10px] text-[#475D54] bg-white px-1.5 py-0.5 rounded border border-[#D6E2DC] font-mono">
                  ESC
                </kbd>
              </button>
            </div>

            {/* Results List */}
            <div className="max-h-96 overflow-y-auto p-2 space-y-3">
              {selectableItems.length === 0 ? (
                <div className="py-12 text-center text-[#475D54] text-xs">
                  <Search className="w-6 h-6 mx-auto mb-2 text-[#6E8279]" />
                  <p className="font-medium text-[#14213D]">
                    {language === 'es'
                      ? 'No se encontraron vistas ni comandos'
                      : 'No views or commands found'}
                  </p>
                  <p className="text-[11px] text-[#475D54] mt-1 font-mono">
                    &quot;{searchQuery}&quot;
                  </p>
                </div>
              ) : (
                <>
                  {/* Navigation Items */}
                  {filteredNavItems.length > 0 && (
                    <div className="space-y-1">
                      <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#475D54]">
                        {language === 'es' ? 'Vistas Principales' : 'Main Views'}
                      </div>
                      {filteredNavItems.map((item, idx) => {
                        const Icon = item.icon;
                        const isSelected = selectedIndex === idx;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onMouseEnter={() => setSelectedIndex(idx)}
                            onClick={() => {
                              if (onNavigate) onNavigate(item.tab);
                              setIsCommandPaletteOpen(false);
                              setSearchQuery('');
                            }}
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition cursor-pointer ${
                              isSelected
                                ? 'bg-[#E6F6EE]/65 border border-[#B3E2CA] text-[#14213D]'
                                : 'hover:bg-[#F5F8F6] text-[#475D54] border border-transparent'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <div
                                className={`w-7 h-7 rounded-lg flex items-center justify-center transition ${
                                  isSelected
                                    ? 'bg-[#14213D] text-white'
                                    : 'bg-[#ECF2EF] text-[#14213D] border border-[#D6E2DC]'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5" />
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-[#14213D]">
                                  {item.label}
                                </div>
                                <div className="text-[11px] text-[#475D54]">{item.desc}</div>
                              </div>
                            </div>
                            <span
                              className={`text-[10px] font-mono px-1.5 py-0.5 rounded-lg ${
                                isSelected
                                  ? 'bg-[#14213D] text-white font-semibold'
                                  : 'text-[#475D54]'
                              }`}
                            >
                              {language === 'es' ? 'Ir a vista ↵' : 'Go to view ↵'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Campaigns */}
                  {filteredCampaigns.length > 0 && (
                    <div className="space-y-1 pt-1 border-t border-[#D6E2DC]">
                      <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#475D54]">
                        {language === 'es' ? 'Campañas' : 'Campaigns'}
                      </div>
                      {filteredCampaigns.slice(0, 5).map((camp, idx) => {
                        const itemIdx = filteredNavItems.length + idx;
                        const isSelected = selectedIndex === itemIdx;
                        return (
                          <button
                            key={camp.id}
                            type="button"
                            onMouseEnter={() => setSelectedIndex(itemIdx)}
                            onClick={() => {
                              if (onNavigate) onNavigate('campaigns', camp.id);
                              setIsCommandPaletteOpen(false);
                              setSearchQuery('');
                            }}
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition cursor-pointer ${
                              isSelected
                                ? 'bg-[#E6F6EE]/65 border border-[#B3E2CA] text-[#14213D]'
                                : 'hover:bg-[#F5F8F6] text-[#475D54] border border-transparent'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <div
                                className={`w-7 h-7 rounded-lg flex items-center justify-center transition ${
                                  isSelected
                                    ? 'bg-[#14213D] text-white'
                                    : 'bg-[#E6F6EE] text-[#14213D] border border-[#B3E2CA]'
                                }`}
                              >
                                <Mail className="w-3.5 h-3.5" />
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-[#14213D]">
                                  {camp.name}
                                </div>
                                <div className="text-[10px] text-[#475D54] font-mono tabular-nums">
                                  {camp.status} • {camp.steps.length}{' '}
                                  {language === 'es' ? 'pasos' : 'steps'}
                                </div>
                              </div>
                            </div>
                            <span
                              className={`text-[10px] font-mono px-1.5 py-0.5 rounded-lg ${
                                isSelected
                                  ? 'bg-[#14213D] text-white font-semibold'
                                  : 'text-[#475D54]'
                              }`}
                            >
                              {language === 'es' ? 'Abrir ↵' : 'Open ↵'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Actions */}
                  {filteredActions.length > 0 && (
                    <div className="space-y-1 pt-1 border-t border-[#D6E2DC]">
                      <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#475D54]">
                        {language === 'es' ? 'Acciones' : 'Actions'}
                      </div>
                      {filteredActions.map((action, idx) => {
                        const itemIdx =
                          filteredNavItems.length +
                          filteredCampaigns.slice(0, 5).length +
                          idx;
                        const isSelected = selectedIndex === itemIdx;
                        const Icon = action.icon;
                        return (
                          <button
                            key={action.id}
                            type="button"
                            onMouseEnter={() => setSelectedIndex(itemIdx)}
                            onClick={() => action.onSelect()}
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition cursor-pointer ${
                              isSelected
                                ? 'bg-[#E6F6EE]/65 border border-[#B3E2CA] text-[#14213D]'
                                : 'hover:bg-[#F5F8F6] text-[#475D54] border border-transparent'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <div
                                className={`w-7 h-7 rounded-lg flex items-center justify-center transition ${
                                  isSelected
                                    ? 'bg-[#14213D] text-white'
                                    : 'bg-[#ECF2EF] text-[#14213D] border border-[#D6E2DC]'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5" />
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-[#14213D]">
                                  {action.label}
                                </div>
                                <div className="text-[11px] text-[#475D54]">{action.desc}</div>
                              </div>
                            </div>
                            <span
                              className={`text-[10px] font-mono px-1.5 py-0.5 rounded-lg ${
                                isSelected
                                  ? 'bg-[#14213D] text-white font-semibold'
                                  : 'text-[#475D54]'
                              }`}
                            >
                              {language === 'es' ? 'Acción ↵' : 'Action ↵'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer */}
            <div className="px-4 py-2 bg-[#F5F8F6] border-t border-[#D6E2DC] flex items-center justify-between text-[11px] text-[#475D54] font-mono">
              <span className="flex items-center gap-2">
                <span>↑↓ {language === 'es' ? 'Navegar' : 'Navigate'}</span>
                <span>•</span>
                <span>↵ {language === 'es' ? 'Seleccionar' : 'Select'}</span>
                <span>•</span>
                <span>ESC {language === 'es' ? 'Cerrar' : 'Close'}</span>
              </span>
              <span>
                <span className="font-brand font-bold text-[#143326]">sendípides</span> Command v2.0
              </span>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
