'use client';

import React, { useState, useEffect } from 'react';
import {
  Users,
  ShieldBan,
  Mail,
  Send,
  Inbox,
  Kanban,
  BarChart3,
  Bot,
  PanelLeftClose,
  PanelLeftOpen,
  CreditCard,
  ShieldCheck,
  LogOut,
  X,
} from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { AppTab, SenderAccount, canAccessTab, normalizeRole } from '@/types';
import { BrandMark, BrandWordmark } from '@/components/ui/BrandMark';

interface SidebarProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  openCopilot: () => void;
  isCopilotOpen: boolean;
  unreadCount?: number;
  accounts?: SenderAccount[];
  workspacePlanLabel?: string;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

interface SidebarNavItem {
  id: AppTab;
  group: 'operations' | 'tracking' | 'administration';
  label: string;
  icon: React.ElementType;
  count?: number;
}

export default function Sidebar({
  currentTab,
  setCurrentTab,
  openCopilot,
  isCopilotOpen,
  unreadCount = 0,
  accounts = [],
  workspacePlanLabel,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const { t, language } = useLanguage();
  const { user, signOut } = useAuth();
  const [isCollapsed, setIsCollapsed] = useState(false);

  const userRole = normalizeRole(user?.role);
  const isSuperAdmin = userRole === 'super_admin';

  useEffect(() => {
    Promise.resolve().then(() => {
      try {
        const saved = localStorage.getItem('misender_sidebar_collapsed');
        if (saved === 'true') {
          setIsCollapsed(true);
        }
      } catch {}
    });
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseMobile?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const toggleCollapsed = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('misender_sidebar_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  // Navigation items ordered in operational workflow: Cuentas -> Contactos -> Supresión -> Secuencias -> Bandeja | Seguimiento | Administración
  const navItems: SidebarNavItem[] = [
    { id: 'accounts', group: 'operations', label: t('nav.accounts'), icon: Mail },
    { id: 'finder', group: 'operations', label: t('nav.finder'), icon: Users },
    { id: 'suppression', group: 'operations', label: t('nav.suppression'), icon: ShieldBan },
    { id: 'campaigns', group: 'operations', label: t('nav.campaigns'), icon: Send },
    { id: 'unibox', group: 'operations', label: t('nav.unibox'), icon: Inbox, count: unreadCount },
    { id: 'crm', group: 'tracking', label: t('nav.crm'), icon: Kanban },
    { id: 'analytics', group: 'tracking', label: t('nav.analytics'), icon: BarChart3 },
    { id: 'team', group: 'administration', label: t('nav.team'), icon: Users },
    { id: 'billing', group: 'administration', label: t('nav.billing'), icon: CreditCard },
    { id: 'backoffice', group: 'administration', label: t('nav.backoffice'), icon: ShieldCheck },
  ];

  const visibleItems = navItems.filter((item) => canAccessTab(userRole, item.id));
  const operationsItems = visibleItems.filter((item) => item.group === 'operations');
  const trackingItems = visibleItems.filter((item) => item.group === 'tracking');
  const administrationItems = visibleItems.filter((item) => item.group === 'administration');

  const errorAccountsCount = accounts.filter(
    (a) => a.status === 'error' || Boolean(a.pausedReason)
  ).length;
  const readyAccountsCount = accounts.filter(
    (a) => (a.status === 'active' || a.status === 'warmup' || !a.status) && !a.pausedReason
  ).length;

  const accountStatusSummary = isSuperAdmin
    ? {
        dotClass: 'bg-[#0D9E59]',
        label: language === 'es' ? 'Backoffice SaaS' : 'SaaS Backoffice',
        detail: language === 'es' ? 'Agencias y suscripciones' : 'Agencies & plans',
      }
    : accounts.length === 0
      ? {
          dotClass: 'bg-[#94A6B8]',
          label: language === 'es' ? 'Sin casillas conectadas' : 'No mailboxes connected',
          detail: language === 'es' ? 'Conecta una cuenta para enviar' : 'Connect a mailbox to dispatch',
        }
      : errorAccountsCount > 0
        ? {
            dotClass: 'bg-rose-500',
            label:
              language === 'es'
                ? `${errorAccountsCount} casilla(s) con alerta`
                : `${errorAccountsCount} mailbox(es) with alerts`,
            detail:
              readyAccountsCount > 0
                ? language === 'es'
                  ? `${readyAccountsCount} activa(s)`
                  : `${readyAccountsCount} ready`
                : language === 'es'
                  ? 'Revisar estado DNS/SMTP'
                  : 'Check DNS/SMTP status',
          }
        : readyAccountsCount > 0
          ? {
              dotClass: 'bg-[#0D9E59]',
              label:
                language === 'es'
                  ? `${readyAccountsCount} casilla(s) lista(s)`
                  : `${readyAccountsCount} mailbox(es) ready`,
              detail:
                language === 'es'
                  ? `${accounts.length} configurada(s)`
                  : `${accounts.length} configured`,
            }
          : {
              dotClass: 'bg-amber-500',
              label: language === 'es' ? 'Casillas en pausa' : 'Mailboxes paused',
              detail:
                language === 'es'
                  ? `${accounts.length} pausada(s)`
                  : `${accounts.length} paused`,
            };

  const handleSelectNav = (tab: AppTab) => {
    setCurrentTab(tab);
    onCloseMobile?.();
  };

  const handleOpenCopilot = () => {
    openCopilot();
    onCloseMobile?.();
  };

  const renderSidebarContent = (isDrawer: boolean) => {
    const collapsed = !isDrawer && isCollapsed;

    const renderNavItem = (item: SidebarNavItem) => {
      const Icon = item.icon;
      const active = currentTab === item.id;

      if (collapsed) {
        return (
          <div key={item.id} className="relative group flex justify-center">
            <button
              type="button"
              onClick={() => handleSelectNav(item.id)}
              className={`w-10 h-10 flex items-center justify-center rounded-lg transition-all relative cursor-pointer ${
                active
                  ? 'bg-[#0D9E59] text-white shadow-sm'
                  : 'text-[#94A6B8] hover:text-white hover:bg-white/8'
              }`}
              title={item.label}
              aria-label={item.label}
            >
              <Icon className="w-4 h-4" />
              {item.count !== undefined && item.count > 0 && (
                <span
                  className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ${
                    active ? 'bg-white' : 'bg-[#0D9E59]'
                  }`}
                />
              )}
            </button>
          </div>
        );
      }

      return (
        <button
          key={item.id}
          type="button"
          onClick={() => handleSelectNav(item.id)}
          className={`w-full flex items-center gap-3 px-3 py-2 min-h-[44px] md:min-h-0 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
            active
              ? 'bg-[#0D9E59]/18 text-white border border-[#0D9E59]/45'
              : 'border border-transparent text-[#94A6B8] hover:text-white hover:bg-white/8'
          }`}
        >
          <Icon
            className={`w-4 h-4 shrink-0 ${
              active
                ? 'text-[#2DD484]'
                : item.id === 'backoffice'
                  ? 'text-[#2DD484]'
                  : 'text-[#94A6B8]'
            }`}
          />
          <span className="truncate">{item.label}</span>

          {item.count !== undefined && item.count > 0 && (
            <span className="ml-auto text-[10px] bg-[#0D9E59] text-white border border-[#2DD484]/40 px-1.5 py-0.5 rounded-lg font-mono tabular-nums font-bold shrink-0">
              {item.count}
            </span>
          )}
        </button>
      );
    };

    return (
      <>
        <div className="min-h-0 flex-1 flex flex-col overflow-hidden">
          {/* Brand Header */}
          <div
            className={`h-14 md:h-12 flex items-center ${
              collapsed ? 'justify-center gap-1 px-1.5' : 'justify-between px-4'
            } border-b border-white/10 shrink-0`}
          >
            {!collapsed ? (
              <>
                <div className="flex items-center gap-2.5 min-w-0">
                  <BrandMark size="sm" variant="on-dark" />
                  <div className="truncate flex items-baseline gap-2">
                    <BrandWordmark tone="light" className="text-sm leading-none" />
                    {workspacePlanLabel && !isSuperAdmin && (
                      <span className="text-[10px] font-mono text-[#94A6B8] truncate">
                        {workspacePlanLabel}
                      </span>
                    )}
                  </div>
                </div>

                {isDrawer ? (
                  <button
                    type="button"
                    onClick={() => onCloseMobile?.()}
                    aria-label={language === 'es' ? 'Cerrar menú' : 'Close menu'}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#94A6B8] hover:text-white hover:bg-white/10 transition cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={toggleCollapsed}
                    className="p-1.5 rounded-lg text-[#94A6B8] hover:text-white hover:bg-white/10 transition cursor-pointer"
                    title={language === 'es' ? 'Replegar menú' : 'Collapse sidebar'}
                  >
                    <PanelLeftClose className="w-4 h-4" />
                  </button>
                )}
              </>
            ) : (
              <div className="flex items-center justify-center gap-1">
                <BrandMark size="sm" variant="on-dark" />
                <button
                  type="button"
                  onClick={toggleCollapsed}
                  className="w-6 h-7 rounded-md hover:bg-white/10 text-[#94A6B8] hover:text-[#2DD484] flex items-center justify-center transition cursor-pointer"
                  title={language === 'es' ? 'Desplegar menú' : 'Expand sidebar'}
                  aria-label={language === 'es' ? 'Desplegar menú' : 'Expand sidebar'}
                >
                  <PanelLeftOpen className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Dynamic Navigation Items */}
          <nav className="p-2.5 space-y-3 overflow-y-auto overflow-x-hidden flex-1">
            {operationsItems.length > 0 && (
              <div className="space-y-1">
                {!collapsed && (
                  <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#94A6B8]/80">
                    {t('nav.groupOperations')}
                  </div>
                )}
                {operationsItems.map(renderNavItem)}
              </div>
            )}

            {trackingItems.length > 0 && (
              <div className="pt-3 border-t border-white/10 space-y-1">
                {!collapsed && (
                  <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#94A6B8]/80">
                    {t('nav.groupTracking')}
                  </div>
                )}
                {trackingItems.map(renderNavItem)}
              </div>
            )}

            {administrationItems.length > 0 && (
              <div className="pt-3 border-t border-white/10 space-y-1">
                {!collapsed && (
                  <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#94A6B8]/80">
                    {t('nav.groupAdmin')}
                  </div>
                )}
                {administrationItems.map(renderNavItem)}
              </div>
            )}
          </nav>
        </div>

        {/* Footer Area: Copilot (Operational roles), Engine Health & Sign Out */}
        <div className={`${collapsed ? 'p-2' : 'p-3'} border-t border-white/10 space-y-2 shrink-0`}>
          {collapsed ? (
            <div className="flex flex-col items-center space-y-2">
              {!isSuperAdmin && (
                <button
                  type="button"
                  onClick={handleOpenCopilot}
                  className={`w-10 h-10 rounded-lg flex items-center justify-center border transition cursor-pointer ${
                    isCopilotOpen
                      ? 'bg-[#0D9E59] text-white border-[#2DD484]/50'
                      : 'bg-[#0D9E59]/15 hover:bg-[#0D9E59]/25 text-[#5EE8A5] border-[#0D9E59]/35'
                  }`}
                  title={t('nav.copilot')}
                >
                  <Bot className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => handleSelectNav(isSuperAdmin ? 'backoffice' : 'accounts')}
                className="w-10 h-10 rounded-lg border border-white/10 hover:bg-white/10 flex items-center justify-center transition cursor-pointer"
                title={`${accountStatusSummary.label} — ${accountStatusSummary.detail}`}
                aria-label={accountStatusSummary.label}
              >
                <span className={`w-2.5 h-2.5 rounded-full ${accountStatusSummary.dotClass}`} />
              </button>

              {user && (
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="w-10 h-10 rounded-lg flex items-center justify-center text-[#94A6B8] hover:text-white hover:bg-white/10 transition cursor-pointer"
                  title={language === 'es' ? 'Cerrar Sesión' : 'Sign Out'}
                >
                  <LogOut className="w-4 h-4" />
                </button>
              )}
            </div>
          ) : (
            <>
              {!isSuperAdmin && (
                <button
                  type="button"
                  onClick={handleOpenCopilot}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition border cursor-pointer ${
                    isCopilotOpen
                      ? 'bg-[#0D9E59]/28 text-white border-[#2DD484]/60'
                      : 'bg-[#0D9E59]/15 hover:bg-[#0D9E59]/25 text-[#A7F3D0] border-[#0D9E59]/35'
                  }`}
                >
                  <Bot className="w-4 h-4 text-[#2DD484] shrink-0" />
                  <span>{t('nav.copilot')}</span>
                </button>
              )}

              <div className="px-2.5 py-2 rounded-lg border border-white/10 text-left">
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${accountStatusSummary.dotClass}`} />
                  <span className="text-[11px] font-semibold text-white truncate">
                    {accountStatusSummary.label}
                  </span>
                </div>
                <p className="text-[10px] text-[#94A6B8] mt-0.5 truncate">
                  {accountStatusSummary.detail}
                </p>
              </div>

              {user && (
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#94A6B8] hover:text-white hover:bg-white/8 transition cursor-pointer"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  <span>{language === 'es' ? 'Cerrar Sesión' : 'Sign Out'}</span>
                </button>
              )}
            </>
          )}
        </div>
      </>
    );
  };

  return (
    <>
      <aside
        className={`hidden md:flex ${
          isCollapsed ? 'w-16' : 'w-60'
        } bg-[#14213D] text-white border-r border-[#0D162B] flex-col justify-between shrink-0 h-screen sticky top-0 select-none transition-all duration-300 ease-in-out z-20`}
      >
        {renderSidebarContent(false)}
      </aside>

      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            aria-hidden="true"
            onClick={() => onCloseMobile?.()}
            className="fixed inset-0 bg-black/75"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={language === 'es' ? 'Navegación principal' : 'Main navigation'}
            className="relative z-10 w-72 max-w-[85vw] bg-[#14213D] text-white border-r border-[#0D162B] flex flex-col justify-between h-full shadow-md"
          >
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
