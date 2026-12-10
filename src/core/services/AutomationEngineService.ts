import {AutomationConnectors} from './AutomationConnectors';
import {extractEmailFromPayload,getNestedValue,interpolateTemplate} from './automationPayload';
import {getConnectorTemplates} from './automationTemplates';
export {getConnectorTemplates} from './automationTemplates';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { supabase } from '@/core/supabase/client';
import { container } from '@/core/container';
import {
  IAccountRepository,
  IBlocklistRepository,
  IDealRepository
} from '@/core/interfaces/storage';
import { Deal, DealStage } from '@/types';

export type AutomationTrigger =
  | 'lead.replied'
  | 'lead.interested'
  | 'lead.bounced'
  | 'lead.opened'
  | 'lead.clicked'
  | 'account.paused'
  | 'campaign.completed';

export type AutomationActionType =
  | 'webhook'
  | 'slack_notify'
  | 'hubspot_sync'
  | 'pipedrive_sync'
  | 'whatsapp_notify'
  | 'create_deal'
  | 'pause_account'
  | 'add_to_blocklist';

export interface AutomationConditionClause {
  field: string;
  operator?: 'equals' | 'not_equals' | 'contains' | 'in' | 'gt' | 'gte' | 'lt' | 'lte';
  value: unknown;
}

export type AutomationConditions =
  | Record<string, unknown>
  | AutomationConditionClause[];

export interface AutomationAction {
  type: AutomationActionType;
  config?: Record<string, unknown>;
  url?: string;
  webhookUrl?: string;
  secret?: string;
  token?: string;
  apiKey?: string;
  dealValue?: number;
  stage?: DealStage;
  reason?: 'unsubscribed' | 'bounced' | 'manual' | 'spam_complaint';
}

export interface AutomationRule {
  id: string;
  workspaceId: string;
  name: string;
  description?: string;
  triggerEvent: AutomationTrigger;
  conditions?: AutomationConditions;
  actions: AutomationAction[];
  isActive: boolean;
  runCount?: number;
  lastRunAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationActionResult {
  type: AutomationActionType;
  status: 'success' | 'skipped' | 'error';
  detail?: string;
  target?: string;
  statusCode?: number;
  createdId?: string;
}

export interface AutomationRun {
  id: string;
  workspaceId: string;
  ruleId: string;
  ruleName: string;
  triggerEvent: AutomationTrigger;
  status: 'success' | 'partial' | 'error' | 'skipped';
  payload: Record<string, unknown>;
  actionResults: AutomationActionResult[];
  errorMessage?: string | null;
  durationMs: number;
  executedAt: string;
  createdAt?: string;
}

export interface ConnectorTemplateField {
  key: string;
  label: string;
  type: 'url' | 'text' | 'password' | 'number' | 'select';
  placeholder: string;
  required: boolean;
}

export interface ConnectorTemplate {
  id: string;
  provider: 'hubspot' | 'pipedrive' | 'slack' | 'whatsapp' | 'n8n' | 'make' | 'zapier';
  name: string;
  category: 'crm' | 'messaging' | 'automation';
  description: string;
  recommendedTrigger: AutomationTrigger;
  actionType: AutomationActionType;
  defaultAction: AutomationAction;
  fields: ConnectorTemplateField[];
}

export interface AutomationEngineDeps {
  dealRepo?: IDealRepository;
  blocklistRepo?: IBlocklistRepository;
  accountRepo?: IAccountRepository;
}

export interface ExecuteTriggerOptions {
  dryRun?: boolean;
  ruleId?: string;
}

interface FallbackAutomationStore {
  rules: AutomationRule[];
  runs: AutomationRun[];
}

const VALID_TRIGGERS: ReadonlySet<string> = new Set<AutomationTrigger>([
  'lead.replied',
  'lead.interested',
  'lead.bounced',
  'lead.opened',
  'lead.clicked',
  'account.paused',
  'campaign.completed'
]);

const VALID_ACTIONS: ReadonlySet<string> = new Set<AutomationActionType>([
  'webhook',
  'slack_notify',
  'hubspot_sync',
  'pipedrive_sync',
  'whatsapp_notify',
  'create_deal',
  'pause_account',
  'add_to_blocklist'
]);

function getFallbackStore(): FallbackAutomationStore {
  if (process.env.NODE_ENV === 'production') return { rules: [], runs: [] };
  const g = globalThis as unknown as { __misenderAutomationStore?: FallbackAutomationStore };
  if (!g.__misenderAutomationStore) {
    g.__misenderAutomationStore = { rules: [], runs: [] };
  }
  return g.__misenderAutomationStore;
}

function shouldUseSupabase(): boolean {
  const hasEnv = Boolean(
    (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL) &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  );
  if (hasEnv) return true;

  const clientUrl = (supabase as unknown as { supabaseUrl?: string })?.supabaseUrl;
  const hasFrom = typeof (supabase as unknown as { from?: unknown })?.from === 'function';
  return Boolean(hasFrom && clientUrl && clientUrl !== 'https://placeholder.supabase.co');
}

function evaluateClause(payload: Record<string, unknown>, clause: AutomationConditionClause): boolean {
  let actual = getNestedValue(payload, clause.field);
  if (actual === undefined && clause.field === 'emailDomain') {
    const email = extractEmailFromPayload(payload);
    actual = email.includes('@') ? email.split('@')[1] : undefined;
  }

  const op = clause.operator || 'equals';
  const expected = clause.value;

  switch (op) {
    case 'equals':
      if (typeof expected === 'string' && typeof actual === 'string') {
        return actual.toLowerCase() === expected.toLowerCase();
      }
      return actual === expected;
    case 'not_equals':
      if (typeof expected === 'string' && typeof actual === 'string') {
        return actual.toLowerCase() !== expected.toLowerCase();
      }
      return actual !== expected;
    case 'contains':
      return String(actual ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase());
    case 'in':
      if (!Array.isArray(expected)) return false;
      return expected.map(v => String(v).toLowerCase()).includes(String(actual ?? '').toLowerCase());
    case 'gt':
      return Number(actual) > Number(expected);
    case 'gte':
      return Number(actual) >= Number(expected);
    case 'lt':
      return Number(actual) < Number(expected);
    case 'lte':
      return Number(actual) <= Number(expected);
    default:
      return false;
  }
}

export function matchesAutomationConditions(
  conditions: AutomationConditions | undefined,
  payload: Record<string, unknown>
): boolean {
  if (!conditions) return true;

  if (Array.isArray(conditions)) {
    if (conditions.length === 0) return true;
    return conditions.every(clause => evaluateClause(payload, clause));
  }

  const entries = Object.entries(conditions);
  if (entries.length === 0) return true;

  for (const [key, expected] of entries) {
    if (expected === undefined || expected === null || expected === '') continue;

    if (key === 'clauses' && Array.isArray(expected)) {
      const ok = (expected as AutomationConditionClause[]).every(c => evaluateClause(payload, c));
      if (!ok) return false;
      continue;
    }

    if (Array.isArray(expected)) {
      if (!evaluateClause(payload, { field: key, operator: 'in', value: expected })) {
        return false;
      }
      continue;
    }

    if (
      typeof expected === 'object' &&
      expected !== null &&
      'operator' in (expected as Record<string, unknown>) &&
      'value' in (expected as Record<string, unknown>)
    ) {
      const clauseObj = expected as { operator?: AutomationConditionClause['operator']; value: unknown };
      if (!evaluateClause(payload, { field: key, operator: clauseObj.operator, value: clauseObj.value })) {
        return false;
      }
      continue;
    }

    if (!evaluateClause(payload, { field: key, operator: 'equals', value: expected })) {
      return false;
    }
  }

  return true;
}

function mapDbRowToRule(row: Record<string, unknown>): AutomationRule {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id ?? row.workspaceId ?? 'ws-primary'),
    name: String(row.name ?? 'Automation Rule'),
    description: typeof row.description === 'string' ? row.description : '',
    triggerEvent: String(row.trigger_event ?? row.triggerEvent ?? 'lead.replied') as AutomationTrigger,
    conditions: (row.conditions as AutomationConditions) ?? {},
    actions: Array.isArray(row.actions) ? (row.actions as AutomationAction[]) : [],
    isActive: row.is_active !== undefined ? Boolean(row.is_active) : Boolean(row.isActive ?? true),
    runCount: Number(row.run_count ?? row.runCount ?? 0),
    lastRunAt: typeof (row.last_run_at ?? row.lastRunAt) === 'string'
      ? String(row.last_run_at ?? row.lastRunAt)
      : null,
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? row.updatedAt ?? new Date().toISOString())
  };
}

function mapRuleToDbRow(rule: AutomationRule): Record<string, unknown> {
  return {
    id: rule.id,
    workspace_id: rule.workspaceId || 'ws-primary',
    name: rule.name,
    description: rule.description || '',
    trigger_event: rule.triggerEvent,
    conditions: rule.conditions ?? {},
    actions: rule.actions ?? [],
    is_active: rule.isActive,
    run_count: rule.runCount ?? 0,
    last_run_at: rule.lastRunAt ?? null,
    created_at: rule.createdAt,
    updated_at: rule.updatedAt
  };
}

function mapDbRowToRun(row: Record<string, unknown>): AutomationRun {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id ?? row.workspaceId ?? 'ws-primary'),
    ruleId: String(row.rule_id ?? row.ruleId ?? ''),
    ruleName: String(row.rule_name ?? row.ruleName ?? ''),
    triggerEvent: String(row.trigger_event ?? row.triggerEvent ?? 'lead.replied') as AutomationTrigger,
    status: String(row.status ?? 'success') as AutomationRun['status'],
    payload: (row.payload as Record<string, unknown>) ?? {},
    actionResults: Array.isArray(row.action_results ?? row.actionResults)
      ? ((row.action_results ?? row.actionResults) as AutomationActionResult[])
      : [],
    errorMessage: typeof (row.error_message ?? row.errorMessage) === 'string'
      ? String(row.error_message ?? row.errorMessage)
      : null,
    durationMs: Number(row.duration_ms ?? row.durationMs ?? 0),
    executedAt: String(row.executed_at ?? row.executedAt ?? new Date().toISOString()),
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString())
  };
}

function mapRunToDbRow(run: AutomationRun): Record<string, unknown> {
  return {
    id: run.id,
    workspace_id: run.workspaceId || 'ws-primary',
    rule_id: run.ruleId,
    rule_name: run.ruleName,
    trigger_event: run.triggerEvent,
    status: run.status,
    payload: run.payload ?? {},
    action_results: run.actionResults ?? [],
    error_message: run.errorMessage ?? null,
    duration_ms: run.durationMs,
    executed_at: run.executedAt,
    created_at: run.createdAt || run.executedAt
  };
}

export function isValidAutomationTrigger(val: unknown): val is AutomationTrigger {
  return typeof val === 'string' && VALID_TRIGGERS.has(val);
}

export function isValidAutomationActionType(val: unknown): val is AutomationActionType {
  return typeof val === 'string' && VALID_ACTIONS.has(val);
}

export class AutomationEngineService {
  private readonly connectors = new AutomationConnectors();
  constructor(private deps: AutomationEngineDeps = {}) {}

  private resolveDeps(): Required<AutomationEngineDeps> {
    return {
      dealRepo: this.deps.dealRepo || container.dealRepo,
      blocklistRepo: this.deps.blocklistRepo || container.blocklistRepo,
      accountRepo: this.deps.accountRepo || container.accountRepo
    };
  }

  getConnectorTemplates(): ConnectorTemplate[] {
    return getConnectorTemplates();
  }

  static getConnectorTemplates(): ConnectorTemplate[] {
    return getConnectorTemplates();
  }

  async getRules(workspaceId?: string): Promise<AutomationRule[]> {
    const store = getFallbackStore();

    if (shouldUseSupabase()) {
      try {
        let query = supabase
          .from('automation_rules')
          .select('*')
          .order('created_at', { ascending: false });
        if (workspaceId) {
          query = query.eq('workspace_id', workspaceId);
        }
        const { data, error } = await query;
        if (error && process.env.NODE_ENV === 'production') throw error;
        if (!error && Array.isArray(data)) {
          return data.map(row => mapDbRowToRule(row as Record<string, unknown>));
        }
      } catch (err) {
        if (process.env.NODE_ENV === 'production') throw err;
        console.warn('AutomationEngineService getRules Supabase fallback:', err);
      }
    }

    return workspaceId
      ? store.rules.filter(r => r.workspaceId === workspaceId)
      : [...store.rules];
  }

  async saveRule(
    input: Partial<AutomationRule> & { name: string; triggerEvent: AutomationTrigger; actions: AutomationAction[] }
  ): Promise<AutomationRule> {
    const now = new Date().toISOString();
    const rule: AutomationRule = {
      id: input.id || `rule-${uuidv4()}`,
      workspaceId: input.workspaceId || 'ws-primary',
      name: input.name.trim(),
      description: input.description?.trim() || '',
      triggerEvent: input.triggerEvent,
      conditions: input.conditions ?? {},
      actions: input.actions,
      isActive: input.isActive !== false,
      runCount: input.runCount ?? 0,
      lastRunAt: input.lastRunAt ?? null,
      createdAt: input.createdAt || now,
      updatedAt: now
    };

    const store = getFallbackStore();
    const idx = store.rules.findIndex(r => r.id === rule.id);
    if (idx >= 0) {
      store.rules[idx] = rule;
    } else {
      store.rules.unshift(rule);
    }

    if (shouldUseSupabase()) {
      try {
        const { error } = await supabase
          .from('automation_rules')
          .upsert(mapRuleToDbRow(rule), { onConflict: 'id' });
        if (error) {
          if (process.env.NODE_ENV === 'production') throw error;
          console.warn('AutomationEngineService saveRule Supabase error:', error.message);
        }
      } catch (err) {
        if (process.env.NODE_ENV === 'production') throw err;
        console.warn('AutomationEngineService saveRule Supabase exception:', err);
      }
    }

    return rule;
  }

  async updateRule(
    id: string,
    patch: Partial<Omit<AutomationRule, 'id' | 'createdAt'>>
  ): Promise<AutomationRule | null> {
    const store = getFallbackStore();
    const rules = await this.getRules();
    const existing = rules.find(r => r.id === id) || store.rules.find(r => r.id === id);
    if (!existing) return null;

    const updated: AutomationRule = {
      ...existing,
      ...patch,
      id: existing.id,
      workspaceId: patch.workspaceId || existing.workspaceId,
      name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
      triggerEvent: patch.triggerEvent || existing.triggerEvent,
      actions: Array.isArray(patch.actions) ? patch.actions : existing.actions,
      isActive: patch.isActive !== undefined ? Boolean(patch.isActive) : existing.isActive,
      updatedAt: new Date().toISOString()
    };

    const idx = store.rules.findIndex(r => r.id === id);
    if (idx >= 0) {
      store.rules[idx] = updated;
    } else {
      store.rules.unshift(updated);
    }

    if (shouldUseSupabase()) {
      try {
        const { error } = await supabase
          .from('automation_rules')
          .upsert(mapRuleToDbRow(updated), { onConflict: 'id' });
        if (error) {
          if (process.env.NODE_ENV === 'production') throw error;
          console.warn('AutomationEngineService updateRule Supabase error:', error.message);
        }
      } catch (err) {
        if (process.env.NODE_ENV === 'production') throw err;
        console.warn('AutomationEngineService updateRule Supabase exception:', err);
      }
    }

    return updated;
  }

  async deleteRule(id: string): Promise<void> {
    const store = getFallbackStore();
    store.rules = store.rules.filter(r => r.id !== id);

    if (shouldUseSupabase()) {
      try {
        const { error } = await supabase.from('automation_rules').delete().eq('id', id);
        if (error) {
          if (process.env.NODE_ENV === 'production') throw error;
          console.warn('AutomationEngineService deleteRule Supabase error:', error.message);
        }
      } catch (err) {
        if (process.env.NODE_ENV === 'production') throw err;
        console.warn('AutomationEngineService deleteRule Supabase exception:', err);
      }
    }
  }

  async getRuns(workspaceId?: string, limit: number = 50): Promise<AutomationRun[]> {
    const store = getFallbackStore();

    if (shouldUseSupabase()) {
      try {
        let query = supabase
          .from('automation_runs')
          .select('*')
          .order('executed_at', { ascending: false })
          .limit(limit);
        if (workspaceId) {
          query = query.eq('workspace_id', workspaceId);
        }
        const { data, error } = await query;
        if (error && process.env.NODE_ENV === 'production') throw error;
        if (!error && Array.isArray(data)) {
          return data.map(row => mapDbRowToRun(row as Record<string, unknown>));
        }
      } catch (err) {
        if (process.env.NODE_ENV === 'production') throw err;
        console.warn('AutomationEngineService getRuns Supabase fallback:', err);
      }
    }

    const filtered = workspaceId
      ? store.runs.filter(r => r.workspaceId === workspaceId)
      : store.runs;
    return filtered.slice(0, limit);
  }

  private async recordRun(run: AutomationRun): Promise<void> {
    const store = getFallbackStore();
    store.runs.unshift(run);
    if (store.runs.length > 250) {
      store.runs = store.runs.slice(0, 250);
    }

    if (shouldUseSupabase()) {
      try {
        const { error } = await supabase.from('automation_runs').insert(mapRunToDbRow(run));
        if (error) {
          if (process.env.NODE_ENV === 'production') throw error;
          console.warn('AutomationEngineService recordRun Supabase error:', error.message);
        }
      } catch (err) {
        if (process.env.NODE_ENV === 'production') throw err;
        console.warn('AutomationEngineService recordRun Supabase exception:', err);
      }
    }
  }

  async executeTrigger(
    workspaceId: string,
    triggerEvent: AutomationTrigger,
    payload: Record<string, unknown>,
    options?: ExecuteTriggerOptions
  ): Promise<AutomationRun[]> {
    const ws = workspaceId || 'ws-primary';
    const allRules = await this.getRules(ws);
    const matchingRules = allRules.filter(rule => {
      if (!rule.isActive) return false;
      if (rule.workspaceId !== ws) return false;
      if (options?.ruleId && rule.id !== options.ruleId) return false;
      if (rule.triggerEvent !== triggerEvent) return false;
      return matchesAutomationConditions(rule.conditions, payload);
    });

    const runs: AutomationRun[] = [];

    for (const rule of matchingRules) {
      const startedAt = Date.now();
      const actionResults: AutomationActionResult[] = [];

      for (const action of rule.actions) {
        if (options?.dryRun) {
          actionResults.push({ type: action.type, status: 'skipped', detail: 'Dry run' });
          continue;
        }
        try {
          const result = await this.executeSingleAction(ws, rule, triggerEvent, payload, action);
          actionResults.push(result);
        } catch (err: unknown) {
          actionResults.push({
            type: action.type,
            status: 'error',
            detail: err instanceof Error ? err.message : 'Action execution failed'
          });
        }
      }

      const errorCount = actionResults.filter(r => r.status === 'error').length;
      const successCount = actionResults.filter(r => r.status === 'success').length;
      let status: AutomationRun['status'] = 'success';
      if (actionResults.length > 0 && errorCount === actionResults.length) {
        status = 'error';
      } else if (errorCount > 0 && successCount > 0) {
        status = 'partial';
      } else if (errorCount > 0) {
        status = 'error';
      } else if (successCount === 0 && actionResults.every(r => r.status === 'skipped')) {
        status = 'skipped';
      }

      const firstError = actionResults.find(r => r.status === 'error')?.detail || null;
      const nowIso = new Date().toISOString();

      const run: AutomationRun = {
        id: `run-${crypto.randomUUID ? crypto.randomUUID() : uuidv4()}`,
        workspaceId: ws,
        ruleId: rule.id,
        ruleName: rule.name,
        triggerEvent,
        status,
        payload,
        actionResults,
        errorMessage: firstError,
        durationMs: Math.max(0, Date.now() - startedAt),
        executedAt: nowIso,
        createdAt: nowIso
      };

      if (options?.dryRun) { runs.push(run); continue; }
      await this.recordRun(run);
      await this.updateRule(rule.id, {
        runCount: (rule.runCount || 0) + 1,
        lastRunAt: nowIso
      });
      runs.push(run);
    }

    return runs;
  }

  private async executeSingleAction(
    workspaceId: string,
    rule: AutomationRule,
    triggerEvent: AutomationTrigger,
    payload: Record<string, unknown>,
    action: AutomationAction
  ): Promise<AutomationActionResult> {
    const cfg = action.config || {};

    switch (action.type) {
      case 'webhook':
        return this.connectors.runWebhookAction(workspaceId, rule, triggerEvent, payload, action, cfg);
      case 'slack_notify':
        return this.connectors.runSlackAction(workspaceId, rule, triggerEvent, payload, action, cfg);
      case 'hubspot_sync':
        return this.connectors.runHubSpotAction(triggerEvent, payload, action, cfg);
      case 'pipedrive_sync':
        return this.connectors.runPipedriveAction(triggerEvent, payload, action, cfg);
      case 'whatsapp_notify':
        return this.connectors.runWhatsAppAction(workspaceId, triggerEvent, payload, action, cfg);
      case 'create_deal':
        return this.runCreateDealAction(workspaceId, payload, action, cfg);
      case 'add_to_blocklist':
        return this.runBlocklistAction(workspaceId, triggerEvent, payload, action, cfg);
      case 'pause_account':
        return this.runPauseAccountAction(workspaceId, payload, cfg);
      default:
        return {
          type: action.type,
          status: 'error',
          detail: `Unsupported action type: ${String(action.type)}`
        };
    }
  }

  private async runCreateDealAction(
    workspaceId: string,
    payload: Record<string, unknown>,
    action: AutomationAction,
    cfg: Record<string, unknown>
  ): Promise<AutomationActionResult> {
    const { dealRepo } = this.resolveDeps();
    const contactEmail = extractEmailFromPayload(payload);
    const leadId = typeof payload.leadId === 'string' ? payload.leadId : '';

    const existingDeals = await dealRepo.getDeals(workspaceId);
    const existing = existingDeals.find(
      d =>
        (leadId && d.leadId === leadId) ||
        (contactEmail && d.contactEmail && d.contactEmail.toLowerCase().trim() === contactEmail)
    );

    if (existing) {
      return {
        type: 'create_deal',
        status: 'skipped',
        createdId: existing.id,
        target: contactEmail || leadId,
        detail: 'Deal already exists for this lead'
      };
    }

    const contactName =
      String(
        payload.leadName ||
          `${payload.firstName || ''} ${payload.lastName || ''}`.trim() ||
          contactEmail ||
          'Nuevo Prospecto'
      );
    const companyName = String(payload.companyName || '');
    const dealValue = Number(cfg.value ?? cfg.dealValue ?? action.dealValue ?? 2500);
    const stage = (cfg.stage || action.stage || 'positive') as DealStage;

    const deal: Deal = {
      id: `deal-${uuidv4()}`,
      workspaceId,
      leadId,
      contactName,
      contactEmail: contactEmail || 'unknown@lead.local',
      companyName,
      title: typeof cfg.title === 'string' && cfg.title.trim()
        ? interpolateTemplate(cfg.title, payload)
        : `Oportunidad: ${companyName || contactName}`,
      stage,
      value: Number.isFinite(dealValue) ? dealValue : 2500,
      daysInactive: 0,
      createdAt: new Date().toISOString()
    };

    await dealRepo.saveDeal(deal);
    return {
      type: 'create_deal',
      status: 'success',
      createdId: deal.id,
      target: deal.contactEmail
    };
  }

  private async runBlocklistAction(
    workspaceId: string,
    triggerEvent: AutomationTrigger,
    payload: Record<string, unknown>,
    action: AutomationAction,
    cfg: Record<string, unknown>
  ): Promise<AutomationActionResult> {
    const { blocklistRepo } = this.resolveDeps();
    const value = String(cfg.value || extractEmailFromPayload(payload) || '').trim().toLowerCase();

    if (!value) {
      return {
        type: 'add_to_blocklist',
        status: 'skipped',
        detail: 'No email or domain found in payload'
      };
    }

    if (await blocklistRepo.isBlocked(value, workspaceId)) {
      return {
        type: 'add_to_blocklist',
        status: 'skipped',
        target: value,
        detail: 'Already present in blocklist'
      };
    }

    const itemType: 'email' | 'domain' =
      cfg.blockType === 'domain' || (!value.includes('@') && cfg.blockType !== 'email')
        ? 'domain'
        : 'email';
    const reason =
      (cfg.reason as AutomationAction['reason']) ||
      action.reason ||
      (triggerEvent === 'lead.bounced' ? 'bounced' : 'manual');

    const added = await blocklistRepo.addToBlocklist({
      workspaceId,
      type: itemType,
      value,
      reason
    });

    return {
      type: 'add_to_blocklist',
      status: 'success',
      createdId: added.id,
      target: value
    };
  }

  private async runPauseAccountAction(
    workspaceId: string,
    payload: Record<string, unknown>,
    cfg: Record<string, unknown>
  ): Promise<AutomationActionResult> {
    const { accountRepo } = this.resolveDeps();
    const accountId = String(cfg.accountId || payload.accountId || payload.senderAccountId || '').trim();
    const accountEmail = String(cfg.email || payload.accountEmail || payload.senderEmail || '')
      .trim()
      .toLowerCase();

    let account = accountId ? await accountRepo.getAccountById(accountId) : undefined;
    if (account && (account.workspaceId || 'ws-primary') !== workspaceId) account = undefined;
    if (!account && accountEmail) {
      const accounts = await accountRepo.getAccounts(workspaceId);
      account = accounts.find(a => a.email.toLowerCase().trim() === accountEmail);
    }

    if (!account) {
      return {
        type: 'pause_account',
        status: 'skipped',
        detail: 'Target sender account not found'
      };
    }

    if (account.status === 'error') {
      return {
        type: 'pause_account',
        status: 'skipped',
        target: account.email,
        detail: 'Account already paused/error'
      };
    }

    account.status = 'error';
    await accountRepo.saveAccount(account);

    return {
      type: 'pause_account',
      status: 'success',
      createdId: account.id,
      target: account.email
    };
  }

  // Static convenience wrappers for direct service usage in route handlers & crons
  static executeTrigger(
    workspaceId: string,
    triggerEvent: AutomationTrigger,
    payload: Record<string, unknown>,
    options?: ExecuteTriggerOptions
  ): Promise<AutomationRun[]> {
    return defaultAutomationEngine.executeTrigger(workspaceId, triggerEvent, payload, options);
  }

  static getRules(workspaceId?: string): Promise<AutomationRule[]> {
    return defaultAutomationEngine.getRules(workspaceId);
  }

  static saveRule(
    input: Partial<AutomationRule> & { name: string; triggerEvent: AutomationTrigger; actions: AutomationAction[] }
  ): Promise<AutomationRule> {
    return defaultAutomationEngine.saveRule(input);
  }

  static updateRule(
    id: string,
    patch: Partial<Omit<AutomationRule, 'id' | 'createdAt'>>
  ): Promise<AutomationRule | null> {
    return defaultAutomationEngine.updateRule(id, patch);
  }

  static deleteRule(id: string): Promise<void> {
    return defaultAutomationEngine.deleteRule(id);
  }

  static getRuns(workspaceId?: string, limit?: number): Promise<AutomationRun[]> {
    return defaultAutomationEngine.getRuns(workspaceId, limit);
  }
}

export const defaultAutomationEngine = new AutomationEngineService();
