import { requestPublicUrl, validateWebhookUrl } from '@/core/security/ssrfValidator';
import { createHmacSignature } from './WebhookDispatcherService';
import {extractEmailFromPayload,interpolateTemplate} from './automationPayload';
import type {AutomationAction, AutomationTrigger, AutomationActionType, AutomationActionResult, AutomationRule} from './AutomationEngineService';

export class AutomationConnectors {
  private async postSignedJson(
    actionType: AutomationActionType,
    url: string,
    bodyObj: Record<string, unknown>,
    options: { secret?: string; extraHeaders?: Record<string, string>; event: AutomationTrigger }
  ): Promise<AutomationActionResult> {
    const validation = await validateWebhookUrl(url, true);
    if (!validation.valid) {
      return {
        type: actionType,
        status: 'error',
        target: url,
        detail: `SSRF Block: ${validation.reason}`
      };
    }

    const timestamp = new Date().toISOString();
    const bodyStr = JSON.stringify(bodyObj);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'User-Agent': 'MiSender-Automation-Engine/1.0',
      'X-MiSender-Event': options.event,
      'X-MiSender-Timestamp': timestamp,
      ...(options.extraHeaders || {})
    };

    if (options.secret) {
      headers['X-MiSender-Signature'] = createHmacSignature(bodyStr, options.secret);
      headers['X-MiSender-Secret'] = options.secret;
    }

    const res = await requestPublicUrl(url, {
      redirect: 'error',
      method: 'POST',
      headers,
      body: bodyStr,
      signal: AbortSignal.timeout(5000)
    });

    if (!res.ok) {
      return {
        type: actionType,
        status: 'error',
        target: url,
        statusCode: res.status,
        detail: `HTTP ${res.status} from ${url}`
      };
    }

    return {
      type: actionType,
      status: 'success',
      target: url,
      statusCode: res.status
    };
  }

  async runWebhookAction(
    workspaceId: string,
    rule: AutomationRule,
    triggerEvent: AutomationTrigger,
    payload: Record<string, unknown>,
    action: AutomationAction,
    cfg: Record<string, unknown>
  ): Promise<AutomationActionResult> {
    const url = String(cfg.url || cfg.webhookUrl || action.url || action.webhookUrl || '').trim();
    if (!url) {
      return { type: 'webhook', status: 'error', detail: 'Webhook URL is required' };
    }

    const secret = String(cfg.secret || action.secret || '').trim() || undefined;
    const rawHeaders =
      cfg.headers && typeof cfg.headers === 'object' ? (cfg.headers as Record<string, unknown>) : {};
    const extraHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawHeaders)) {
      if (typeof v === 'string') {
        extraHeaders[k] = v.replace(/[\r\n]/g, '');
      }
    }

    return this.postSignedJson(
      'webhook',
      url,
      {
        event: triggerEvent,
        workspaceId,
        ruleId: rule.id,
        ruleName: rule.name,
        platform: cfg.platform || 'custom',
        timestamp: new Date().toISOString(),
        data: payload
      },
      { secret, extraHeaders, event: triggerEvent }
    );
  }

  async runSlackAction(
    workspaceId: string,
    rule: AutomationRule,
    triggerEvent: AutomationTrigger,
    payload: Record<string, unknown>,
    action: AutomationAction,
    cfg: Record<string, unknown>
  ): Promise<AutomationActionResult> {
    const url = String(cfg.webhookUrl || cfg.url || action.webhookUrl || action.url || '').trim();
    if (!url) {
      return { type: 'slack_notify', status: 'error', detail: 'Slack webhookUrl is required' };
    }

    const leadEmail = extractEmailFromPayload(payload) || 'N/A';
    const leadName = String(payload.leadName || payload.firstName || leadEmail);
    const companyName = String(payload.companyName || '');
    const defaultText = `[Sendípides • ${triggerEvent}] ${rule.name}: ${leadName} (${leadEmail})${companyName ? ` — ${companyName}` : ''}`;
    const customTemplate = typeof cfg.messageTemplate === 'string' ? cfg.messageTemplate : '';
    const text = customTemplate ? interpolateTemplate(customTemplate, payload) : defaultText;
    const secret = String(cfg.secret || action.secret || '').trim() || undefined;

    return this.postSignedJson(
      'slack_notify',
      url,
      {
        text,
        workspaceId,
        event: triggerEvent,
        blocks: [
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: `*${rule.name}* (\`${triggerEvent}\`)\n${text}`
            }
          }
        ]
      },
      { secret, event: triggerEvent }
    );
  }

  async runHubSpotAction(
    triggerEvent: AutomationTrigger,
    payload: Record<string, unknown>,
    action: AutomationAction,
    cfg: Record<string, unknown>
  ): Promise<AutomationActionResult> {
    const token = String(
      cfg.accessToken || cfg.token || cfg.apiKey || action.token || process.env.HUBSPOT_ACCESS_TOKEN || ''
    ).trim();

    if (!token) {
      return {
        type: 'hubspot_sync',
        status: 'skipped',
        detail: 'HubSpot accessToken not configured'
      };
    }

    const email = extractEmailFromPayload(payload);
    if (!email) {
      return {
        type: 'hubspot_sync',
        status: 'skipped',
        detail: 'No lead email in trigger payload for HubSpot sync'
      };
    }

    const endpoint = 'https://api.hubapi.com/crm/v3/objects/contacts';
    const validation = await validateWebhookUrl(endpoint, false);
    if (!validation.valid) {
      return { type: 'hubspot_sync', status: 'error', detail: `SSRF Block: ${validation.reason}` };
    }

    const leadName = String(payload.leadName || '').trim();
    const firstName = String(payload.firstName || leadName.split(' ')[0] || '').trim();
    const lastName = String(payload.lastName || leadName.split(' ').slice(1).join(' ') || '').trim();

    const res = await requestPublicUrl(endpoint, {
      redirect: 'error',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        properties: {
          email,
          firstname: firstName,
          lastname: lastName,
          company: String(payload.companyName || ''),
          hs_lead_status: triggerEvent === 'lead.interested' ? 'OPEN_DEAL' : 'IN_PROGRESS'
        }
      }),
      signal: AbortSignal.timeout(5000)
    });

    if (res.status === 409) {
      return {
        type: 'hubspot_sync',
        status: 'success',
        target: email,
        statusCode: 409,
        detail: 'Contact already exists in HubSpot'
      };
    }

    if (!res.ok) {
      return {
        type: 'hubspot_sync',
        status: 'error',
        target: email,
        statusCode: res.status,
        detail: `HubSpot API returned HTTP ${res.status}`
      };
    }

    return {
      type: 'hubspot_sync',
      status: 'success',
      target: email,
      statusCode: res.status
    };
  }

  async runPipedriveAction(
    triggerEvent: AutomationTrigger,
    payload: Record<string, unknown>,
    action: AutomationAction,
    cfg: Record<string, unknown>
  ): Promise<AutomationActionResult> {
    const token = String(
      cfg.apiToken || cfg.token || cfg.apiKey || action.token || process.env.PIPEDRIVE_API_TOKEN || ''
    ).trim();

    if (!token) {
      return {
        type: 'pipedrive_sync',
        status: 'skipped',
        detail: 'Pipedrive apiToken not configured'
      };
    }

    const email = extractEmailFromPayload(payload);
    if (!email) {
      return {
        type: 'pipedrive_sync',
        status: 'skipped',
        detail: 'No lead email in trigger payload for Pipedrive sync'
      };
    }

    const rawDomain = typeof cfg.companyDomain === 'string' ? cfg.companyDomain.trim() : '';
    if (rawDomain && !/^[a-zA-Z0-9-]+$/.test(rawDomain)) {
      return {
        type: 'pipedrive_sync',
        status: 'error',
        detail: 'Invalid Pipedrive companyDomain subdomain'
      };
    }
    const baseUrl = rawDomain
      ? `https://${rawDomain}.pipedrive.com`
      : 'https://api.pipedrive.com';
    const personsUrl = `${baseUrl}/api/v1/persons?api_token=${encodeURIComponent(token)}`;

    const validation = await validateWebhookUrl(personsUrl, false);
    if (!validation.valid) {
      return { type: 'pipedrive_sync', status: 'error', detail: `SSRF Block: ${validation.reason}` };
    }

    const personName =
      String(payload.leadName || `${payload.firstName || ''} ${payload.lastName || ''}`.trim() || email);

    const personRes = await requestPublicUrl(personsUrl, {
      redirect: 'error',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: personName,
        email: [{ value: email, primary: true, label: 'work' }]
      }),
      signal: AbortSignal.timeout(5000)
    });

    if (!personRes.ok) {
      return {
        type: 'pipedrive_sync',
        status: 'error',
        target: email,
        statusCode: personRes.status,
        detail: `Pipedrive API returned HTTP ${personRes.status}`
      };
    }

    if (cfg.createDeal) {
      const dealsUrl = `${baseUrl}/api/v1/deals?api_token=${encodeURIComponent(token)}`;
      await requestPublicUrl(dealsUrl, {
        redirect: 'error',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `${payload.companyName || personName} (${triggerEvent})`,
          value: Number(cfg.dealValue || 2500)
        }),
        signal: AbortSignal.timeout(5000)
      }).catch(() => {});
    }

    return {
      type: 'pipedrive_sync',
      status: 'success',
      target: email,
      statusCode: personRes.status
    };
  }

  async runWhatsAppAction(
    workspaceId: string,
    triggerEvent: AutomationTrigger,
    payload: Record<string, unknown>,
    action: AutomationAction,
    cfg: Record<string, unknown>
  ): Promise<AutomationActionResult> {
    const to = String(cfg.to || cfg.phone || payload.phone || '').trim();
    const webhookUrl = String(cfg.webhookUrl || cfg.url || action.webhookUrl || action.url || '').trim();
    const phoneNumberId = String(cfg.phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
    const accessToken = String(
      cfg.accessToken || cfg.token || action.token || process.env.WHATSAPP_ACCESS_TOKEN || ''
    ).trim();

    const email = extractEmailFromPayload(payload);
    const defaultMsg = `[Sendípides • ${triggerEvent}] ${String(payload.leadName || email || 'Prospecto')} (${String(payload.companyName || 'Lead')})`;
    const msg =
      typeof cfg.messageTemplate === 'string' && cfg.messageTemplate.trim()
        ? interpolateTemplate(cfg.messageTemplate, payload)
        : defaultMsg;

    if (webhookUrl) {
      const secret = String(cfg.secret || action.secret || '').trim() || undefined;
      const extraHeaders: Record<string, string> = {};
      const webhookToken = String(cfg.webhookToken || '').trim();
      if (webhookToken) {
        extraHeaders.apikey = webhookToken;
        extraHeaders.Authorization = `Bearer ${webhookToken}`;
      }
      return this.postSignedJson(
        'whatsapp_notify',
        webhookUrl,
        {
          event: triggerEvent,
          workspaceId,
          number: to,
          to,
          text: msg,
          data: payload
        },
        { secret, extraHeaders, event: triggerEvent }
      );
    }

    if (phoneNumberId && accessToken && to) {
      const graphUrl = `https://graph.facebook.com/v19.0/${encodeURIComponent(phoneNumberId)}/messages`;
      const validation = await validateWebhookUrl(graphUrl, false);
      if (!validation.valid) {
        return { type: 'whatsapp_notify', status: 'error', detail: `SSRF Block: ${validation.reason}` };
      }

      const res = await requestPublicUrl(graphUrl, {
        redirect: 'error',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to,
          type: 'text',
          text: { body: msg }
        }),
        signal: AbortSignal.timeout(5000)
      });

      return {
        type: 'whatsapp_notify',
        status: res.ok ? 'success' : 'error',
        target: to,
        statusCode: res.status,
        detail: res.ok ? undefined : `WhatsApp Cloud API returned HTTP ${res.status}`
      };
    }

    return {
      type: 'whatsapp_notify',
      status: 'skipped',
      detail: 'WhatsApp webhookUrl or Cloud API credentials (phoneNumberId, accessToken, to) not configured'
    };
  }

}
