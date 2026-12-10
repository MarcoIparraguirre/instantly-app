import {useEffect,useState,useRef} from 'react';
import {useFeedback} from '@/context/FeedbackContext';
import {isWithinCampaignSchedule} from '@/core/services/campaignSchedule';
import type {Campaign} from '@/types';

interface DispatchLogItem {
  status?: string;
  error?: string;
  leadEmail?: string;
  senderEmail?: string;
  subject?: string;
  stepNumber?: number;
  timestamp?: string;
}

interface DispatchResultState {
  scheduledNotice?: string;
  suppressedNotice?: string;
  dailyLimitNotice?: string;
  skippedCount?: number;
  error?: string;
  campaignId?: string;
  totalPending?: number;
  processed?: number;
  sentCount?: number;
  suppressedCount?: number;
  logs?: DispatchLogItem[];
}


export function formatNowInTimezone(timezone: string, now: Date): string {
  try {
    return new Intl.DateTimeFormat('es-AR', {
      timeZone: timezone || 'UTC',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(now);
  } catch {
    return new Intl.DateTimeFormat('es-AR', {
      timeZone: 'UTC',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(now);
  }
}

function computeJitterDelayMs(baseDelaySeconds: number, jitterSeconds: number): number {
  const base = Math.max(0, baseDelaySeconds || 0);
  const jitter = Math.max(0, jitterSeconds || 0);
  return (base + (jitter > 0 ? Math.random() * jitter : 0)) * 1000;
}

export function useCampaignDispatch({campaign,workspaceId,isReadOnly,isEs,confirmMarketReview,onUpdateCampaign,onRefreshLeads,eligibleCount}:{
  campaign:Campaign;workspaceId:string;isReadOnly:boolean;isEs:boolean;eligibleCount:number;
  confirmMarketReview:(mode:'send')=>Promise<string[]|null>;onUpdateCampaign:(updated:Campaign)=>void;onRefreshLeads?:()=>void;
}) {
  const {showToast,confirm}=useFeedback();
  const [isSending, setIsSending] = useState(false);
  const [dispatchResult, setDispatchResult] = useState<DispatchResultState | null>(null);
  const cancelSendRef = useRef(false);
  const sleepResolveRef = useRef<(() => void) | null>(null);
  useEffect(()=>()=>{cancelSendRef.current=true;sleepResolveRef.current?.();},[]);
  const [sendProgress, setSendProgress] = useState<{ sent: number; total: number } | null>(null);

  const sleepCancelable = (ms: number): Promise<void> => {
    if (ms <= 0 || cancelSendRef.current) return Promise.resolve();
    return new Promise((resolve) => {
      const finish = () => {
        sleepResolveRef.current = null;
        resolve();
      };
      const timer = window.setTimeout(finish, ms);
      sleepResolveRef.current = () => {
        window.clearTimeout(timer);
        finish();
      };
    });
  };

  const handleCancelRun = () => {
    cancelSendRef.current = true;
    sleepResolveRef.current?.();
  };

  const handleRunCampaign = async (
    simulationOnly: boolean = false,
    respectSchedule: boolean = false,
    marketReviewConfirmed: boolean = false
  ) => {
    if (isReadOnly) return;
    if (!simulationOnly && !respectSchedule && !isWithinCampaignSchedule(campaign.schedule)) {
      const tz = campaign.schedule?.timezone || 'America/Buenos_Aires';
      const nowLabel = formatNowInTimezone(tz, new Date());
      const outConfirmed = await confirm({
        title: isEs ? 'Enviar fuera de la ventana horaria' : 'Send outside scheduled window',
        description: isEs
          ? `La hora actual en ${tz} es ${nowLabel}, fuera de la franja configurada (${campaign.schedule?.timing?.from || '09:00'} - ${campaign.schedule?.timing?.to || '17:00'}). ¿Confirmás despachar igual ahora?`
          : `Current time in ${tz} is ${nowLabel}, outside your configured window (${campaign.schedule?.timing?.from || '09:00'} - ${campaign.schedule?.timing?.to || '17:00'}). Dispatch immediately anyway?`,
        confirmLabel: isEs ? 'Enviar fuera de ventana' : 'Send outside window',
        cancelLabel: isEs ? 'Cancelar' : 'Cancel',
        variant: 'danger',
        initialFocus: 'cancel',
      });
      if (!outConfirmed) return;
    }

    if (!simulationOnly && !marketReviewConfirmed) {
      const ackCountries = await confirmMarketReview('send');
      if (ackCountries === null) return;
    }

    cancelSendRef.current = false;
    setIsSending(true);
    setDispatchResult(null);
    const pendingTotal = eligibleCount;
    setSendProgress({ sent: 0, total: pendingTotal });

    try {
      const batchSize = simulationOnly ? 50 : 5;
      let cumulativeSent = 0;
      let cumulativeProcessed = 0;
      let cumulativeSuppressed = 0;
      let cumulativeSkipped = 0;
      const allLogs: DispatchLogItem[] = [];
      let safetyIterations = 0;

      while (safetyIterations < 200) {
        if (cancelSendRef.current) break;
        safetyIterations++;
        const res = await fetch(
          `/api/campaigns/${campaign.id}/send?workspaceId=${encodeURIComponent(workspaceId)}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              simulationOnly,
              batchSize,
              respectSchedule,
              workspaceId: workspaceId,
              marketReviewAcknowledged: !simulationOnly
            })
          }
        );
        const data = await res.json();

        if (!res.ok || data.error) {
          const errMsg = data.error || (isEs ? 'Error enviando lote de campaña' : 'Batch send error');
          setDispatchResult({ error: errMsg });
          showToast({
            title: isEs ? 'Error en envío' : 'Dispatch error',
            description: errMsg,
            variant: 'error'
          });
          break;
        }

        if (data.outsideScheduleWindow) {
          const notice = isEs
            ? `Campaña activada en espera: se enviará automáticamente en tu franja programada (${data.scheduledWindow}). El cron diario del servidor corre a las 13:00 UTC.`
            : `Campaign armed: emails will dispatch automatically within your scheduled window (${data.scheduledWindow}). Server cron runs daily at 13:00 UTC.`;
          setDispatchResult({ scheduledNotice: notice });
          showToast({
            title: isEs ? 'Campaña programada en espera' : 'Campaign scheduled',
            description: data.scheduledWindow,
            variant: 'info'
          });
          break;
        }

        cumulativeSent += data.sentCount || 0;
        cumulativeProcessed += data.processed || 0;
        cumulativeSuppressed += data.suppressedCount || 0;
        cumulativeSkipped += data.skippedCount || 0;
        if (Array.isArray(data.logs)) {
          allLogs.push(...data.logs);
          if (allLogs.length>200) allLogs.splice(0,allLogs.length-200);
        }

        const totalTarget = Math.max(pendingTotal, cumulativeSent + (data.remainingPending || 0));
        setSendProgress({ sent: cumulativeSent, total: totalTarget });

        if (data.dailyLimitReached) {
          const sentTodayVal = data.campaignSentToday ?? cumulativeSent;
          const limitVal = data.campaignDailyLimit ?? campaign.schedule?.dailyLimit ?? 50;
          const limitMsg = isEs
            ? `Límite diario de la secuencia alcanzado (${sentTodayVal}/${limitVal}). Los envíos pendientes continuarán en la próxima jornada.`
            : `Sequence daily limit reached (${sentTodayVal}/${limitVal}). Remaining leads will continue on the next cycle.`;
          setDispatchResult({
            campaignId: campaign.id,
            totalPending: pendingTotal,
            processed: cumulativeProcessed,
            sentCount: cumulativeSent,
            suppressedCount: cumulativeSuppressed,
            skippedCount: cumulativeSkipped,
            dailyLimitNotice: limitMsg,
            logs: allLogs,
          });
          showToast({
            title: isEs ? 'Límite diario alcanzado' : 'Daily limit reached',
            description: `${sentTodayVal}/${limitVal}`,
            variant: 'info',
          });
          break;
        }

        if (!data.remainingPending || data.remainingPending <= 0 || data.sentCount === 0 || cancelSendRef.current) {
          const firstErrorLog = allLogs.find(l => l.status === 'error');
          const suppressedTotal =
            cumulativeSuppressed || allLogs.filter(l => l.status === 'suppressed').length;

          if (cumulativeSent === 0 && firstErrorLog?.error) {
            setDispatchResult({
              error: `Fallo SMTP: ${firstErrorLog.error}`,
              suppressedCount: suppressedTotal,
              skippedCount: cumulativeSkipped,
            });
            showToast({
              title: isEs ? 'Fallo SMTP' : 'SMTP failure',
              description: firstErrorLog.error,
              variant: 'error'
            });
          } else if (cumulativeSent === 0 && suppressedTotal > 0) {
            const suppressedNotice = isEs
              ? `${suppressedTotal} destinatario(s) excluido(s) por lista de exclusión. No se realizaron envíos.`
              : `${suppressedTotal} recipient(s) skipped by suppression list. No emails were sent.`;
            setDispatchResult({
              campaignId: campaign.id,
              totalPending: pendingTotal,
              processed: cumulativeProcessed,
              sentCount: 0,
              suppressedCount: suppressedTotal,
              skippedCount: cumulativeSkipped,
              suppressedNotice,
              logs: allLogs
            });
            showToast({
              title: isEs ? 'Envíos omitidos por supresión' : 'Skipped due to suppression',
              description: suppressedNotice,
              variant: 'info'
            });
          } else {
            const suppressedNotice =
              suppressedTotal > 0
                ? isEs
                  ? `${suppressedTotal} destinatario(s) omitido(s) por lista de exclusión.`
                  : `${suppressedTotal} recipient(s) skipped by suppression list.`
                : undefined;
            setDispatchResult({
              campaignId: campaign.id,
              totalPending: pendingTotal,
              processed: cumulativeProcessed,
              sentCount: cumulativeSent,
              suppressedCount: suppressedTotal,
              skippedCount: cumulativeSkipped,
              suppressedNotice,
              logs: allLogs
            });
            showToast({
              title: cancelSendRef.current
                ? isEs
                  ? 'Envío detenido'
                  : 'Dispatch stopped'
                : simulationOnly
                  ? isEs
                    ? 'Simulación completada'
                    : 'Simulation complete'
                  : isEs
                    ? 'Envío completado'
                    : 'Dispatch complete',
              description: isEs
                ? `${cumulativeSent} correos procesados${cumulativeSkipped > 0 ? ` · ${cumulativeSkipped} omitidos por dominio` : ''}`
                : `${cumulativeSent} emails processed${cumulativeSkipped > 0 ? ` · ${cumulativeSkipped} domain-skipped` : ''}`,
              variant: 'success'
            });
          }
          break;
        }

        if (!simulationOnly) {
          const baseDelay = Number(campaign.schedule?.batchDelaySeconds) || 0;
          const jitter = Number(campaign.schedule?.jitterSeconds) || 0;
          const waitMs = computeJitterDelayMs(baseDelay, jitter);
          if (waitMs > 0) {
            await sleepCancelable(waitMs);
          }
        }
      }

      const refreshed = await fetch(
        `/api/campaigns/${campaign.id}?workspaceId=${encodeURIComponent(workspaceId)}`
      ).then(r => r.json());
      if (refreshed && refreshed.id) {
        onUpdateCampaign(refreshed);
      }
      if (onRefreshLeads) onRefreshLeads();
    } catch (err: unknown) {
      console.error(err);
      const errMsg =
        err instanceof Error
          ? err.message
          : isEs
            ? 'Error de red durante el envío'
            : 'Network error during dispatch';
      setDispatchResult({ error: errMsg });
      showToast({
        title: isEs ? 'Error de envío' : 'Dispatch error',
        description: errMsg,
        variant: 'error'
      });
    } finally {
      cancelSendRef.current = false;
      sleepResolveRef.current = null;
      setIsSending(false);
      setSendProgress(null);
    }
  };

  return {isSending,dispatchResult,setDispatchResult,sendProgress,handleCancelRun,handleRunCampaign};
}
