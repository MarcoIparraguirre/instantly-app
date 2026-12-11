import { NextRequest, NextResponse } from 'next/server';
import { checkDistributedRateLimit } from '@/core/security/rateLimiter';
import { normalizeLandingEvent } from '@/components/landing/tracking';

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin) return new NextResponse(null, { status: 403 });
  if (!request.headers.get('content-type')?.startsWith('application/json')) return new NextResponse(null, { status: 415 });
  if (Number(request.headers.get('content-length') || 0) > 1024) return new NextResponse(null, { status: 413 });
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const limit = await checkDistributedRateLimit('landing-events', ip, 60, 60_000);
  if (!limit.allowed) return new NextResponse(null, { status: 429 });
  const text = await request.text();
  if (text.length > 1024) return new NextResponse(null, { status: 413 });
  let value: unknown;
  try { value = JSON.parse(text); } catch { return new NextResponse(null, { status: 400 }); }
  const event = normalizeLandingEvent(value);
  if (!event) return new NextResponse(null, { status: 400 });
  // First-party structured telemetry, retained according to the hosting log policy.
  // Client-reported events are directional funnel signals, never billing or audit evidence.
  console.info(JSON.stringify({ type: 'landing_funnel', at: new Date().toISOString(), ...event }));
  return new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
