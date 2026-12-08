'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Plus, Eye } from 'lucide-react';
import Topbar from '@/components/Topbar';
import Sidebar from '@/components/Sidebar';
import LeadFinderView from '@/components/LeadFinderView';
import SuppressionView from '@/components/SuppressionView';
import AccountsView from '@/components/AccountsView';
import CampaignEditor from '@/components/CampaignEditor';
import CampaignsListView from '@/components/CampaignsListView';
import CreateCampaignModal from '@/components/CreateCampaignModal';
import UniboxView from '@/components/UniboxView';
import CrmView from '@/components/CrmView';
import AnalyticsView from '@/components/AnalyticsView';
import CopilotDrawer from '@/components/CopilotDrawer';
import BillingView from '@/components/BillingView';
import AuthModal from '@/components/AuthModal';
import GuidedTourModal from '@/components/GuidedTourModal';
import OnboardingChecklist from '@/components/OnboardingChecklist';
import LoginGateView from '@/components/LoginGateView';
import TeamManagementView from '@/components/TeamManagementView';
import FounderBackofficeView from '@/components/FounderBackofficeView';
import {
  AppTab,
  Campaign,
  EmailThread,
  Lead,
  SenderAccount,
  UserRole,
  ROLE_PERMISSIONS,
  SAAS_PLANS,
  canAccessTab,
  getDefaultTabForRole,
  normalizePlan,
  normalizeRole,
} from '@/types';
import { useLanguage } from '@/context/LanguageContext';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { useFeedback } from '@/context/FeedbackContext';
import {
  getEligibleLeadsForDispatch,
  getMissingMarketReviewCountries,
} from '@/core/services/MarketReviewGuard';

function HomeContent() {
  const { language } = useLanguage();
  const { showToast } = useFeedback();
  const {
    user,
    loading: authLoading,
    visibleWorkspaces,
    currentWorkspace,
    switchWorkspace,
    updateWorkspaces,
    refreshWorkspaces,
    openAuthModal,
  } = useAuth();
  const [currentTab, setCurrentTab] = useState<string>('campaigns');

  const userRole: UserRole = normalizeRole(user?.role);
  const rolePerms = ROLE_PERMISSIONS[userRole];
  const defaultTab = getDefaultTabForRole(userRole);
  const effectiveTab = canAccessTab(userRole, currentTab) ? currentTab : defaultTab;
  const [campaignViewMode, setCampaignViewMode] = useState<'list' | 'detail'>('list');
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [allCampaigns, setAllCampaigns] = useState<Campaign[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [accounts, setAccounts] = useState<SenderAccount[]>([]);
  const [uniboxUnreadCount, setUniboxUnreadCount] = useState<number>(0);
  const [isCopilotOpen, setIsCopilotOpen] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isCreateCampaignModalOpen, setIsCreateCampaignModalOpen] = useState(false);
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadedWorkspaceId, setLoadedWorkspaceId] = useState<string | null>(null);
  const hasMountedTabSync = useRef(false);
  const currentWorkspaceIdRef = useRef<string>(currentWorkspace.id);

  const fetchInitialData = useCallback(async () => {
    const targetWsId = currentWorkspace.id;
    if (!targetWsId || userRole === 'super_admin') {
      setAllCampaigns([]);
      setCampaign(null);
      setLeads([]);
      setAccounts([]);
      setLoadedWorkspaceId(targetWsId);
      setLoading(false);
      return;
    }

    const wsId = encodeURIComponent(targetWsId);
    try {
      const [campRes, leadsRes, accRes] = await Promise.all([
        fetch(`/api/campaigns?workspaceId=${wsId}`),
        fetch(`/api/leads?workspaceId=${wsId}`),
        fetch(`/api/accounts?workspaceId=${wsId}`),
      ]);

      const campData = await campRes.json().catch(() => []);
      const leadsData = await leadsRes.json().catch(() => []);
      const accData = await accRes.json().catch(() => []);

      if (currentWorkspaceIdRef.current !== targetWsId) {
        return;
      }

      if (Array.isArray(campData) && campData.length > 0) {
        setAllCampaigns(campData);
        setCampaign((prev) => {
          if (prev && prev.workspaceId === targetWsId) {
            const match = campData.find((c: Campaign) => c.id === prev.id);
            if (match) return match;
          }
          return campData[0];
        });
      } else {
        setAllCampaigns([]);
        setCampaign(null);
      }

      setLeads(Array.isArray(leadsData) ? leadsData : []);
      setAccounts(Array.isArray(accData) ? accData : []);
      setLoadedWorkspaceId(targetWsId);
    } catch (err) {
      console.error('Error fetching initial data:', err);
    } finally {
      if (currentWorkspaceIdRef.current === targetWsId) {
        setLoading(false);
      }
    }
  }, [currentWorkspace.id, userRole]);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const params = new URLSearchParams(window.location.search);
        const billingStatus = params.get('billing');
        if (billingStatus === 'success' || billingStatus === 'pending' || billingStatus === 'canceled') {
          setCurrentTab('billing');
          if (billingStatus === 'success') {
            void refreshWorkspaces();
          }
        }
      } catch {}
    }, 0);
    return () => clearTimeout(timer);
  }, [refreshWorkspaces]);

  useEffect(() => {
    currentWorkspaceIdRef.current = currentWorkspace.id;
    const timer = setTimeout(() => {
      const skipLoadingMask = !currentWorkspace.id || userRole === 'super_admin';
      setLoading(!skipLoadingMask);
      setAllCampaigns([]);
      setCampaign(null);
      setLeads([]);
      setAccounts([]);
      setUniboxUnreadCount(0);
      setCampaignViewMode('list');
      if (skipLoadingMask) {
        setLoadedWorkspaceId(currentWorkspace.id);
      } else {
        void fetchInitialData();
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [currentWorkspace.id, userRole, fetchInitialData]);

  // Listen to global custom events (tour modal and cross-view tab navigation)
  useEffect(() => {
    const handleOpenTour = () => setIsTourOpen(true);
    const handleNavigateTab = (ev: Event) => {
      const targetTab = (ev as CustomEvent<string>).detail;
      if (targetTab && canAccessTab(userRole, targetTab)) {
        setCurrentTab(targetTab);
      }
    };
    window.addEventListener('misender:open-tour', handleOpenTour);
    window.addEventListener('misender:navigate-tab', handleNavigateTab);
    return () => {
      window.removeEventListener('misender:open-tour', handleOpenTour);
      window.removeEventListener('misender:navigate-tab', handleNavigateTab);
    };
  }, [userRole]);

  // Refresh accounts lightly when switching tabs so OnboardingChecklist reflects live mailbox state
  useEffect(() => {
    if (!hasMountedTabSync.current) {
      hasMountedTabSync.current = true;
      return;
    }
    if (!currentWorkspace.id || userRole === 'super_admin') {
      return;
    }
    let active = true;
    const targetWsId = currentWorkspace.id;
    fetch(`/api/accounts?workspaceId=${encodeURIComponent(targetWsId)}`)
      .then((res) => res.json())
      .then((data) => {
        if (active && currentWorkspaceIdRef.current === targetWsId && Array.isArray(data)) {
          setAccounts(data);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentTab, currentWorkspace.id, userRole]);

  const handleCampaignUpdated = (updated: Campaign) => {
    setCampaign(updated);
    setAllCampaigns(prev => prev.map(c => c.id === updated.id ? updated : c));
  };

  const handleAccountsSynced = useCallback((nextAccounts: SenderAccount[]) => {
    setAccounts(nextAccounts);
  }, []);

  const handleLeadsUpdated = async () => {
    const targetWsId = currentWorkspace.id;
    if (!targetWsId) return;
    try {
      const res = await fetch(`/api/leads?workspaceId=${encodeURIComponent(targetWsId)}`);
      const data = await res.json();
      if (currentWorkspaceIdRef.current === targetWsId && Array.isArray(data)) {
        setLeads(data);
      }
    } catch {}
  };

  const handlePromoteToCrm = async (thread: EmailThread) => {
    const targetWsId = currentWorkspace.id || thread.workspaceId || 'ws-primary';
    try {
      const res = await fetch(`/api/deals?workspaceId=${encodeURIComponent(targetWsId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: targetWsId,
          leadId: thread.leadId,
          contactName: thread.leadName || thread.leadEmail,
          contactEmail: thread.leadEmail,
          companyName: thread.companyName || '',
          title: `${thread.companyName || thread.leadName || thread.leadEmail} — ${
            language === 'es' ? 'Respuesta' : 'Reply'
          }`,
          stage: thread.sentiment === 'meeting-booked' ? 'demo' : 'positive',
          value: 0,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to create CRM deal');
      }
      showToast({
        title: language === 'es' ? 'Oportunidad creada en CRM' : 'Deal created in CRM',
        description: thread.companyName || thread.leadEmail,
        variant: 'success',
      });
      setCurrentTab('crm');
    } catch (err) {
      showToast({
        title: language === 'es' ? 'Error al mover a CRM' : 'Failed to promote to CRM',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    }
  };

  // Background Auto-Scheduler: checks active campaigns every 25s and dispatches when inside scheduled window
  useEffect(() => {
    if (!user || rolePerms.isReadOnly || !currentWorkspace.id || userRole === 'super_admin') return;
    const timer = setInterval(async () => {
      const activeCamps = allCampaigns.filter(c => c.status === 'active');
      if (activeCamps.length === 0) return;

      for (const camp of activeCamps) {
        const campLeads = leads.filter(l => l.campaignId === camp.id);
        const eligibleForCamp = getEligibleLeadsForDispatch(camp, campLeads);
        if (eligibleForCamp.length === 0) continue;
        if (getMissingMarketReviewCountries(camp, eligibleForCamp).length > 0) continue;

        try {
          const res = await fetch(
            `/api/campaigns/${camp.id}/send?workspaceId=${encodeURIComponent(currentWorkspace.id)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                workspaceId: currentWorkspace.id,
                simulationOnly: false,
                respectSchedule: true,
                batchSize: 5
              })
            }
          );
          const data = await res.json();
          if (res.ok && data.sentCount > 0) {
            fetchInitialData();
          }
        } catch {}
      }
    }, 25000);

    return () => clearInterval(timer);
  }, [user, userRole, rolePerms.isReadOnly, currentWorkspace.id, allCampaigns, leads, fetchInitialData]);

  const handleNavigateTab = useCallback(
    (tab: AppTab) => {
      if (canAccessTab(userRole, tab)) {
        setCurrentTab(tab);
      } else {
        setCurrentTab(getDefaultTabForRole(userRole));
      }
    },
    [userRole]
  );

  // Automatically redirect to the role's default tab if active role loses access to currentTab
  useEffect(() => {
    if (!canAccessTab(userRole, currentTab)) {
      const timer = setTimeout(() => {
        setCurrentTab(getDefaultTabForRole(userRole));
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [userRole, currentTab]);

  if (authLoading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#F5F8F6] text-[#14213D]">
        <div className="w-8 h-8 border-4 border-[#0D9E59] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <LoginGateView />;
  }

  const isOperationalRole = userRole !== 'super_admin';
  const isWorkspaceSwitching =
    isOperationalRole &&
    Boolean(currentWorkspace.id) &&
    loadedWorkspaceId !== null &&
    loadedWorkspaceId !== currentWorkspace.id;
  const isWorkspaceLoading = isOperationalRole && (loading || isWorkspaceSwitching);
  const workspacePlanLabel = currentWorkspace.id
    ? (currentWorkspace.subscriptionStatus || 'trialing') === 'trialing'
      ? 'Trial'
      : SAAS_PLANS[normalizePlan(currentWorkspace.plan)].name
    : undefined;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#F5F8F6] text-[#14213D] font-sans">
      {/* Interactive 7-Station Guided Tour Modal */}
      {isTourOpen && (
        <GuidedTourModal
          isOpen={isTourOpen}
          onClose={() => setIsTourOpen(false)}
          onNavigateTab={handleNavigateTab}
        />
      )}

      {/* Sidebar with Dynamic Modules filtered by RBAC */}
      <Sidebar
        currentTab={effectiveTab}
        setCurrentTab={(tab) => {
          if (canAccessTab(userRole, tab)) {
            if (tab === 'campaigns' && effectiveTab === 'campaigns') {
              setCampaignViewMode('list');
            }
            setCurrentTab(tab);
          }
          setIsMobileSidebarOpen(false);
        }}
        openCopilot={() => {
          setIsCopilotOpen(true);
          setIsMobileSidebarOpen(false);
        }}
        isCopilotOpen={isCopilotOpen}
        unreadCount={uniboxUnreadCount}
        accounts={accounts}
        workspacePlanLabel={workspacePlanLabel}
        mobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
      />

      {/* Main Workspace Frame */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        {/* Global Topbar: Module Title, Command Palette, Workspace Switcher & Consolidated Profile Menu */}
        <Topbar
          currentTab={effectiveTab}
          currentWorkspace={currentWorkspace}
          workspaces={visibleWorkspaces}
          onSelectWorkspace={switchWorkspace}
          onUpdateWorkspaces={updateWorkspaces}
          openCopilot={() => setIsCopilotOpen(true)}
          onOpenTour={() => setIsTourOpen(true)}
          onOpenMobileMenu={() => setIsMobileSidebarOpen(true)}
          onNavigate={(tab, campId) => {
            if (canAccessTab(userRole, tab)) {
              setCurrentTab(tab);
            } else {
              setCurrentTab('campaigns');
            }
            if (campId) {
              const targetCamp = allCampaigns.find(c => c.id === campId);
              if (targetCamp) {
                setCampaign(targetCamp);
                setCampaignViewMode('detail');
              }
            }
          }}
          campaigns={allCampaigns}
        />

        {/* Read-Only Client Banner for Viewer role */}
        {rolePerms.isReadOnly && (
          <div className="bg-[#E6F6EE] border-b border-[#B3E2CA] px-4 py-2 text-xs text-[#143326] flex items-center justify-center gap-2 shrink-0">
            <Eye className="w-3.5 h-3.5 text-[#0D9E59] shrink-0" />
            <span>
              <strong className="font-semibold text-[#143326]">
                {language === 'es' ? 'Modo Solo Lectura (Vista Cliente)' : 'Read-Only Mode (Client View)'}
              </strong>
              {' — '}
              {language === 'es'
                ? 'Estás visualizando reportes, campañas y CRM. La edición y configuración están reservadas a tu agencia.'
                : 'You are viewing reports, campaigns, and CRM. Editing and settings are managed by your agency.'}
            </span>
          </div>
        )}

        {/* View Switcher: Active Workspace Module */}
        <main className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
          {isWorkspaceLoading ? (
            <div className="flex-1 flex items-center justify-center">
              <div className="w-8 h-8 border-4 border-[#0D9E59] border-t-transparent rounded-full animate-spin" />
            </div>
          ) : isOperationalRole && !currentWorkspace.id ? (
            <div className="flex-1 flex items-center justify-center p-8 bg-[#F5F8F6] text-[#14213D]">
              <div className="max-w-md w-full bg-white border border-[#D6E2DC] shadow-sm rounded-2xl p-6 text-center space-y-4">
                <div
                  className={`w-12 h-12 rounded-xl flex items-center justify-center mx-auto font-bold ${
                    rolePerms.canManageWorkspaces
                      ? 'bg-[#E6F6EE] border border-[#B3E2CA] text-[#0D9E59]'
                      : 'bg-[#F5F8F6] border border-[#D6E2DC] text-[#475D54]'
                  }`}
                >
                  {rolePerms.canManageWorkspaces ? (
                    <Plus className="w-6 h-6" />
                  ) : (
                    <Eye className="w-5 h-5" />
                  )}
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-base font-bold text-[#14213D]">
                    {language === 'es'
                      ? 'Todavía no tienes un Workspace asignado'
                      : 'No Workspace assigned yet'}
                  </h2>
                  <p className="text-xs text-[#475D54] leading-relaxed">
                    {rolePerms.canManageWorkspaces
                      ? language === 'es'
                        ? 'Crea el primer Workspace de cliente para tu agencia y comienza a conectar casillas, importar leads y lanzar campañas.'
                        : 'Create your agency first client workspace to start connecting mailboxes, importing leads, and launching campaigns.'
                      : language === 'es'
                        ? 'Solicita al Administrador de tu Agencia que te asigne visibilidad a al menos un Workspace.'
                        : 'Ask your Agency Admin to grant you visibility to at least one Workspace.'}
                  </p>
                </div>
                {rolePerms.canManageWorkspaces && (
                  <button
                    type="button"
                    onClick={() => openAuthModal('workspace')}
                    className="inline-flex items-center justify-center gap-2 bg-[#0D9E59] hover:bg-[#0A844A] text-white font-semibold px-5 py-2.5 rounded-lg text-xs transition cursor-pointer shadow-sm"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>
                      {language === 'es' ? 'Crear Primer Workspace' : 'Create First Workspace'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Live Onboarding Readiness Checklist (only in Campaigns list view and non-readonly roles) */}
              {!rolePerms.isReadOnly && effectiveTab === 'campaigns' && campaignViewMode === 'list' && (
                <OnboardingChecklist
                  accounts={accounts}
                  campaigns={allCampaigns}
                  leads={leads}
                  onNavigate={(tab) => {
                    if (canAccessTab(userRole, tab)) {
                      setCurrentTab(tab);
                    }
                    if (tab === 'campaigns') {
                      if (allCampaigns.length > 0 && campaign) {
                        setCampaignViewMode('detail');
                      } else {
                        setCampaignViewMode('list');
                      }
                    }
                  }}
                  onOpenTour={() => setIsTourOpen(true)}
                />
              )}

              <div className="flex-1 min-h-0 flex flex-col overflow-hidden [&>*]:max-h-full">
              {/* CAMPAIGNS: List View vs Detail View */}
              {effectiveTab === 'campaigns' && (
                campaignViewMode === 'detail' && campaign ? (
                  <div className="flex-1 flex flex-col h-full overflow-hidden">
                    <CampaignEditor
                      key={campaign.id}
                      campaign={campaign}
                      onUpdateCampaign={handleCampaignUpdated}
                      openCopilot={() => setIsCopilotOpen(true)}
                      leads={leads}
                      onRefreshLeads={handleLeadsUpdated}
                      onBack={() => setCampaignViewMode('list')}
                      allCampaigns={allCampaigns}
                      onSelectCampaign={(found) => setCampaign(found)}
                      onCreateCampaign={() => setIsCreateCampaignModalOpen(true)}
                    />
                  </div>
                ) : (
                  <CampaignsListView
                    campaigns={allCampaigns}
                    leads={leads}
                    accounts={accounts}
                    onSelectCampaign={(c) => {
                      setCampaign(c);
                      setCampaignViewMode('detail');
                    }}
                    onCreateCampaign={() => setIsCreateCampaignModalOpen(true)}
                    onRefreshCampaigns={fetchInitialData}
                  />
                )
              )}

              {/* ACCOUNTS: High-density table + DNS & Warmup drawer */}
              {effectiveTab === 'accounts' && (
                <AccountsView onAccountsUpdated={handleAccountsSynced} />
              )}

              {/* CONTACTS / IMPORTED LISTS */}
              {effectiveTab === 'finder' && (
                <LeadFinderView
                  campaigns={allCampaigns}
                  leads={leads}
                  onLeadsInjected={handleLeadsUpdated}
                />
              )}

              {/* GLOBAL SUPPRESSION LIST */}
              {effectiveTab === 'suppression' && (
                <SuppressionView onLeadsUpdated={handleLeadsUpdated} />
              )}

              {/* UNIBOX: Balanced 2-Panel Unified Inbox */}
              {effectiveTab === 'unibox' && (
                <UniboxView
                  leads={leads}
                  campaigns={allCampaigns}
                  accounts={accounts}
                  onPromoteToCrm={handlePromoteToCrm}
                  onUnreadCountChange={setUniboxUnreadCount}
                  onLeadsSynced={fetchInitialData}
                />
              )}

              {/* CRM: Kanban Dealflow Pipeline */}
              {effectiveTab === 'crm' && <CrmView />}

              {/* ANALYTICS: Macro Funnel & Micro Mailbox Breakdown */}
              {effectiveTab === 'analytics' && (
                <AnalyticsView
                  campaign={campaign}
                  campaigns={allCampaigns}
                  onSelectCampaign={(campId) => {
                    if (!campId) {
                      setCampaign(null);
                      return;
                    }
                    const found = allCampaigns.find(c => c.id === campId);
                    if (found) setCampaign(found);
                  }}
                  leads={leads}
                  accounts={accounts}
                  onRefreshData={fetchInitialData}
                />
              )}

              {/* TEAM & ROLE MANAGEMENT (Admin / Super Admin) */}
              {effectiveTab === 'team' && <TeamManagementView />}

              {/* BILLING & SAAS PLANS (Admin / Super Admin) */}
              {effectiveTab === 'billing' && <BillingView />}

              {/* FOUNDER BACKOFFICE (Super Admin only) */}
              {effectiveTab === 'backoffice' && (
                <FounderBackofficeView
                  onOpenWorkspace={() => setCurrentTab('campaigns')}
                />
              )}
              </div>
            </>
          )}

          {/* Slide-in Copilot Drawer */}
          <CopilotDrawer
            isOpen={isCopilotOpen}
            onClose={() => setIsCopilotOpen(false)}
            campaign={campaign}
            onCampaignUpdated={handleCampaignUpdated}
          />

          {/* Create Campaign Modal */}
          <CreateCampaignModal
            isOpen={isCreateCampaignModalOpen}
            onClose={() => setIsCreateCampaignModalOpen(false)}
            onCreated={(newCamp) => {
              setAllCampaigns(prev => [newCamp, ...prev]);
              setCampaign(newCamp);
              setCampaignViewMode('detail');
            }}
          />
        </main>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <AuthProvider>
      <HomeContent />
      <AuthModal />
    </AuthProvider>
  );
}
