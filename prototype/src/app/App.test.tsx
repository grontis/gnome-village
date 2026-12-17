// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { Services } from './services';
import { continueController, startController, type SessionController } from './session/controller';
import type { SessionScreenProps } from './session/SessionScreen';
import { addDialogMethods, fakeServices, fakeSpeech, fakeStore, sessionEvents } from './test-support';

vi.mock('./session/controller', () => ({ startController: vi.fn(), continueController: vi.fn() }));
vi.mock('./session/SessionScreen', () => ({
  SessionScreen: ({ onExit }: SessionScreenProps) => (
    <main><h1>Session running</h1><button type="button" onClick={onExit}>Exit</button></main>
  ),
}));

const dispose = vi.fn();
const controller = { dispose } as unknown as SessionController;

function open(services: Services) {
  render(<StrictMode><App services={services} /></StrictMode>);
  return userEvent.setup();
}

beforeAll(addDialogMethods);
beforeEach(() => {
  window.location.hash = '';
  dispose.mockReset();
  vi.mocked(startController).mockReset().mockReturnValue(controller);
  vi.mocked(continueController).mockReset().mockReturnValue(controller);
});
afterEach(cleanup);

/** What the last Start click passed to the controller. */
const startedWith = () => vi.mocked(startController).mock.calls[0]![1];

describe('choosing and starting a session', () => {
  it('says that only sample data belongs here', async () => {
    open(await fakeServices());
    expect(screen.getByText('Sample data only. Do not enter student information.')).toBeTruthy();
  });

  it('offers only the goals of the chosen student', async () => {
    const user = open(await fakeServices());
    const goals = () => within(screen.getByRole('group', { name: 'Goal' })).getAllByRole('radio');
    expect(goals()).toHaveLength(2);
    await user.click(screen.getByRole('radio', { name: 'Uppercase letters: E, F, M, W' }));
    await user.click(screen.getByRole('radio', { name: 'S-002' }));
    expect(goals()).toHaveLength(1);
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Uppercase letters: A, B, C, D' }).checked).toBe(true);
  });

  it('starts the chosen session within the click itself', async () => {
    const services = await fakeServices();
    const user = open(services);
    await user.click(screen.getByRole('radio', { name: 'S-002' }));
    await user.click(screen.getByRole('radio', { name: 'Probe' }));
    act(() => screen.getByRole('button', { name: 'Start' }).click());
    // Nothing was awaited since the click, so the browser still allows sound.
    expect(startController).toHaveBeenCalledTimes(1);
    expect(vi.mocked(startController).mock.calls[0]![0].writer).toBe(services.log.writer);
    expect(startedWith().config.goal_id).toBe('g-001');
    expect(startedWith().start).toMatchObject({
      student_code: 'S-002', session_type: 'probe', seed: 7, utc_offset_minutes: -420,
    });
    expect(startedWith().start.config_version).toMatch(/^cfg-/);
    expect(screen.getByText('Session running')).toBeTruthy();
  });

  it('passes on the progress from earlier play', async () => {
    const past = sessionEvents(await fakeServices(), {
      type: 'play', at: '2026-12-15T17:00:00.000Z', answers: [true],
    });
    const user = open(await fakeServices({ store: fakeStore(past) }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(Object.values(startedWith().start.prior.counts)).toEqual([1]);
  });

  it('warns when the device has no voice, and runs with written prompts', async () => {
    const user = open(await fakeServices({ speech: fakeSpeech(false) }));
    expect(screen.getByText(/prompts will be shown in writing/).textContent).toMatch(/do not count towards the goal/);
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(startedWith().config.audio.prompts).toBe(false);
  });

  it('notes changed settings and uses them', async () => {
    const user = open(await fakeServices({ savedOverrides: { items: ['A', 'B', 'C', 'X'] } }));
    expect(screen.getByText(/Some settings have been changed/).textContent).toContain('A, B, C, X');
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(startedWith().config.items).toEqual(['A', 'B', 'C', 'X']);
    expect(startedWith().start.config_version).toMatch(/^custom-/);
  });

  it('explains changed settings that this goal cannot use, and does not start', async () => {
    const bad = { savedOverrides: { items: ['A', 'B', 'Z'] } };
    const services = await fakeServices(bad);
    for (const skill of services.content.skills) skill.items = skill.items.filter(({ item_id }) => item_id !== 'Z');
    open(services);
    expect(screen.getByText(/The changed settings do not work with this goal/).textContent)
      .toContain("not in this goal's skill: Z.");
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Start' }).disabled).toBe(true);
  });

  it('says nothing about settings when none are changed', async () => {
    open(await fakeServices());
    expect(screen.queryByText(/Some settings have been changed/)).toBeNull();
  });

  it('says so when a session cannot be started', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(startController).mockImplementation(() => {
      throw new Error('boom');
    });
    const user = open(await fakeServices());
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(screen.getByText(/That did not work/)).toBeTruthy();
  });
});

describe('moving between screens', () => {
  it('moves focus to the new heading and names the page', async () => {
    open(await fakeServices());
    window.location.hash = '#/sessions';
    const heading = await screen.findByRole('heading', { level: 1, name: 'Sessions' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(document.title).toBe('Sessions · Gnome Village');
    expect(screen.getByRole('link', { name: 'Sessions' }).getAttribute('aria-current')).toBe('page');
  });

  it('links to settings and sessions', async () => {
    open(await fakeServices());
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('#/settings');
    expect(screen.getByRole('link', { name: 'Sessions' }).getAttribute('href')).toBe('#/sessions');
  });

  it('disposes a running session when the address changes', async () => {
    const user = open(await fakeServices());
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(dispose).not.toHaveBeenCalled();
    window.location.hash = '#/settings';
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('returns to the start screen when the session is left', async () => {
    const user = open(await fakeServices());
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await user.click(screen.getByRole('button', { name: 'Exit' }));
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Start a session' }));
  });

  it('applies saved settings to the start screen', async () => {
    const services = await fakeServices();
    window.location.hash = '#/settings';
    const user = open(services);
    await user.click(screen.getByRole('radio', { name: 'Standard' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(services.saveOverrides).toHaveBeenCalledWith({ target_size: 'standard' });
    await user.click(screen.getByRole('button', { name: 'Back to start' }));
    expect(await screen.findByText(/Some settings have been changed/)).toBeTruthy();
  });
});

describe('interrupted sessions', () => {
  async function withTwoOpen() {
    const maker = await fakeServices();
    const older = sessionEvents(maker, {
      type: 'play', at: '2026-12-14T17:00:00.000Z', answers: [true], end: false,
    });
    const newer = sessionEvents(maker, {
      student: 'S-002', type: 'probe', at: '2026-12-15T17:05:00.000Z', answers: [true, false], end: false,
    });
    const store = fakeStore([...older, ...newer]);
    return { older, newer, store, services: await fakeServices({ store }) };
  }
  const region = () => screen.getByRole('region', { name: /not finished/ });
  const offer = (index: number) => within(within(region()).getAllByRole('listitem')[index]!);

  it('offers them newest first, above the form, with the local start time', async () => {
    open((await withTwoOpen()).services);
    const offers = within(region()).getAllByRole('listitem');
    expect(offers).toHaveLength(2);
    expect(offers[0]?.textContent).toMatch(/^S-002, Probe, started .*15.*10:05/);
    expect(offers[1]?.textContent).toMatch(/^S-001, Play, started .*14.*10:00/);
    const start = screen.getByRole('button', { name: 'Start' });
    expect(region().compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('continues from the events of that session, leaving it out of the earlier progress', async () => {
    const { older, services } = await withTwoOpen();
    const user = open(services);
    await user.click(offer(1).getByRole('button', { name: 'Continue' }));
    const [, session] = vi.mocked(continueController).mock.calls[0]!;
    expect(session.events).toEqual(older);
    expect(session.prior.counts).toEqual({});
    expect(screen.getByText('Session running')).toBeTruthy();
  });

  /** Asks to stop the newest, and says yes. */
  async function stopNewest(user: ReturnType<typeof userEvent.setup>) {
    await user.click(offer(0).getByRole('button', { name: 'Stop this session' }));
    await user.click(screen.getByRole('button', { name: 'Stop the session' }));
  }

  it('asks before stopping one, and says which', async () => {
    const { store, services } = await withTwoOpen();
    const before = await store.readAll();
    const user = open(services);
    await user.click(offer(0).getByRole('button', { name: 'Stop this session' }));
    expect(screen.getByRole('dialog', { name: 'Stop this session?' }).textContent).toMatch(/S-002, Probe, .*10:05/);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await store.readAll()).toEqual(before);
  });

  it('stops a session, saves that, and keeps the other offer', async () => {
    const { newer, store, services } = await withTwoOpen();
    const user = open(services);
    await stopNewest(user);
    expect(document.activeElement?.textContent).toMatch(/^Stopped: S-002, Probe, .*10:05/);
    expect(region().textContent).toContain('S-001');
    expect(region().textContent).not.toContain('S-002');
    expect((await store.readAll()).at(-1)).toMatchObject({
      event_type: 'session_ended', reason: 'stopped', session_id: newer[0]!.session_id,
    });
  });

  it('keeps what could not be saved and lets the teacher try again', async () => {
    const { store, services } = await withTwoOpen();
    store.failing = true;
    const user = open(services);
    await stopNewest(user);
    await screen.findByRole('heading', { name: 'Some records are not saved yet' });
    await user.click(screen.getByRole('button', { name: 'Try to save again' }));
    await screen.findByText(/That did not work/);
    store.failing = false;
    await user.click(screen.getByRole('button', { name: 'Try to save again' }));
    await waitFor(() => expect(screen.queryByText('Some records are not saved yet')).toBeNull());
    expect((await store.readAll()).at(-1)?.event_type).toBe('session_ended');
  });
});
