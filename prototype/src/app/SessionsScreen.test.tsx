// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { goalStatus, type Overrides } from '@/core';
import type * as Platform from '@/platform';
import { downloadCsv } from '@/platform';
import { resolveFor, type Services } from './services';
import { SessionsScreen } from './SessionsScreen';
import { addDialogMethods, fakeServices, fakeStore, sessionEvents } from './test-support';

vi.mock('@/platform', async (original) => ({
  ...(await original<typeof Platform>()),
  downloadCsv: vi.fn(),
}));

beforeAll(addDialogMethods);
beforeEach(() => vi.mocked(downloadCsv).mockReset());
afterEach(cleanup);

const ALL_RIGHT = Array<boolean>(8).fill(true);

async function past() {
  const maker = await fakeServices();
  return [
    ...sessionEvents(maker, { type: 'baseline', at: '2026-12-13T17:00:00.000Z', answers: [true, false] }),
    ...sessionEvents(maker, { type: 'probe', at: '2026-12-14T17:00:00.000Z', answers: ALL_RIGHT }),
    ...sessionEvents(maker, { student: 'S-002', type: 'play', at: '2026-12-15T17:00:00.000Z', end: false }),
  ];
}

function Harness({ services, overrides }: { services: Services; overrides: Overrides }) {
  const { events } = useSyncExternalStore(services.log.subscribe, services.log.getSnapshot);
  return <SessionsScreen services={services} events={events} overrides={overrides} />;
}

function open(services: Services, overrides: Overrides = {}) {
  render(<Harness services={services} overrides={overrides} />);
  return userEvent.setup();
}

const tableRows = () => within(screen.getByRole('table', { name: 'Past sessions' })).getAllByRole('row').slice(1)
  .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent));
const goals = () => within(screen.getByRole('region', { name: 'Goals' })).getAllByRole('listitem')
  .map((goal) => goal.textContent);

describe('past sessions', () => {
  it('lists them newest first with what happened in each', async () => {
    open(await fakeServices({ store: fakeStore(await past()) }));
    const goal = 'Uppercase letters: A, B, C, D';
    expect(tableRows()).toEqual([
      ['S-002', 'Play', goal, '0', '0', 'None', '0.0', 'Not finished', ''],
      ['S-001', 'Probe', goal, '8', '8', '100%', '0.0', 'Finished', 'Void'],
      ['S-001', 'Baseline', goal, '2', '1', '50%', '0.0', 'Stopped early', 'Void'],
    ]);
    expect(screen.getAllByRole('rowheader')[0]?.textContent).toMatch(/15.*10:00/);
  });

  it('says why a finished probe does not count when a prompt was not spoken', async () => {
    let silenced = false;
    const events = (await past()).map((event) => {
      if (silenced || event.event_type !== 'trial' || event.session_type !== 'probe') return event;
      silenced = true;
      return { ...event, prompt_modality: 'none' as const };
    });
    open(await fakeServices({ store: fakeStore(events) }));
    expect(tableRows()[1]).toContain('Finished. Does not count: not every prompt was spoken');
    expect(goals()[0]).toContain('0 of 3');
  });

  it('says the same for a baseline, which is then missing from the graph', async () => {
    const maker = await fakeServices();
    const events = sessionEvents(maker, {
      type: 'baseline', at: '2026-12-13T17:00:00.000Z', answers: Array<boolean>(40).fill(true),
    }).map((event) => (event.event_type === 'trial' && event.presentation_index === 5
      ? { ...event, prompt_modality: 'none' as const } : event));
    open(await fakeServices({ store: fakeStore(events) }));
    expect(tableRows()[0]).toContain('Finished. Does not count: not every prompt was spoken');
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText(/A graph appears here .* if every prompt was spoken/)).toBeTruthy();
  });

  it('shows how far each student is towards each goal', async () => {
    const services = await fakeServices({ store: fakeStore(await past()) });
    open(services);
    expect(goals()).toHaveLength(services.content.profiles.flatMap((profile) => profile.goal_ids).length);
    expect(goals()[0]).toContain('Goal not met yet: 1 of 3 probes in a row at 80% or better');
    expect(goals()[1]).toContain('Goal not met yet: 0 of 3');
    expect(screen.queryByText(/Changed settings are in force/)).toBeNull();
  });

  it('says when a goal is met', async () => {
    const maker = await fakeServices();
    const probes = [13, 14, 15].flatMap((day) =>
      sessionEvents(maker, { type: 'probe', at: `2026-12-${day}T17:00:00.000Z`, answers: ALL_RIGHT }));
    open(await fakeServices({ store: fakeStore(probes) }));
    expect(screen.getByText('Goal met: 3 probes in a row at 80% or better')).toBeTruthy();
  });

  it('notes when changed settings are in force, and judges by them', async () => {
    open(await fakeServices({ store: fakeStore(await past()) }), { trials_per_item: 1 });
    expect(screen.getByText(/Changed settings are in force/)).toBeTruthy();
    expect(goals()[0]).toMatch(/Changed settings.*0 of 3/);
  });
});

describe('the progress graph', () => {
  it('shows only sessions that count, in order, with the goal', async () => {
    const maker = await fakeServices();
    const events = [
      ...sessionEvents(maker, { type: 'baseline', at: '2026-12-10T17:00:00.000Z', answers: Array<boolean>(40).fill(false) }),
      ...sessionEvents(maker, { type: 'baseline', at: '2026-12-11T17:00:00.000Z', answers: [true] }),
      ...sessionEvents(maker, { type: 'probe', at: '2026-12-14T17:00:00.000Z', answers: [false, ...ALL_RIGHT.slice(1)] }),
      ...sessionEvents(maker, { type: 'probe', at: '2026-12-15T17:00:00.000Z', answers: ALL_RIGHT }),
    ];
    open(await fakeServices({ store: fakeStore(events) }));
    const graph = screen.getByRole('img', { name: /^Graph of accuracy/ });
    expect(graph.getAttribute('aria-label'))
      .toBe('Graph of accuracy. Baseline: 0%. Probes: 87.5%, 100%. Goal: 80%.');
    expect([...graph.querySelectorAll('title')].map((title) => title.textContent)).toEqual([
      expect.stringMatching(/^Baseline, .*: 0%, 0 of 40$/),
      expect.stringMatching(/^Probe, .*: 87.5%, 7 of 8$/),
      expect.stringMatching(/^Probe, .*: 100%, 8 of 8$/),
    ]);
  });

  it('is announced, and not drawn, before there is anything to show', async () => {
    open(await fakeServices());
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText(/A graph appears here/)).toBeTruthy();
  });
});

describe('voiding a session', () => {
  it('needs a reason, then marks the row in words and stops counting it', async () => {
    const store = fakeStore(await past());
    const services = await fakeServices({ store });
    const user = open(services);
    await user.click(screen.getByRole('button', { name: /^Void S-001, Probe/ }));
    const dialog = within(screen.getByRole('dialog', { name: 'Void this session?' }));
    expect(dialog.getByText(/stays in the log, but it no longer counts/)).toBeTruthy();
    expect(dialog.getAllByRole('radio')).toHaveLength(4);

    await user.click(dialog.getByRole('button', { name: 'Void the session' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((await store.readAll()).some((event) => event.event_type === 'session_voided')).toBe(false);

    await user.click(dialog.getByRole('radio', { name: 'Someone helped the student' }));
    await user.click(dialog.getByRole('button', { name: 'Void the session' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(tableRows()[1]?.slice(-2)).toEqual(['Voided: student was helped', '']);
    expect(document.activeElement?.textContent).toMatch(/^Voided: S-001, Probe/);

    const events = await store.readAll();
    expect(events.at(-1)).toMatchObject({ event_type: 'session_voided', reason: 'helped' });
    const who = { student_code: 'S-001', goal_id: 'g-001' };
    expect(goalStatus(events, { ...who, ...resolveFor(services, who, {}) }).streak).toBe(0);
  });

  it('changes nothing when cancelled', async () => {
    const store = fakeStore(await past());
    const before = await store.readAll();
    const user = open(await fakeServices({ store }));
    await user.click(screen.getByRole('button', { name: /^Void S-001, Probe/ }));
    await user.click(screen.getByRole('radio', { name: 'Another reason' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await store.readAll()).toEqual(before);
  });
});

describe('deleting everything', () => {
  it('asks first, says that settings are kept, then clears the log', async () => {
    const store = fakeStore(await past());
    const user = open(await fakeServices({ store }));
    await user.click(screen.getByRole('button', { name: 'Delete all data' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Delete all data?' }));
    // Not on a button, so that holding Enter does not also confirm.
    expect(document.activeElement).toBe(dialog.getByRole('heading'));
    expect(dialog.getByText('Your settings are kept.')).toBeTruthy();
    expect(await store.readAll()).not.toHaveLength(0);

    await user.click(dialog.getByRole('button', { name: 'Delete everything' }));
    await screen.findByText(/All sessions and answers are deleted/);
    expect(await store.readAll()).toHaveLength(0);
    expect(screen.getByText(/No sessions yet/)).toBeTruthy();
  });

  it('says so when the browser refuses, and keeps the sessions', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = fakeStore(await past());
    const user = open(await fakeServices({ store }));
    store.failing = true;
    await user.click(screen.getByRole('button', { name: 'Delete all data' }));
    await user.click(screen.getByRole('button', { name: 'Delete everything' }));
    await screen.findByText(/could not be deleted/);
    expect(tableRows()).toHaveLength(3);
  });
});

describe('export', () => {
  it('is off with an explanation when there is nothing', async () => {
    open(await fakeServices());
    for (const name of ['Export sessions.csv', 'Export trials.csv']) {
      expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true);
    }
    expect(screen.getByText('There are no sessions to export yet.')).toBeTruthy();
    expect(screen.getByText('There are no answers to export yet.')).toBeTruthy();
  });

  it('downloads one row per session and one per trial', async () => {
    const user = open(await fakeServices({ store: fakeStore(await past()) }));
    await user.click(screen.getByRole('button', { name: 'Export sessions.csv' }));
    await user.click(screen.getByRole('button', { name: 'Export trials.csv' }));
    const files = vi.mocked(downloadCsv).mock.calls.map(([name, csv]) => [name, csv.trim().split(/\r?\n/).length]);
    expect(files).toEqual([['sessions.csv', 1 + 3], ['trials.csv', 1 + 10]]);
  });
});
