import { NextRequest, NextResponse } from 'next/server';
import { authorizeCronRequest } from '@/core/security/cronAuth';
import { container } from '@/core/container';
import { ImapInboxService } from '@/core/services/ImapInboxService';
import { AutomationEngineService } from '@/core/services/AutomationEngineService';
import { runCronBatch, type CronJob } from '@/core/services/cronWork';
import { supabase } from '@/core/supabase/client';
import { EmailThread } from '@/types';

export const maxDuration = 90;

async function handleCronUniboxSync(req: NextRequest, job?: CronJob): Promise<Response> {
  const auth = authorizeCronRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const targetWorkspaceId = searchParams.get('workspaceId')?.trim() || undefined;

    if (process.env.NODE_ENV === 'production' && !job) return runCronBatch('inbox', targetWorkspaceId || null, item => handleCronUniboxSync(req,item));
    const assigned = job ? await container.accountRepo.getAccountById(job.resource_id) : undefined;
    const allAccounts = job ? (assigned?.workspaceId === job.workspace_id ? [assigned] : []) : await container.accountRepo.getAccounts(targetWorkspaceId);
    const workspaceSet = targetWorkspaceId ? new Set([targetWorkspaceId]) :
      new Set(allAccounts.map(account => account.workspaceId || 'ws-primary'));

    const imapService = new ImapInboxService();
    let accountsSynced = 0;
    let moreDue = false;
    let threadsSaved = 0;
    let repliedUpdated = 0;
    let bouncedUpdated = 0;
    let oooPostponed = 0;
    let dealsCreated = 0;
    let automationsTriggered = 0;
    const errors: string[] = [];

    for (const wsId of workspaceSet) {
      const wsAccounts = allAccounts.filter(a => (a.workspaceId || 'ws-primary') === wsId);
      const [wsLeads, wsCampaigns] = job ? [[], []] : await Promise.all([
        container.leadRepo.getLeads(undefined, wsId), container.campaignRepo.getCampaigns(wsId),
      ]);

      const acknowledgements: Array<() => Promise<void>> = [];
      const wsThreads: EmailThread[] = [];
      const wsBounced: { email: string; reason: string; timestamp: string }[] = [];
      const wsReplied = new Set<string>();

      async function syncMailbox(account: (typeof wsAccounts)[number]) {
        try {
          const res = await imapService.syncAccountInbox(account, wsLeads, wsCampaigns, Boolean(job));
          if (job && res.matchedLeads) wsLeads.push(...res.matchedLeads);
          if (res.acknowledge) acknowledgements.push(res.acknowledge);
          moreDue ||= Boolean(res.hasMore);
          accountsSynced++;
          wsThreads.push(...res.threads);
          wsBounced.push(...res.bouncedEmails);
          res.repliedEmails.forEach(e => wsReplied.add(e.toLowerCase().trim()));
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : 'IMAP sync error';
          errors.push(`${account.email}: ${message}`);
        }
      }

      const pending = wsAccounts.values();
      await Promise.all(Array.from({ length: Math.min(4, wsAccounts.length) }, async () => {
        for (const account of pending) await syncMailbox(account);
      }));

      const bouncedSet = new Set(wsBounced.map(b => b.email.toLowerCase().trim()));
      let leadsModified = false;

      for (const lead of wsLeads) {
        const normEmail = (lead.email || '').toLowerCase().trim();
        const leadName =
          `${lead.firstName || ''} ${lead.lastName || ''}`.trim() || normEmail;

        if (lead.status === 'unsubscribed') continue;
        if (bouncedSet.has(normEmail) && lead.status !== 'bounced') {
          lead.status = 'bounced';
          if (lead.customVariables && 'ESTADO' in lead.customVariables) {
            lead.customVariables = { ...lead.customVariables, ESTADO: 'Rebotado' };
          }
          await container.leadRepo.updateLead(lead);
          leadsModified = true;
          bouncedUpdated++;

          const bouncePayload = {
            leadId: lead.id,
            leadEmail: lead.email,
            leadName,
            firstName: lead.firstName,
            lastName: lead.lastName,
            companyName: lead.companyName,
            campaignId: lead.campaignId,
            workspaceId: wsId
          };

          container.webhookDispatcher
            .trigger('lead.bounced', bouncePayload, wsId)
            .catch(() => {});

          try {
            const runs = await AutomationEngineService.executeTrigger(
              wsId,
              'lead.bounced',
              bouncePayload
            );
            automationsTriggered += runs.length;
          } catch (err) {
            console.warn('Cron unibox-sync AutomationEngine lead.bounced error:', err);
          }
        } else if (wsReplied.has(normEmail) && lead.status !== 'replied') {
          const matchingThread = wsThreads.find(
            t => t.leadEmail.toLowerCase().trim() === normEmail
          );
          const lastMsg = matchingThread?.messages[matchingThread.messages.length - 1];

          // OOO Guard via container.uniboxClassifier
          if (lastMsg) {
            const oooCheck = container.uniboxClassifier.classify(
              lastMsg.subject,
              lastMsg.body,
              {
                leadId: lead.id,
                leadName,
                leadEmail: lead.email,
                companyName: lead.companyName
              }
            );
            if (oooCheck.sentiment === 'out-of-office') {
              lead.lastContactedAt = new Date().toISOString();
              await container.leadRepo.updateLead(lead);
              leadsModified = true;
              oooPostponed++;
              continue;
            }
          }

          lead.status = 'replied';
          if (lead.customVariables && 'ESTADO' in lead.customVariables) {
            lead.customVariables = { ...lead.customVariables, ESTADO: 'Respondido' };
          }
          await container.leadRepo.updateLead(lead);
          leadsModified = true;
          repliedUpdated++;

          let sentiment = matchingThread?.sentiment || 'interested';
          let createdDealId: string | undefined;

          if (lastMsg) {
            try {
              const processed = await container.uniboxClassifier.processIncomingReply(
                lastMsg.subject,
                lastMsg.body,
                {
                  workspaceId: wsId,
                  leadId: lead.id,
                  leadName,
                  leadEmail: lead.email,
                  companyName: lead.companyName
                }
              );
              if (processed?.sentiment) {
                sentiment = processed.sentiment;
              }
              if (processed?.autoCreatedDeal) {
                dealsCreated++;
                createdDealId = processed.autoCreatedDeal.id;
                container.webhookDispatcher
                  .trigger(
                    'deal.created',
                    {
                      dealId: processed.autoCreatedDeal.id,
                      leadId: lead.id,
                      leadEmail: lead.email,
                      companyName: lead.companyName,
                      value: processed.autoCreatedDeal.value,
                      stage: processed.autoCreatedDeal.stage,
                      workspaceId: wsId
                    },
                    wsId
                  )
                  .catch(() => {});
              }
            } catch (err) {
              console.warn('Cron unibox-sync processIncomingReply error:', err);
            }
          }

          const replyPayload = {
            leadId: lead.id,
            leadEmail: lead.email,
            leadName,
            firstName: lead.firstName,
            lastName: lead.lastName,
            companyName: lead.companyName,
            campaignId: lead.campaignId,
            sentiment,
            dealId: createdDealId,
            workspaceId: wsId
          };

          container.webhookDispatcher
            .trigger('lead.replied', replyPayload, wsId)
            .catch(() => {});

          try {
            const replyRuns = await AutomationEngineService.executeTrigger(
              wsId,
              'lead.replied',
              replyPayload
            );
            automationsTriggered += replyRuns.length;
          } catch (err) {
            console.warn('Cron unibox-sync AutomationEngine lead.replied error:', err);
          }

          if (sentiment === 'interested' || sentiment === 'meeting-booked') {
            container.webhookDispatcher
              .trigger('lead.interested', replyPayload, wsId)
              .catch(() => {});

            try {
              const interestedRuns = await AutomationEngineService.executeTrigger(
                wsId,
                'lead.interested',
                replyPayload
              );
              automationsTriggered += interestedRuns.length;
            } catch (err) {
              console.warn('Cron unibox-sync AutomationEngine lead.interested error:', err);
            }
          }
        }
      }

      if (job && leadsModified) {
        const campaigns = [...new Set(wsLeads.map(l => l.campaignId))];
        for (const id of campaigns) {
          const { error } = await supabase.rpc('sync_reply_stats', {p_workspace:wsId,p_campaign:id});
          if (error) throw new Error('Campaign statistics unavailable');
        }
      } else if (leadsModified && wsCampaigns.length > 0) {
        for (const camp of wsCampaigns) {
          const campLeads = wsLeads.filter(l => l.campaignId === camp.id);
          const sentCount = campLeads.filter(l => l.status !== 'pending').length;
          const openedCount = campLeads.filter(
            l => l.status === 'opened' || l.status === 'replied'
          ).length;
          const repliedCount = campLeads.filter(l => l.status === 'replied').length;
          const bouncedCount = campLeads.filter(l => l.status === 'bounced').length;

          const nextStats = {
            ...camp.stats,
            sent: Math.max(camp.stats.sent, sentCount),
            opened: Math.max(camp.stats.opened, openedCount),
            replied: Math.max(camp.stats.replied, repliedCount),
            bounced: Math.max(camp.stats.bounced, bouncedCount)
          };

          if (
            camp.stats.sent !== nextStats.sent ||
            camp.stats.opened !== nextStats.opened ||
            camp.stats.replied !== nextStats.replied ||
            camp.stats.bounced !== nextStats.bounced
          ) {
            camp.stats = nextStats;
            await container.campaignRepo.saveCampaign(camp);
          }
        }
      }

      if (wsThreads.length > 0) {
        const uniqueThreadsMap = new Map<string, EmailThread>();
        for (const th of wsThreads) {
          uniqueThreadsMap.set(th.id, {
            ...th,
            workspaceId: th.workspaceId || wsId
          });
        }
        const finalThreads = Array.from(uniqueThreadsMap.values()).sort(
          (a, b) => new Date(b.lastActivityAt).getTime() - new Date(a.lastActivityAt).getTime()
        );
        await container.threadRepo.saveThreads(finalThreads);
        threadsSaved += finalThreads.length;
      }

      for (const acknowledge of acknowledgements) await acknowledge();

      if (container.deliverabilityGuard) {
        await container.deliverabilityGuard
          .enforceWorkspaceDeliverability(wsId, job?.resource_id)
          .catch(err => {
            console.warn('Cron unibox-sync DeliverabilityGuard error:', err);
          });
      }
    }

    return NextResponse.json({
      success: errors.length === 0,
      timestamp: new Date().toISOString(),
      workspacesProcessed: workspaceSet.size,
      accountsSynced, moreDue,
      threadsSaved,
      repliedUpdated,
      bouncedUpdated,
      oooPostponed,
      dealsCreated,
      automationsTriggered,
      errors
    }, { status: errors.length ? 503 : 200 });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Cron unibox-sync failed' },
      { status: 500 }
    );
  }
}

export async function GET(_req?: NextRequest) {
  return NextResponse.json({ error: 'POST required' }, { status: 405, headers: { Allow: 'POST' } });
}

export async function POST(req: NextRequest) {
  return handleCronUniboxSync(req);
}
