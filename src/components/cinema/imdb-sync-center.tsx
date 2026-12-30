import { Empty } from './ui';
import { ImdbSyncWorkspace } from './imdb-sync-workspace';
import { imdbSyncRows } from '@/lib/cinema/rating-sync';
import { ImdbImportPreview } from './imdb-import-preview';

export async function ImdbSyncCenter({ profile }: { profile?: string }) {
  if (!profile) return <Empty><p>Sign in to compare your Watchify ratings with IMDb.</p></Empty>;
  const data = await imdbSyncRows(profile);
  return <>
    <ImdbImportPreview />
    <ImdbSyncWorkspace rows={data.rows} latestCompleteImportAt={data.latestCompleteImportAt} />
  </>;
}
