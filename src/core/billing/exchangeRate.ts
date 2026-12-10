export const EXCHANGE_RATE_SPREAD_MULTIPLIER = 1.05;
export const DEFAULT_BASE_USD_TO_ARS = 1660;
export const EXCHANGE_RATE_CACHE_TTL_MS = 15 * 60 * 1000;

export type ExchangeRateSource = 'live' | 'configured' | 'fallback';

export interface UsdToArsRateResult {
  usdToArsRate: number;
  rateSource: ExchangeRateSource;
}

interface CachedUsdToArsRate {
  rate: number;
  expiresAt: number;
}

export function applyExchangeSpread(baseRate: number): number {
  return Math.round(baseRate * EXCHANGE_RATE_SPREAD_MULTIPLIER * 100) / 100;
}

function getCacheStore(): { __sendipidesUsdArsRateCache?: CachedUsdToArsRate } {
  return globalThis as unknown as { __sendipidesUsdArsRateCache?: CachedUsdToArsRate };
}

function makeTimeoutSignal(ms: number): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(ms)
    : undefined;
}

function pickPositiveRate(...candidates: unknown[]): number | null {
  for (const candidate of candidates) {
    const num = Number(candidate);
    if (Number.isFinite(num) && num > 0) {
      return num;
    }
  }
  return null;
}

async function fetchLiveBaseUsdToArs(): Promise<number | null> {
  const endpoints: Array<{
    url: string;
    extract: (payload: Record<string, unknown>) => number | null;
  }> = [
    {
      url: 'https://dolarapi.com/v1/dolares/bolsa',
      extract: (data) => pickPositiveRate(data?.venta, data?.compra),
    },
    {
      url: 'https://api.bluelytics.com.ar/v2/latest',
      extract: (data) => {
        const blue = data?.blue as Record<string, unknown> | undefined;
        const oficial = data?.oficial as Record<string, unknown> | undefined;
        return pickPositiveRate(blue?.value_sell, oficial?.value_sell);
      },
    },
    {
      url: 'https://dolarapi.com/v1/dolares/oficial',
      extract: (data) => pickPositiveRate(data?.venta, data?.compra),
    },
  ];

  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint.url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        signal: makeTimeoutSignal(3000),
      });
      if (!res || !res.ok) continue;

      const data = (await res.json()) as Record<string, unknown> | null;
      if (!data) continue;

      const baseRate = endpoint.extract(data);
      if (baseRate !== null) {
        return baseRate;
      }
    } catch {
      // Try next exchange rate endpoint cleanly
    }
  }

  return null;
}

/**
 * Resolves the effective USD -> ARS exchange rate with a transparent +5% spread,
 * caching live lookups for 15 minutes and keeping the upstream rate source opaque.
 */
export async function getUsdToArsRate(options?: {
  bypassTestGuard?: boolean;
  fallbackBaseRateOverride?: number;
}): Promise<UsdToArsRateResult> {
  const overrideRate = Number(options?.fallbackBaseRateOverride);
  const hasOverride = Number.isFinite(overrideRate) && overrideRate > 0;
  const envRate = Number(process.env.MP_USD_TO_ARS_RATE);
  const hasEnvRate = Number.isFinite(envRate) && envRate > 0;
  const fallbackBase = hasOverride
    ? overrideRate
    : hasEnvRate
      ? envRate
      : DEFAULT_BASE_USD_TO_ARS;
  const fallbackSource: ExchangeRateSource =
    hasOverride || hasEnvRate ? 'configured' : 'fallback';

  if (
    (process.env.VITEST || process.env.NODE_ENV === 'test') &&
    !options?.bypassTestGuard
  ) {
    return {
      usdToArsRate: applyExchangeSpread(fallbackBase),
      rateSource: fallbackSource,
    };
  }

  const cacheStore = getCacheStore();
  const now = Date.now();
  if (
    cacheStore.__sendipidesUsdArsRateCache &&
    cacheStore.__sendipidesUsdArsRateCache.expiresAt > now
  ) {
    return {
      usdToArsRate: cacheStore.__sendipidesUsdArsRateCache.rate,
      rateSource: 'live',
    };
  }

  const liveBase = await fetchLiveBaseUsdToArs();
  if (liveBase !== null) {
    const effectiveRate = applyExchangeSpread(liveBase);
    cacheStore.__sendipidesUsdArsRateCache = {
      rate: effectiveRate,
      expiresAt: now + EXCHANGE_RATE_CACHE_TTL_MS,
    };
    return {
      usdToArsRate: effectiveRate,
      rateSource: 'live',
    };
  }

  return {
    usdToArsRate: applyExchangeSpread(fallbackBase),
    rateSource: fallbackSource,
  };
}
