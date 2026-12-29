import { describe, expect, it } from 'vitest';
import { buildTasteProfile } from './taste-model';
import { textualTasteStatements } from './textual-taste';

describe('textual Cinema DNA', () => {
  it('keeps generated statements tied to repeated rating evidence', () => {
    const profile = buildTasteProfile([
      { mediaId: 'one', title: 'One', rating: 9, genres: ['Adventure'] },
      { mediaId: 'two', title: 'Two', rating: 8, genres: ['Adventure'] },
      { mediaId: 'three', title: 'Three', rating: 10, genres: ['Adventure'] },
    ]);
    const statements = textualTasteStatements(profile, []);
    expect(statements.some(item => item.text.includes('Adventure') && item.supportingTitles.length > 0)).toBe(true);
  });

  it('keeps explicit corrections distinct from learned evidence', () => {
    const profile = buildTasteProfile([]);
    const statements = textualTasteStatements(profile, [
      { dimension: 'genre', value: 'Crime', state: 'excluded' },
      { dimension: 'era', value: '1970s', state: 'interested' },
    ]);
    expect(statements.find(item => item.id === 'explicit:era:1970s')).toMatchObject({ kind: 'explicit', text: 'You explicitly asked for more 1970s.' });
    expect(statements.find(item => item.id === 'explicit:genre:Crime')).toMatchObject({ kind: 'explicit', text: 'You explicitly excluded Crime from recommendations.' });
  });
});
