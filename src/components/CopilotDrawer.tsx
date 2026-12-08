'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Bot, X, Send, AlertCircle, CheckCircle, ShieldAlert, Lock, ArrowUpRight } from 'lucide-react';
import { Campaign, CopilotMessage, ActionApproval, hasWorkspaceFeature, normalizeRole } from '@/types';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';

interface CopilotDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  campaign: Campaign | null;
  onCampaignUpdated: (updated: Campaign) => void;
}

export default function CopilotDrawer({ isOpen, onClose, campaign, onCampaignUpdated }: CopilotDrawerProps) {
  const { t, language } = useLanguage();
  const { user, currentWorkspace } = useAuth();
  const isEs = language === 'es';
  const copilotAllowed =
    normalizeRole(user?.role) === 'super_admin' ||
    hasWorkspaceFeature(currentWorkspace, 'copilot');
  const msgSeqRef = useRef(0);
  const nowLabel = () => (language === 'es' ? 'Ahora' : 'Just now');
  const [messages, setMessages] = useState<CopilotMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content: t('copilot.welcome'),
      timestamp: '',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const nextId = (prefix = 'msg') => `${prefix}-${++msgSeqRef.current}`;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [isOpen, onClose]);

  // Mutual exclusivity: close copilot when an accounts drawer/modal is opened
  useEffect(() => {
    const handleCloseFromAccounts = () => {
      if (isOpen) {
        onClose();
      }
    };
    window.addEventListener('misender:close-copilot', handleCloseFromAccounts);
    return () => window.removeEventListener('misender:close-copilot', handleCloseFromAccounts);
  }, [isOpen, onClose]);

  // Mutual exclusivity: notify accounts view to close its drawers/modals when copilot opens
  useEffect(() => {
    if (isOpen) {
      window.dispatchEvent(new CustomEvent('misender:close-accounts-drawer'));
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSend = async (customText?: string) => {
    const textToSend = customText || input;
    if (!textToSend.trim() || loading) return;

    const userMsg: CopilotMessage = {
      id: nextId('usr'),
      role: 'user',
      content: textToSend,
      timestamp: nowLabel(),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!customText) setInput('');
    setLoading(true);

    try {
      const res = await fetch('/api/copilot/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: currentWorkspace.id,
          message: textToSend,
          campaignId: campaign?.id,
          language,
        }),
      });

      const data = await res.json();
      if (res.ok) {
        const assistantMsg: CopilotMessage = {
          id: nextId('ast'),
          role: 'assistant',
          content: data.reply,
          timestamp: nowLabel(),
          approval: data.approval,
        };
        setMessages((prev) => [...prev, assistantMsg]);
        if (data.updatedCampaign) {
          onCampaignUpdated(data.updatedCampaign);
        }
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: nextId('err'),
            role: 'assistant',
            content:
              data.error ||
              (language === 'es' ? 'No se pudo procesar la solicitud.' : 'Failed to process request.'),
            timestamp: nowLabel(),
          },
        ]);
      }
    } catch (err) {
      console.error(err);
      setMessages((prev) => [
        ...prev,
        {
          id: nextId('err'),
          role: 'assistant',
          content:
            language === 'es'
              ? 'Error de conexión con el asistente.'
              : 'Network error communicating with assistant.',
          timestamp: nowLabel(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleApprovalAction = async (approval: ActionApproval, status: 'approved' | 'rejected') => {
    setLoading(true);
    try {
      const res = await fetch('/api/copilot/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: currentWorkspace.id,
          actionApproval: { ...approval, status },
          campaignId: campaign?.id,
          language,
        }),
      });

      const data = await res.json();
      if (res.ok) {
        setMessages((prev) =>
          prev.map((m) =>
            m.approval?.id === approval.id
              ? { ...m, approval: { ...approval, status } }
              : m
          )
        );

        setMessages((prev) => [
          ...prev,
          {
            id: nextId('ast'),
            role: 'assistant',
            content: data.reply,
            timestamp: nowLabel(),
          },
        ]);

        if (data.updatedCampaign) {
          onCampaignUpdated(data.updatedCampaign);
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const quickPrompts = [
    {
      label: t('copilot.chipSequence'),
      prompt:
        language === 'es'
          ? 'Ayúdame a crear una secuencia completa de prospección en 3 pasos'
          : 'Help me create a complete 3-step cold email sequence',
    },
    {
      label: t('copilot.chipSpam'),
      prompt:
        language === 'es'
          ? 'Auditar y escanear palabras spam en la campaña'
          : 'Audit this campaign sequence for spam words and suggest replacements',
    },
    {
      label: t('copilot.chipSpintax'),
      prompt:
        language === 'es'
          ? 'Aplicar variaciones spintax al Paso 1'
          : 'Apply spintax variations to Step 1 body',
    },
    {
      label: t('copilot.chipDiagnose'),
      prompt:
        language === 'es'
          ? 'Diagnóstico de salud de la campaña'
          : 'Diagnose campaign deliverability and health',
    },
  ];

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/75 z-40 transition-opacity"
        aria-hidden="true"
      />
      <div className="fixed inset-y-0 right-0 w-full sm:w-[480px] bg-white border-l border-[#D6E2DC] shadow-md z-50 flex flex-col transition-all text-[#14213D]">
        {/* Header */}
        <div className="h-16 px-5 border-b border-[#D6E2DC] flex items-center justify-between bg-white shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-[#14213D] text-[#5EE8A5] flex items-center justify-center">
              <Bot className="w-4 h-4" />
            </div>
            <div>
              <div className="font-semibold text-[#14213D] text-sm flex items-center gap-2">
                <span>{t('copilot.title')}</span>
                <span className="w-2 h-2 rounded-full bg-[#0D9E59]" />
              </div>
              <div className="text-[11px] text-[#475D54] truncate max-w-[280px]">
                {campaign ? `${t('copilot.context')} ${campaign.name}` : t('copilot.generalAssistant')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="p-1.5 rounded-lg text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF] transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!copilotAllowed ? (
          <div className="flex-1 flex items-center justify-center p-6 bg-[#F5F8F6]">
            <div className="bg-white border border-[#D6E2DC] rounded-xl p-6 text-center space-y-4 max-w-sm shadow-sm">
              <div className="w-10 h-10 rounded-xl bg-[#ECF2EF] border border-[#D6E2DC] flex items-center justify-center mx-auto text-[#14213D]">
                <Lock className="w-4 h-4" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-sm font-bold text-[#14213D]">
                  {isEs ? 'Copiloto IA disponible desde Growth' : 'AI Copilot requires Growth plan'}
                </h3>
                <p className="text-xs text-[#475D54] leading-relaxed">
                  {isEs
                    ? 'Genera secuencias, detecta palabras spam y optimiza campañas asistido por IA activando Growth o Agency.'
                    : 'Generate sequences, scan spam triggers, and diagnose campaigns with AI on Growth or Agency.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  window.dispatchEvent(new CustomEvent('misender:navigate-tab', { detail: 'billing' }));
                }}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#14213D] hover:bg-[#1D2F54] text-white text-xs font-semibold transition cursor-pointer"
              >
                <span>{isEs ? 'Ver planes' : 'View plans'}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Quick Action Chips */}
            <div className="p-3 border-b border-[#D6E2DC] bg-[#F5F8F6] flex flex-wrap items-center gap-1.5 shrink-0">
              {quickPrompts.map((qp, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => handleSend(qp.prompt)}
                  disabled={loading}
                  className="text-[11px] bg-white hover:bg-[#E6F6EE] text-[#475D54] hover:text-[#14213D] border border-[#D6E2DC] hover:border-[#B3E2CA] px-2.5 py-1.5 rounded-lg transition cursor-pointer disabled:opacity-50"
                >
                  <span>{qp.label}</span>
                </button>
              ))}
            </div>

            {/* Messages Scroll Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#F5F8F6]">
              {messages.map((msg) => {
                const isError = msg.id.startsWith('err-');
                const displayContent = msg.id === 'welcome' ? t('copilot.welcome') : msg.content;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                        msg.role === 'user'
                          ? 'bg-[#14213D] text-white rounded-tr-none shadow-sm'
                          : isError
                            ? 'bg-rose-50 text-rose-700 border border-rose-200 rounded-tl-none'
                            : 'bg-white text-[#14213D] border border-[#D6E2DC] shadow-sm rounded-tl-none whitespace-pre-wrap'
                      }`}
                    >
                      {isError ? (
                        <div className="flex items-start gap-2 text-xs">
                          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-bold text-rose-800 mr-1">Error:</span>
                            <span>{displayContent}</span>
                          </div>
                        </div>
                      ) : (
                        displayContent
                      )}
                    </div>

                    {/* Action Approval Card (Human-in-the-Loop) */}
                    {msg.approval && (
                      <div className="mt-3 w-[90%] bg-white border border-[#14213D]/30 rounded-xl p-3.5 shadow-md">
                        <div className="flex items-center gap-2 text-[#14213D] text-xs font-semibold mb-1.5">
                          <ShieldAlert className="w-4 h-4 text-[#14213D]" />
                          <span>{t('copilot.actionRequiresApproval')}</span>
                        </div>
                        <p className="text-xs text-[#475D54] mb-3">{msg.approval.description}</p>

                        {msg.approval.status === 'pending' ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleApprovalAction(msg.approval!, 'approved')}
                              disabled={loading}
                              className="flex-1 bg-[#14213D] hover:bg-[#1D2F54] text-white text-xs font-semibold py-2 px-3 rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle className="w-3.5 h-3.5 text-[#5EE8A5]" />
                              <span>{t('copilot.approveAndApply')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApprovalAction(msg.approval!, 'rejected')}
                              disabled={loading}
                              className="bg-[#ECF2EF] hover:bg-[#D6E2DC] border border-[#D6E2DC] text-[#475D54] hover:text-[#14213D] text-xs font-semibold py-2 px-3 rounded-lg transition cursor-pointer disabled:opacity-50"
                            >
                              {t('common.cancel')}
                            </button>
                          </div>
                        ) : (
                          <div className="text-[11px] font-medium text-[#475D54] flex items-center gap-1.5">
                            {msg.approval.status === 'approved' ? (
                              <span className="text-[#143326] flex items-center gap-1">
                                <CheckCircle className="w-3.5 h-3.5" /> {t('copilot.approvedAndExecuted')}
                              </span>
                            ) : (
                              <span className="text-rose-700 flex items-center gap-1">
                                <AlertCircle className="w-3.5 h-3.5" /> {t('copilot.actionCancelled')}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    <span className="text-[10px] font-mono tabular-nums text-[#475D54] mt-1 px-1">
                      {msg.id === 'welcome' ? nowLabel() : msg.timestamp}
                    </span>
                  </div>
                );
              })}

              {loading && (
                <div className="flex items-center gap-2 text-[#475D54] text-xs py-2">
                  <div className="w-4 h-4 border-2 border-[#14213D] border-t-transparent rounded-full animate-spin" />
                  <span>{t('copilot.thinking')}</span>
                </div>
              )}
            </div>

            {/* Input Box */}
            <div className="p-3 border-t border-[#D6E2DC] bg-white shrink-0">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSend();
                }}
                className="flex items-center gap-2 bg-[#F5F8F6] border border-[#D6E2DC] rounded-xl px-3 py-2 focus-within:border-[#14213D] transition"
              >
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={t('copilot.placeholder')}
                  disabled={loading}
                  className="flex-1 bg-transparent text-sm text-[#14213D] placeholder-[#475D54]/60 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={loading || !input.trim()}
                  aria-label="Send"
                  className="p-1.5 rounded-lg bg-[#14213D] hover:bg-[#1D2F54] disabled:opacity-40 text-white transition cursor-pointer disabled:cursor-not-allowed"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </>
        )}
      </div>
    </>
  );
}
