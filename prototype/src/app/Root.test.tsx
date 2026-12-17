// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Root } from './Root';
import type { Startup } from './startup';

afterEach(cleanup);

async function open(startup: Promise<Startup>) {
  await act(async () => {
    render(<Root startup={startup} />);
  });
}

describe('Root', () => {
  it('lists every content problem with its file and field', async () => {
    await open(Promise.resolve({
      status: 'bad_content',
      problems: [
        { file: 'content/goals/g-001.json', field: 'probe.trials_per_item', message: 'Too big' },
        { file: 'content/phrases.json', field: '', message: 'This is not valid JSON' },
      ],
    }));
    const items = within(screen.getByRole('list')).getAllByRole('listitem').map((item) => item.textContent);
    expect(items).toEqual([
      'content/goals/g-001.json, field probe.trials_per_item: Too big',
      'content/phrases.json, whole file: This is not valid JSON',
    ]);
  });

  it('says so when another tab has the app open', async () => {
    await open(Promise.resolve({ status: 'already_open' }));
    expect(screen.getByRole('heading', { name: 'Gnome Village is already open' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeTruthy();
  });

  it('says plainly that sessions cannot start without storage', async () => {
    await open(Promise.resolve({ status: 'no_storage' }));
    expect(screen.getByRole('heading', { name: 'This browser cannot save sessions' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  });

  it('shows a message and a reload button instead of a blank page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await open(Promise.reject(new Error('boom')));
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeTruthy();
  });
});
