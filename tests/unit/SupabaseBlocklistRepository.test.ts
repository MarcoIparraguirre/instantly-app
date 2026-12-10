import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseBlocklistRepository } from '@/core/storage/supabase/SupabaseBlocklistRepository';

describe('SupabaseBlocklistRepository', () => {
  it('surfaces blocklist read errors instead of treating them as an empty list', async () => {
    const query = {
      order: vi.fn().mockResolvedValue({
        data: null,
        error: { message: 'database unavailable' }
      })
    };
    const client = {
      from: vi.fn(() => ({
        select: vi.fn(() => query)
      }))
    } as unknown as SupabaseClient;
    const repository = new SupabaseBlocklistRepository(client);

    await expect(repository.getBlocklist()).rejects.toThrow('Failed to load blocklist');
  });

  it('surfaces lookup errors instead of allowing a possibly suppressed address', async () => {
    const query = {
      eq: vi.fn().mockReturnThis(),
      in: vi.fn(() => ({
        limit: vi.fn().mockResolvedValue({
          data: null,
          error: { message: 'database unavailable' }
        })
      }))
    };
    const client = {
      from: vi.fn(() => ({
        select: vi.fn(() => query)
      }))
    } as unknown as SupabaseClient;
    const repository = new SupabaseBlocklistRepository(client);

    await expect(repository.isBlocked('person@example.com')).rejects.toThrow('Failed to check blocklist');
  });
});
