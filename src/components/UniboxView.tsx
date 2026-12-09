'use client';

import {useLeadPage} from './useLeadPage';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Inbox,
  Send,
  Search,
  Bot,
  Building2,
  ArrowUpRight,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Eye,
  Ban,
  SlidersHorizontal,
} from 'lucide-react';
import {
  EmailThread,
  AiSentimentTag,
  Lead,
  Campaign,
  SenderAccount,
  ROLE_PERMISSIONS,
  hasWorkspaceFeature,
  normalizeRole,
} from '@/types';
import { useLanguage } from '@/context/LanguageContext';
import { useAdminProfile } from '@/context/AdminProfileContext';
import { useAuth } from '@/context/AuthContext';
import { useFeedback } from '@/context/FeedbackContext';
import { Badge } from '@/components/ui/Badge';

interface UniboxViewProps {
  leads?: Lead[];
  campaigns?: Campaign[];
  accounts?: SenderAccount[];
  onPromoteToCrm?: (thread: EmailThread) => void;
  onUnreadCountChange?: (count: number) => void;
  onLeadsSynced?: () => void;
}

export default function UniboxView(props: UniboxViewProps) {
  const { user, currentWorkspace } = useAuth();
  const role = normalizeRole(user?.role);
  const isReadOnly = ROLE_PERMISSIONS[role].isReadOnly;
  const aiReplyAllowed = role === 'super_admin' || hasWorkspaceFeature(currentWorkspace, 'uniboxAi');

  return (
    <UniboxViewContent
      key={currentWorkspace.id}
      workspaceId={currentWorkspace.id}
      isReadOnly={isReadOnly}
      aiReplyAllowed={aiReplyAllowed}
      {...props}
    />
  );
}

interface UniboxViewContentProps extends UniboxViewProps {
  workspaceId: string;
  isReadOnly: boolean;
  aiReplyAllowed: boolean;
}

function UniboxViewContent({
  workspaceId,
  isReadOnly,
  aiReplyAllowed,
  leads = [],
  campaigns = [],
  accounts = [],
  onPromoteToCrm,
  onUnreadCountChange,
  onLeadsSynced
}: UniboxViewContentProps) {
  const { t, language } = useLanguage();
  const { profile } = useAdminProfile();
  const { showToast, confirm } = useFeedback();

  const [threads, setThreads] = useState<EmailThread[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<string>('');
  const [activeFilter, setActiveFilter] = useState<'human' | 'awaiting_reply' | 'auto_bounce' | 'all'>('human');
  const [searchQuery, setSearchQuery] = useState('');
  const [campaignFilter, setCampaignFilter] = useState<string>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [sentimentFilter, setSentimentFilter] = useState<'all' | AiSentimentTag>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [isUnsubscribingThread, setIsUnsubscribingThread] = useState(false);
  const [isSyncingImap, setIsSyncingImap] = useState(false);
  const [isGeneratingSuggestion, setIsGeneratingSuggestion] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncErrors, setSyncErrors] = useState<string[]>([]);
  const [locallyUnsubscribedEmails, setLocallyUnsubscribedEmails] = useState<string[]>([]);

  const onUnreadCountChangeRef = useRef(onUnreadCountChange);
  const onLeadsSyncedRef = useRef(onLeadsSynced);
  const activeWorkspaceRef = useRef(workspaceId);

  useEffect(() => {
    onUnreadCountChangeRef.current = onUnreadCountChange;
  }, [onUnreadCountChange]);

  useEffect(() => {
    onLeadsSyncedRef.current = onLeadsSynced;
  }, [onLeadsSynced]);

  useEffect(() => {
    activeWorkspaceRef.current = workspaceId;
  }, [workspaceId]);

  useEffect(() => {
    const unread = threads.filter((th) => th.unread).length;
    if (onUnreadCountChangeRef.current) {
      onUnreadCountChangeRef.current(unread);
    }
  }, [threads]);

  const syncInbox = useCallback(
    async (wsId: string, options?: { manual?: boolean; isActive?: () => boolean }) => {
      const manual = options?.manual ?? false;
      const isActive = options?.isActive ?? (() => activeWorkspaceRef.current === wsId);

      setIsSyncingImap(true);
      if (manual) {
        setSyncNotice(null);
      }

      try {
        if (isReadOnly) {
          const res = await fetch(
            `/api/unibox/sync?workspaceId=${encodeURIComponent(wsId)}`,
            { cache: 'no-store' }
          );
          const data = await res.json();
          if (!isActive()) return;

          if (res.ok && Array.isArray(data.threads)) {
            setThreads(data.threads);
            setSelectedThreadId((prev) =>
              data.threads.some((th: EmailThread) => th.id === prev)
                ? prev
                : data.threads[0]?.id || ''
            );
            if (manual) {
              setSyncNotice(
                language === 'es'
                  ? 'Bandeja actualizada en modo solo lectura.'
                  : 'Inbox refreshed in read-only mode.'
              );
            }
          }
          return;
        }

        const res = await fetch(
          `/api/unibox/sync?workspaceId=${encodeURIComponent(wsId)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ workspaceId: wsId })
          }
        );
        const data = await res.json();
        if (!isActive()) return;

        if (res.ok && Array.isArray(data.threads)) {
          setThreads(data.threads);
          setSelectedThreadId((prev) =>
            data.threads.some((th: EmailThread) => th.id === prev)
              ? prev
              : data.threads[0]?.id || ''
          );
          const errList = Array.isArray(data.errors) ? (data.errors as string[]) : [];
          setSyncErrors(errList);
          const bounceCount = data.bouncedEmails?.length || 0;
          const replyCount = data.repliedEmails?.length || 0;
          const noticeText =
            language === 'es'
              ? `Sincronizado vía IMAP: ${replyCount} respuestas y ${bounceCount} rebotes detectados.`
              : `Synced via IMAP: ${replyCount} replies and ${bounceCount} bounces detected.`;

          if (manual || replyCount > 0 || bounceCount > 0) {
            setSyncNotice(noticeText);
          }
          if (manual) {
            showToast({
              title:
                errList.length > 0
                  ? language === 'es'
                    ? 'Bandeja sincronizada con advertencias IMAP'
                    : 'Inbox synced with IMAP warnings'
                  : language === 'es'
                    ? 'Bandeja sincronizada'
                    : 'Inbox synced',
              description: errList.length > 0 ? errList[0] : noticeText,
              variant: errList.length > 0 ? 'warning' : 'success'
            });
          }
          if (onLeadsSyncedRef.current) {
            onLeadsSyncedRef.current();
          }
        } else if (manual) {
          showToast({
            title: language === 'es' ? 'Error al sincronizar bandeja' : 'Inbox sync failed',
            description: data?.error,
            variant: 'error'
          });
        }
      } catch (err) {
        console.error('Error syncing IMAP:', err);
        if (manual && isActive()) {
          showToast({
            title: language === 'es' ? 'Error al sincronizar bandeja' : 'Inbox sync failed',
            variant: 'error'
          });
        }
      } finally {
        if (isActive()) {
          setIsSyncingImap(false);
        }
      }
    },
    [isReadOnly, language, showToast]
  );

  useEffect(() => {
    let active = true;
    const wsId = workspaceId;

    const loadWorkspaceInbox = async () => {
      try {
        const res = await fetch(
          `/api/unibox/sync?workspaceId=${encodeURIComponent(wsId)}`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        if (!active) return;

        if (res.ok && Array.isArray(data.threads)) {
          setThreads(data.threads);
          setSelectedThreadId(data.threads[0]?.id || '');
        }
      } catch (err) {
        console.error('Error loading Unibox threads:', err);
      }

      if (active && !isReadOnly) {
        await syncInbox(wsId, { manual: false, isActive: () => active });
      }
    };

    const timer = setTimeout(() => {
      void loadWorkspaceInbox();
    }, 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [workspaceId, isReadOnly, syncInbox]);

  const handleSyncInbox = () => {
    void syncInbox(workspaceId, { manual: true });
  };


  const findLeadForThread = (thread: EmailThread): Lead | undefined => {
    return leads.find(
      (l) =>
        (thread.leadId && l.id === thread.leadId) ||
        l.email.toLowerCase().trim() === thread.leadEmail.toLowerCase().trim()
    );
  };

  const isBounceThread = (thread: EmailThread): boolean => {
    if (thread.id.startsWith('bounce-')) return true;
    return findLeadForThread(thread)?.status === 'bounced';
  };

  const getSentimentBadge = (sentiment: AiSentimentTag, isBounce?: boolean) => {
    if (isBounce) {
      return {
        label: language === 'es' ? 'Rebote (No entregado)' : 'Bounced',
        variant: 'danger' as const,
        isAlert: true
      };
    }
    switch (sentiment) {
      case 'interested':
        return {
          label: t('unibox.filterInterested'),
          variant: 'success' as const,
          isAlert: false
        };
      case 'meeting-booked':
        return {
          label: t('unibox.filterMeeting'),
          variant: 'accent' as const,
          isAlert: false
        };
      case 'not-interested':
        return {
          label: t('unibox.filterNotInterested'),
          variant: 'neutral' as const,
          isAlert: false
        };
      case 'out-of-office':
        return {
          label: t('unibox.filterOoo'),
          variant: 'warning' as const,
          isAlert: false
        };
      case 'wrong-person':
        return {
          label: t('unibox.filterWrongPerson'),
          variant: 'warning' as const,
          isAlert: false
        };
      default:
        return {
          label: sentiment,
          variant: 'neutral' as const,
          isAlert: false
        };
    }
  };

  const isAwaitingReply = (thread: EmailThread) => {
    if (isBounceThread(thread)) return false;
    if (thread.sentiment === 'out-of-office' || thread.sentiment === 'not-interested') {
      return false;
    }
    const last = thread.messages[thread.messages.length - 1];
    return Boolean(last && last.isIncoming);
  };

  const isAutoOrBounce = (thread: EmailThread) => {
    return isBounceThread(thread) || thread.sentiment === 'out-of-office';
  };

  const resolveThreadMailboxEmail = (thread: EmailThread): string => {
    if (thread.senderAccountId) {
      const match = accounts.find((a) => a.id === thread.senderAccountId);
      if (match?.email) return match.email;
    }
    const outgoing = thread.messages.find((m) => !m.isIncoming && m.sender);
    if (outgoing?.sender) return outgoing.sender;
    const incoming = thread.messages.find((m) => m.isIncoming && m.recipient);
    if (incoming?.recipient) return incoming.recipient;
    return '—';
  };

  const filteredThreads = threads.filter((thread) => {
    if (activeFilter === 'human' && isAutoOrBounce(thread)) return false;
    if (activeFilter === 'awaiting_reply' && !isAwaitingReply(thread)) return false;
    if (activeFilter === 'auto_bounce' && !isAutoOrBounce(thread)) return false;

    if (campaignFilter !== 'all' && thread.campaignId !== campaignFilter) return false;
    if (accountFilter !== 'all' && thread.senderAccountId !== accountFilter) return false;
    if (sentimentFilter !== 'all' && thread.sentiment !== sentimentFilter) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const inHeader =
        (thread.leadName || '').toLowerCase().includes(q) ||
        (thread.leadEmail || '').toLowerCase().includes(q) ||
        (thread.companyName || '').toLowerCase().includes(q) ||
        (thread.lastMessageSnippet || '').toLowerCase().includes(q);
      const inMsgs = thread.messages.some(
        (m) =>
          (m.subject || '').toLowerCase().includes(q) ||
          (m.body || '').toLowerCase().includes(q)
      );
      if (!inHeader && !inMsgs) return false;
    }

    return true;
  });

  const activeThread =
    filteredThreads.find((th) => th.id === selectedThreadId) || filteredThreads[0] || null;

  const detailQuery=new URLSearchParams({limit:'1',...(activeThread?.leadId?{id:activeThread.leadId}:{email:activeThread?.leadEmail || ''})});
  const detail=useLeadPage(activeThread?workspaceId:'',detailQuery.toString());
  const selectedThreadLead=activeThread ? (detail.items[0] || findLeadForThread(activeThread)) : undefined;
  const selectedThreadUnsubscribed = Boolean(
    selectedThreadLead?.status === 'unsubscribed' ||
      (activeThread &&
        locallyUnsubscribedEmails.includes(activeThread.leadEmail.toLowerCase().trim()))
  );
  const selectedThreadCampaignName = activeThread
    ? campaigns.find((c) => c.id === activeThread.campaignId)?.name
    : undefined;
  const selectedThreadMailbox = activeThread ? resolveThreadMailboxEmail(activeThread) : '—';

  const persistThreadPatch = async (
    threadId: string,
    patch: { unread?: boolean; sentiment?: AiSentimentTag }
  ) => {
    const previousThread = threads.find((th) => th.id === threadId);
    if (!previousThread) return;

    setThreads((prev) => prev.map((th) => (th.id === threadId ? { ...th, ...patch } : th)));

    try {
      const res = await fetch(`/api/unibox/threads?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threadId, workspaceId, ...patch }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error || 'Failed to persist thread update');
      }
    } catch (err) {
      setThreads((prev) => prev.map((th) => (th.id === threadId ? previousThread : th)));
      showToast({
        title: language === 'es' ? 'No se pudo actualizar el hilo' : 'Failed to update thread',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    }
  };

  const applyQuickTemplate = (templateId: string) => {
    if (!activeThread || !templateId) return;
    const firstName = activeThread.leadName?.split(/\s+/)[0] || (language === 'es' ? 'Hola' : 'Hi');
    const company = activeThread.companyName || (language === 'es' ? 'tu equipo' : 'your team');

    const templatesEs: Record<string, string> = {
      call: `Hola ${firstName},\n\nGracias por tu respuesta. ¿Te parece si coordinamos una llamada breve de 15 minutos esta semana para mostrarte cómo lo aplicamos en equipos como ${company}?\n\nSaludos,`,
      info: `Hola ${firstName},\n\nPerfecto, te resumo en dos líneas cómo trabajamos con empresas como ${company}: configuramos cuentas remitentes, listas con contexto e higiene automática de bajas desde una única consola.\n\n¿Qué día te queda cómodo verlo?\n\nSaludos,`,
      referral: `Hola ${firstName},\n\nMuchas gracias por avisarme. ¿Podrías indicarme con quién de ${company} conviene hablar de este tema para no molestarte nuevamente?\n\nUn saludo,`,
    };
    const templatesEn: Record<string, string> = {
      call: `Hi ${firstName},\n\nThanks for getting back to me. Would you be open to a quick 15-minute call this week to walk through how this works for ${company}?\n\nBest,`,
      info: `Hi ${firstName},\n\nGlad to share a quick overview for ${company}: we centralize sender mailboxes, origin-aware lead lists, global suppression, and unified replies in one console.\n\nDoes Thursday or Friday work for a brief look?\n\nBest,`,
      referral: `Hi ${firstName},\n\nThanks for letting me know. Who on the ${company} team would be the right person to reach out to instead?\n\nBest,`,
    };

    const selectedText = (language === 'es' ? templatesEs : templatesEn)[templateId];
    if (selectedText) {
      setReplyText(selectedText);
    }
  };

  const handleSuggestAiReply = async () => {
    if (isReadOnly || !activeThread) return;
    if (!aiReplyAllowed) {
      showToast({
        title:
          language === 'es'
            ? 'Sugerencias IA disponibles desde el plan Growth'
            : 'AI reply suggestions require Growth plan',
        variant: 'info'
      });
      return;
    }
    const lastMsg = activeThread.messages[activeThread.messages.length - 1];
    if (!lastMsg) return;

    setIsGeneratingSuggestion(true);
    try {
      const res = await fetch('/api/unibox/classify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId,
          subject: lastMsg.subject,
          body: lastMsg.body,
          leadName: activeThread.leadName,
          leadEmail: activeThread.leadEmail,
          companyName: activeThread.companyName
        })
      });
      const data = await res.json();
      if (res.ok && data.suggestedReply) {
        setReplyText(data.suggestedReply);
      } else {
        showToast({
          title:
            data?.error ||
            (language === 'es'
              ? 'No se pudo generar una sugerencia de respuesta'
              : 'Could not generate AI reply suggestion'),
          variant: 'error'
        });
      }
    } catch (err) {
      console.error('Error generating suggestion:', err);
      showToast({
        title:
          language === 'es'
            ? 'Error de red generando sugerencia IA'
            : 'Network error generating AI suggestion',
        variant: 'error'
      });
    } finally {
      setIsGeneratingSuggestion(false);
    }
  };

  const handleSendReply = async () => {
    if (isReadOnly || !replyText.trim() || !activeThread || selectedThreadUnsubscribed) return;
    setIsSendingReply(true);

    try {
      const res = await fetch(`/api/unibox/reply?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId,
          threadId: activeThread.id,
          body: replyText.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          data?.error ||
            (language === 'es' ? 'No se pudo enviar la respuesta' : 'Failed to send reply')
        );
      }

      if (data.thread) {
        setThreads((prev) =>
          prev.map((th) => (th.id === activeThread.id ? data.thread : th))
        );
      }
      setReplyText('');
      showToast({
        title:
          data.mode === 'simulated'
            ? language === 'es'
              ? 'Respuesta simulada registrada'
              : 'Simulated reply recorded'
            : language === 'es'
              ? 'Respuesta enviada por SMTP'
              : 'Reply sent via SMTP',
        variant: 'success'
      });
    } catch (err) {
      showToast({
        title: language === 'es' ? 'Error al enviar respuesta' : 'Reply delivery failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error'
      });
    } finally {
      setIsSendingReply(false);
    }
  };

  const handleUnsubscribeFromThread = async () => {
    if (isReadOnly || !activeThread) return;
    const confirmed = await confirm({
      title: language === 'es' ? 'Dar de baja y excluir contacto' : 'Unsubscribe & exclude contact',
      description:
        language === 'es'
          ? `¿Excluir a ${activeThread.leadEmail} de todos los futuros envíos gestionados por Sendípides?`
          : `Exclude ${activeThread.leadEmail} from all future sends managed through Sendípides?`,
      confirmLabel: language === 'es' ? 'Confirmar exclusión' : 'Confirm exclusion',
      cancelLabel: language === 'es' ? 'Cancelar' : 'Cancel',
      variant: 'danger',
      initialFocus: 'cancel'
    });
    if (!confirmed) return;

    setIsUnsubscribingThread(true);
    try {
      const blockRes = await fetch(`/api/blocklist?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId,
          type: 'email',
          value: activeThread.leadEmail,
          reason: 'unsubscribed'
        })
      });
      if (!blockRes.ok) {
        const blockErr = await blockRes.json().catch(() => ({}));
        throw new Error(blockErr?.error || 'Failed to add to blocklist');
      }

      const matchingLead = selectedThreadLead;
      if (matchingLead || activeThread.leadId) {
        const payloadLead = matchingLead
          ? {
              ...matchingLead,
              workspaceId: matchingLead.workspaceId || workspaceId,
              status: 'unsubscribed' as const,
            }
          : {
              id: activeThread.leadId,
              workspaceId,
              campaignId: activeThread.campaignId,
              email: activeThread.leadEmail,
              firstName: activeThread.leadName,
              lastName: '',
              companyName: activeThread.companyName,
              status: 'unsubscribed' as const,
              currentStep: 1,
            };

        await fetch(`/api/leads?workspaceId=${encodeURIComponent(workspaceId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'update_lead',
            workspaceId,
            lead: payloadLead,
          })
        }).catch(() => {});
      }

      const normEmail = activeThread.leadEmail.toLowerCase().trim();
      setLocallyUnsubscribedEmails((prev) =>
        prev.includes(normEmail) ? prev : [...prev, normEmail]
      );
      if (onLeadsSyncedRef.current) {
        onLeadsSyncedRef.current();
      }
      showToast({
        title: language === 'es' ? 'Contacto excluido' : 'Contact excluded',
        description: activeThread.leadEmail,
        variant: 'success'
      });
    } catch (err) {
      showToast({
        title: language === 'es' ? 'Error al excluir contacto' : 'Failed to exclude contact',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error'
      });
    } finally {
      setIsUnsubscribingThread(false);
    }
  };

  const unreadTotal = threads.filter((th) => th.unread).length;
  const activeSecondaryFilterCount =
    (campaignFilter !== 'all' ? 1 : 0) +
    (accountFilter !== 'all' ? 1 : 0) +
    (sentimentFilter !== 'all' ? 1 : 0);

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden bg-[#F5F8F6] text-[#14213D]">
      {/* PANEL 1 (LEFT): Compact Search, Segmented Tabs, Collapsible Filters & Thread List */}
      <div className="w-full lg:w-[328px] xl:w-[356px] bg-white border-b lg:border-b-0 lg:border-r border-[#D6E2DC] flex flex-col shrink-0 overflow-hidden max-h-[45vh] lg:max-h-none">
        {/* Compact Header */}
        <div className="px-4 py-3 border-b border-[#D6E2DC] space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-bold text-[#14213D] uppercase tracking-wider">
                {t('nav.unibox')}
              </h2>
              <Badge variant="neutral" mono>
                {filteredThreads.length}
              </Badge>
              {unreadTotal > 0 && (
                <Badge variant="success" mono>
                  {unreadTotal} {language === 'es' ? 'sin leer' : 'unread'}
                </Badge>
              )}
            </div>

            <button
              type="button"
              onClick={handleSyncInbox}
              disabled={isSyncingImap}
              className="flex items-center gap-1.5 text-[11px] font-semibold bg-[#ECF2EF] hover:bg-[#E6F6EE] text-[#14213D] border border-[#D6E2DC] hover:border-[#B3E2CA] px-2.5 py-1 rounded-lg transition cursor-pointer disabled:opacity-50"
              title={
                isReadOnly
                  ? language === 'es'
                    ? 'Actualizar vista de bandeja'
                    : 'Refresh inbox view'
                  : language === 'es'
                    ? 'Sincronizar respuestas y rebotes IMAP'
                    : 'Sync IMAP replies & bounces'
              }
            >
              <RefreshCw className={`w-3 h-3 text-[#14213D] ${isSyncingImap ? 'animate-spin' : ''}`} />
              <span>{language === 'es' ? 'Sincronizar IMAP' : 'Sync IMAP'}</span>
            </button>
          </div>

          {syncNotice && (
            <div className="px-2.5 py-1.5 rounded-lg bg-[#E6F6EE] border border-[#B3E2CA] text-[11px] text-[#143326] flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#0D9E59] shrink-0" />
              <span className="truncate">{syncNotice}</span>
            </div>
          )}

          {syncErrors.length > 0 && (
            <div className="px-2.5 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800 space-y-1">
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {language === 'es'
                      ? `${syncErrors.length} error(es) de conexión IMAP`
                      : `${syncErrors.length} IMAP connection warning(s)`}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setSyncErrors([])}
                  className="text-[10px] underline cursor-pointer"
                >
                  {language === 'es' ? 'Ocultar' : 'Dismiss'}
                </button>
              </div>
              <div className="text-[10px] font-mono break-all">
                {syncErrors.slice(0, 2).join(' · ')}
              </div>
            </div>
          )}

          {/* Search + Collapsible Secondary Filters Toggle */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[#6E8279] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  language === 'es'
                    ? 'Buscar contacto, email o texto...'
                    : 'Search contact, email, or text...'
                }
                className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-[#14213D] placeholder-[#475D54]/60 focus:outline-none transition"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowFilters((prev) => !prev)}
              aria-expanded={showFilters}
              className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition cursor-pointer ${
                showFilters || activeSecondaryFilterCount > 0
                  ? 'bg-[#E6F6EE] border-[#B3E2CA] text-[#143326]'
                  : 'bg-[#F5F8F6] border-[#D6E2DC] text-[#475D54] hover:text-[#14213D]'
              }`}
              title={language === 'es' ? 'Filtrar por secuencia, casilla o intención' : 'Filter by sequence, mailbox, or sentiment'}
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>
                {activeSecondaryFilterCount > 0
                  ? `${language === 'es' ? 'Filtros' : 'Filters'} (${activeSecondaryFilterCount})`
                  : language === 'es'
                    ? 'Filtros'
                    : 'Filters'}
              </span>
            </button>
          </div>

          {/* Segmented Tabs */}
          <div className="grid grid-cols-4 gap-1 bg-[#ECF2EF] p-1 rounded-lg">
            {(
              [
                { id: 'human', label: t('unibox.filterHuman'), title: t('unibox.filterHuman') },
                { id: 'awaiting_reply', label: t('unibox.filterAwaitingReply'), title: t('unibox.filterAwaitingReply') },
                {
                  id: 'auto_bounce',
                  label: language === 'es' ? 'Auto / Reb.' : 'Auto / Bnc.',
                  title: t('unibox.filterAutoBounce'),
                },
                { id: 'all', label: t('unibox.filterAll'), title: t('unibox.filterAll') },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id)}
                title={tab.title}
                className={`px-1 py-1 rounded text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                  activeFilter === tab.id
                    ? 'bg-[#14213D] text-white'
                    : 'text-[#475D54] hover:text-[#14213D]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Collapsible Filters: Sequence, Mailbox & Sentiment */}
          {showFilters && (
            <div className="space-y-1.5 pt-1 border-t border-[#D6E2DC]">
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={campaignFilter}
                  onChange={(e) => setCampaignFilter(e.target.value)}
                  aria-label={language === 'es' ? 'Secuencia' : 'Sequence'}
                  className="bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-md px-2 py-1 text-[11px] text-[#14213D] focus:outline-none cursor-pointer truncate"
                >
                  <option value="all">{language === 'es' ? 'Todas secuencias' : 'All sequences'}</option>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>

                <select
                  value={accountFilter}
                  onChange={(e) => setAccountFilter(e.target.value)}
                  aria-label={language === 'es' ? 'Casilla' : 'Mailbox'}
                  className="bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-md px-2 py-1 text-[11px] text-[#14213D] focus:outline-none cursor-pointer truncate"
                >
                  <option value="all">{t('unibox.allMailboxes')}</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.email}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <select
                  value={sentimentFilter}
                  onChange={(e) => setSentimentFilter(e.target.value as 'all' | AiSentimentTag)}
                  aria-label={language === 'es' ? 'Sentimiento' : 'Sentiment'}
                  className="flex-1 min-w-0 bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-md px-2 py-1 text-[11px] text-[#14213D] focus:outline-none cursor-pointer"
                >
                  <option value="all">{language === 'es' ? 'Todas las clasificaciones' : 'All classifications'}</option>
                  <option value="interested">{t('unibox.filterInterested')}</option>
                  <option value="meeting-booked">{t('unibox.filterMeeting')}</option>
                  <option value="not-interested">{t('unibox.filterNotInterested')}</option>
                  <option value="out-of-office">{t('unibox.filterOoo')}</option>
                  <option value="wrong-person">{t('unibox.filterWrongPerson')}</option>
                </select>
                {activeSecondaryFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCampaignFilter('all');
                      setAccountFilter('all');
                      setSentimentFilter('all');
                    }}
                    className="text-[11px] font-semibold text-[#475D54] hover:text-[#14213D] px-1.5 py-1 cursor-pointer shrink-0"
                  >
                    {language === 'es' ? 'Limpiar' : 'Clear'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Thread Cards List */}
        <div className="flex-1 overflow-y-auto divide-y divide-[#D6E2DC]">
          {filteredThreads.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#475D54]">
              {isSyncingImap
                ? language === 'es'
                  ? 'Consultando respuestas y rebotes IMAP...'
                  : 'Checking IMAP for replies and bounces...'
                : t('unibox.noThreads')}
            </div>
          ) : (
            filteredThreads.map((thread) => {
              const isSelected = thread.id === activeThread?.id;
              const isBounce = isBounceThread(thread);
              const sentimentBadge = getSentimentBadge(thread.sentiment, isBounce);
              return (
                <div
                  key={thread.id}
                  onClick={() => {
                    setSelectedThreadId(thread.id);
                    if (!isReadOnly && thread.unread) {
                      void persistThreadPatch(thread.id, { unread: false });
                    }
                  }}
                  className={`p-3.5 cursor-pointer transition space-y-1.5 ${
                    isSelected
                      ? 'bg-[#E6F6EE]/65 border-l-4 border-[#0D9E59]'
                      : 'bg-white hover:bg-[#F5F8F6]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-xs text-[#14213D] truncate max-w-[190px]">
                      {thread.leadName}
                    </span>
                    <span className="text-[10px] text-[#475D54] font-mono tabular-nums shrink-0">
                      {new Date(thread.lastActivityAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </span>
                  </div>

                  <div className="text-[11px] text-[#475D54] truncate">
                    {thread.companyName || thread.leadEmail}
                  </div>

                  <p className="text-[11px] text-[#14213D]/80 line-clamp-2 leading-relaxed">
                    {thread.lastMessageSnippet}
                  </p>

                  <div className="flex items-center justify-between pt-0.5">
                    <Badge variant={sentimentBadge.variant}>
                      {sentimentBadge.isAlert && <AlertTriangle className="w-3 h-3 shrink-0" />}
                      <span>{sentimentBadge.label}</span>
                    </Badge>

                    {thread.unread && <span className="w-2 h-2 rounded-full bg-[#0D9E59]" />}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* PANEL 2 (RIGHT): Thread + Inline Lead Context Bar */}
      {activeThread ? (
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Inline Thread & Lead Context Header */}
          <div className="px-6 py-3 border-b border-[#D6E2DC] bg-white shrink-0 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-[#14213D] truncate">
                  {activeThread.leadName}
                </h3>
                <span className="text-xs text-[#475D54] font-mono truncate">
                  ({activeThread.leadEmail})
                </span>
                {(() => {
                  const badge = getSentimentBadge(
                    activeThread.sentiment,
                    isBounceThread(activeThread)
                  );
                  return (
                    <Badge variant={badge.variant}>
                      {badge.isAlert && <AlertTriangle className="w-3 h-3 shrink-0" />}
                      <span>{badge.label}</span>
                    </Badge>
                  );
                })()}
                {selectedThreadUnsubscribed && (
                  <Badge variant="danger">
                    <Ban className="w-3 h-3" />
                    <span>{language === 'es' ? 'Dado de baja' : 'Unsubscribed'}</span>
                  </Badge>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {!isReadOnly && !isBounceThread(activeThread) && (
                  <>
                    <select
                      value={activeThread.sentiment}
                      onChange={(e) =>
                        void persistThreadPatch(activeThread.id, {
                          sentiment: e.target.value as AiSentimentTag,
                        })
                      }
                      aria-label={language === 'es' ? 'Cambiar clasificación' : 'Change sentiment'}
                      className="bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-2 py-1 text-[11px] font-medium text-[#14213D] focus:outline-none cursor-pointer"
                    >
                      <option value="interested">{t('unibox.filterInterested')}</option>
                      <option value="meeting-booked">{t('unibox.filterMeeting')}</option>
                      <option value="not-interested">{t('unibox.filterNotInterested')}</option>
                      <option value="out-of-office">{t('unibox.filterOoo')}</option>
                      <option value="wrong-person">{t('unibox.filterWrongPerson')}</option>
                    </select>

                    <button
                      type="button"
                      onClick={() =>
                        void persistThreadPatch(activeThread.id, { unread: !activeThread.unread })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-[#ECF2EF] text-[#475D54] hover:text-[#14213D] border border-[#D6E2DC] text-[11px] font-semibold transition cursor-pointer"
                    >
                      {activeThread.unread
                        ? language === 'es'
                          ? 'Marcar leído'
                          : 'Mark read'
                        : language === 'es'
                          ? 'Marcar no leído'
                          : 'Mark unread'}
                    </button>
                  </>
                )}

                {!isReadOnly && (
                  <button
                    type="button"
                    disabled={isUnsubscribingThread || selectedThreadUnsubscribed}
                    onClick={() => void handleUnsubscribeFromThread()}
                    className="flex items-center gap-1.5 bg-white hover:bg-rose-50 text-[#475D54] hover:text-rose-700 border border-[#D6E2DC] hover:border-rose-200 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer shrink-0 disabled:opacity-50"
                    title={language === 'es' ? 'Dar de baja y excluir' : 'Unsubscribe & exclude'}
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>{language === 'es' ? 'Dar de baja' : 'Unsubscribe'}</span>
                  </button>
                )}

                {onPromoteToCrm && !isReadOnly && !isBounceThread(activeThread) && (
                  <button
                    type="button"
                    onClick={() => onPromoteToCrm(activeThread)}
                    className="flex items-center gap-1.5 bg-[#E6F6EE] hover:bg-[#B3E2CA]/55 text-[#143326] border border-[#B3E2CA] px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer shrink-0"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5 text-[#0D9E59]" />
                    <span>{t('unibox.moveToCrm')}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Inline Context Strip (Company, Sequence, Real Mailbox, Origin Context) */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#475D54]">
              {activeThread.companyName && (
                <span className="inline-flex items-center gap-1">
                  <Building2 className="w-3 h-3 text-[#6E8279]" />
                  <span className="font-medium text-[#14213D]">{activeThread.companyName}</span>
                </span>
              )}

              {selectedThreadCampaignName && (
                <span>
                  {language === 'es' ? 'Secuencia:' : 'Sequence:'}{' '}
                  <span className="font-medium text-[#14213D]">{selectedThreadCampaignName}</span>
                </span>
              )}

              <span>
                {t('unibox.originalMailbox')}{' '}
                <span className="text-[#14213D] font-semibold font-mono">
                  {selectedThreadMailbox}
                </span>
              </span>

              {selectedThreadLead?.processingContext && (
                <span
                  className="inline-flex items-center gap-1.5"
                  title={selectedThreadLead.processingContext.evidenceNote || undefined}
                >
                  {selectedThreadLead.processingContext.countryCode && (
                    <Badge variant="neutral" mono>
                      {selectedThreadLead.processingContext.countryCode}
                    </Badge>
                  )}
                  {selectedThreadLead.processingContext.audienceType && (
                    <Badge variant="neutral">
                      {selectedThreadLead.processingContext.audienceType === 'business'
                        ? 'B2B'
                        : selectedThreadLead.processingContext.audienceType === 'consumer'
                          ? 'B2C'
                          : selectedThreadLead.processingContext.audienceType}
                    </Badge>
                  )}
                  {selectedThreadLead.processingContext.source && (
                    <span className="truncate max-w-[200px]">
                      {language === 'es' ? 'Origen:' : 'Origin:'}{' '}
                      <strong className="font-medium text-[#14213D]">
                        {selectedThreadLead.processingContext.source}
                      </strong>
                    </span>
                  )}
                </span>
              )}
            </div>
          </div>

          {/* Messages List */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {activeThread.messages.map((msg) => (
              <div
                key={msg.id}
                className={`p-4 rounded-xl border space-y-2 text-xs leading-relaxed max-w-3xl ${
                  isBounceThread(activeThread)
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : msg.isIncoming
                      ? 'bg-white border-[#D6E2DC] mr-auto text-[#14213D]'
                      : 'bg-[#ECF2EF] border-[#B3E2CA] ml-auto text-[#14213D]'
                }`}
              >
                <div className="flex items-center justify-between border-b border-[#D6E2DC] pb-2 gap-4">
                  <span className="font-semibold text-[#14213D]">
                    {msg.isIncoming ? activeThread.leadName : msg.sender || profile.name}
                  </span>
                  <span className="text-[10px] text-[#475D54] font-mono tabular-nums">
                    {new Date(msg.timestamp).toLocaleString([], {
                      dateStyle: 'short',
                      timeStyle: 'short'
                    })}
                  </span>
                </div>

                <div className="text-[11px] font-semibold text-[#475D54]">
                  {language === 'es' ? 'Asunto:' : 'Subject:'} {msg.subject}
                </div>

                <p className="whitespace-pre-wrap text-[#14213D]/90">{msg.body}</p>
              </div>
            ))}
          </div>

          {/* Reply Composer */}
          {!isBounceThread(activeThread) && (
            <div className="p-4 border-t border-[#D6E2DC] bg-white space-y-2.5 shrink-0">
              {isReadOnly && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
                  <Eye className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>
                    {language === 'es'
                      ? 'Modo Solo Lectura: tu agencia gestiona las respuestas activas.'
                      : 'Read-Only Mode: active replies are managed by your agency.'}
                  </span>
                </div>
              )}

              {selectedThreadUnsubscribed && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-700">
                  <Ban className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {language === 'es'
                      ? 'Este contacto fue dado de baja; no se permiten respuestas desde la consola.'
                      : 'This contact is unsubscribed; outbound replies are disabled.'}
                  </span>
                </div>
              )}

              <textarea
                rows={3}
                disabled={isReadOnly || selectedThreadUnsubscribed}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={t('unibox.replyBoxPlaceholder')}
                className="w-full bg-[#F5F8F6] border border-[#D6E2DC] rounded-lg p-3 text-xs text-[#14213D] placeholder-[#475D54]/60 focus:outline-none focus:border-[#0D9E59] disabled:opacity-50 disabled:cursor-not-allowed transition"
              />

              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] text-[#475D54]">
                    {language === 'es'
                      ? `Envío vía casilla ${selectedThreadMailbox}`
                      : `Dispatched from mailbox ${selectedThreadMailbox}`}
                  </span>
                  <select
                    value=""
                    disabled={isReadOnly || selectedThreadUnsubscribed}
                    onChange={(e) => applyQuickTemplate(e.target.value)}
                    aria-label={language === 'es' ? 'Plantillas rápidas' : 'Quick templates'}
                    className="bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-2.5 py-1.5 text-[11px] text-[#14213D] focus:outline-none disabled:opacity-40 cursor-pointer"
                  >
                    <option value="">
                      {language === 'es' ? 'Plantilla rápida...' : 'Quick template...'}
                    </option>
                    <option value="call">
                      {language === 'es' ? 'Proponer llamada 15 min' : 'Propose 15-min call'}
                    </option>
                    <option value="info">
                      {language === 'es' ? 'Enviar resumen breve' : 'Send brief overview'}
                    </option>
                    <option value="referral">
                      {language === 'es' ? 'Pedir contacto indicado' : 'Ask for right contact'}
                    </option>
                  </select>
                  <button
                    type="button"
                    onClick={handleSuggestAiReply}
                    disabled={isReadOnly || selectedThreadUnsubscribed || isGeneratingSuggestion}
                    className={`flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      aiReplyAllowed
                        ? 'text-[#143326] bg-[#E6F6EE] hover:bg-[#B3E2CA]/55 border-[#B3E2CA]'
                        : 'text-[#475D54] bg-[#F5F8F6] hover:bg-[#ECF2EF] border-[#D6E2DC]'
                    }`}
                  >
                    {isGeneratingSuggestion ? (
                      <RefreshCw className="w-3 h-3 text-[#0D9E59] animate-spin" />
                    ) : (
                      <Bot className={`w-3 h-3 ${aiReplyAllowed ? 'text-[#0D9E59]' : 'text-[#475D54]'}`} />
                    )}
                    <span>
                      {isGeneratingSuggestion
                        ? language === 'es'
                          ? 'Generando...'
                          : 'Generating...'
                        : language === 'es'
                          ? 'Sugerir Respuesta IA'
                          : 'Suggest AI Reply'}
                    </span>
                    {!aiReplyAllowed && (
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-white border border-[#D6E2DC] text-[#14213D]">
                        Growth
                      </span>
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleSendReply}
                  disabled={
                    isReadOnly ||
                    selectedThreadUnsubscribed ||
                    isSendingReply ||
                    !replyText.trim()
                  }
                  className="bg-[#0D9E59] hover:bg-[#0A844A] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold px-4 py-2 rounded-lg transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{t('unibox.sendReply')}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#F5F8F6]">
          <div className="w-14 h-14 rounded-xl bg-white border border-[#D6E2DC] flex items-center justify-center mb-4 text-[#14213D]">
            <Inbox className="w-7 h-7" />
          </div>
          <h3 className="text-base font-bold text-[#14213D] mb-1.5">
            {language === 'es' ? 'Bandeja sincronizada' : 'Inbox synced'}
          </h3>
          <p className="text-xs text-[#475D54] max-w-md leading-relaxed mb-4">
            {language === 'es'
              ? 'Aquí aparecen las respuestas de tus contactos y los avisos de rebote leídos por IMAP desde tus casillas conectadas.'
              : 'Replies from your contacts and bounce notifications synced via IMAP from your connected mailboxes appear here.'}
          </p>
          <button
            type="button"
            onClick={handleSyncInbox}
            disabled={isSyncingImap}
            className="flex items-center gap-2 bg-[#14213D] hover:bg-[#1D2F54] disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 rounded-lg transition cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncingImap ? 'animate-spin' : ''}`} />
            <span>
              {isSyncingImap
                ? language === 'es'
                  ? 'Consultando IMAP...'
                  : 'Checking IMAP...'
                : isReadOnly
                  ? language === 'es'
                    ? 'Actualizar Bandeja'
                    : 'Refresh Inbox'
                  : language === 'es'
                    ? 'Sincronizar Respuestas y Rebotes'
                    : 'Sync Replies & Bounces'}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
