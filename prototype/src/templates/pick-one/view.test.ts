import { describe, expect, it } from 'vitest';
import type { SessionState, Skill } from '@/core';
import { sampleSkill, sampleState } from './sample-state';
import { pickOneView } from './view';

const view = (changes: Partial<SessionState>, skill: Skill = sampleSkill) => pickOneView(sampleState(changes), skill);

describe('pickOneView', () => {
  it('lists the choices in display order, with the labels from the skill', () => {
    const skill: Skill = { ...sampleSkill, items: [{ item_id: 'C', label: 'see', spoken: 'x' }, ...sampleSkill.items.slice(0, 2)] };
    expect(view({}, skill).choices).toEqual([
      { itemId: 'C', label: 'see' },
      { itemId: 'A', label: 'A' },
      { itemId: 'B', label: 'B' },
    ]);
  });

  it('lets the student choose only while awaiting an answer and not paused', () => {
    expect(view({ phase: 'awaiting' }).selectable).toBe(true);
    expect(view({ phase: 'awaiting', paused: true }).selectable).toBe(false);
    expect(view({ phase: 'prompting' }).selectable).toBe(false);
    expect(view({ phase: 'feedback' }).selectable).toBe(false);
  });

  it('changes the question key for a new question and keeps it for a retry', () => {
    const first = view({ question_index: 0 }).questionKey;
    expect(view({ question_index: 0, wrong_count: 2, prompt_level: 1 }).questionKey).toBe(first);
    expect(view({ question_index: 1 }).questionKey).not.toBe(first);
    expect(view({ question_index: 0, session_id: 'another' }).questionKey).not.toBe(first);
  });

  it('writes the prompt from the label, and only when prompt audio is off', () => {
    expect(view({}).visualPrompt).toBeNull();
    const silent = sampleState({});
    const config = { ...silent.config, audio: { ...silent.config.audio, prompts: false } };
    expect(view({ config }).visualPrompt).toBe('Tap the letter A');
  });

  it('writes the prompt in play when the letter is to be shown, and can still say it again', () => {
    const { config } = sampleState({});
    const showing = { ...config, play: { ...config.play, show_letter: true } };
    expect(view({ config: showing })).toMatchObject({ visualPrompt: 'Tap the letter A', canReplay: true });
    expect(view({ config: showing, session_type: 'probe' })).toMatchObject({ visualPrompt: null, canReplay: true });
    expect(view({ config: showing, session_type: 'baseline' }).visualPrompt).toBeNull();
    const silent = { ...showing, audio: { ...config.audio, prompts: false } };
    expect(view({ config: silent }).canReplay).toBe(false);
  });

  it('shows the hint in play at level 2 while prompting or choosing', () => {
    expect(view({ prompt_level: 2, phase: 'awaiting' }).hintIndex).toBe(1);
    expect(view({ prompt_level: 2, phase: 'prompting' }).hintIndex).toBe(1);
    expect(view({ prompt_level: 2, phase: 'feedback' }).hintIndex).toBeNull();
    expect(view({ prompt_level: 1, phase: 'awaiting' }).hintIndex).toBeNull();
  });

  it('says whether the answer was right in play', () => {
    const feedback = (correct: boolean) =>
      view({ phase: 'feedback', last_response: { choice_index: 2, correct } }).feedback;
    expect(feedback(true)).toEqual({ kind: 'correct', choiceIndex: 2 });
    expect(feedback(false)).toEqual({ kind: 'incorrect', choiceIndex: 2 });
    expect(view({ phase: 'awaiting', last_response: null }).feedback).toBeNull();
  });

  it.each(['baseline', 'probe'] as const)('never gives a hint or a verdict in a %s', (session_type) => {
    expect(view({ session_type, prompt_level: 2, phase: 'awaiting' }).hintIndex).toBeNull();
    const feedback = (correct: boolean) =>
      view({ session_type, phase: 'feedback', wrong_count: correct ? 0 : 1, last_response: { choice_index: 1, correct } });
    expect(feedback(true).feedback).toEqual({ kind: 'neutral', choiceIndex: 1 });
    expect(feedback(true)).toEqual(feedback(false));
  });
});
