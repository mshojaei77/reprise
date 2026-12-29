import type { WatchmodeAvailability } from '@/lib/providers/watchmode';
import { ActionForm } from '@/components/cinema/forms';
import { queueWatchmodeAvailability } from '@/lib/cinema/actions';
import { AvailabilitySources } from './availability-sources';
import { AvailabilityRefresh } from './availability-refresh';

export function StreamingAvailability({ availability, configured, mediaId, hasImdbId, canQueue, pending }: {
  availability: WatchmodeAvailability | null;
  configured: boolean;
  mediaId: string;
  hasImdbId: boolean;
  canQueue: boolean;
  pending: boolean;
}) {
  if (!configured) return <p>Set a Watchmode key in provider integrations to check availability.</p>;
  if (!availability) return <div className="cinema-stack">
    {pending ? <>
      <p>Checking streaming availability. This result updates automatically.</p>
      <AvailabilityRefresh pending />
    </> : !hasImdbId ? <p>This title does not have a verified IMDb mapping for Watchmode.</p>
      : canQueue ? <ActionForm action={queueWatchmodeAvailability} label="Check availability" inline>
        <input type="hidden" name="mediaId" value={mediaId} />
      </ActionForm> : <p>Sign in to queue an availability check for this title.</p>}
  </div>;
  if (!availability.sources.length) return <div className="cinema-stack">
    {pending ? <>
      <p>Refreshing streaming availability. This result updates automatically.</p>
      <AvailabilityRefresh pending />
    </> : <p>No sources were reported for the countries enabled on the Watchmode account. Checked {availability.checkedAt.slice(0, 10)}.</p>}
    {!pending && hasImdbId && canQueue && <ActionForm action={queueWatchmodeAvailability} label="Check again" inline>
      <input type="hidden" name="mediaId" value={mediaId} />
    </ActionForm>}
  </div>;
  return <div className="cinema-stack">
    <p>Availability checked {availability.checkedAt.slice(0, 10)}. Data from <a href="https://www.watchmode.com/" rel="noreferrer">Watchmode</a>.</p>
    <AvailabilityRefresh pending={pending} />
    {hasImdbId && canQueue && <ActionForm action={queueWatchmodeAvailability} label="Refresh availability" inline>
      <input type="hidden" name="mediaId" value={mediaId} />
    </ActionForm>}
    <AvailabilitySources sources={availability.sources} />
  </div>;
}
