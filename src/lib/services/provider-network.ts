import { safeFetch } from './safe-fetch.ts';

type ProviderFetch = (
  input: RequestInfo | URL,
  init?: RequestInit & { next?: { revalidate: number } },
) => Promise<Response>;

type RequestOptions = {
  fetcher?: ProviderFetch;
  timeoutMs?: number;
  revalidateSeconds?: number;
};

export class ProviderRequestError extends Error {
  readonly provider: 'TMDB' | 'OMDb';
  readonly code: string;

  constructor(
    provider: 'TMDB' | 'OMDb',
    code: string,
  ) {
    super(`${provider} request failed (${code}).`);
    this.name = 'ProviderRequestError';
    this.provider = provider;
    this.code = code;
  }
}

async function requestJson<T>(
  provider: 'TMDB' | 'OMDb',
  url: URL,
  options: RequestOptions,
): Promise<T> {
  const allowedHosts = provider === 'TMDB' ? ['api.themoviedb.org'] : ['www.omdbapi.com'];
  const fetcher = options.fetcher ?? ((input, init) => safeFetch(input, init, allowedHosts));
  const init: RequestInit & { next?: { revalidate: number } } = {
    signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
  };
  if (options.revalidateSeconds !== undefined) init.next = { revalidate: options.revalidateSeconds };

  let response: Response;
  try {
    response = await fetcher(url, init);
  } catch {
    throw new ProviderRequestError(provider, 'network_error');
  }
  if (!response.ok) throw new ProviderRequestError(provider, `http_${response.status}`);
  try {
    return await response.json() as T;
  } catch {
    throw new ProviderRequestError(provider, 'invalid_json');
  }
}

export function requestTmdbJson<T>(
  path: string,
  params: Record<string, string | number | boolean>,
  apiKey: string,
  options: RequestOptions = {},
): Promise<T> {
  if (!apiKey) return Promise.reject(new ProviderRequestError('TMDB', 'missing_api_key'));
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  url.searchParams.set('api_key', apiKey);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  return requestJson<T>('TMDB', url, options);
}

export function requestOmdbJson<T>(
  params: Record<string, string>,
  apiKey: string,
  options: RequestOptions = {},
): Promise<T> {
  if (!apiKey) return Promise.reject(new ProviderRequestError('OMDb', 'missing_api_key'));
  const url = new URL('https://www.omdbapi.com/');
  url.searchParams.set('apikey', apiKey);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return requestJson<T>('OMDb', url, options);
}
