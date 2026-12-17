// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { pickOneView } from '@/templates';
import { sampleSkill, sampleState } from '@/templates/pick-one/sample-state';
import type { GameProps, LanternState } from '../types';
import { GnomeVillage } from './GnomeVillage';

afterEach(cleanup);

const lantern = (label: string, progress: number): LanternState => ({
  itemId: label, label, progress, lit: progress === 1,
});
const lanterns = [lantern('A', 1), lantern('B', 0.5), lantern('C', 0)];

const activity: GameProps['activity'] = {
  view: pickOneView(sampleState({}), sampleSkill),
  bindings: { onChoose: () => {}, onReplay: () => {}, onNext: () => {} },
  text: { correct: 'Yes!', tryAgain: 'Try again.', neutral: 'Thank you.' },
  targetSize: 'large',
  reducedMotion: false,
  showNext: false,
};

const propsWith = (changes: Partial<GameProps> = {}): GameProps => ({
  activity,
  lanterns,
  done: 2,
  total: 8,
  lastSignal: null,
  assetUrl: (name) => `/art/${name}`,
  ...changes,
});

const artNames = (root: HTMLElement) =>
  [...root.querySelectorAll('img')].map((img) => img.getAttribute('src')?.replace('/art/', ''));
const withFeedback = (kind: 'correct' | 'incorrect') => ({
  activity: { ...activity, view: { ...activity.view, selectable: false, feedback: { kind, choiceIndex: 1 } } },
});

describe('GnomeVillage', () => {
  it('lights only the lanterns that are lit, and says so in one sentence', () => {
    const { container } = render(<GnomeVillage {...propsWith()} />);
    expect(artNames(container).filter((name) => name === 'lantern.lit')).toHaveLength(1);
    expect(artNames(container).filter((name) => name === 'lantern.unlit')).toHaveLength(2);
    const sentence = screen.getByText('1 of 3 lanterns lit: A.');
    expect(sentence.closest('[aria-live], [aria-hidden]')).toBeNull();
  });

  it('says so when none are lit', () => {
    render(<GnomeVillage {...propsWith({ lanterns: [lantern('A', 0), lantern('B', 0.5)] })} />);
    expect(screen.getByText('None of the 2 lanterns are lit yet.')).toBeTruthy();
  });

  it('cheers for a right answer and does not react to a wrong one', () => {
    const { container, rerender } = render(<GnomeVillage {...propsWith()} />);
    const resting = artNames(container);
    expect(resting).toContain('gnome.resting');
    rerender(<GnomeVillage {...propsWith(withFeedback('incorrect'))} />);
    expect(artNames(container)).toEqual(resting);
    rerender(<GnomeVillage {...propsWith(withFeedback('correct'))} />);
    expect(artNames(container)).toContain('gnome.happy');
  });

  it('adds one flare when a lantern is lit, and none after a reload', () => {
    const elements = (root: HTMLElement) => root.querySelectorAll('*').length;
    const { container, rerender } = render(<GnomeVillage {...propsWith()} />);
    const resting = elements(container);
    const lit = { id: 5, signal: { type: 'item_lit', itemId: 'A' } } as const;
    rerender(<GnomeVillage {...propsWith({ lastSignal: lit })} />);
    expect(elements(container)).toBe(resting + 1);
    rerender(<GnomeVillage {...propsWith({ lastSignal: { id: 6, signal: { type: 'incorrect', itemId: 'B' } } })} />);
    expect(elements(container)).toBe(resting + 1);
    cleanup();
    expect(elements(render(<GnomeVillage {...propsWith()} />).container)).toBe(resting);
  });

  it('marks the scene as reduced when motion is reduced', () => {
    const { container } = render(
      <GnomeVillage {...propsWith({ activity: { ...activity, reducedMotion: true } })} />,
    );
    expect(container.querySelector('[data-motion]')?.getAttribute('data-motion')).toBe('reduced');
  });

  it('hides all art from assistive technology', () => {
    const { container } = render(<GnomeVillage {...propsWith()} />);
    for (const img of container.querySelectorAll('img')) {
      expect(img.getAttribute('alt')).toBe('');
      expect(img.closest('[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it('shows a labelled box in place of missing art', () => {
    render(<GnomeVillage {...propsWith({ assetUrl: (name) => (name === 'house.large' ? null : name) })} />);
    expect(screen.getByText('house.large').getAttribute('aria-hidden')).toBe('true');
  });
});
