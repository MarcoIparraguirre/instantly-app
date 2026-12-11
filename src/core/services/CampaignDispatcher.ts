import {
  ICampaignRepository,
  ILeadRepository,
  IAccountRepository,
  IBlocklistRepository
} from '../interfaces/storage';
import { ITemplateRenderer } from './TemplateRenderer';
import { ISpintaxService } from './SpintaxService';
import { IAccountRotator } from './AccountRotator';
import { IMailer } from '../mailers/interfaces';
import { WebhookDispatcherService } from './WebhookDispatcherService';
import { CampaignRunResult, DispatchLog } from '@/lib/emailEngine';
import { generateTrackingSignature, generateUnsubscribeSignature } from '../security/crypto';

import { getEligibleLeadsForDispatch } from './MarketReviewGuard';
import { isWithinCampaignSchedule } from './campaignSchedule';
import type { Lead } from '@/types';
import { leadFromRow } from '../storage/supabase/SupabaseLeadRepository';
import { campaignAudience } from './campaignAudience';
import type { AnalyticsService } from './AnalyticsService';

export interface DispatchOptions {
  leads?: Lead[];
  simulationOnly?: boolean;
  batchSize?: number;
  respectSchedule?: boolean;
  baseUrl?: string;
}

export interface ICampaignDispatcher {
  dispatchStep(campaignId: string, options?: DispatchOptions): Promise<CampaignRunResult>;
}

export class CampaignDispatcher implements ICampaignDispatcher {
  constructor(
    private campaignRepo: ICampaignRepository,
    private leadRepo: ILeadRepository,
    private accountRepo: IAccountRepository,
    private templateRenderer: ITemplateRenderer,
    private spintaxService: ISpintaxService,
    private rotator: IAccountRotator,
    private smtpMailer: IMailer,
    private simulatedMailer: IMailer,
    private blocklistRepo?: IBlocklistRepository,
    private webhookDispatcher?: WebhookDispatcherService,
    private analytics?: Pick<AnalyticsService, 'record'>
  ) {}

  private getDateKeyInTimezone(date: Date, timeZone: string): string {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: timeZone || 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date);
    } catch {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date);
    }
  }

  async dispatchStep(campaignId: string, options?: DispatchOptions): Promise<CampaignRunResult> {
    const durable = process.env.NODE_ENV === 'production' && !options?.simulationOnly;
    const campaign = await this.campaignRepo.getCampaignById(campaignId);
    if (!campaign) {
      throw new Error(`Campaign ${campaignId} not found`);
    }

    if (!options?.simulationOnly && process.env.NODE_ENV === 'production') {
      const { resolveWorkspaceById } = await import('./WorkspaceQuotaService');
      const ws = await resolveWorkspaceById(campaign.workspaceId || 'ws-primary');
      if (!ws || !(ws.subscriptionStatus === 'active' ||
        (ws.subscriptionStatus === 'trialing' && ws.trialEndsAt && Date.parse(ws.trialEndsAt) > Date.now()))) {
        throw new Error('Workspace is ineligible for delivery');
      }
    }

    let allLeads = options?.leads;
    let eligibleCount: number | undefined;
    let storedDailyCount: number | undefined;
    if (process.env.NODE_ENV === 'production') {
      const {supabase} = await import('../supabase/client');
      const args = {p_workspace:campaign.workspaceId, p_campaign:campaignId};
      const day = await supabase.rpc('campaign_daily_contacts',{...args,p_zone:campaign.schedule?.timezone || 'America/Buenos_Aires'});
      if (day.error || !Number.isSafeInteger(day.data)) throw new Error('Campaign delivery count unavailable');
      storedDailyCount = day.data;
      if (!allLeads) {
        const [candidates,audience] = await Promise.all([
          supabase.rpc('dispatch_candidates',{...args,p_limit:options?.batchSize || 100,p_preview:Boolean(options?.simulationOnly)}),
          campaignAudience(campaign,this.leadRepo),
        ]);
        if (candidates.error) throw new Error('Dispatch candidates unavailable');
        allLeads = (candidates.data || []).map(leadFromRow);
        eligibleCount = audience.count;
      }
    }
    allLeads ??= await this.leadRepo.getLeads(campaignId, campaign.workspaceId);
    const now = Date.now();
    const readyLeads = getEligibleLeadsForDispatch(campaign, allLeads, now);
    const totalPending = eligibleCount ?? readyLeads.length;

    if (options?.respectSchedule && !isWithinCampaignSchedule(campaign.schedule)) {
      const fromStr = campaign.schedule?.timing?.from || '09:00';
      const toStr = campaign.schedule?.timing?.to || '17:00';
      return {
        campaignId,
        totalPending,
        processed: 0,
        sentCount: 0,
        remainingPending: totalPending,
        outsideScheduleWindow: true,
        scheduledWindow: `${fromStr} - ${toStr}`,
        logs: []
      };
    }

    const scheduleTimezone = campaign.schedule?.timezone || 'America/Buenos_Aires';
    const todayKey = this.getDateKeyInTimezone(new Date(now), scheduleTimezone);
    const sentStatuses = new Set(['sent', 'opened', 'replied', 'completed']);
    const campaignSentToday = storedDailyCount ?? allLeads.filter((l) => {
      if (!l.lastContactedAt || !sentStatuses.has(l.status)) return false;
      const d = new Date(l.lastContactedAt);
      if (Number.isNaN(d.getTime())) return false;
      return this.getDateKeyInTimezone(d, scheduleTimezone) === todayKey;
    }).length;

    const configuredDailyLimit = Number(campaign.schedule?.dailyLimit) || 0;
    const requestedBatchSize =
      Math.min(100, options?.batchSize && options.batchSize > 0 ? options.batchSize : readyLeads.length);
    let effectiveBatchSize = requestedBatchSize;

    if (configuredDailyLimit > 0 && !options?.simulationOnly) {
      const remainingDailyQuota = Math.max(0, configuredDailyLimit - campaignSentToday);
      if (remainingDailyQuota <= 0) {
        return {
          campaignId,
          totalPending,
          processed: 0,
          sentCount: 0,
          bouncedCount: 0,
          suppressedCount: 0,
          skippedCount: 0,
          remainingPending: totalPending,
          dailyLimitReached: true,
          campaignSentToday,
          campaignDailyLimit: configuredDailyLimit,
          logs: [],
        };
      }
      effectiveBatchSize = Math.min(requestedBatchSize, remainingDailyQuota);
    }

    const leads = readyLeads.slice(0, Math.min(effectiveBatchSize, 100));
    const allAccounts = await this.accountRepo.getAccounts(campaign.workspaceId);
    const accounts = allAccounts.filter(
      a => campaign.senderAccountIds.length === 0 || campaign.senderAccountIds.includes(a.id)
    );

    for (const account of accounts) {
      if ((durable && !account.lastUsedAt) || (account.lastUsedAt && this.getDateKeyInTimezone(new Date(account.lastUsedAt), 'UTC') !== this.getDateKeyInTimezone(new Date(now), 'UTC'))) {
        account.sentToday = 0;
      }
    }

    if (accounts.length === 0) {
      throw new Error('No active sender accounts (mailboxes) found for this campaign.');
    }

    if (campaign.steps.length === 0) {
      throw new Error('This campaign does not have any sequence steps configured.');
    }

    const logs: DispatchLog[] = [];
    let sentCount = 0;
    let bouncedCount = 0;
    let suppressedCount = 0;
    let skippedCount = 0;
    const baseUrl = options?.baseUrl || process.env.NEXT_PUBLIC_APP_URL || '';

    // Precompute replied domains if stopOnDomainReply is enabled
    const repliedDomains = new Set<string>();
    if (campaign.options?.stopOnDomainReply) {
      for (const l of allLeads) {
        if (l.status === 'replied') {
          const dom = l.email.split('@')[1]?.toLowerCase().trim();
          if (dom) repliedDomains.add(dom);
        }
      }
    }

    for (const candidate of leads) {
      const lead = options?.simulationOnly ? structuredClone(candidate) : candidate;
      // 1. Check Global Blocklist
      if (this.blocklistRepo && (await this.blocklistRepo.isBlocked(lead.email, campaign.workspaceId))) {
        lead.status = 'unsubscribed';
        if (lead.customVariables) {
          if ('ESTADO' in lead.customVariables) {
            lead.customVariables = { ...lead.customVariables, ESTADO: 'Desuscrito' };
          } else if ('Estado' in lead.customVariables) {
            lead.customVariables = { ...lead.customVariables, Estado: 'Desuscrito' };
          }
        }
        if (!options?.simulationOnly) await this.leadRepo.updateLead(lead);
        suppressedCount++;
        logs.push({
          timestamp: new Date().toISOString(),
          leadEmail: lead.email,
          senderEmail: 'N/A',
          subject: 'Omitido por lista global de exclusión',
          stepNumber: lead.currentStep,
          status: 'suppressed',
          error: 'Email or domain is in global blocklist suppression'
        });
        continue;
      }

      // 2. Check stopOnDomainReply: protect domain relationship if another lead from @domain.com replied
      if (campaign.options?.stopOnDomainReply) {
        const leadDomain = lead.email.split('@')[1]?.toLowerCase().trim();
        if (leadDomain && repliedDomains.has(leadDomain)) {
          skippedCount++;
          logs.push({
            timestamp: new Date().toISOString(),
            leadEmail: lead.email,
            senderEmail: 'N/A',
            subject: 'Omitido por respuesta previa de dominio (stopOnDomainReply)',
            stepNumber: lead.currentStep,
            status: 'skipped',
            error: `Domain @${leadDomain} already replied in this campaign`
          });
          continue;
        }
      }

      const step = campaign.steps.find(s => s.stepNumber === lead.currentStep) || campaign.steps[0];
      if (!step || step.variants.length === 0) continue;

      // 2. Select variant with A/Z weighted distribution
      let variant = step.variants[0];
      if (step.variants.length > 1) {
        const totalWeight = step.variants.reduce((sum, v) => sum + (v.distributionWeight ?? 100), 0);
        let rand = Math.random() * totalWeight;
        for (const v of step.variants) {
          const w = v.distributionWeight ?? 100;
          if (rand < w) {
            variant = v;
            break;
          }
          rand -= w;
        }
      }

      // 3. Rotate sender account (Strict daily limit protection)
      const sender = this.rotator.getNextAccount(accounts);
      if (!sender) {
        logs.push({
          timestamp: new Date().toISOString(),
          leadEmail: lead.email,
          senderEmail: 'N/A',
          subject: 'Límite diario alcanzado',
          stepNumber: step.stepNumber,
          status: 'error',
          error: 'Daily limit reached for all available sender accounts'
        });
        break;
      }

      // 4. Render Subject & Body with variables and spintax
      const rawSubject = this.templateRenderer.render(variant.subject, lead);
      const finalSubject = this.spintaxService.resolve(rawSubject);

      const rawBody = this.templateRenderer.render(variant.body, lead);
      const finalBody = this.spintaxService.resolve(rawBody);

      const isMockAccount =
        sender.smtpHost.includes('ethereal') ||
        sender.smtpPass === 'demo-pass' ||
        sender.smtpPass === 'demo-app-pass' ||
        Boolean(options?.simulationOnly);

      const mailer = isMockAccount ? this.simulatedMailer : this.smtpMailer;

      const unsubSig = generateUnsubscribeSignature(lead.id, campaign.id);
      const unsubUrl = baseUrl
        ? `${baseUrl.replace(/\/$/, '')}/api/track/unsubscribe?leadId=${encodeURIComponent(lead.id)}&campaignId=${encodeURIComponent(campaign.id)}&sig=${encodeURIComponent(unsubSig)}`
        : '';

      let htmlBody: string | undefined;
      if (!campaign.options?.plainTextMode && baseUrl) {
        const escapedHtml = finalBody
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/\n/g, '<br/>');

        let formattedHtml = escapedHtml;
        const isClickTrackingActive = campaign.clickTracking || campaign.options?.clickTracking;
        if (isClickTrackingActive) {
          const urlRegex = /(https?:\/\/[^\s<>"']+)/g;
          formattedHtml = formattedHtml.replace(urlRegex, (matchedUrl) => {
            const sig = generateTrackingSignature(matchedUrl, lead.id);
            const redirectUrl = `${baseUrl.replace(/\/$/, '')}/api/track/click?url=${encodeURIComponent(matchedUrl)}&leadId=${encodeURIComponent(lead.id)}&campaignId=${encodeURIComponent(campaign.id)}&sig=${encodeURIComponent(sig)}`;
            return `<a href="${redirectUrl}" style="color:#2563eb;text-decoration:underline;">${matchedUrl}</a>`;
          });
        }

        const trackPixel = campaign.openTracking !== false
          ? `<img src="${baseUrl.replace(/\/$/, '')}/api/track/open?leadId=${encodeURIComponent(lead.id)}&campaignId=${encodeURIComponent(campaign.id)}&sig=${generateTrackingSignature('open/' + campaign.id, lead.id)}" width="1" height="1" alt="" style="display:none;" />`
          : '';

        const unsubFooter = unsubUrl
          ? `<div style="margin-top:28px;font-size:11px;color:#94a3b8;border-top:1px solid #f1f5f9;padding-top:10px;"><a href="${unsubUrl}" style="color:#64748b;text-decoration:underline;">Dejar de recibir correos</a></div>`
          : '';

        htmlBody = `<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;font-size:14px;line-height:1.6;color:#1e293b;">${formattedHtml}${unsubFooter}</div>${trackPixel}`;
      }

      // Threading and RFC 8058 headers
      const messageId = `<campaign-${campaign.id}-lead-${lead.id}-step-${step.stepNumber}@misender.io>`;
      const inReplyTo = step.stepNumber > 1
        ? `<campaign-${campaign.id}-lead-${lead.id}-step-${step.stepNumber - 1}@misender.io>`
        : undefined;

      const emailHeaders: Record<string, string> = {};
      if (unsubUrl) {
        emailHeaders['List-Unsubscribe'] = `<${unsubUrl}>`;
        emailHeaders['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
      }

      if (durable && isMockAccount) { skippedCount++; continue; }
      const database = durable ? (await import('../supabase/client')).supabase : null;
      if (database) {
        const { data, error } = await database.rpc('reserve_delivery', {
          p_campaign: campaign.id, p_workspace: campaign.workspaceId || 'ws-primary',
          p_lead: lead.id, p_step: step.stepNumber, p_sender: sender.id,
        });
        if (error) throw new Error('Delivery reservation unavailable');
        if (!data) { skippedCount++; continue; }
      }

      const result = await mailer.send(sender, {
        from: sender.email,
        fromName: sender.name,
        to: lead.email,
        subject: finalSubject,
        body: unsubUrl ? `${finalBody}\n\n---\nPara desuscribirte: ${unsubUrl}` : finalBody,
        html: htmlBody,
        messageId,
        inReplyTo,
        references: inReplyTo,
        headers: emailHeaders
      });

      if (result.success) {
        logs.push({
          timestamp: new Date().toISOString(),
          leadEmail: lead.email,
          senderEmail: sender.email,
          subject: finalSubject,
          stepNumber: step.stepNumber,
          status: result.mode === 'simulated' ? 'simulated' : 'sent'
        });

        if (isMockAccount || result.mode === 'simulated') continue;

        if (!database) await this.analytics?.record({
          campaign_id: campaign.id, lead_id: lead.id, workspace_id: campaign.workspaceId || 'ws-primary',
          kind: 'sent', event_key: String(step.stepNumber), occurred_at: new Date().toISOString(),
        });

        // Multistep sequence advancement
        const nextStepNum = step.stepNumber + 1;
        const hasNextStep = campaign.steps.some(s => s.stepNumber === nextStepNum);

        if (hasNextStep) {
          lead.status = 'sent';
          lead.currentStep = nextStepNum;
        } else {
          lead.status = 'completed';
        }
        lead.lastContactedAt = new Date().toISOString();

        if (lead.customVariables) {
          const statusText = lead.status === 'completed' ? 'Completado' : 'Enviado';
          if ('ESTADO' in lead.customVariables) {
            lead.customVariables = { ...lead.customVariables, ESTADO: statusText };
          } else if ('Estado' in lead.customVariables) {
            lead.customVariables = { ...lead.customVariables, Estado: statusText };
          }
        }
        if (database) {
          const { error } = await database.rpc('finish_delivery', {
            p_campaign: campaign.id, p_lead: lead.id, p_step: step.stepNumber,
            p_status: lead.status, p_next: lead.currentStep, p_label: hasNextStep ? 'Enviado' : 'Completado',
          });
          if (error) throw new Error('Delivery accepted but not finalized');
        } else await this.leadRepo.updateLead(lead);

        sentCount++;
        sender.sentToday = (sender.sentToday || 0) + 1;
        sender.totalSent = (sender.totalSent || 0) + 1;
        sender.lastUsedAt = new Date().toISOString();
        if (!database) await this.accountRepo.saveAccount(sender);

        // Dispatch Webhook in background
        if (this.webhookDispatcher) {
          await this.webhookDispatcher.trigger('email.sent', {
            campaignId: campaign.id,
            campaignName: campaign.name,
            leadEmail: lead.email,
            senderEmail: sender.email,
            subject: finalSubject,
            stepNumber: step.stepNumber
          }, campaign.workspaceId || 'ws-primary').catch(() => {});
        }
      } else {
        logs.push({
          timestamp: new Date().toISOString(),
          leadEmail: lead.email,
          senderEmail: sender.email,
          subject: finalSubject,
          stepNumber: step.stepNumber,
          status: 'error',
          error: result.error || 'Dispatch error'
        });

        if (database && result.temporaryRejection) {
          // SMTP explicitly refused this attempt. An ambiguous disconnect retains the reservation.
          const { error } = await database.from('dispatch_attempts').delete()
            .eq('campaign_id', campaign.id).eq('lead_id', lead.id).eq('step_number', step.stepNumber).eq('state', 'reserved');
          if (error) throw new Error('Could not schedule a retry after SMTP rejection');
        }
        if (!result.permanentRecipientFailure || isMockAccount) continue;
        lead.status = 'bounced';
        lead.lastContactedAt = new Date().toISOString();
        if (lead.customVariables) {
          if ('ESTADO' in lead.customVariables) {
            lead.customVariables = { ...lead.customVariables, ESTADO: 'Rebotado' };
          } else if ('Estado' in lead.customVariables) {
            lead.customVariables = { ...lead.customVariables, Estado: 'Rebotado' };
          }
        }
        if (database) {
          const { error } = await database.rpc('finish_delivery', {
            p_campaign: campaign.id, p_lead: lead.id, p_step: step.stepNumber,
            p_status: 'bounced', p_next: lead.currentStep, p_label: 'Rebotado',
          });
          if (error) throw new Error('Could not finalize permanent rejection');
        } else await this.leadRepo.updateLead(lead);
        bouncedCount++;
        sender.bounceCount = (sender.bounceCount || 0) + 1;
        if (!database) await this.accountRepo.saveAccount(sender);

        // Trigger Webhook for bounced lead
        if (this.webhookDispatcher) {
          await this.webhookDispatcher.trigger('lead.bounced', {
            campaignId: campaign.id,
            leadEmail: lead.email,
            error: result.error
          }, campaign.workspaceId || 'ws-primary').catch(() => {});
        }
      }
    }

    campaign.stats.sent += sentCount;
    campaign.stats.bounced = (campaign.stats.bounced || 0) + bouncedCount;
    if (!durable && (sentCount || bouncedCount)) await this.campaignRepo.saveCampaign(campaign);

    const remainingPending = Math.max(
      0,
      totalPending - sentCount - bouncedCount - suppressedCount - skippedCount
    );
    const finalSentToday = campaignSentToday + sentCount;
    const dailyLimitReached =
      configuredDailyLimit > 0 &&
      !options?.simulationOnly &&
      finalSentToday >= configuredDailyLimit &&
      remainingPending > 0;

    return {
      campaignId,
      totalPending,
      processed: leads.length,
      sentCount,
      bouncedCount,
      suppressedCount,
      skippedCount,
      remainingPending,
      dailyLimitReached,
      campaignSentToday: finalSentToday,
      campaignDailyLimit: configuredDailyLimit || undefined,
      logs
    };
  }
}
