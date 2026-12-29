export function isDisplayableCatalogTitle(title: string | null | undefined) {
  const normalized = (title ?? '').trim().toUpperCase();
  return normalized.length > 0 && normalized !== 'NULL';
}
