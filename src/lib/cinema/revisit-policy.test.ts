import { describe, expect, it } from 'vitest';
import { isAutomaticRevisitEligible } from './revisit-policy';

const now = new Date('2026-12-29T12:00:00.000Z');

describe('automatic revisit eligibility', () => {
  it('holds back a title with a known viewing in the last 30 days', () => {
    expect(isAutomaticRevisitEligible({
      lastWatchedAt: new Date('2026-12-28T12:00:00.000Z'),
    }, false, now)).toBe(false);
  });

  it('allows a title with a known viewing several months ago', () => {
    expect(isAutomaticRevisitEligible({
      lastWatchedAt: new Date('2026-06-01T12:00:00.000Z'),
    }, false, now)).toBe(true);
  });

  it('separately cools down a recent unknown-date history confirmation', () => {
    expect(isAutomaticRevisitEligible({}, true, now)).toBe(false);
    expect(isAutomaticRevisitEligible({}, false, now)).toBe(true);
  });

  it('does not mix the explicit revisit queue into automatic suggestions', () => {
    expect(isAutomaticRevisitEligible({
      wantsToRewatch: true,
    }, false, now)).toBe(false);
  });

  it('excludes dismissed and hidden titles', () => {
    expect(isAutomaticRevisitEligible({ notInterested: true }, false, now)).toBe(false);
    expect(isAutomaticRevisitEligible({ hidden: true }, false, now)).toBe(false);
  });

  it('does not resurface watching, paused, or dropped series as automatic revisits', () => {
    expect(isAutomaticRevisitEligible({ viewingStatus: 'started' }, false, now)).toBe(false);
    expect(isAutomaticRevisitEligible({ viewingStatus: 'paused' }, false, now)).toBe(false);
    expect(isAutomaticRevisitEligible({ viewingStatus: 'abandoned' }, false, now)).toBe(false);
  });
});
