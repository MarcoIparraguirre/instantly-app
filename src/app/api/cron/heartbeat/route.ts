import { authorizeCronRequest } from '@/core/security/cronAuth';

export async function POST(request: Request) {
  if (!authorizeCronRequest(request).authorized) {
    return Response.json({ success: false }, { status: 401 });
  }
  const url = process.env.CRON_HEARTBEAT_URL?.trim();
  if (!url || !/^https:\/\/hc-ping\.com\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(url)) {
    return Response.json({ success: false }, { status: 503 });
  }
  try {
    const ack = await fetch(url, {
      cache: 'no-store',
      redirect: 'error',
      headers: { 'User-Agent': 'Sendipides-Supabase-Cron' },
      signal: AbortSignal.timeout(10000),
    });
    if (ack.status === 200 && (await ack.text()).trim() === 'OK') {
      return Response.json({ success: true });
    }
  } catch {
    // The ping URL contains a credential, so omit upstream errors from logs.
  }
  return Response.json({ success: false }, { status: 503 });
}
