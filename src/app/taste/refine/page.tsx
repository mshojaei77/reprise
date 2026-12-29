import Link from 'next/link';
import { TastePreferenceEditor } from '@/components/cinema/taste-preference-editor';
import { Hero, Panel } from '@/components/cinema/ui';
import { combinePreferenceOptions, initialPreferenceReview } from '@/lib/cinema/preference-catalog';
import { explicitPreferences, isPersonalAccount, signals, tastePreferencesReviewed } from '@/lib/cinema/personal';
import { activeProfile } from '@/lib/local-session';

export default async function RefineTaste() {
  const profile = await activeProfile();
  const [history, saved, isPersonal, reviewed] = await Promise.all([
    signals(profile), explicitPreferences(profile), isPersonalAccount(profile), tastePreferencesReviewed(profile),
  ]);
  const current = saved.map(item => ({
    dimension: item.dimension, value: item.value, state: item.state,
  }));
  const initial = initialPreferenceReview(current, reviewed, isPersonal);
  const options = combinePreferenceOptions(initial, history);
  const showSuggestions = isPersonal && !reviewed && !saved.length;

  return <main className="cinema-page">
    <Hero title="Refine your taste" label="You’re in control">
      <p>Choose the stories and qualities you want to see more or less often. These settings influence discovery without rewriting your ratings or learned evidence.</p>
    </Hero>
    <div className="narrow-panel">
      {!profile ? <Panel title="Your private preferences">
        <p>Sign in to refine the taste profile for this local account.</p>
        <Link className="cinema-button primary" href="/profile">Sign in</Link>
      </Panel> : <Panel title="Selected interests">
        <p>{showSuggestions
          ? 'Suggested selections are not saved until you confirm them.'
          : 'Saved choices are loaded below. Changes, including clearing every choice, take effect only when you save.'}</p>
        <TastePreferenceEditor options={options} initial={initial} />
      </Panel>}
    </div>
    <Link className="cinema-text-link" href="/taste">Back to Taste Profile</Link>
  </main>;
}
