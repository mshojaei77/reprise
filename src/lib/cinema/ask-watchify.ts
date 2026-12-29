'use server';

import { asc, ilike } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { media } from '@/lib/db/schema';
import { activeProfile } from '@/lib/local-session';
import { personalMatches } from './discovery';
import { titlesById } from './catalog';
import { tasteSnapshot } from './profile-snapshot';
import { catalogFacets } from './catalog';
import { matchesSmartWatchlistSpec, parseSmartWatchlistPrompt, smartWatchlistSeedHint } from './smart-watchlist-parser';
import { resolveSmartWatchlistSeed } from './smart-watchlists';

export type AskWatchifyResult = {
  message: string;
  error?: boolean;
  evidence?: string[];
  items?: Array<{ id: string; title: string; reason: string }>;
};

function normalized(value: string) {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
}

export async function askWatchify(_: AskWatchifyResult, form: FormData): Promise<AskWatchifyResult> {
  const profile = await activeProfile();
  if (!profile) return { message: 'Sign in to ask about your private cinema.', error: true };
  const prompt = String(form.get('prompt') ?? '').trim().slice(0, 400);
  if (prompt.length < 5) return { message: 'Ask a little more about your taste or a local title.', error: true };
  const query = normalized(prompt);

  if (/\b(taste|profile|enjoy|like|crime|genre|pattern|dna)\b/i.test(prompt)) {
    const snapshot = await tasteSnapshot(profile);
    const positive = snapshot.taste.positiveInterests.slice(0, 4).map(item =>
      `${item.value}: ${item.independentPositiveTitleCount} independent highly rated titles${item.supportingTitles.length ? ` (${item.supportingTitles.slice(0, 2).join(' · ')})` : ''}`);
    const negative = snapshot.taste.negativeInterests.slice(0, 2).map(item =>
      `Mixed or lower-rated: ${item.value} (${item.independentPositiveTitleCount} strong positives, ${item.negativeCount} low ratings)`);
    return {
      message: snapshot.summary,
      evidence: [...positive, ...negative],
    };
  }

  if (/\bwhy\b/i.test(prompt)) {
    const matches = await personalMatches(profile, 1);
    const current = matches[0];
    if (current) return {
      message: current.explanation,
      evidence: [`Current production ranking sources: ${current.retrieval_sources.join(', ') || 'local taste features'}.`,
        `Short reason: ${current.short_reason}`],
      items: [{ id: current.id, title: current.title, reason: current.explanation }],
    };
    return { message: 'There is no current recommendation snapshot to explain yet. Add a few ratings, then ask again.' };
  }

  if (/\bcompare\b/i.test(prompt)) {
    const snapshot = await tasteSnapshot(profile);
    const creators = [...snapshot.taste.positiveInterests, ...snapshot.taste.negativeInterests]
      .filter(item => item.dimension === 'creator');
    const mentioned = creators.filter(item => query.includes(normalized(item.value))).slice(0, 4);
    return mentioned.length ? {
      message: 'These comparisons use your saved rating evidence, not popularity or external profiles.',
      evidence: mentioned.map(item => `${item.value}: ${item.independentPositiveTitleCount} highly rated titles, ${item.negativeCount} low ratings; examples ${[...item.supportingTitles, ...item.conflictingTitles].slice(0, 3).join(' · ') || 'not enough titled evidence yet'}.`),
    } : {
      message: 'I could not match both creator names to evidence in this local profile. Follow or rate titles by those creators, then ask again.',
    };
  }

  if (/\b(find|recommend|mix|movies?|films?|series|anime)\b/i.test(prompt)) {
    const facets = await catalogFacets();
    const seedHint = smartWatchlistSeedHint(prompt);
    const seedMediaId = seedHint ? await resolveSmartWatchlistSeed(prompt) : null;
    const spec = parseSmartWatchlistPrompt(prompt, facets, seedMediaId);
    if (!spec) return { message: 'I could not map that request to local catalog filters. Try a format, recognized genre/theme, runtime, release year, or a quoted title to relate to.' };
    const matches = await personalMatches(profile, 120);
    const titles = await titlesById([...matches.map(match => match.id), ...(seedMediaId ? [seedMediaId] : [])]);
    const seed = seedMediaId ? titles.get(seedMediaId) : null;
    const items = matches.flatMap(match => {
      const title = titles.get(match.id);
      return title && match.id !== seedMediaId && matchesSmartWatchlistSpec(title, spec, seed)
        ? [{ id: title.id, title: title.title, reason: match.short_reason }] : [];
    }).slice(0, 3);
    return items.length ? {
      message: 'These are local titles selected from your production recommendation snapshot and the recognized constraints.',
      evidence: [`Applied ${[spec.kind, ...spec.genres, ...spec.moods, ...spec.themes, ...spec.storyIds].filter(Boolean).join(' · ') || 'related-title'} filters${spec.minutes ? ` and a ${spec.minutes}-minute limit` : ''}${spec.beforeYear ? ` before ${spec.beforeYear}` : ''}.`],
      items,
    } : { message: 'No current production recommendations match those local constraints. Try relaxing one filter.' };
  }

  const db = getDatabase();
  const exact = db ? await db.select({ id: media.id, title: media.title }).from(media)
    .where(ilike(media.title, `%${prompt.replace(/[\\%_]/g, '\\$&')}%`)).orderBy(asc(media.title)).limit(3) : [];
  return exact.length ? {
    message: 'I found these titles in the local catalog. Ask why one matches or add a format, theme, year, or runtime constraint.',
    items: exact.map(item => ({ id: item.id, title: item.title, reason: 'Local catalog title match.' })),
  } : {
    message: 'I answer from local title metadata, your saved taste profile, and production recommendation evidence. Try asking what you enjoy, why the current pick was chosen, comparing creators, or searching a title with a filter.',
  };
}
