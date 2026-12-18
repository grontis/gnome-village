// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pickOneView } from '@/templates';
import { sampleSkill, sampleState } from '@/templates/pick-one/sample-state';
import type { GameProps, LanternState, TurnProps } from '../types';
import { GnomeVillage } from './GnomeVillage';
import { gnomeVillage } from './index';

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
  turn: null,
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
    rerender(<GnomeVillage {...propsWith({ ...withFeedback('correct'), done: 3 })} />);
    expect(artNames(container)).toContain('gnome.happy');
  });

  it('collects a spark for each finished question', () => {
    const sparks = (done: number) => {
      cleanup();
      return artNames(render(<GnomeVillage {...propsWith({ done })} />).container)
        .filter((name) => name?.startsWith('spark'));
    };
    expect(sparks(0)).toEqual(['spark.empty', 'spark.empty']);
    expect(sparks(1)).toEqual(['spark.full', 'spark.empty']);
    expect(sparks(3)).toEqual(['spark.full', 'spark.empty', 'spark.empty']);
    expect(screen.getByText('The hero has 1 of 3 sparks, and has made 1 of 3 moves.')).toBeTruthy();
  });

  it('makes a move when the charge is full, and keeps the sparks until it is over', () => {
    const { container, rerender } = render(<GnomeVillage {...propsWith({ ...withFeedback('correct'), done: 1 })} />);
    expect(artNames(container)).not.toContain('gnome.casting');
    // The answer also lit a lantern, which is then the last signal.
    const lastSignal = { id: 5, signal: { type: 'item_lit', itemId: 'A' } } as const;
    rerender(<GnomeVillage {...propsWith({ ...withFeedback('correct'), done: 2, lastSignal })} />);
    expect(artNames(container)).toEqual(expect.arrayContaining(['gnome.casting', 'beam', 'creature.pushed']));
    expect(artNames(container).filter((name) => name?.startsWith('spark'))).toEqual(['spark.full', 'spark.full']);
    rerender(<GnomeVillage {...propsWith({ done: 2 })} />);
    expect(artNames(container)).toEqual(expect.arrayContaining(['gnome.resting', 'creature.sleepy']));
    expect(artNames(container)).not.toContain('beam');
  });

  it('makes no move for a wrong answer straight after one', () => {
    const { container } = render(<GnomeVillage {...propsWith({ ...withFeedback('incorrect'), done: 2 })} />);
    expect(artNames(container)).not.toContain('gnome.casting');
  });

  it('lights the house only when the last question is finished', () => {
    const { container, rerender } = render(<GnomeVillage {...propsWith({ done: 7 })} />);
    expect(artNames(container)).not.toContain('house.lit');
    rerender(<GnomeVillage {...propsWith({ ...withFeedback('correct'), done: 8 })} />);
    expect(artNames(container)).toEqual(expect.arrayContaining(['house.lit', 'gnome.casting']));
    expect(screen.getByText('The hero has cleared the fog from the village.')).toBeTruthy();
  });

  describe('when the student chooses the move', () => {
    const turnWith = (changes: Partial<TurnProps> = {}): TurnProps => ({
      open: false, made: null, prompt: 'Choose a move!', onMove: () => {}, ...changes,
    });
    const afterTwo = (turn: TurnProps) => propsWith({ ...withFeedback('correct'), done: 2, turn });
    const group = () => screen.queryByRole('group', { name: 'Choose a move!' });

    it('holds the move back, with a full charge, while the answer is acknowledged', () => {
      const { container } = render(<GnomeVillage {...afterTwo(turnWith())} />);
      expect(artNames(container)).toEqual(expect.arrayContaining(['creature.sleepy', 'gnome.happy']));
      expect(artNames(container)).not.toContain('gnome.casting');
      expect(artNames(container).filter((name) => name?.startsWith('spark'))).toEqual(['spark.full', 'spark.full']);
      expect(screen.getByText('The hero has 2 of 2 sparks, and has made 0 of 3 moves.')).toBeTruthy();
      expect(screen.getByText('Yes!')).toBeTruthy();
      expect(group()).toBeNull();
    });

    it('then offers the moves in place of the letters, with focus on the group', () => {
      const onMove = vi.fn();
      render(<GnomeVillage {...afterTwo(turnWith({ open: true, onMove }))} />);
      expect(screen.getAllByRole('button').map((button) => button.textContent))
        .toEqual(['Light beam', 'Wind gust', 'Star shower']);
      expect(document.activeElement).toBe(group());
      fireEvent.click(screen.getByRole('button', { name: 'Wind gust' }));
      expect(onMove).toHaveBeenCalledWith('wind', expect.any(MouseEvent));
    });

    it('offers as many moves as there are letters to choose from', () => {
      const view = { ...activity.view, choices: activity.view.choices.slice(0, 2) };
      render(<GnomeVillage {...propsWith({ activity: { ...activity, view }, turn: turnWith({ open: true }) })} />);
      expect(screen.getAllByRole('button')).toHaveLength(2);
    });

    it.each([['light', 'beam'], ['wind', 'gust'], ['stars', 'star.shower']])('plays out %s', (made, effect) => {
      const { container } = render(<GnomeVillage {...afterTwo(turnWith({ made }))} />);
      expect(artNames(container)).toEqual(expect.arrayContaining(['gnome.casting', 'creature.pushed', effect]));
      expect(artNames(container).filter((name) => ['beam', 'gust', 'star.shower'].includes(name ?? '')))
        .toEqual([effect]);
      expect(container.querySelectorAll('button:not([aria-disabled])')).toHaveLength(0);
    });

    it('leaves the house dark until the last move is made', () => {
      const last = { ...withFeedback('correct'), done: 8 };
      const { container, rerender } = render(<GnomeVillage {...propsWith({ ...last, turn: turnWith({ open: true }) })} />);
      expect(artNames(container)).not.toContain('house.lit');
      rerender(<GnomeVillage {...propsWith({ ...last, turn: turnWith({ made: 'light' }) })} />);
      expect(artNames(container)).toContain('house.lit');
    });

    it('has a move due after questions 2, 5 and 8', () => {
      const due = Array.from({ length: 9 }, (_, done) => done).filter((done) => gnomeVillage.moves?.due(done, 8));
      expect(due).toEqual([2, 5, 8]);
    });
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

  it('shows a labeled box in place of missing art', () => {
    render(<GnomeVillage {...propsWith({ assetUrl: (name) => (name === 'house.large' ? null : name) })} />);
    expect(screen.getByText('house.large').getAttribute('aria-hidden')).toBe('true');
  });
});
