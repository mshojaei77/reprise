import { lookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';

type SafeFetchOptions = RequestInit & { maxBytes?: number };

function publicAddress(address: string, family: number) {
  if (family === 4) {
    const parts = address.split('.').map(Number);
    if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return false;
    const [a, b] = parts;
    return !(a === 0 || a === 10 || a === 127 || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0)
      || (a === 198 && (b === 18 || b === 19)) || a >= 224);
  }
  if (family === 6) {
    const value = address.toLowerCase();
    if (value === '::' || value === '::1' || value.startsWith('fc') || value.startsWith('fd')
      || /^fe[89ab]/.test(value) || value.startsWith('ff') || value.startsWith('2001:db8:')) return false;
    if (value.startsWith('::ffff:')) return publicAddress(value.slice(7), 4);
    return true;
  }
  return false;
}

export async function safeFetch(
  input: RequestInfo | URL,
  init: SafeFetchOptions = {},
  allowedHosts: readonly string[],
): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : input.toString());
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')
    || !allowedHosts.includes(url.hostname)) throw new Error('upstream_not_allowed');
  const method = (init.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') throw new Error('method_not_allowed');
  if (init.body) throw new Error('request_body_not_supported');
  const addresses = await lookup(url.hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(item => !publicAddress(item.address, item.family))) {
    throw new Error('upstream_dns_not_public');
  }
  const selected = addresses[0];
  const headers = Object.fromEntries(new Headers(init.headers).entries());
  const maxBytes = Math.max(1, Math.min(20 * 1024 * 1024, init.maxBytes ?? 20 * 1024 * 1024));

  return new Promise((resolve, reject) => {
    let settled = false;
    let size = 0;
    const chunks: Buffer[] = [];
    const req = httpsRequest({
      hostname: url.hostname,
      port: url.port || 443,
      path: url.pathname + url.search,
      method,
      headers,
      servername: url.hostname,
      rejectUnauthorized: true,
      lookup: (_hostname, options, callback) => {
        const pinned = { address: selected.address, family: selected.family };
        if (typeof options === 'object' && options !== null && 'all' in options && options.all) {
          callback(null, [pinned]);
        } else {
          callback(null, pinned.address, pinned.family);
        }
      },
    }, response => {
      const responseHeaders = new Headers();
      for (const [key, value] of Object.entries(response.headers)) if (value !== undefined) {
        responseHeaders.set(key, Array.isArray(value) ? value.join(', ') : value);
      }
      if (method === 'HEAD') {
        settled = true;
        resolve(new Response(null, { status: response.statusCode || 502, headers: responseHeaders }));
        response.resume();
        return;
      }
      response.on('data', chunk => {
        size += chunk.length;
        if (size > maxBytes) { req.destroy(new Error('upstream_body_too_large')); return; }
        chunks.push(Buffer.from(chunk));
      });
      response.on('end', () => {
        if (settled) return;
        settled = true;
        resolve(new Response(Buffer.concat(chunks, size), { status: response.statusCode || 502, headers: responseHeaders }));
      });
    });
    const abort = () => {
      const reason = init.signal?.reason;
      req.destroy(reason instanceof Error ? reason : new Error('request_aborted'));
    };
    if (init.signal?.aborted) abort();
    else init.signal?.addEventListener('abort', abort, { once: true });
    req.setTimeout(8000, () => req.destroy(new Error('upstream_timeout')));
    req.on('error', error => {
      if (settled) return;
      settled = true;
      init.signal?.removeEventListener('abort', abort);
      reject(error);
    });
    req.on('close', () => init.signal?.removeEventListener('abort', abort));
    req.end();
  });
}
