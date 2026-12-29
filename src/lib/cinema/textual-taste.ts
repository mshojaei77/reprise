import type { ExplicitTastePreference, TasteProfile } from './taste-model';

export type TextualTasteStatement = {
  id: string;
  kind: 'learned-positive' | 'learned-negative' | 'explicit';
  text: string;
  supportingTitles: string[];
  conflictingTitles: string[];
};

export function textualTasteStatements(profile: TasteProfile, preferences: readonly ExplicitTastePreference[]): TextualTasteStatement[] {
  const positive = profile.features
    .filter(item => item.independentPositiveTitleCount >= 2 && item.positiveCount >= 2)
    .sort((a, b) => b.positiveStrength - a.positiveStrength || b.independentPositiveTitleCount - a.independentPositiveTitleCount)
    .slice(0, 4)
    .map(item => ({
      id: `positive:${item.dimension}:${item.value}`, kind: 'learned-positive' as const,
      text: `Your ratings repeatedly favor ${item.value} across ${item.independentPositiveTitleCount} independent titles.`,
      supportingTitles: item.supportingTitles.slice(0, 4), conflictingTitles: item.conflictingTitles.slice(0, 2),
    }));
  const negative = profile.features
    .filter(item => item.negativeCount > 0)
    .sort((a, b) => b.negativeStrength - a.negativeStrength || b.negativeCount - a.negativeCount)
    .slice(0, 2)
    .map(item => ({
      id: `negative:${item.dimension}:${item.value}`, kind: 'learned-negative' as const,
      text: `You have been selective about ${item.value}; this signal comes from your lower-rated titles.`,
      supportingTitles: item.supportingTitles.slice(0, 2), conflictingTitles: item.conflictingTitles.slice(0, 4),
    }));
  const explicit = preferences.filter(item => item.state === 'strong' || item.state === 'interested' || item.state === 'less' || item.state === 'excluded')
    .slice(0, 4)
    .map(item => ({
      id: `explicit:${item.dimension}:${item.value}`, kind: 'explicit' as const,
      text: item.state === 'strong' || item.state === 'interested' ? `You explicitly asked for more ${item.value}.`
        : item.state === 'less' ? `You explicitly asked to see less ${item.value}.`
          : `You explicitly excluded ${item.value} from recommendations.`,
      supportingTitles: [], conflictingTitles: [],
    }));
  return [...explicit, ...positive, ...negative].slice(0, 8);
}
