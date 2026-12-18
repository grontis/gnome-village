import type { SessionState, Skill } from '@/core';

/** A made-up session for tests: question 0 asks for A, which is the middle of three choices. */
export function sampleState(changes: Partial<SessionState>): SessionState {
  return {
    session_id: 'session-1',
    student_code: 'S-001',
    session_type: 'play',
    goal_id: 'g-001',
    skill_id: sampleSkill.skill_id,
    seed: 1,
    config: {
      goal_id: 'g-001',
      skill_id: sampleSkill.skill_id,
      items: ['A', 'B', 'C'],
      distractor_pool: ['A', 'B', 'C'],
      choices_shown: 3,
      baseline: { trials_per_item: 2 },
      probe: { trials_per_item: 2, form_seed: 1 },
      mastery: { accuracy: 0.8, consecutive_probes: 3 },
      play: { questions_per_session: 8, hint_1_after: 1, hint_2_after: 2, light_after: 3, show_letter: false, choose_move: false },
      feedback: { advance: 'auto', pause_ms: 1500 },
      input: { uses_switch: false, repeat_guard_ms: 300 },
      display: { choices: 3, target_size: 'large', motion: 'full' },
      audio: { prompts: true, feedback: true, volume: 1 },
      game: 'gnome-village',
    },
    config_version: 'cfg-1',
    questions: [
      { item_id: 'A', choices: ['C', 'A', 'B'], correct_position: 1 },
      { item_id: 'B', choices: ['B', 'A', 'C'], correct_position: 0 },
    ],
    phase: 'awaiting',
    paused: false,
    question_index: 0,
    wrong_count: 0,
    replay_count: 0,
    prompt_level: 0,
    prompt_heard: true,
    selectable_since_ms: 0,
    last_response: null,
    questions_done: 0,
    progress: { counts: {}, lit: [] },
    end_reason: null,
    next_seq: 1,
    ...changes,
  };
}

export const sampleSkill: Skill = {
  skill_id: 'letters',
  name: 'Letters',
  items: ['A', 'B', 'C'].map((letter) => ({ item_id: letter, label: letter, spoken: `Say ${letter}` })),
};
