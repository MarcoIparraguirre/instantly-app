import { SupabaseClient } from '@supabase/supabase-js';
import { BlocklistItem } from '@/types';
import { IBlocklistRepository } from '../../interfaces/storage';
import { supabase as defaultClient } from '../../supabase/client';
import { v4 as uuidv4 } from 'uuid';
import { getSuppressionLookupValues } from '@/core/security/suppression';

interface SupabaseBlocklistRow {
  id: string;
  workspace_id?: string | null;
  type?: string | null;
  value: string;
  reason?: string | null;
  created_at?: string | null;
}

export class SupabaseBlocklistRepository implements IBlocklistRepository {
  private client: Pick<SupabaseClient, 'from'>;

  constructor(client: Pick<SupabaseClient, 'from'> = defaultClient) {
    this.client = client;
  }

  async getBlocklist(workspaceId?: string): Promise<BlocklistItem[]> {
    let query = this.client
      .from('blocklist')
      .select('*')
      .order('created_at', { ascending: false });

    if (workspaceId) {
      query = query.eq('workspace_id', workspaceId);
    }

    const { data, error } = await query;

    if (error) {
      console.error('SupabaseBlocklistRepository getBlocklist error:', error);
      throw new Error(`Failed to load blocklist: ${error.message}`);
    }

    return (data || []).map(this.mapToDomain);
  }

  async isBlocked(email: string, workspaceId = 'ws-primary'): Promise<boolean> {
    const valuesToCheck = getSuppressionLookupValues(email);
    if (valuesToCheck.length === 0) return false;

    const { data, error } = await this.client
      .from('blocklist')
      .select('id')
      .eq('workspace_id', workspaceId)
      .in('value', valuesToCheck)
      .limit(1);

    if (error) {
      console.error('SupabaseBlocklistRepository isBlocked error:', error);
      throw new Error(`Failed to check blocklist: ${error.message}`);
    }

    return Boolean(data && data.length > 0);
  }

  async addToBlocklist(item: Omit<BlocklistItem, 'id' | 'createdAt'>): Promise<BlocklistItem> {
    const id = uuidv4();
    const normalizedValue = item.value.toLowerCase().trim();
    const createdAt = new Date().toISOString();

    const { error } = await this.client.from('blocklist').upsert({
      id,
      workspace_id: item.workspaceId || 'ws-primary',
      type: item.type,
      value: normalizedValue,
      reason: item.reason || 'manual',
      created_at: createdAt
    }, { onConflict: 'id' });

    if (error) {
      console.error('SupabaseBlocklistRepository addToBlocklist error:', error);
      throw new Error(`Failed to add to blocklist: ${error.message}`);
    }

    return {
      id,
      workspaceId: item.workspaceId || 'ws-primary',
      type: item.type,
      value: normalizedValue,
      reason: item.reason,
      createdAt
    };
  }

  async removeFromBlocklist(id: string, workspaceId?: string): Promise<void> {
    let query = this.client.from('blocklist').delete().eq('id', id);
    if (workspaceId) {
      query = query.eq('workspace_id', workspaceId);
    }
    const { error } = await query;
    if (error) {
      console.error('SupabaseBlocklistRepository removeFromBlocklist error:', error);
      throw new Error(`Failed to remove from blocklist: ${error.message}`);
    }
  }

  private mapToDomain(row: SupabaseBlocklistRow): BlocklistItem {
    return {
      id: row.id,
      workspaceId: row.workspace_id || undefined,
      type: row.type === 'domain' ? 'domain' : 'email',
      value: row.value,
      reason:
        row.reason === 'unsubscribed' ||
        row.reason === 'bounced' ||
        row.reason === 'spam_complaint'
          ? row.reason
          : 'manual',
      createdAt: row.created_at || new Date().toISOString()
    };
  }
}
