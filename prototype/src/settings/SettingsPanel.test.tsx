// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bundledContent, fakeSpeech } from '@/app/test-support';
import { resolveConfig, type Overrides } from '@/core';
import { SettingsPanel } from './SettingsPanel';

afterEach(cleanup);

const content = bundledContent();

function open({ overrides = {}, student = 'S-001', stored = true, speech = fakeSpeech() }: {
  overrides?: Overrides;
  student?: string;
  stored?: boolean;
  speech?: ReturnType<typeof fakeSpeech>;
} = {}) {
  const onSave = vi.fn<(overrides: Overrides) => boolean>(() => stored);
  const { config: base } = resolveConfig(content, {
    student_code: student, goal_id: 'g-001', overrides: {}, speech_available: true,
  });
  const { unmount } = render(
    <SettingsPanel
      skill={content.skills[0]!}
      base={base}
      overrides={overrides}
      speech={speech}
      onSave={onSave}
      onClose={() => undefined}
    />,
  );
  return { onSave, speech, unmount, user: userEvent.setup() };
}

const letters = () => screen.getByRole('group', { name: 'Letters' });
const letter = (name: string) => within(letters()).getByRole('checkbox', { name });
const save = () => screen.getByRole('button', { name: 'Save' });
const questions = () => screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Questions in a play session' });
const isChosen = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name }).checked;
const describedBy = (element: HTMLElement) => (element.getAttribute('aria-describedby') ?? '').split(' ')
  .map((id) => document.getElementById(id)?.textContent).join(' ');

describe('SettingsPanel', () => {
  it('saves nothing when nothing is changed', async () => {
    const { onSave, user } = open();
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith({});
    expect(screen.getByText('Saved. The changes apply to the next session.')).toBeTruthy();
  });

  it('saves exactly the values that differ', async () => {
    const { onSave, user } = open();
    await user.click(letter('Z'));
    await user.click(letter('B'));
    await user.clear(questions());
    await user.type(questions(), '12');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Highlight the answer after' }), 'Off');
    const pause = screen.getByRole('spinbutton', { name: 'Seconds before the next question' });
    await user.clear(pause);
    await user.type(pause, '2.5');
    await user.click(screen.getByRole('radio', { name: 'Standard' }));
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith({
      items: ['A', 'C', 'D', 'Z'],
      questions_per_session: 12,
      hint_2_after: null,
      pause_ms: 2500,
      target_size: 'standard',
    });
  });

  it('can let the moves happen by themselves', async () => {
    const { onSave, user } = open();
    expect(isChosen('The student chooses')).toBe(true);
    await user.click(screen.getByRole('radio', { name: 'They happen by themselves' }));
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith({ choose_move: false });
  });

  it('treats a value put back to its default as unchanged', async () => {
    const { onSave, user } = open({ overrides: { questions_per_session: 12, items: ['A', 'B', 'C', 'D', 'E'] } });
    await user.clear(questions());
    await user.type(questions(), '08');
    await user.click(letter('E'));
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith({});
  });

  it('shows which values differ from the default', () => {
    open({ overrides: { questions_per_session: 12 } });
    expect(questions().value).toBe('12');
    expect(describedBy(questions())).toContain('Changed. The default is 8.');
    expect(screen.getAllByText(/^Changed\./)).toHaveLength(1);
  });

  it('resets everything at once', async () => {
    const { onSave, user } = open({ overrides: { questions_per_session: 12, choices: 2 } });
    expect(isChosen('2')).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    expect(onSave).toHaveBeenCalledWith({});
    expect(questions().value).toBe('8');
    expect(isChosen('3')).toBe(true);
  });

  it.each(['3', '31', '', '8.5'])('refuses %j questions, next to the field, and moves focus there', async (text) => {
    const { onSave, user } = open();
    await user.clear(questions());
    if (text) await user.type(questions(), text);
    await user.click(save());
    expect(onSave).not.toHaveBeenCalled();
    expect(describedBy(questions())).toContain('Enter a whole number from 4 to 30.');
    expect(questions().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(questions());
  });

  it('refuses fewer letters than choices and says why', async () => {
    const { onSave, user } = open();
    await user.click(letter('C'));
    await user.click(letter('D'));
    await user.clear(questions());
    await user.click(save());
    expect(onSave).not.toHaveBeenCalled();
    expect(describedBy(letters())).toMatch(/too few letters for 3 choices/);
    // The letters come before the other bad field.
    expect(document.activeElement).toBe(letter('A'));

    await user.click(screen.getByRole('radio', { name: '2' }));
    await user.type(questions(), '8');
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith({ items: ['A', 'B'], choices: 2 });
  });

  it('keeps separate numbers of choices for play and probes unless one is picked', async () => {
    const { onSave, user } = open({ student: 'S-002' });
    expect(isChosen('2 in play, 3 in baseline and probe')).toBe(true);
    await user.click(save());
    expect(onSave).toHaveBeenLastCalledWith({});
    await user.click(screen.getByRole('radio', { name: '3' }));
    await user.click(save());
    expect(onSave).toHaveBeenLastCalledWith({ choices: 3 });
  });

  it('keeps a setting that only matters to other students', async () => {
    // S-003 has standard buttons anyway, so here this override looks like a default.
    const { onSave, user } = open({ student: 'S-003', overrides: { target_size: 'standard' } });
    await user.clear(questions());
    await user.type(questions(), '12');
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith({ target_size: 'standard', questions_per_session: 12 });
  });

  it('says when the browser refuses to store the settings', async () => {
    const { user } = open({ stored: false });
    await user.click(save());
    expect(screen.getByText(/^Not saved\. The browser refused/)).toBeTruthy();
  });
});

describe('checking the voice', () => {
  it('speaks the prompt of the chosen letter, for every letter of the skill', async () => {
    const { speech, user, unmount } = open();
    expect(screen.getAllByRole('button', { name: /^Hear / })).toHaveLength(26);
    await user.click(screen.getByRole('button', { name: 'Hear Q' }));
    expect(speech.speak).toHaveBeenCalledWith('Tap the letter Q.', { volume: 1 });
    unmount();
    expect(speech.stop).toHaveBeenCalled();
  });

  it('is off without an on-device voice', () => {
    open({ speech: fakeSpeech(false) });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Hear A' }).disabled).toBe(true);
    expect(screen.getByText(/no voice of its own/)).toBeTruthy();
  });
});
