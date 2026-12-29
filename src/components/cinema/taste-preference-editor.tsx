'use client';

import { useMemo, useState } from 'react';
import { useActionState } from 'react';
import { saveTastePreferences, type Feedback } from '@/lib/cinema/actions';
import type { ExplicitTastePreference, PreferenceState } from '@/lib/cinema/taste-model';
import type { PreferenceOption } from '@/lib/cinema/preference-catalog';
import { preferenceKey } from '@/lib/cinema/preference-catalog';

const states: Array<[PreferenceState, string]> = [
  ['strong', 'Strong preference'],
  ['interested', 'Interested'],
  ['neutral', 'Neutral'],
  ['less', 'Less interested'],
  ['excluded', 'Exclude'],
];

export function TastePreferenceEditor({ options, initial }: {
  options: PreferenceOption[];
  initial: ExplicitTastePreference[];
}) {
  const [values, setValues] = useState(() => new Map(initial.map(item => [preferenceKey(item), item.state])));
  const [query, setQuery] = useState('');
  const [result, submit, pending] = useActionState(saveTastePreferences, { message: '' } satisfies Feedback);
  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('en-US');
    return options.filter(option => {
      const selected = values.has(preferenceKey(option));
      if (!needle) return selected || ['Genres', 'Stories and forms', 'Themes', 'Format'].includes(option.group);
      return option.value.toLocaleLowerCase('en-US').includes(needle) ||
        option.group.toLocaleLowerCase('en-US').includes(needle);
    });
  }, [options, query, values]);
  const selected = options.flatMap(option => {
    const state = values.get(preferenceKey(option));
    return state ? [{ dimension: option.dimension, value: option.value, state }] : [];
  });

  function setPreference(option: PreferenceOption, state: PreferenceState | null) {
    const key = preferenceKey(option);
    setValues(current => {
      const next = new Map(current);
      if (state) next.set(key, state);
      else next.delete(key);
      return next;
    });
  }

  return <form className="taste-preference-editor" action={submit}>
    <input type="hidden" name="preferences" value={JSON.stringify(selected)} />
    <label className="taste-preference-search">Find a genre, story, creator, language or era
      <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search interests" />
    </label>
    <p className="cinema-meta">{selected.length} selected · Changes affect recommendations after you save. Your ratings remain unchanged.</p>
    <div className="taste-preference-list">
      {visible.map(option => {
        const key = preferenceKey(option);
        const state = values.get(key);
        return <div className="taste-preference-option" key={key}>
          <label>
            <input type="checkbox" checked={Boolean(state)} onChange={event =>
              setPreference(option, event.currentTarget.checked ? 'interested' : null)} />
            <span>{option.value}</span>
            <small>{option.group}</small>
          </label>
          {state && <select aria-label={`${option.value} preference strength`} value={state}
            onChange={event => setPreference(option, event.target.value as PreferenceState)}>
            {states.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>}
        </div>;
      })}
      {!visible.length && <p className="taste-preference-empty">No matching interests. Search creators and metadata already in your rated library.</p>}
    </div>
    <div className="cinema-row">
      <button className="cinema-button primary" type="submit" disabled={pending}>
        {pending ? 'Saving…' : 'Save taste preferences'}
      </button>
      {result.message && <span className="cinema-feedback" role={result.error ? 'alert' : 'status'}>{result.message}</span>}
    </div>
  </form>;
}
