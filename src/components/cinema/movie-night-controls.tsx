'use client';

import { useActionState } from 'react';
import {
  acceptProfileBlendInvite, createProfileBlendInvite, type Feedback,
} from '@/lib/cinema/actions';

const initial: Feedback = { message: '' };

export function MovieNightControls() {
  const [invite, createInvite, creating] = useActionState(createProfileBlendInvite, initial);
  const [accept, acceptInvite, accepting] = useActionState(acceptProfileBlendInvite, initial);
  return <div className="movie-night-controls">
    <section>
      <h3>Invite a cinema partner</h3>
      <p>Generating a code records your consent to a blend. Taste data is shared only after another signed-in local profile accepts it. Codes expire after 48 hours.</p>
      <form action={createInvite}>
        <button className="cinema-button primary" type="submit" disabled={creating}>{creating ? 'Creating code…' : 'Create invite code'}</button>
      </form>
      {invite.message && <p className="cinema-feedback" role={invite.error ? 'alert' : 'status'}>{invite.message}</p>}
      {invite.shareCode && <output className="movie-night-code" aria-label="One-time Cinema Blend invitation code">{invite.shareCode}</output>}
    </section>
    <section>
      <h3>Accept an invitation</h3>
      <p>Sign in to the local profile that should join the blend, then enter the code. Acceptance authorizes both profiles’ recommendation data to be used for shared picks.</p>
      <form action={acceptInvite} className="movie-night-accept">
        <label>One-time invitation code<input name="code" autoComplete="off" minLength={32} maxLength={32} required
          pattern="[A-Za-z0-9_-]{32}" /></label>
        <button className="cinema-button primary" type="submit" disabled={accepting}>{accepting ? 'Accepting…' : 'Accept and blend'}</button>
      </form>
      {accept.message && <p className="cinema-feedback" role={accept.error ? 'alert' : 'status'}>{accept.message}</p>}
    </section>
  </div>;
}
