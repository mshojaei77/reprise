'use client';

import { useMemo, useState } from 'react';
import { useActionState } from 'react';
import { saveTastePreferences, type Feedback } from '@/lib/cinema/actions';
import type { ExplicitTastePreference, PreferenceHorizon, PreferenceState, TasteDimension } from '@/lib/cinema/taste-model';
import type { PreferenceOption } from '@/lib/cinema/preference-catalog';
import { preferenceKey } from '@/lib/cinema/preference-catalog';

const states: Array<[PreferenceState, string]> = [
  ['strong', 'Strong preference'],
  ['interested', 'Interested'],
  ['neutral', 'Neutral'],
  ['less', 'Less interested'],
  ['excluded', 'Exclude'],
];

const quickStates: Array<[PreferenceState, string]> = [
  ['strong', 'More'], ['neutral', 'Balanced'], ['less', 'Less'], ['excluded', 'Exclude'],
];

export function TasteQuickControls({ suggestions, initial }: {
  suggestions: Array<{ dimension: TasteDimension; value: string }>;
  initial: ExplicitTastePreference[];
}) {
  const [values, setValues] = useState(() => new Map(initial.map(item => [preferenceKey(item), {
    dimension: item.dimension, value: item.value, state: item.state, horizon: item.horizon ?? 'long_term',
  }])));
  const [result, submit, pending] = useActionState(saveTastePreferences, { message: '' } satisfies Feedback);
  const selected = [...values.values()];
  return <form className="taste-quick-controls" action={submit}>
    <input type="hidden" name="preferences" value={JSON.stringify(selected)} />
    {suggestions.slice(0, 4).map(option => {
      const key = preferenceKey(option);
      const selectedState = values.get(key)?.state;
      return <fieldset className="taste-quick-option" key={key}>
        <legend>{option.value}</legend>
        <div className="taste-quick-buttons">{quickStates.map(([state, label]) => <button key={state} type="button"
          aria-pressed={selectedState === state} onClick={() => setValues(current => {
            const next = new Map(current);
            next.set(key, { ...option, state, horizon: current.get(key)?.horizon ?? 'long_term' });
            return next;
          })}>{label}</button>)}</div>
      </fieldset>;
    })}
    <div className="cinema-row">
      <button className="cinema-button primary" type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save choices'}</button>
      {result.message && <span className="cinema-feedback" role={result.error ? 'alert' : 'status'}>{result.message}</span>}
    </div>
  </form>;
}

export function TastePreferenceEditor({ options, initial }: {
  options: PreferenceOption[];
  initial: ExplicitTastePreference[];
}) {
  const [values, setValues] = useState(() => new Map(initial.map(item => [preferenceKey(item), {
    state: item.state, horizon: item.horizon ?? 'long_term',
  }])));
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
    const preference = values.get(preferenceKey(option));
    return preference ? [{ dimension: option.dimension, value: option.value, ...preference }] : [];
  });

  function setPreference(option: PreferenceOption, preference: { state: PreferenceState; horizon: PreferenceHorizon } | null) {
    const key = preferenceKey(option);
    setValues(current => {
      const next = new Map(current);
      if (preference) next.set(key, preference);
      else next.delete(key);
      return next;
    });
  }

  return <form className="taste-preference-editor" action={submit}>
    <input type="hidden" name="preferences" value={JSON.stringify(selected)} />
    <label className="taste-preference-search">Find a genre, story, creator, language or era
      <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search interests" />
    </label>
    <p className="cinema-meta">{selected.length} selected · Long-term interests persist; aspirational interests expire after 30 days and temporary interests after 7. Your ratings remain unchanged.</p>
    <div className="taste-preference-list">
      {visible.map(option => {
        const key = preferenceKey(option);
        const preference = values.get(key);
        return <div className="taste-preference-option" key={key}>
          <label>
            <input type="checkbox" checked={Boolean(preference)} onChange={event =>
              setPreference(option, event.currentTarget.checked ? { state: 'interested', horizon: 'long_term' } : null)} />
            <span>{option.value}</span>
            <small>{option.group}</small>
          </label>
          {preference && <div className="taste-preference-controls">
            <select aria-label={`${option.value} preference strength`} value={preference.state}
              onChange={event => setPreference(option, { ...preference, state: event.target.value as PreferenceState })}>
              {states.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <select aria-label={`${option.value} preference duration`} value={preference.horizon}
              onChange={event => setPreference(option, { ...preference, horizon: event.target.value as PreferenceHorizon })}>
              <option value="long_term">Long-term</option><option value="aspirational">Explore · 30 days</option>
              <option value="temporary">Temporary · 7 days</option>
            </select>
          </div>}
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
