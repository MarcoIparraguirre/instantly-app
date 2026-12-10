import { BlocklistItem } from '@/types';
import { IBlocklistRepository } from '../interfaces/storage';
import { IJsonStorageDriver } from './JsonDriver';
import { v4 as uuidv4 } from 'uuid';
import { buildBlocklistMatcher } from '@/core/security/suppression';

export class BlocklistRepository implements IBlocklistRepository {
  private key = 'blocklist';

  constructor(private driver: IJsonStorageDriver) {}

  private readAll(): BlocklistItem[] {
    const raw =
      typeof this.driver.readStrict === 'function'
        ? this.driver.readStrict<BlocklistItem[]>(this.key, [])
        : this.driver.read<BlocklistItem[]>(this.key, []);

    if (!Array.isArray(raw)) {
      throw new Error('Blocklist storage is corrupted (expected array)');
    }
    return raw;
  }

  async getBlocklist(workspaceId?: string): Promise<BlocklistItem[]> {
    const items = this.readAll();
    if (!workspaceId) return items;
    return items.filter(item => (item.workspaceId || 'ws-primary') === workspaceId);
  }

  async isBlocked(email: string, workspaceId = 'ws-primary'): Promise<boolean> {
    if (!email) return false;
    const matcher = buildBlocklistMatcher(await this.getBlocklist(workspaceId));
    return matcher(email);
  }

  async addToBlocklist(item: Omit<BlocklistItem, 'id' | 'createdAt'>): Promise<BlocklistItem> {
    const items = this.readAll();
    const newItem: BlocklistItem = {
      id: uuidv4(),
      workspaceId: item.workspaceId || 'ws-primary',
      type: item.type,
      value: item.value.toLowerCase().trim(),
      reason: item.reason || 'manual',
      createdAt: new Date().toISOString()
    };
    items.unshift(newItem);
    this.driver.write(this.key, items);
    return newItem;
  }

  async removeFromBlocklist(id: string, workspaceId?: string): Promise<void> {
    const items = this.readAll();
    const filtered = items.filter(i => {
      if (i.id !== id) return true;
      if (workspaceId && (i.workspaceId || 'ws-primary') !== workspaceId) return true;
      return false;
    });
    this.driver.write(this.key, filtered);
  }
}
