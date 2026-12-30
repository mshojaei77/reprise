import Link from 'next/link';
import { Filter } from '@/components/cinema/filters';
import { ActionForm } from '@/components/cinema/forms';
import { Empty, Pagination } from '@/components/cinema/ui';
import { FiEdit2, FiPlus } from 'react-icons/fi';
import { editDiary } from '@/lib/cinema/actions';
import { activity, pageNumber, param, type Params } from '@/lib/cinema/catalog';
import { activeProfile } from '@/lib/local-session';
import { EpisodeCalendar } from '@/components/cinema/episode-calendar';
import { library } from '@/lib/cinema/personal';

export default async function Diary({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const profile = await activeProfile();
  const calendarView = param(params, 'view') === 'calendar';
  const [entries, saved] = calendarView ? [[], { rows: [] }] : await Promise.all([
    activity(profile, 25, params),
    profile ? library(profile, 'watched', params) : Promise.resolve({ rows: [] }),
  ]);
  const eventTitles = new Set(entries.map(entry => entry.title.id));
  const year = Number(param(params, 'viewYear'));
  const legacyViewings = saved.rows.filter(row => row.state.watchCount > 0 && !eventTitles.has(row.title.id) &&
    (!Number.isInteger(year) || !year || row.state.lastWatchedAt?.getUTCFullYear() === year));
  const moreEntries = entries.length ? entries.length > 24 : saved.rows.length > 24;
  const allActivity = param(params, 'scope') === 'activity';
  return <main className="cinema-page">
    <header className="page-heading"><h1>Diary</h1>
      <div className="cinema-row"><Link className="cinema-button primary" href={profile ? '/quick-add?mode=search' : '/profile'}><FiPlus />{profile ? 'Log a viewing' : 'Sign in'}</Link>
        <Link className="cinema-text-link" href={calendarView ? '/diary' : '/diary?view=calendar'}>{calendarView ? 'Viewing diary' : 'TV schedule'}</Link>
        {!calendarView && profile && <Link className="cinema-text-link" href={allActivity ? '/diary' : '/diary?scope=activity'}>{allActivity ? 'Viewing diary' : 'All activity'}</Link>}</div></header>
    {calendarView ? <EpisodeCalendar /> : <>
    {profile && <>
      <form className="cinema-form" action="/diary"><input type="hidden" name="scope" value={allActivity ? 'activity' : ''} /><div className="cinema-filters">
        <label className="search-field">Find a title<input name="q" maxLength={100} defaultValue={param(params, 'q')} /></label>
        <label>{allActivity ? 'Year' : 'Viewing year'}<input type="number" min={1900} max={9999} name="viewYear" defaultValue={param(params, 'viewYear')} /></label>
        <Filter label="Type" name="kind" value={param(params, 'kind')} options={[[ 'movie', 'Movies' ], [ 'series', 'TV series' ]]} />
        <button className="cinema-button primary">Filter diary</button>
      </div></form>
      {entries.length ? <ol className="cinema-stack">{entries.slice(0, 24).map(({ event, title }) => {
        const note = typeof event.context.note === 'string' ? event.context.note : '';
        const rating = typeof event.context.rating === 'number' ? event.context.rating : undefined;
        const date = event.occurredAt.toISOString().slice(0, 10);
        const viewing = event.kind === 'watch_completed' || event.kind === 'rewatch_completed';
        const label = ({
          watch_completed: 'Watched', rewatch_completed: 'Rewatched', watch_date_unknown: 'Confirmed viewing',
          favorite_added: 'Loved', watchlist_added: 'Saved',
        } as Record<string, string>)[event.kind] ?? 'Rated';
        return <li className="cinema-panel" key={event.id}>
          <p className="cinema-meta"><time dateTime={date}>{date}</time> · {label}
            {rating != null && ` · ${rating}/10`}</p>
          <h2><Link className="cinema-text-link" href={`/catalog/${title.id}`} prefetch={false}>{title.title}</Link></h2>
          {note && <p className="cinema-note">{note}</p>}
          {viewing && <details><summary className="cinema-button"><FiEdit2 /> Edit entry</summary>
            <ActionForm action={editDiary} label="Update entry">
              <input type="hidden" name="id" value={event.id} />
              <div className="cinema-filters"><label>Date (UTC)<input type="date" name="date" defaultValue={date} required /></label>
                <label>Diary rating (1–10)<input type="number" name="rating" defaultValue={rating} min={1} max={10} /></label></div>
              <label>Private note<textarea name="note" defaultValue={note} maxLength={2000} rows={3} /></label>
            </ActionForm>
            <ActionForm action={editDiary} label="Delete viewing" confirm="Remove this viewing from your diary and viewing counts?" inline>
              <input type="hidden" name="id" value={event.id} /><input type="hidden" name="operation" value="delete" />
            </ActionForm>
          </details>}
        </li>;
      })}</ol> : !legacyViewings.length && <Empty><p>No viewing entries match. Log a viewing or try a different filter.</p></Empty>}
      {legacyViewings.length > 0 && <section className="cinema-stack">
        <p className="cinema-meta">Some older viewing records have a saved count but no detailed event entry. Dates below are shown only when one was recorded.</p>
        <ol className="cinema-stack">{legacyViewings.slice(0, 24).map(({ title, state }) => <li className="cinema-panel" key={title.id}>
          <p className="cinema-meta">Saved viewing status · {state.watchCount} confirmed {state.watchCount === 1 ? 'viewing' : 'viewings'}
            {state.lastWatchedAt ? ` · Last recorded ${new Date(state.lastWatchedAt).toISOString().slice(0, 10)}` : ' · Date not recorded'}
            {state.rating !== null ? ` · Rated ${state.rating}/10` : ''}</p>
          <h2><Link className="cinema-text-link" href={`/catalog/${title.id}`} prefetch={false}>{title.title}</Link></h2>
        </li>)}</ol>
      </section>}
      <Pagination path="/diary" params={params} page={pageNumber(params)} more={moreEntries} />
    </>}
    </>}
  </main>;
}
