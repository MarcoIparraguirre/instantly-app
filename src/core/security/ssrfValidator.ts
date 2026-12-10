import dns from 'dns/promises';
import { URL } from 'url';
import { isIPv4 } from 'node:net';
import https from 'node:https';

/**
 * Checks if an IPv4 address belongs to a private, loopback, or cloud-metadata network.
 */
export function isPrivateIp(ip: string): boolean {
  // IPv6 loopback and special ranges
  if (ip === '::1' || ip === '::' || ip.startsWith('fe80:') || ip.startsWith('fc00:') || ip.startsWith('fd00:')) {
    return true;
  }

  // IPv4 mapped IPv6 (e.g. ::ffff:127.0.0.1)
  if (ip.startsWith('::ffff:')) {
    ip = ip.replace('::ffff:', '');
  }

  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(p => isNaN(p) || p < 0 || p > 255)) {
    // Malformed IP
    return true;
  }

  const [p0, p1, p2] = parts;

  // 127.0.0.0/8 - Loopback
  if (p0 === 127) return true;

  // 10.0.0.0/8 - Private Class A
  if (p0 === 10) return true;

  // 172.16.0.0/12 - Private Class B (172.16.x.x - 172.31.x.x)
  if (p0 === 172 && p1 >= 16 && p1 <= 31) return true;

  // 192.168.0.0/16 - Private Class C
  if (p0 === 192 && p1 === 168) return true;

  // 169.254.0.0/16 - Link Local & Cloud Metadata (AWS 169.254.169.254)
  if (p0 === 169 && p1 === 254) return true;

  // 0.0.0.0/8 - Current network
  if (p0 === 0) return true;

  return p0 >= 224 || (p0 === 100 && p1 >= 64 && p1 <= 127) ||
    (p0 === 198 && ([18, 19].includes(p1) || (p1 === 51 && p2 === 100))) ||
    (p0 === 192 && ((p1 === 0 && [0, 2].includes(p2)) || (p1 === 88 && p2 === 99))) ||
    (p0 === 203 && p1 === 0 && p2 === 113);
}

/**
 * Validates that a webhook URL is safe from SSRF attacks:
 * 1. Must use HTTPS protocol (or HTTP only if explicitly permitted in development)
 * 2. Must not target localhost or internal/cloud private IP ranges
 * 3. Resolves DNS to ensure no DNS-rebinding to internal networks
 */
export async function validateWebhookUrl(
  rawUrl: string,
  allowHttpInDev: boolean = false
): Promise<{ valid: boolean; reason?: string }> {
  try {
    const parsed = new URL(rawUrl);

    // Protocol check
    const isHttps = parsed.protocol === 'https:';
    const isHttp = parsed.protocol === 'http:';

    if (!isHttps) {
      if (!(allowHttpInDev && process.env.NODE_ENV !== 'production' && isHttp)) {
        return { valid: false, reason: 'Webhook URL must use the HTTPS protocol' };
      }
    }

    const hostname = parsed.hostname.toLowerCase();

    // Block obvious local names
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal')
    ) {
      return { valid: false, reason: 'Targeting local/internal hostnames is forbidden' };
    }

    // If hostname is directly an IP
    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(hostname) || hostname.includes(':')) {
      if (isPrivateIp(hostname)) {
        return { valid: false, reason: 'Targeting private or link-local IP addresses is forbidden' };
      }
      return { valid: true };
    }

    // Resolve DNS to verify public IP destination (prevents DNS Rebinding)
    try {
      const addresses = await dns.resolve4(hostname);
      for (const ip of addresses) {
        if (isPrivateIp(ip)) {
          return {
            valid: false,
            reason: `Target hostname resolves to a forbidden private IP address (${ip})`
          };
        }
      }
    } catch (dnsErr: unknown) {
      return { valid: false, reason: `Failed to resolve webhook destination hostname: ${String(dnsErr)}` };
    }

    return { valid: true };
  } catch (err: unknown) {
    return { valid: false, reason: `Invalid URL format: ${String(err)}` };
  }
}

/** Resolve once and connect to that address, preserving hostname verification for TLS. */
export async function publicMailAddress(host: string): Promise<string> {
  const addresses = isIPv4(host) ? [host] : await dns.resolve4(host);
  if (!addresses.length || addresses.some(isPrivateIp)) throw new Error('Destination is not a public IPv4 host');
  return addresses[0];
}

export async function requestPublicUrl(url: string, init: RequestInit): Promise<Response> {
  if (process.env.NODE_ENV !== 'production') return fetch(url, { ...init, redirect: init.redirect === 'manual' ? 'manual' : 'error' });
  const dest = new URL(url);
  if (dest.protocol !== 'https:' || dest.username || dest.password) throw new Error('Invalid connector URL');
  const address = await publicMailAddress(dest.hostname);
  return new Promise<Response>((resolve, reject) => {
    const request = https.request({
      host: address, port: dest.port || 443, servername: dest.hostname,
      method: init.method || 'POST', path: dest.pathname + dest.search,
      headers: { ...Object.fromEntries(new Headers(init.headers)), host: dest.host },
      rejectUnauthorized: true, signal: init.signal || AbortSignal.timeout(8000),
    }, response => {
      const chunks: Buffer[] = [];
      let bytes = 0;
      response.on('error', reject);
      response.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > 1024 * 1024) request.destroy(new Error('Connector response too large'));
        else chunks.push(chunk);
      });
      response.on('end', () => {
        const status = response.statusCode || 502;
        if (init.redirect !== 'manual' && status >= 300 && status < 400) return reject(new Error('Connector redirect refused'));
        resolve(new Response([204, 205, 304].includes(status) ? null : Buffer.concat(chunks), { status, headers: Object.fromEntries(Object.entries(response.headers).filter(([,v]) => v !== undefined).map(([k,v]) => [k, String(v)])) }));
      });
    });
    request.on('error', reject);
    request.end(init.body);
  });
}
