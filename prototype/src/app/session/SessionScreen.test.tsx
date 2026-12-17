// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayProgress, ResolvedConfig, SessionType } from '@/core';
import type { GameProps } from '@/games';
import { downloadCsv } from '@/platform';
import { startController } from './controller';
import { fakeDeps, noProgress, phrases, testConfig, testStart } from './fakes';
import { SessionScreen } from './SessionScreen';
import { assetUrl } from './theme';

const game = vi.hoisted(() => ({ shown: '', props: null as unknown }));

vi.mock('./theme', { spy: true });
vi.mock('@/games', async () => {
  const fakeGame = (name: string) =>
    function FakeGame(props: GameProps) {
      game.shown = name;
      game.props = props;
      return (
        <button type="button" onClick={(event) => props.activity.bindings.onChoose(0, event.nativeEvent)}>
          Choice 1
        </button>
      );
    };
  return {
    ...(await vi.importActual<object>('@/games/Asset')),
    games: {
      'gnome-village': { id: 'gnome-village', title: 'Gnome village', Component: fakeGame('gnome-village') },
      plain: { id: 'plain', title: 'Plain', Component: fakeGame('plain') },
    },
  };
});
vi.mock('@/templates', () => ({ pickOneView: () => ({}) }));
vi.mock('@/platform', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  downloadCsv: vi.fn(),
}));

const gameProps = () => game.props as GameProps;
const button = (name: string) => screen.getByRole('button', { name });
const heading = () => screen.getByRole('heading', { level: 1 });
const settle = () => act(async () => {});

let deviceReducesMotion = false;

beforeEach(() => {
  deviceReducesMotion = false;
  window.matchMedia = ((query: string) => ({
    matches: deviceReducesMotion,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

interface Options {
  type?: SessionType;
  changes?: Partial<ResolvedConfig>;
  prior?: PlayProgress;
}

async function setUp({ type = 'play', changes = {}, prior = noProgress }: Options = {}) {
  const deps = fakeDeps();
  const controller = startController(deps, { config: testConfig(changes), start: testStart(type, prior) });
  const onExit = vi.fn();
  render(
    <StrictMode>
      <SessionScreen controller={controller} skill={deps.skill} phrases={phrases} onExit={onExit} />
    </StrictMode>,
  );
  await settle();
  return { ...deps, controller, onExit, user: userEvent.setup() };
}

type Session = Awaited<ReturnType<typeof setUp>>;

async function finishSpeech({ speech }: Session, result: 'ended' | 'failed' = 'ended') {
  await act(async () => speech.finish(result));
}

describe('running', () => {
  it('survives StrictMode: one session, which asks once and waits for its prompt', async () => {
    const session = await setUp();
    expect(session.speech.said).toHaveLength(1);
    expect(session.speech.speaking).toBe(true);
    await finishSpeech(session);
    expect(session.controller.getSnapshot().state.phase).toBe('awaiting');
    expect(session.writer.savedTypes).toEqual(['session_started']);
  });

  it.each<[SessionType, ResolvedConfig['game'], string]>([
    ['play', 'gnome-village', 'gnome-village'],
    ['play', 'plain', 'plain'],
    ['baseline', 'gnome-village', 'plain'],
    ['probe', 'gnome-village', 'plain'],
  ])('%s with the game set to %s shows %s', async (type, setting, shown) => {
    await setUp({ type, changes: { game: setting } });
    expect(game.shown).toBe(shown);
  });

  it('passes a click on a choice to the session', async () => {
    const session = await setUp();
    await finishSpeech(session);
    await session.user.click(button('Choice 1'));
    expect(session.controller.getSnapshot().state.phase).toBe('feedback');
    expect(session.writer.savedTypes).toEqual(['session_started', 'trial']);
  });

  it('does not take a tap that comes just as the choices open as an answer', async () => {
    const session = await setUp({ changes: { input: { uses_switch: false, repeat_guard_ms: 2000 } } });
    await finishSpeech(session);
    await session.user.click(button('Choice 1'));
    expect(session.controller.getSnapshot().state.phase).toBe('awaiting');
  });

  it('logs keys as a switch when the profile says so', async () => {
    const session = await setUp({ changes: { input: { uses_switch: true, repeat_guard_ms: 0 } } });
    await finishSpeech(session);
    button('Choice 1').focus();
    await session.user.keyboard('{Enter}');
    expect(session.writer.saved.at(-1)).toMatchObject({ event_type: 'trial', input_modality: 'switch' });
  });

  it('works out the lanterns from earlier play', async () => {
    await setUp({ prior: { counts: { A: 3, B: 1 }, lit: ['A'] } });
    expect(gameProps().lanterns).toEqual([
      { itemId: 'A', label: 'A', lit: true, progress: 1 },
      { itemId: 'B', label: 'B', lit: false, progress: 1 / 3 },
      { itemId: 'C', label: 'C', lit: false, progress: 0 },
      { itemId: 'D', label: 'D', lit: false, progress: 0 },
    ]);
  });

  it.each([
    { motion: 'full', device: false, reduced: false },
    { motion: 'reduced', device: false, reduced: true },
    { motion: 'full', device: true, reduced: true },
  ] as const)('profile motion $motion, device asks for less: $device', async ({ motion, device, reduced }) => {
    deviceReducesMotion = device;
    await setUp({ changes: { display: { choices: 3, target_size: 'large', motion } } });
    expect(gameProps().activity.reducedMotion).toBe(reduced);
  });

  it('tells the teacher when the prompt could not be played', async () => {
    const session = await setUp();
    expect(screen.getByRole('status').textContent).toBe('');
    await finishSpeech(session, 'failed');
    expect(screen.getByRole('status').textContent).toContain('The prompt could not be played');
  });

  it('puts Pause last', async () => {
    await setUp();
    expect(screen.getAllByRole('button').at(-1)).toBe(button('Pause'));
  });
});

describe('paused', () => {
  it('when the page is hidden, and stays so when it is shown again', async () => {
    const { controller } = await setUp();
    const show = (state: DocumentVisibilityState) => act(async () => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await show('visible');
    expect(controller.getSnapshot().state.paused).toBe(false);
    await show('hidden');
    await show('visible');
    vi.restoreAllMocks();
    expect(controller.getSnapshot().state.paused).toBe(true);
    expect(heading().textContent).toBe('Paused');
  });

  it.each(['button', 'Escape'])('by %s, hides the question and takes focus', async (how) => {
    const { user } = await setUp();
    if (how === 'button') await user.click(button('Pause'));
    else await user.keyboard('{Escape}');
    expect(heading().textContent).toBe('Paused');
    expect(document.activeElement).toBe(heading());
    expect(screen.queryByRole('button', { name: 'Choice 1' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('resumes', async () => {
    const { user, controller } = await setUp();
    await user.click(button('Pause'));
    await user.click(button('Resume'));
    await settle();
    expect(controller.getSnapshot().state.paused).toBe(false);
    expect(button('Choice 1')).toBeTruthy();
  });

  it('asks before ending, and ends only on a yes', async () => {
    const { user, controller } = await setUp();
    await user.click(button('Pause'));
    await user.click(button('End session'));
    expect(heading().textContent).toBe('End this session?');
    expect(document.activeElement).toBe(heading());
    expect(controller.getSnapshot().state.phase).not.toBe('ended');

    await user.click(button('End session'));
    expect(controller.getSnapshot().state).toMatchObject({ phase: 'ended', end_reason: 'stopped' });
  });

  it('keeps playing on a no', async () => {
    const { user, controller } = await setUp();
    await user.click(button('Pause'));
    await user.click(button('End session'));
    await user.click(button('Keep playing'));
    await settle();
    expect(controller.getSnapshot().state).toMatchObject({ paused: false, phase: 'prompting' });
  });
});

describe('when saving fails', () => {
  async function failToSaveAnswer() {
    const session = await setUp();
    await finishSpeech(session);
    session.writer.failing = true;
    await session.user.click(button('Choice 1'));
    await settle();
    return session;
  }

  it('says so, and offers the unsaved answers as a file', async () => {
    const { user } = await failToSaveAnswer();
    expect(heading().textContent).toBe('Paused');
    expect(screen.getByRole('alert').textContent).toContain('The last answers are not saved yet');
    await user.click(button('Download unsaved answers'));
    const [fileName, csv] = vi.mocked(downloadCsv).mock.calls[0] ?? [];
    expect(fileName).toMatch(/\.csv$/);
    const headerAndOneAnswer = 2;
    expect(csv?.trim().split('\r\n')).toHaveLength(headerAndOneAnswer);
  });

  it('keeps the message while saving fails, and drops it when saving works', async () => {
    const { user, writer } = await failToSaveAnswer();
    await user.click(button('Try again'));
    await settle();
    expect(screen.getByRole('alert').textContent).toContain('Still not saved');

    writer.failing = false;
    await user.click(button('Try again'));
    await settle();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button('Choice 1')).toBeTruthy();
  });

  it('says why the session paused when a second try has already worked', async () => {
    const { user, writer, controller, ...session } = await setUp();
    await finishSpeech({ user, writer, controller, ...session });
    writer.failing = true;
    controller.subscribe(() => {
      if (controller.getSnapshot().state.paused) writer.failing = false;
    });
    await user.click(button('Choice 1'));
    await settle();
    expect(heading().textContent).toBe('Paused');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Everything is saved now.');
    expect(button('Resume')).toBeTruthy();
  });

  it('can still be put right after the session has ended', async () => {
    const { user, writer } = await failToSaveAnswer();
    await user.click(button('End session'));
    await user.click(button('End session'));
    await settle();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(button('Download unsaved answers')).toBeTruthy();

    writer.failing = false;
    await user.click(button('Try saving again'));
    await settle();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try saving again' })).toBeNull();
    expect(writer.savedTypes.at(-1)).toBe('session_ended');
    expect(screen.getByRole('status').textContent).toBe('Everything is saved now.');
    expect(document.activeElement).toBe(heading());
  });

  it('does not offer an empty file when no answer is at risk', async () => {
    const { user, writer } = await setUp();
    writer.failing = true;
    await user.click(button('Pause'));
    await settle();
    expect(screen.getByRole('alert').textContent).toContain('No answers are lost');
    expect(screen.queryByRole('button', { name: 'Download unsaved answers' })).toBeNull();
  });
});

describe('finished', () => {
  async function playThrough(type: SessionType, kind: 'right' | 'wrong') {
    const session = await setUp({
      type,
      changes: {
        audio: { prompts: false, feedback: false, volume: 1 },
        feedback: { advance: 'tap', pause_ms: 500 },
      },
    });
    const { controller } = session;
    for (let i = 0; i < 4; i += 1) {
      const { state } = controller.getSnapshot();
      const { correct_position = 0, choices = [] } = state.questions[state.question_index] ?? {};
      const choice = kind === 'right' ? correct_position : (correct_position + 1) % choices.length;
      await act(async () => controller.choose(choice, 'touch'));
      await act(async () => controller.next());
    }
    return session;
  }

  it('looks the same whatever the score, and shows no numbers', async () => {
    await playThrough('probe', 'right');
    const allRight = document.body.innerHTML;
    expect(document.body.textContent).toContain(phrases.finished);
    expect(document.body.textContent).not.toMatch(/\d/);
    cleanup();
    await playThrough('probe', 'wrong');
    expect(document.body.innerHTML).toBe(allRight);
  });

  it('takes focus and leads back to the start', async () => {
    const { user, onExit } = await playThrough('play', 'right');
    expect(document.activeElement).toBe(heading());
    await user.click(button('Back to start'));
    expect(onExit).toHaveBeenCalledOnce();
  });

  it('shows a labelled box where the theme has no gnome', async () => {
    vi.mocked(assetUrl).mockReturnValue(null);
    await playThrough('play', 'right');
    expect(screen.getByText('gnome.happy')).toBeTruthy();
  });

  it('uses calmer words for a session that was stopped', async () => {
    const { controller } = await setUp();
    await act(async () => controller.end());
    expect(heading().textContent).toBe('Thank you for playing.');
    expect(screen.queryByText(phrases.finished)).toBeNull();
    expect(button('Back to start')).toBeTruthy();
  });
});
