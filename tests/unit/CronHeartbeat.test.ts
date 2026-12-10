import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/cron/heartbeat/route';

const endpoint = 'https://example.test/api/cron/heartbeat';
const ping = 'https://hc-ping.com/00000000-0000-0000-0000-000000000001';
const scheduler = 'scheduler-test-key';
const request = (token: string) => new Request(endpoint, {
  method: 'POST',
  headers: { authorization: 'Bearer ' + token },
});

beforeEach(() => {
  vi.stubEnv('SUPABASE_CRON_KEY_SHA256', createHash('sha256').update(scheduler).digest('hex'));
  vi.stubEnv('CRON_SECRET', 'legacy-test-key');
  vi.stubEnv('CRON_HEARTBEAT_URL', ping);
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([scheduler, 'legacy-test-key'])('accepts a configured cron credential', async token => {
  vi.mocked(fetch).mockResolvedValue(new Response('OK'));
  expect((await POST(request(token))).status).toBe(200);
  expect(fetch).toHaveBeenCalledWith(ping, expect.objectContaining({ redirect: 'error' }));
});

it('refuses an invalid credential before contacting Healthchecks', async () => {
  expect((await POST(request('invalid'))).status).toBe(401);
  expect(fetch).not.toHaveBeenCalled();
});

it('rejects a misconfigured monitor destination', async () => {
  vi.stubEnv('CRON_HEARTBEAT_URL', 'https://example.test/');
  expect((await POST(request(scheduler))).status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
});

it('requires an affirmative reply from Healthchecks', async () => {
  vi.mocked(fetch).mockResolvedValue(new Response('unrecognized'));
  expect((await POST(request(scheduler))).status).toBe(503);
});
