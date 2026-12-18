import type { ResolvedConfig, SessionStartedEvent, TrialEvent } from '@/core';

/** Sample log events for this layer's tests. */
export const SESSION_A = '0a000000-0000-4000-8000-000000000000';
export const SESSION_B = '0b000000-0000-4000-8000-000000000000';

const config: ResolvedConfig = {
  goal_id: 'g-001',
  skill_id: 'letter-recognition-uppercase',
  items: ['A', 'B', 'C', 'D'],
  distractor_pool: ['A', 'B', 'C', 'D'],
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
};

function base(sessionId: string, seq: number) {
  return {
    event_id: `${sessionId.slice(0, 24)}${String(seq).padStart(12, '0')}`,
    schema_version: 3 as const,
    student_code: 'S-001',
    session_id: sessionId,
    session_type: 'probe' as const,
    seq,
    timestamp: '2026-12-16T15:04:05.678Z',
    app_version: '0.1.0',
    config_version: 'cfg-12e4567',
  };
}

export function startedEvent(sessionId = SESSION_A): SessionStartedEvent {
  return {
    ...base(sessionId, 0),
    event_type: 'session_started',
    goal_id: 'g-001',
    seed: 1,
    utc_offset_minutes: -420,
    config,
  };
}

export function trialEvent(seq: number, changes: Partial<TrialEvent> = {}): TrialEvent {
  return {
    ...base(changes.session_id ?? SESSION_A, seq),
    event_type: 'trial',
    skill_id: 'letter-recognition-uppercase',
    item_id: 'B',
    presentation_index: 4,
    choices_shown: ['A', 'B', 'C'],
    response: 'C',
    correct: false,
    correct_position: 1,
    prompt_level: 2,
    retry_count: 3,
    replay_count: 5,
    response_ms: 2345,
    prompt_modality: 'audio',
    input_modality: 'touch',
    ...changes,
  };
}
