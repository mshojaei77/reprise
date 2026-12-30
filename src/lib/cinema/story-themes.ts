export type StorySemanticCategory =
  | 'story-theme'
  | 'narrative-pattern'
  | 'setting-world'
  | 'character-archetype';

type ThemeRule = {
  id: string;
  label: string;
  category: StorySemanticCategory;
  terms: string[];
  pattern: RegExp;
};

const rules: ThemeRule[] = [
  { id: 'revenge', label: 'Revenge', category: 'story-theme',
    terms: ['revenge', 'vengeance', 'vengeful', 'avenging', 'revenge killing', 'seeking revenge', 'revenge story'],
    pattern: /\b(?:revenge|vengeance|vengeful|avenging)\b/i },
  { id: 'betrayal', label: 'Betrayal', category: 'story-theme',
    terms: ['betrayal', 'betrayal by friend', 'betrayer', 'traitor', 'backstabbing'],
    pattern: /\b(?:betray(?:al|ed|ing|s)?|traitor|backstab(?:bing)?)\b/i },
  { id: 'redemption', label: 'Redemption', category: 'story-theme',
    terms: ['redemption', 'redemption arc', 'atonement', 'second chance'],
    pattern: /\b(?:redemption|atonement|second chance)\b/i },
  { id: 'sacrifice', label: 'Sacrifice', category: 'story-theme',
    terms: ['sacrifice', 'self-sacrifice', 'sacrificial'],
    pattern: /\b(?:sacrifice|self-sacrific\w*|sacrificial)\b/i },
  { id: 'loyalty', label: 'Loyalty & Brotherhood', category: 'story-theme',
    terms: ['loyalty', 'brotherhood', 'comradeship', 'camaraderie', 'bonds of friendship'],
    pattern: /\b(?:loyalty|brotherhood|comradeship|camaraderie)\b/i },
  { id: 'tragedy', label: 'Tragedy', category: 'story-theme',
    terms: ['tragedy', 'tragic', 'loss of loved one', 'doomed relationship', 'grief'],
    pattern: /\b(?:tragedy|tragic|grief|loss of a loved one|loss of loved one)\b/i },
  { id: 'justice', label: 'Justice', category: 'story-theme',
    terms: ['justice', 'seeking justice', 'wrongful conviction', 'vigilante justice'],
    pattern: /\b(?:justice|wrongful conviction|vigilante justice)\b/i },
  { id: 'power', label: 'Power & Corruption', category: 'story-theme',
    terms: ['rise to power', 'power struggle', 'corruption', 'political corruption', 'police corruption', 'ambition'],
    pattern: /\b(?:rise to power|power struggle|corruption|ambition)\b/i },
  { id: 'survival', label: 'Survival', category: 'story-theme',
    terms: ['survival', 'survive', 'survivor', 'stranded', 'trapped', 'last stand'],
    pattern: /\b(?:surviv\w*|stranded|trapped|last stand)\b/i },
  { id: 'identity', label: 'Identity & Self-discovery', category: 'story-theme',
    terms: ['identity', 'identity crisis', 'self-discovery', 'search for identity', 'hidden identity'],
    pattern: /\b(?:identity crisis|self-discover\w*|search for identity|hidden identity)\b/i },
  { id: 'coming-of-age', label: 'Coming of Age', category: 'narrative-pattern',
    terms: ['coming of age', 'coming-of-age', 'adolescence', 'rites of passage'],
    pattern: /\b(?:coming.of.age|adolescen\w*|rites of passage)\b/i },
  { id: 'heist', label: 'Heists & Elaborate Robberies', category: 'narrative-pattern',
    terms: ['heist', 'bank robbery', 'robbery', 'robber', 'art theft', 'theft', 'burglary', 'caper', 'safecracking'],
    pattern: /\b(?:heist|robber\w*|theft|burglary|caper|safecrack\w*)\b/i },
  { id: 'investigation', label: 'Investigation & Mystery', category: 'narrative-pattern',
    terms: ['investigation', 'murder investigation', 'police investigation', 'detective', 'murder mystery', 'amateur sleuth', 'forensic'],
    pattern: /\b(?:investigat\w*|detective|murder mystery|amateur sleuth|forensic)\b/i },
  { id: 'political-intrigue', label: 'Political Intrigue', category: 'narrative-pattern',
    terms: ['political intrigue', 'court intrigue', 'political conspiracy', 'political drama', 'politics'],
    pattern: /\b(?:political intrigue|court intrigue|political conspiracy|political drama)\b/i },
  { id: 'resistance', label: 'Rebellion & Resistance', category: 'narrative-pattern',
    terms: ['resistance', 'rebellion', 'rebel', 'revolution', 'uprising', 'insurgency'],
    pattern: /\b(?:resistance|rebell\w*|revolution\w*|uprising|insurg\w*)\b/i },
  { id: 'heroic-journey', label: 'Heroic Journeys', category: 'narrative-pattern',
    terms: ["hero's journey", 'hero journey', 'quest', 'epic quest'],
    pattern: /\b(?:hero'?s journey|hero journey|epic quest|quest)\b/i },
  { id: 'underdog', label: 'Underdog Stories', category: 'narrative-pattern',
    terms: ['underdog', 'underdog story', 'rise from obscurity', 'rags to riches'],
    pattern: /\b(?:underdog|rise from obscurity|rags to riches)\b/i },
  { id: 'ancient-civilizations', label: 'Ancient Civilizations', category: 'setting-world',
    terms: ['ancient civilization', 'ancient rome', 'ancient greece', 'ancient egypt', 'antiquity'],
    pattern: /\b(?:ancient civilization|ancient rome|ancient greece|ancient egypt|antiquity)\b/i },
  { id: 'medieval-kingdoms', label: 'Medieval Kingdoms', category: 'setting-world',
    terms: ['medieval', 'medieval kingdom', 'kingdom', 'knight', 'feudal japan', 'feudalism'],
    pattern: /\b(?:medieval|kingdom|knight|feudal)\b/i },
  { id: 'mythological-worlds', label: 'Mythological Worlds', category: 'setting-world',
    terms: ['mythology', 'mythological', 'greek mythology', 'norse mythology', 'myth'],
    pattern: /\b(?:mytholog\w*|greek myth|norse myth)\b/i },
  { id: 'historical-warfare', label: 'Historical Warfare', category: 'setting-world',
    terms: ['historical warfare', 'historical war', 'war', 'warfare', 'military', 'battlefield', 'historical drama'],
    pattern: /\b(?:historical warfare|historical war|warfare|military conflict|battlefield)\b/i },
  { id: 'dystopian-societies', label: 'Dystopian Societies', category: 'setting-world',
    terms: ['dystopia', 'dystopian', 'totalitarian', 'oppressive regime', 'post-apocalyptic society'],
    pattern: /\b(?:dystop\w*|totalitarian|oppressive regime|post.apocalyptic society)\b/i },
  { id: 'supernatural-worlds', label: 'Supernatural Worlds', category: 'setting-world',
    terms: ['supernatural', 'ghost', 'haunted', 'demon', 'vampire', 'witch', 'occult'],
    pattern: /\b(?:supernatural|ghost\w*|haunted|demon\w*|vampire\w*|witch\w*|occult)\b/i },
  { id: 'criminal-underworld', label: 'Criminal Underworld', category: 'setting-world',
    terms: ['criminal underworld', 'organized crime', 'gangster', 'mafia', 'yakuza', 'cartel', 'crime syndicate'],
    pattern: /\b(?:criminal underworld|organized crime|gangster\w*|mafia|yakuza|cartel|crime syndicate)\b/i },
  { id: 'alternate-history', label: 'Alternate History', category: 'setting-world',
    terms: ['alternate history', 'alternative history', 'alternate timeline', 'what if history'],
    pattern: /\b(?:alternate history|alternative history|alternate timeline|what.if history)\b/i },
  { id: 'space-civilizations', label: 'Space Civilizations', category: 'setting-world',
    terms: ['space civilization', 'space opera', 'galactic empire', 'interstellar society', 'spacefaring'],
    pattern: /\b(?:space civilization|space opera|galactic empire|interstellar societ\w*|spacefaring)\b/i },
  { id: 'superheroes', label: 'Superheroes', category: 'character-archetype',
    terms: ['superhero', 'super hero', 'supervillain', 'comic book hero'],
    pattern: /\b(?:super.?hero\w*|supervillain\w*|comic book hero)\b/i },
  { id: 'antiheroes', label: 'Morally Complex Leads', category: 'character-archetype',
    terms: ['antihero', 'anti-hero', 'morally complex protagonist', 'morally ambiguous'],
    pattern: /\b(?:anti.hero\w*|morally complex protagonist|morally ambiguous)\b/i },
  { id: 'warriors', label: 'Warriors', category: 'character-archetype',
    terms: ['warrior', 'samurai', 'swordsman', 'soldier protagonist'],
    pattern: /\b(?:warrior\w*|samurai|swordsman|soldier protagonist)\b/i },
  { id: 'outlaws', label: 'Outlaws', category: 'character-archetype',
    terms: ['outlaw', 'bandit', 'renegade', 'gunslinger'],
    pattern: /\b(?:outlaw\w*|bandit\w*|renegade|gunslinger)\b/i },
  { id: 'strategists', label: 'Strategists', category: 'character-archetype',
    terms: ['strategist', 'mastermind', 'tactician', 'chess player'],
    pattern: /\b(?:strategist|mastermind|tactician|chess player)\b/i },
  { id: 'detectives', label: 'Detectives', category: 'character-archetype',
    terms: ['detective', 'private investigator', 'amateur sleuth'],
    pattern: /\b(?:detective|private investigator|amateur sleuth)\b/i },
  { id: 'reluctant-heroes', label: 'Reluctant Heroes', category: 'character-archetype',
    terms: ['reluctant hero', 'reluctant protagonist', 'unwilling hero'],
    pattern: /\b(?:reluctant hero|reluctant protagonist|unwilling hero)\b/i },
];

export type StoryFeature = {
  canonicalThemeId: string;
  displayLabel: string;
  semanticCategory: StorySemanticCategory;
  sourceTerms: string[];
  provenance: Array<'tmdb-keyword' | 'plot-overview'>;
};

export type StoryEvidence = {
  mediaId: string;
  title?: string;
  rating: number | null;
  favorite?: boolean;
  liked?: boolean;
  notInterested?: boolean;
  themes?: readonly string[] | null;
  overview?: string | null;
  parentSeriesId?: string | null;
  collectionId?: string | null;
  groupId?: string | null;
  posterUrl?: string | null;
  backdropUrl?: string | null;
};

export type StoryInterest = {
  canonicalThemeId: string;
  displayLabel: string;
  semanticCategory: StorySemanticCategory;
  affinity: number;
  evidenceConfidence: number;
  effectivePositiveSupport: number;
  independentSupport: number;
  supportingTitleIds: string[];
  conflictingTitleIds: string[];
  representativeMediaId: string;
  representativeArtwork: string | null;
  sourceTerms: string[];
  provenance: Array<'tmdb-keyword' | 'plot-overview'>;
  discoveryFilterOrQuery: { parameter: 'story'; value: string };
};

const placeholders = new Set(['', 'n/a', 'na', 'unknown', 'not available', 'undefined', 'null']);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const clean = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');

function groupKey(item: StoryEvidence) {
  if (item.parentSeriesId) return `series:${item.parentSeriesId}`;
  if (item.collectionId) return `collection:${item.collectionId}`;
  if (item.groupId) return item.groupId;
  return `title:${item.mediaId}`;
}

export function classifyStoryFeatures(
  rawThemes: readonly string[] | null | undefined,
  overview = '',
): StoryFeature[] {
  const themes = [...new Set((rawThemes ?? []).map(value => value.trim()).filter(value => !placeholders.has(clean(value))))];
  return rules.flatMap(rule => {
    const sourceTerms = themes.filter(value => rule.pattern.test(value));
    const matchedOverview = !sourceTerms.length && rule.pattern.test(overview);
    if (!sourceTerms.length && !matchedOverview) return [];
    return [{
      canonicalThemeId: rule.id,
      displayLabel: rule.label,
      semanticCategory: rule.category,
      sourceTerms: sourceTerms.sort((left, right) => left.localeCompare(right)),
      provenance: sourceTerms.length ? ['tmdb-keyword' as const] : ['plot-overview' as const],
    }];
  });
}

export function storyThemePatterns(canonicalThemeId: string) {
  return rules.find(rule => rule.id === canonicalThemeId)?.terms ?? [];
}

export function storyThemeOptions(): [string, string][] {
  return rules.map(rule => [rule.id, rule.label]);
}

export function buildStoryInterests(evidence: readonly StoryEvidence[]): StoryInterest[] {
  const unique = [...new Map(evidence.map(item => [item.mediaId, item])).values()]
    .filter(item => item.rating !== null || item.favorite || item.liked || item.notInterested);
  const groupCounts = new Map<string, number>();
  for (const item of unique) {
    const key = groupKey(item);
    groupCounts.set(key, (groupCounts.get(key) ?? 0) + 1);
  }
  const weightFor = (item: StoryEvidence) => 1 / Math.sqrt(groupCounts.get(groupKey(item)) ?? 1);
  const rated = unique.filter(item => item.rating !== null && Number.isFinite(item.rating) && item.rating >= 1 && item.rating <= 10);
  const totalRatedWeight = rated.reduce((sum, item) => sum + weightFor(item), 0);
  const baseline = totalRatedWeight
    ? rated.reduce((sum, item) => sum + item.rating! * weightFor(item), 0) / totalRatedWeight
    : null;
  const buckets = new Map<string, { rule: ThemeRule; entries: Array<{ item: StoryEvidence; weight: number; source: StoryFeature }> }>();

  for (const item of unique) {
    for (const source of classifyStoryFeatures(item.themes, item.overview ?? '')) {
      const rule = rules.find(candidate => candidate.id === source.canonicalThemeId)!;
      const bucket = buckets.get(rule.id) ?? { rule, entries: [] };
      bucket.entries.push({ item, weight: weightFor(item), source });
      buckets.set(rule.id, bucket);
    }
  }

  return [...buckets.values()].flatMap(({ rule, entries }): StoryInterest[] => {
    const positive = entries.filter(({ item }) =>
      isHighRated(item.rating) || item.favorite || item.liked);
    const negative = entries.filter(({ item }) =>
      (item.rating !== null && item.rating <= 4) || item.notInterested);
    const neutralWeight = entries
      .filter(({ item }) => item.rating !== null && item.rating > 4 && item.rating <= HIGH_RATED_THRESHOLD)
      .reduce((sum, entry) => sum + entry.weight, 0);
    const positiveWeight = positive.reduce((sum, entry) => sum + entry.weight, 0);
    const negativeWeight = negative.reduce((sum, entry) => sum + entry.weight, 0);
    const positiveRated = positive.filter(({ item }) => item.rating !== null);
    const positiveRatedWeight = positiveRated.reduce((sum, entry) => sum + entry.weight, 0);
    const average = positiveRatedWeight
      ? positiveRated.reduce((sum, entry) => sum + entry.item.rating! * entry.weight, 0) / positiveRatedWeight
      : baseline ?? 5;
    const adjusted = baseline === null
      ? average
      : (positiveRatedWeight * average + 3 * baseline) / (positiveRatedWeight + 3);
    const relative = baseline === null ? 0 : clamp((adjusted - baseline) / 3, -1, 1);
    const positiveShare = positiveWeight + negativeWeight + neutralWeight
      ? positiveWeight / (positiveWeight + negativeWeight + neutralWeight)
      : 0;
    const conflictShare = positiveWeight + negativeWeight
      ? negativeWeight / (positiveWeight + negativeWeight)
      : 0;
    const supportSignal = clamp(Math.log1p(positiveWeight) / Math.log(5), 0, 1);
    const affinity = clamp(0.55 * supportSignal + 0.35 * Math.max(0, relative) +
      0.1 * positiveShare - 0.35 * conflictShare, 0, 1);
    const independentGroups = new Set(positive.map(({ item }) => groupKey(item)));
    if (independentGroups.size < 2 || affinity < 0.18) return [];
    const evidenceConfidence = clamp(positiveWeight / (positiveWeight + 3) *
      Math.min(1, independentGroups.size / 3), 0, 1);
    const distinct = (items: typeof positive) => {
      const groups = new Set<string>();
      return [...items]
        .sort((left, right) => (right.item.rating ?? 0) - (left.item.rating ?? 0) ||
          left.item.mediaId.localeCompare(right.item.mediaId))
        .filter(({ item }) => {
          const group = groupKey(item);
          if (groups.has(group)) return false;
          groups.add(group);
          return true;
        })
        .slice(0, 4)
        .map(({ item }) => item);
    };
    const representatives = distinct(positive);
    const conflicts = distinct(negative);
    const terms = [...new Set(positive.flatMap(entry => entry.source.sourceTerms))]
      .sort((a, b) => a.localeCompare(b));
    const provenance = [...new Set(positive.flatMap(entry => entry.source.provenance))]
      .sort((a, b) => a.localeCompare(b));
    const representative = representatives[0];
    if (!representative) return [];
    return [{
      canonicalThemeId: rule.id,
      displayLabel: rule.label,
      semanticCategory: rule.category,
      affinity: Math.round(affinity * 1000) / 1000,
      evidenceConfidence: Math.round(evidenceConfidence * 1000) / 1000,
      effectivePositiveSupport: Math.round(positiveWeight * 1000) / 1000,
      independentSupport: independentGroups.size,
      supportingTitleIds: representatives.map(item => item.mediaId),
      conflictingTitleIds: conflicts.map(item => item.mediaId),
      representativeMediaId: representative.mediaId,
      representativeArtwork: representative.backdropUrl ?? representative.posterUrl ?? null,
      sourceTerms: terms,
      provenance,
      discoveryFilterOrQuery: { parameter: 'story', value: rule.id },
    }];
  }).sort((left, right) =>
    right.affinity - left.affinity || right.independentSupport - left.independentSupport ||
    right.effectivePositiveSupport - left.effectivePositiveSupport ||
    left.displayLabel.localeCompare(right.displayLabel));
}
import { HIGH_RATED_THRESHOLD, isHighRated } from './rating-rules';
