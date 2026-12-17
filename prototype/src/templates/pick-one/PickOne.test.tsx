// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PickOneProps, PickOneView } from '../types';
import { PickOne } from './PickOne';

afterEach(cleanup);

const baseView: PickOneView = {
  questionKey: 'q0',
  choices: ['C', 'A', 'B'].map((letter) => ({ itemId: letter, label: letter })),
  selectable: true,
  visualPrompt: null,
  canReplay: true,
  hintIndex: null,
  feedback: null,
};

function propsWith(view: Partial<PickOneView> = {}, rest: Partial<PickOneProps> = {}): PickOneProps {
  return {
    view: { ...baseView, ...view },
    bindings: { onChoose: vi.fn(), onReplay: vi.fn(), onNext: vi.fn() },
    text: { correct: 'Yes!', tryAgain: 'Try again.', neutral: 'Thank you.' },
    targetSize: 'large',
    reducedMotion: false,
    showNext: false,
    ...rest,
  };
}

const group = () => screen.getByRole('group', { name: 'Choices' });
const choice = (n: number) => screen.getByRole('button', { name: `Choice ${n}` });
const replay = () => screen.getByRole('button', { name: 'Hear it again' });
const next = () => screen.getByRole('button', { name: 'Next' });

describe('names', () => {
  it('names choices by position and hides the letters from assistive technology', () => {
    render(<PickOne {...propsWith()} />);
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      'Choice 1', 'Choice 2', 'Choice 3', 'Hear it again',
    ]);
    expect(screen.getByText('A').getAttribute('aria-hidden')).toBe('true');
  });
});

describe('focus', () => {
  it('starts on the group, so a stray key press does not answer', async () => {
    const props = propsWith();
    render(<PickOne {...props} />);
    expect(document.activeElement).toBe(group());
    await userEvent.keyboard('{Enter} ');
    expect(props.bindings.onChoose).not.toHaveBeenCalled();
  });

  it('returns to the group for a new question but not for a retry', () => {
    const { rerender } = render(<PickOne {...propsWith()} />);
    choice(2).focus();
    rerender(<PickOne {...propsWith({ hintIndex: 1 })} />);
    expect(document.activeElement).toBe(choice(2));
    rerender(<PickOne {...propsWith({ questionKey: 'q1' })} />);
    expect(document.activeElement).toBe(group());
  });

  it('moves to Next when it appears, and is not lost when Next goes away on a retry', () => {
    const { rerender } = render(<PickOne {...propsWith()} />);
    rerender(<PickOne {...propsWith({ selectable: false }, { showNext: true })} />);
    expect(document.activeElement).toBe(next());
    rerender(<PickOne {...propsWith()} />);
    expect(document.activeElement).toBe(group());
  });

  it('goes through the choices, then replay, then Next', async () => {
    render(<PickOne {...propsWith({}, { showNext: true })} />);
    group().focus();
    const order = [];
    for (let i = 0; i < 5; i++) {
      await userEvent.tab();
      order.push(document.activeElement);
    }
    expect(order).toEqual([choice(1), choice(2), choice(3), replay(), next()]);
  });
});

describe('choosing', () => {
  it('reports the position and the native event', async () => {
    const props = propsWith({}, { showNext: true });
    render(<PickOne {...props} />);
    await userEvent.click(choice(3));
    expect(props.bindings.onChoose).toHaveBeenCalledExactlyOnceWith(2, expect.any(MouseEvent));
    await userEvent.click(replay());
    expect(props.bindings.onReplay).toHaveBeenCalledExactlyOnceWith(expect.any(MouseEvent));
    await userEvent.click(next());
    expect(props.bindings.onNext).toHaveBeenCalledExactlyOnceWith(expect.any(MouseEvent));
  });

  it('looks disabled while waiting, but stays focusable and still reports presses', async () => {
    const props = propsWith({ selectable: false });
    render(<PickOne {...props} />);
    for (const button of [choice(1), choice(2), choice(3), replay()]) {
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.hasAttribute('disabled')).toBe(false);
      await userEvent.click(button);
      expect(document.activeElement).toBe(button);
    }
    // The session ignores them. The repeat guard needs them, to recognise a burst of taps.
    expect(props.bindings.onChoose).toHaveBeenCalledTimes(3);
    expect(props.bindings.onReplay).toHaveBeenCalledTimes(1);
  });
});

describe('feedback, hint and written prompt', () => {
  it.each([
    ['correct', 'Yes!', true],
    ['incorrect', 'Try again.', true],
    ['neutral', 'Thank you.', false],
  ] as const)('shows %s feedback in words, on the chosen button only', (kind, words, hasBadge) => {
    const { container } = render(<PickOne {...propsWith({ selectable: false, feedback: { kind, choiceIndex: 1 } })} />);
    expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe(words);
    expect(choice(2).querySelector('svg') !== null).toBe(hasBadge);
    expect(choice(2).className).not.toBe(choice(1).className);
    expect(choice(1).querySelector('svg')).toBeNull();
  });

  it('keeps an empty live region ready, so the words are announced when they arrive', () => {
    const { container, rerender } = render(<PickOne {...propsWith()} />);
    const region = container.querySelector('[aria-live="polite"]');
    expect(region?.textContent).toBe('');
    rerender(<PickOne {...propsWith({ feedback: { kind: 'correct', choiceIndex: 0 } })} />);
    expect(container.querySelector('[aria-live="polite"]')).toBe(region);
  });

  it('marks the hinted choice with a badge and a description', () => {
    render(<PickOne {...propsWith({ hintIndex: 1 })} />);
    const describedBy = choice(2).getAttribute('aria-describedby');
    expect(document.getElementById(describedBy ?? '')?.textContent).toBe('Hint');
    expect(choice(2).querySelector('svg')).not.toBeNull();
    expect(choice(1).hasAttribute('aria-describedby')).toBe(false);
  });

  it('keeps the replay button when the prompt is both written and spoken', () => {
    render(<PickOne {...propsWith({ visualPrompt: 'Tap the letter A' })} />);
    expect(screen.getByText('Tap the letter A')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Hear it again' })).toBeTruthy();
  });

  it('writes the prompt and drops the replay button when the prompt is visual', () => {
    render(<PickOne {...propsWith({ visualPrompt: 'Tap the letter A', canReplay: false })} />);
    const describedBy = group().getAttribute('aria-describedby');
    expect(document.getElementById(describedBy ?? '')?.textContent).toBe('Tap the letter A');
    expect(screen.queryByRole('button', { name: 'Hear it again' })).toBeNull();
  });
});
