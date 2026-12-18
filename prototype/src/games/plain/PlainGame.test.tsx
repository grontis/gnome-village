// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { SessionState } from '@/core';
import { pickOneView } from '@/templates';
import { sampleSkill, sampleState } from '@/templates/pick-one/sample-state';
import { PlainGame } from './PlainGame';

afterEach(cleanup);

function renderedHtml(changes: Partial<SessionState>): string {
  const state = sampleState(changes);
  const { container, unmount } = render(
    <PlainGame
      activity={{
        view: pickOneView(state, sampleSkill),
        bindings: { onChoose: () => {}, onReplay: () => {}, onNext: () => {} },
        text: { correct: 'Yes!', tryAgain: 'Try again.', neutral: 'Thank you.' },
        targetSize: 'large',
        reducedMotion: false,
        showNext: false,
      }}
      lanterns={[]}
      done={state.questions_done}
      total={state.questions.length}
      turn={null}
      lastSignal={{ id: 1, signal: { type: 'response_recorded' } }}
      assetUrl={() => null}
    />,
  );
  const html = container.innerHTML;
  unmount();
  // useId counts up on every render, whatever the state.
  return html.replace(/_r_\w+_/g, 'id');
}

const answered = (session_type: SessionState['session_type'], correct: boolean) =>
  renderedHtml({
    session_type,
    phase: 'feedback',
    questions_done: 1,
    wrong_count: correct ? 0 : 1,
    questions: [{ item_id: correct ? 'A' : 'B', choices: ['C', 'A', 'B'], correct_position: correct ? 1 : 2 }],
    last_response: { choice_index: 1, correct },
  });

describe('PlainGame', () => {
  it.each(['baseline', 'probe'] as const)('looks identical after a right and a wrong answer in a %s', (type) => {
    expect(answered(type, true)).toBe(answered(type, false));
  });

  it('does show the difference in play, so the comparison above means something', () => {
    expect(answered('play', true)).not.toBe(answered('play', false));
  });

  it('is identical before an answer, whichever letter is being asked for', () => {
    const asking = (item_id: string, correct_position: number) =>
      renderedHtml({
        session_type: 'probe',
        questions: [{ item_id, choices: ['C', 'A', 'B'], correct_position }],
      });
    expect(asking('A', 1)).toBe(asking('B', 2));
  });

  it('says how many questions are done', () => {
    render(
      <PlainGame
        activity={{
          view: pickOneView(sampleState({}), sampleSkill),
          bindings: { onChoose: () => {}, onReplay: () => {}, onNext: () => {} },
          text: { correct: '', tryAgain: '', neutral: '' },
          targetSize: 'large',
          reducedMotion: false,
          showNext: false,
        }}
        lanterns={[]}
        done={3}
        total={8}
        turn={null}
      lastSignal={null}
        assetUrl={() => null}
      />,
    );
    expect(screen.getByRole('progressbar').getAttribute('aria-valuetext')).toBe('3 of 8 done');
  });
});
