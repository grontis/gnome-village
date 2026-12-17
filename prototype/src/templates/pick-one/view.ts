import { showsLetter, type SessionState, type Skill } from '@/core';
import type { PickOneView } from '../types';

export function pickOneView(state: SessionState, skill: Skill): PickOneView {
  const question = state.questions[state.question_index];
  if (!question) throw new Error(`Session ${state.session_id} has no question ${state.question_index}`);

  const labelOf = (itemId: string) => skill.items.find((item) => item.item_id === itemId)?.label ?? itemId;
  return {
    questionKey: `${state.session_id}:${state.question_index}`,
    choices: question.choices.map((itemId) => ({ itemId, label: labelOf(itemId) })),
    selectable: state.phase === 'awaiting' && !state.paused,
    visualPrompt: showsLetter(state) ? `Tap the letter ${labelOf(question.item_id)}` : null,
    canReplay: state.config.audio.prompts,
    hintIndex: showsHint(state) ? question.correct_position : null,
    feedback: feedbackOf(state),
  };
}

function showsHint(state: SessionState): boolean {
  const choosing = state.phase === 'awaiting' || state.phase === 'prompting';
  return state.session_type === 'play' && state.prompt_level === 2 && choosing;
}

function feedbackOf(state: SessionState): PickOneView['feedback'] {
  if (state.phase !== 'feedback' || !state.last_response) return null;
  const { choice_index: choiceIndex, correct } = state.last_response;
  if (state.session_type !== 'play') return { kind: 'neutral', choiceIndex };
  return { kind: correct ? 'correct' : 'incorrect', choiceIndex };
}
