import 'server-only';
import { cache } from 'react';
import { sql } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { explicitPreferences, signals } from './personal';
import { activeTastePreferences, buildTasteProfile } from './taste-model';
import { buildStoryInterests } from './story-themes';
import { providerFeatureAssignments, tmdbTasteFields } from './provider-features';

export const profileRevision = cache(async (profile: string) => {
  const result = await getDatabase()?.execute<{ revision: string }>(sql`
    SELECT concat_ws(':',
      (SELECT count(*) || '/' || coalesce(sum(sequence), 0) FROM interaction_events WHERE profile_id = ${profile}),
      (SELECT md5(coalesce(string_agg(dimension || '/' || value || '/' || state || '/' || horizon || '/' || coalesce(expires_at::text, ''), ',' ORDER BY dimension, value), ''))
        FROM taste_preferences WHERE profile_id = ${profile}
          AND (expires_at IS NULL OR expires_at > now())),
      (SELECT count(*) || '/' || coalesce(sum(xmin::text::bigint), 0) FROM media),
      (SELECT count(*) || '/' || coalesce(sum(xmin::text::bigint), 0) FROM media_provider_metadata WHERE provider IN ('tmdb','omdb','trakt','tvmaze')),
      (SELECT count(*) || '/' || coalesce(sum(xmin::text::bigint), 0) FROM media_embeddings)
    ) AS revision
  `);
  return result?.rows[0]?.revision ?? '';
});

export function revisionCache<T, A extends unknown[] = []>(load: (profile: string, ...args: A) => Promise<T>) {
  const entries = new Map<string, { revision: string; value: Promise<T> }>();
  return cache(async (profile: string, version: string, ...args: A) => {
    const revision = `${version}:${JSON.stringify(args)}:${await profileRevision(profile)}`;
    const previous = entries.get(profile);
    if (previous?.revision === revision) return previous.value;
    const value = load(profile, ...args);
    const entry = { revision, value };
    entries.delete(profile);
    entries.set(profile, entry);
    if (entries.size > 24) entries.delete(entries.keys().next().value!);
    void value.catch(() => { if (entries.get(profile) === entry) entries.delete(profile); });
    return value;
  });
}

export function collectionId(payload: Record<string, unknown> | null) {
  const collection = payload?.collection;
  if (!collection || typeof collection !== 'object') return null;
  const id = (collection as Record<string, unknown>).id;
  return typeof id === 'string' || typeof id === 'number' ? String(id) : null;
}

const loadTaste = revisionCache(async profile => {
  const [history, savedPreferences] = await Promise.all([signals(profile), explicitPreferences(profile)]);
  const preferences = activeTastePreferences(savedPreferences);
  const taste = buildTasteProfile(history.filter(item =>
    !item.state.hidden && !item.state.tasteExcluded &&
    (item.state.rating !== null || item.state.favorite || item.state.liked || item.state.notInterested))
    .map(item => ({
      ...item, mediaId: item.id, rating: item.state.rating, favorite: item.state.favorite,
      liked: item.state.liked, wouldRecommend: item.state.wouldRecommend, notInterested: item.state.notInterested,
      collectionId: collectionId(item.providerPayload),
      ...tmdbTasteFields(item.providerPayload),
      featureSources: {
        genres: 'tmdb', themes: 'tmdb', moods: 'catalog', directors: 'tmdb', actors: 'tmdb',
        language: 'tmdb', overview: 'tmdb',
      },
      featureAssignments: providerFeatureAssignments(item.id, item.providerPayload, item.omdbPayload, item.tvmazePayload),
    })));
  const storyInterests = buildStoryInterests(history.filter(item => !item.state.hidden && !item.state.tasteExcluded).map(item => ({
    mediaId: item.id,
    title: item.title,
    rating: item.state.rating,
    favorite: item.state.favorite,
    liked: item.state.liked,
    notInterested: item.state.notInterested,
    themes: tmdbTasteFields(item.providerPayload).themes,
    overview: tmdbTasteFields(item.providerPayload).overview,
    parentSeriesId: item.parentSeriesId,
    collectionId: collectionId(item.providerPayload),
    posterUrl: item.posterUrl,
    backdropUrl: item.backdropUrl,
  })));
  const interests = taste.positiveInterests.filter(item => ['subgenre', 'combination', 'genre'].includes(item.dimension)).slice(0, 6);
  const selected = preferences.filter(item => item.state === 'strong' || item.state === 'interested')
    .sort((a, b) => Number(b.state === 'strong') - Number(a.state === 'strong') || a.value.localeCompare(b.value));
  const core = selected.length ? selected.slice(0, 3).map(item => item.value)
    : storyInterests.length ? storyInterests.slice(0, 3).map(item => item.displayLabel)
      : interests.slice(0, 3).map(item => item.value);
  const names = new Intl.ListFormat('en').format(core);
  const summary = names ? `${selected.length ? 'You’re drawn to' : 'Your ratings point toward'} ${names}.`
    : 'Your cinematic taste is taking shape.';
  return { history, preferences, taste, interests, storyInterests, selected, summary };
});

export function tasteSnapshot(profile: string) {
  return loadTaste(profile, 'taste-story-v3');
}
