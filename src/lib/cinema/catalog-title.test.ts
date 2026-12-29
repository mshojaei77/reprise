import { describe, expect, it } from 'vitest';
import { isDisplayableCatalogTitle } from './catalog-title';

describe('catalog title display policy', () => {
  it('rejects empty and importer placeholder titles without rejecting legitimate names', () => {
    expect(isDisplayableCatalogTitle('NULL')).toBe(false);
    expect(isDisplayableCatalogTitle('  null  ')).toBe(false);
    expect(isDisplayableCatalogTitle('   ')).toBe(false);
    expect(isDisplayableCatalogTitle('Unknown')).toBe(true);
    expect(isDisplayableCatalogTitle('Untitled (2024)')).toBe(true);
    expect(isDisplayableCatalogTitle('The Long Season')).toBe(true);
  });
});
