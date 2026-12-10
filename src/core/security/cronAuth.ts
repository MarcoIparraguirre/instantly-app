import { createHash, timingSafeEqual } from 'node:crypto';

export function authorizeCronRequest(req: Request): { authorized: boolean; error?: string } {
  const secret = process.env.CRON_SECRET?.trim();
  const authorization = req.headers.get('authorization');
  const supplied = authorization === null ? req.headers.get('x-cron-secret') : authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (secret && supplied) {
    const a = Buffer.from(secret);
    const b = Buffer.from(supplied.trim());
    if (a.length === b.length && timingSafeEqual(a, b)) return { authorized: true };
  }
  const schedulerHash = process.env.SUPABASE_CRON_KEY_SHA256?.trim();
  if (supplied && schedulerHash && /^[a-f0-9]{64}$/.test(schedulerHash)) {
    const actual = createHash('sha256').update(supplied.trim()).digest();
    if (timingSafeEqual(actual, Buffer.from(schedulerHash, 'hex'))) return { authorized: true };
  }
  return { authorized: false, error: 'Valid cron credentials required' };
}
