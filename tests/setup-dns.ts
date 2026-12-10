import { beforeEach, vi } from 'vitest';
import dns from 'node:dns';

// Unit tests use synthetic public mail and web endpoints.
beforeEach(() => {
  vi.spyOn(dns.promises, 'resolve4').mockResolvedValue(['93.184.216.34']);
  vi.spyOn(dns.promises, 'resolveMx').mockResolvedValue([{ exchange: 'mx.example.org', priority: 10 }]);
  vi.spyOn(dns.promises, 'resolveTxt').mockResolvedValue([]);
  vi.spyOn(dns.promises, 'resolveCname').mockResolvedValue([]);
});
