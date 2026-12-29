import type { ProviderCapability, ProviderId, ProviderPolicy } from './policy.ts';

export type ProviderFailureStatus =
  | 'not_found'
  | 'unsupported'
  | 'authentication_required'
  | 'authentication_failed'
  | 'permission_required'
  | 'rate_limited'
  | 'invalid_response'
  | 'temporary_failure'
  | 'network_failure';

export type ProviderCallResult<T> =
  | { status: 'success'; provider: ProviderId; value: T }
  | { status: ProviderFailureStatus; provider: ProviderId; code?: string; retryAfterMs?: number };

export type ProviderHealthResult = {
  metadata: 'healthy' | 'degraded' | 'unavailable' | 'authentication_required' | 'rate_limited' | 'not_tested';
  artwork: 'healthy' | 'degraded' | 'unavailable' | 'authentication_required' | 'rate_limited' | 'not_tested';
  checkedAt: string;
};

export type ProviderOperation<Input, Output> = (input: Input) => Promise<ProviderCallResult<Output>>;

export type MediaProviderAdapter<Operations = object> = {
  id: ProviderId;
  capabilities: readonly ProviderCapability[];
  policy: ProviderPolicy;
  operations: Operations;
  healthCheck?: () => Promise<ProviderHealthResult>;
};

export function providerFailure<T = never>(
  provider: ProviderId,
  status: ProviderFailureStatus,
  details: { code?: string; retryAfterMs?: number } = {},
): ProviderCallResult<T> {
  return { provider, status, ...details };
}
