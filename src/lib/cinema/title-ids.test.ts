import { describe, expect, it } from 'vitest';
import { validTitleIds } from './title-ids';

describe('title ID normalization', () => {
  it('removes invalid IDs and duplicates before a UUID-backed lookup', () => {
    expect(validTitleIds([
      '2c92b0c0-58bf-4859-bf02-a05afe35503b',
      '',
      'invalid',
      '2c92b0c0-58bf-4859-bf02-a05afe35503b',
    ])).toEqual(['2c92b0c0-58bf-4859-bf02-a05afe35503b']);
  });
});
