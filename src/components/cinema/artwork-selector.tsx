import { ActionForm } from '@/components/cinema/forms';
import { SafeImage } from '@/components/cinema/safe-image';
import { clearArtworkSelection, saveArtworkSelection } from '@/lib/cinema/actions';

export type ArtworkChoice = {
  provider: 'tmdb' | 'omdb' | 'fanart';
  sourceUrl: string;
  label: string;
  attribution?: string | null;
};

function ChoiceGrid({ mediaId, assetType, choices, selectedUrl, signedIn }: {
  mediaId: string;
  assetType: 'poster' | 'backdrop' | 'logo';
  choices: ArtworkChoice[];
  selectedUrl?: string | null;
  signedIn: boolean;
}) {
  const unique = [...new Map(choices.filter(choice => choice.sourceUrl).map(choice => [choice.sourceUrl, choice])).values()];
  const label = assetType === 'poster' ? 'Posters' : assetType === 'backdrop' ? 'Backdrops' : 'Logos';
  const width = assetType === 'poster' ? 120 : assetType === 'backdrop' ? 200 : 200;
  const height = assetType === 'poster' ? 180 : assetType === 'backdrop' ? 113 : 68;
  return <section className="cinema-stack" aria-label={`${label.toLocaleLowerCase('en-US')} artwork options`}>
    <h3>{label}</h3>
    {unique.length ? <div className="cinema-grid artwork-choice-grid">{unique.slice(0, 6).map(choice => {
      const selected = choice.sourceUrl === selectedUrl;
      return <article className="cinema-stack" key={assetType + ':' + choice.provider + ':' + choice.sourceUrl}>
        <SafeImage src={choice.sourceUrl} alt={choice.label + ' ' + assetType} width={width}
          height={height} mediaId={mediaId} assetType={assetType} queuePriority={1}
          fallbackSources={[]} unoptimized className="rounded" />
        <p>{choice.label}{selected ? ' · Selected' : ''}{choice.attribution ? ' · ' + choice.attribution : ''}</p>
        {signedIn && <ActionForm action={saveArtworkSelection} label={selected ? 'Keep selection' : 'Use artwork'} inline>
          <input type="hidden" name="mediaId" value={mediaId} />
          <input type="hidden" name="assetType" value={assetType} />
          <input type="hidden" name="provider" value={choice.provider} />
          <input type="hidden" name="sourceUrl" value={choice.sourceUrl} />
          <input type="hidden" name="attribution" value={choice.attribution ?? ''} />
        </ActionForm>}
      </article>;
    })}</div> : <p>No eligible {assetType} options are available for this title.</p>}
    {signedIn && selectedUrl && <ActionForm action={clearArtworkSelection} label={'Restore automatic ' + assetType} inline>
      <input type="hidden" name="mediaId" value={mediaId} />
      <input type="hidden" name="assetType" value={assetType} />
    </ActionForm>}
  </section>;
}

export function ArtworkSelector({ mediaId, posters, backdrops, logos, selectedPosterUrl, selectedBackdropUrl, selectedLogoUrl, signedIn }: {
  mediaId: string;
  posters: ArtworkChoice[];
  backdrops: ArtworkChoice[];
  logos: ArtworkChoice[];
  selectedPosterUrl?: string | null;
  selectedBackdropUrl?: string | null;
  selectedLogoUrl?: string | null;
  signedIn: boolean;
}) {
  return <div className="cinema-panel cinema-stack">
    <h2>Artwork</h2>
    <p>Choose an eligible poster, backdrop, or logo. Your choice is separate from rating and taste signals.</p>
    <ChoiceGrid mediaId={mediaId} assetType="poster" choices={posters} selectedUrl={selectedPosterUrl} signedIn={signedIn} />
    <ChoiceGrid mediaId={mediaId} assetType="backdrop" choices={backdrops} selectedUrl={selectedBackdropUrl} signedIn={signedIn} />
    <ChoiceGrid mediaId={mediaId} assetType="logo" choices={logos} selectedUrl={selectedLogoUrl} signedIn={signedIn} />
  </div>;
}
