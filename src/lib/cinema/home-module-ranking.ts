export type HomeShelfKey = 'recommendations' | 'exploration';
export type HomeShelfEvidence = { impressions: number; successful: number };

const defaultOrder: HomeShelfKey[] = ['recommendations', 'exploration'];

export function rankHomeShelves(evidence: Partial<Record<HomeShelfKey, HomeShelfEvidence>>): HomeShelfKey[] {
  const recommendations = evidence.recommendations;
  const exploration = evidence.exploration;
  if (!recommendations || !exploration || recommendations.impressions < 6 || exploration.impressions < 6) {
    return [...defaultOrder];
  }
  const recommendationRate = (recommendations.successful + 1) / (recommendations.impressions + 5);
  const explorationRate = (exploration.successful + 1) / (exploration.impressions + 5);
  if (Math.abs(recommendationRate - explorationRate) < 0.08) return [...defaultOrder];
  return explorationRate > recommendationRate ? ['exploration', 'recommendations'] : [...defaultOrder];
}
