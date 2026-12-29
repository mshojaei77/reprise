import { safeFetch } from '../services/safe-fetch.ts';
import { providerPolicies } from './policy.ts';
import {
  requestTraktRelated, type TraktFetcher, type TraktMediaKind, type TraktRelatedTitle,
} from './trakt-api.ts';
import { requestWatchmodeSources, type WatchmodeAvailability, type WatchmodeFetcher } from './watchmode.ts';
import { providerFailure, type MediaProviderAdapter, type ProviderOperation } from './contracts.ts';

export type TraktRelatedInput = {
  kind: TraktMediaKind;
  tmdbId: string | number;
  clientId?: string;
  fetcher?: TraktFetcher;
};

const traktRelated: ProviderOperation<TraktRelatedInput, TraktRelatedTitle[]> = async input => {
  const result = await requestTraktRelated(input.kind, input.tmdbId, input.clientId, input.fetcher ?? safeFetch);
  if (result.status === 'success') return { status: 'success', provider: 'trakt', value: result.value };
  return providerFailure('trakt', result.status, result.status === 'rate_limited' || result.status === 'temporary_failure'
    ? { retryAfterMs: result.status === 'rate_limited' ? result.retryAfterMs : undefined,
      code: result.status === 'temporary_failure' ? result.code : undefined }
    : {});
};

export const traktAdapter: MediaProviderAdapter<{ relatedTitles: typeof traktRelated }> = {
  id: 'trakt',
  capabilities: providerPolicies.trakt.capabilities,
  policy: providerPolicies.trakt,
  operations: { relatedTitles: traktRelated },
};

export type WatchmodeAvailabilityInput = {
  imdbId: string;
  apiKey?: string;
  fetcher?: WatchmodeFetcher;
};

const streamingAvailability: ProviderOperation<WatchmodeAvailabilityInput, WatchmodeAvailability> = input =>
  requestWatchmodeSources(input.imdbId, input.apiKey, input.fetcher);

export const watchmodeAdapter: MediaProviderAdapter<{ streamingAvailability: typeof streamingAvailability }> = {
  id: 'watchmode',
  capabilities: providerPolicies.watchmode.capabilities,
  policy: providerPolicies.watchmode,
  operations: { streamingAvailability },
};
