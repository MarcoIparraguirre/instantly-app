import { readPages } from './readPages';
import { SupabaseClient } from '@supabase/supabase-js';
import { SenderAccount } from '@/types';
import { IAccountRepository } from '../../interfaces/storage';
import { supabase as defaultClient } from '../../supabase/client';
import { encryptCredential, decryptCredential } from '../../security/crypto';

export class SupabaseAccountRepository implements IAccountRepository {
  private client: Pick<SupabaseClient, 'from'>;

  constructor(client: Pick<SupabaseClient, 'from'> = defaultClient) {
    this.client = client;
  }

  async getAccounts(workspaceId?: string): Promise<SenderAccount[]> {
    return readPages(async (offset, size) => {
      let query = this.client
        .from('sender_accounts')
        .select('*')
        .order('created_at', { ascending: true });

      if (workspaceId) {
        query = query.eq('workspace_id', workspaceId);
      }
      const { data, error } = await query.order('id').range(offset, offset + size - 1);
      if (error) throw error;
      return (data || []).map((row) => this.mapToDomain(row));
    });
  }

  async getAccountById(id: string): Promise<SenderAccount | undefined> {
    const { data, error } = await this.client
      .from('sender_accounts')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) throw error;
    if (!data) return undefined;
    return this.mapToDomain(data);
  }

  async saveAccounts(accounts: SenderAccount[]): Promise<void> {
    const payloads = accounts.map((a) => this.mapToDb(a));
    const { error } = await this.client
      .from('sender_accounts')
      .upsert(payloads, { onConflict: 'id' });

    if (error) {
      console.error('SupabaseAccountRepository saveAccounts error:', error);
      throw new Error(`Failed to save accounts: ${error.message}`);
    }
  }

  async saveAccount(account: SenderAccount): Promise<void> {
    let passToStore = account.smtpPass;
    let resolvedWorkspaceId = account.workspaceId;
    if (passToStore === '••••••••' || passToStore === '********') {
      const existing = await this.getAccountById(account.id);
      if (existing) {
        passToStore = existing.smtpPass;
        resolvedWorkspaceId = resolvedWorkspaceId || existing.workspaceId;
      }
    }

    const payload = this.mapToDb({ ...account, workspaceId: resolvedWorkspaceId, smtpPass: passToStore });
    const { error } = await this.client
      .from('sender_accounts')
      .upsert(payload, { onConflict: 'id' });

    if (error) {
      console.error('SupabaseAccountRepository saveAccount error:', error);
      throw new Error(`Failed to save account: ${error.message}`);
    }
  }

  async deleteAccount(id: string): Promise<void> {
    const { error } = await this.client
      .from('sender_accounts')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('SupabaseAccountRepository deleteAccount error:', error);
      throw new Error(`Failed to delete account: ${error.message}`);
    }
  }

  private mapToDomain(row: Record<string, unknown>): SenderAccount {
    const email = String(row.email || '');
    const statusRaw = String(row.status || 'active');
    const status: SenderAccount['status'] =
      statusRaw === 'warmup' || statusRaw === 'paused' || statusRaw === 'error'
        ? statusRaw
        : 'active';
    const providerRaw = String(row.provider || 'smtp');
    const provider: SenderAccount['provider'] =
      providerRaw === 'google' || providerRaw === 'microsoft' ? providerRaw : 'smtp';

    const parseOptionalNum = (val: unknown): number | undefined => {
      if (val === null || val === undefined || val === '') return undefined;
      const n = Number(val);
      return Number.isFinite(n) ? n : undefined;
    };

    return {
      id: String(row.id || ''),
      workspaceId: typeof row.workspace_id === 'string' && row.workspace_id ? row.workspace_id : 'ws-primary',
      name: String(row.name || ''),
      email,
      provider,
      smtpHost: typeof row.smtp_host === 'string' ? row.smtp_host : '',
      smtpPort: row.smtp_port !== null && row.smtp_port !== undefined ? Number(row.smtp_port) : 587,
      smtpUser: typeof row.smtp_user === 'string' && row.smtp_user ? row.smtp_user : email,
      smtpPass: decryptCredential(typeof row.smtp_pass === 'string' ? row.smtp_pass : ''),
      dailyLimit: row.daily_limit !== null && row.daily_limit !== undefined ? Number(row.daily_limit) : 50,
      sentToday: row.sent_today !== null && row.sent_today !== undefined ? Number(row.sent_today) : 0,
      status,
      warmupEnabled: typeof row.warmup_enabled === 'boolean' ? row.warmup_enabled : true,
      warmupToday: row.warmup_today !== null && row.warmup_today !== undefined ? Number(row.warmup_today) : 0,
      warmupTotal: row.warmup_total !== null && row.warmup_total !== undefined ? Number(row.warmup_total) : 0,
      warmupRescueRate: parseOptionalNum(row.warmup_rescue_rate),
      warmupRampDay: parseOptionalNum(row.warmup_ramp_day),
      warmupNetworkOptIn: typeof row.warmup_network_opt_in === 'boolean' ? row.warmup_network_opt_in : true,
      healthScore: parseOptionalNum(row.health_score),
      dnsChecks: Array.isArray(row.dns_checks) ? (row.dns_checks as SenderAccount['dnsChecks']) : [],
      bounceCount: row.bounce_count !== null && row.bounce_count !== undefined ? Number(row.bounce_count) : 0,
      totalSent: row.total_sent !== null && row.total_sent !== undefined ? Number(row.total_sent) : 0,
      pausedReason: typeof row.paused_reason === 'string' ? row.paused_reason : null,
      lastUsedAt:
        typeof row.last_used_at === 'string' || typeof row.last_used_at === 'number'
          ? row.last_used_at
          : null,
    };
  }

  private mapToDb(account: SenderAccount): Record<string, unknown> {
    const lastUsedIso =
      typeof account.lastUsedAt === 'number'
        ? new Date(account.lastUsedAt).toISOString()
        : (account.lastUsedAt ?? null);

    return {
      id: account.id,
      workspace_id: account.workspaceId || 'ws-primary',
      name: account.name,
      email: account.email,
      provider: account.provider || 'smtp',
      smtp_host: account.smtpHost,
      smtp_port: account.smtpPort,
      smtp_user: account.smtpUser,
      smtp_pass: encryptCredential(account.smtpPass || ''),
      daily_limit: account.dailyLimit,
      sent_today: account.sentToday ?? 0,
      status: account.status || 'active',
      warmup_enabled: account.warmupEnabled ?? true,
      warmup_today: account.warmupToday ?? 0,
      warmup_total: account.warmupTotal ?? 0,
      warmup_rescue_rate: account.warmupRescueRate ?? null,
      warmup_ramp_day: account.warmupRampDay ?? 1,
      warmup_network_opt_in: account.warmupNetworkOptIn ?? true,
      health_score: account.healthScore ?? null,
      dns_checks: account.dnsChecks || [],
      bounce_count: account.bounceCount ?? 0,
      total_sent: account.totalSent ?? 0,
      paused_reason: account.pausedReason ?? null,
      last_used_at: lastUsedIso,
      updated_at: new Date().toISOString()
    };
  }
}
