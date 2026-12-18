// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createInputAdapter, type InputAdapter, type InputAdapterOptions, type Intent } from './index';

let intents: Intent[];
let time: number;
let choicesOpenSince: number | null;

function adapter(options: Partial<InputAdapterOptions> = {}): InputAdapter {
  return createInputAdapter({
    usesSwitch: false,
    repeatGuardMs: 300,
    onIntent: (intent) => intents.push(intent),
    now: () => time,
    choicesOpenSince: () => choicesOpenSince,
    ...options,
  });
}

beforeEach(() => {
  intents = [];
  time = 0;
  choicesOpenSince = null;
});

const pointerClick = (pointerType: string, detail: number) => new PointerEvent('click', { pointerType, detail });
const plainClick = (detail: number) => new MouseEvent('click', { detail });

describe('input modality', () => {
  it.each([
    ['a finger', pointerClick('touch', 1), 'touch'],
    ['a pen', pointerClick('pen', 1), 'touch'],
    ['a mouse', pointerClick('mouse', 1), 'mouse'],
    ['a key', pointerClick('', 0), 'keyboard'],
    ['a key, as a plain MouseEvent', plainClick(0), 'keyboard'],
    ['a mouse, as a plain MouseEvent', plainClick(1), 'mouse'],
  ])('recognizes %s', (_name, event, modality) => {
    adapter().onChoose(2, event);
    expect(intents).toEqual([{ type: 'choose', index: 2, modality }]);
  });

  it('logs key input, and only key input, as switch for a student who uses one', () => {
    const input = adapter({ usesSwitch: true, repeatGuardMs: 0 });
    for (const event of [pointerClick('', 0), plainClick(0), pointerClick('touch', 1), pointerClick('mouse', 1)]) {
      input.onChoose(0, event);
    }
    expect(intents.map((intent) => intent.type === 'choose' && intent.modality)).toEqual([
      'switch', 'switch', 'touch', 'mouse',
    ]);
  });
});

describe('buttons', () => {
  it('report what was asked for', () => {
    const input = adapter({ repeatGuardMs: 0 });
    input.onReplay(plainClick(1));
    input.onNext(plainClick(1));
    input.onMove('wind', plainClick(1));
    input.onPause(plainClick(1));
    expect(intents).toEqual([{ type: 'replay' }, { type: 'next' }, { type: 'move', move: 'wind' }, { type: 'pause' }]);
  });
});

describe('repeat guard', () => {
  /** How many of the clicks at these times got through. */
  function accepted(input: InputAdapter, times: number[]): number {
    const before = intents.length;
    for (const at of times) {
      time = at;
      input.onChoose(0, plainClick(1));
    }
    return intents.length - before;
  }

  it('ignores a second activation inside the window, and allows one at its end', () => {
    expect(accepted(adapter(), [0, 299])).toBe(1);
    expect(accepted(adapter(), [0, 300])).toBe(2);
  });

  it('counts a burst as one, however long it lasts', () => {
    const input = adapter();
    expect(accepted(input, [0, 200, 400, 600, 800])).toBe(1);
    expect(accepted(input, [1100])).toBe(1);
  });

  it('covers different buttons pressed in a row', () => {
    const input = adapter();
    input.onNext(plainClick(1));
    time = 100;
    input.onChoose(0, plainClick(1));
    expect(intents).toEqual([{ type: 'next' }]);
  });

  it('ignores a choice made just after the choices open, such as the second tap on Resume', () => {
    choicesOpenSince = 1000;
    expect(accepted(adapter(), [1299])).toBe(0);
    expect(accepted(adapter(), [1300])).toBe(1);
  });

  it('ignores a move made just after the moves open, such as a late tap on a letter', () => {
    choicesOpenSince = 1000;
    const input = adapter();
    time = 1299;
    input.onMove('wind', plainClick(1));
    expect(intents).toEqual([]);
    time = 1599;
    input.onMove('wind', plainClick(1));
    expect(intents).toHaveLength(1);
  });

  it('counts a burst that goes on while the choices open as one, and so as nothing', () => {
    const input = adapter();
    accepted(input, [800]);
    choicesOpenSince = 900;
    expect(accepted(input, [1000, 1200, 1400, 1600])).toBe(0);
    expect(accepted(input, [1900])).toBe(1);
  });

  it('never holds up Pause, and Pause does not hold up a choice', () => {
    const input = adapter();
    input.onChoose(0, plainClick(1));
    time = 10;
    input.onPause(plainClick(1));
    time = 300;
    input.onChoose(0, plainClick(1));
    expect(intents.map((intent) => intent.type)).toEqual(['choose', 'pause', 'choose']);
  });

  it('is off at 0', () => {
    choicesOpenSince = 5;
    expect(accepted(adapter({ repeatGuardMs: 0 }), [5, 5, 6])).toBe(3);
  });
});

describe('listen', () => {
  let button: HTMLButtonElement;
  let stop: () => void;

  function press(target: Element, key: string, repeat = false): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  }

  beforeEach(() => {
    document.body.innerHTML = '<button><span>B</span></button><input />';
    button = document.querySelector('button')!;
    stop = () => undefined;
  });
  afterEach(() => {
    stop();
  });

  it('pauses on Escape, but not again while it is held', () => {
    stop = adapter().listen(document);
    press(document.body, 'Escape');
    press(document.body, 'Escape', true);
    expect(intents).toEqual([{ type: 'pause' }]);
  });

  it('pauses on Escape straight after a tap, and leaves the guard alone', () => {
    const input = adapter();
    stop = input.listen(document);
    input.onChoose(0, plainClick(1));
    time = 10;
    press(document.body, 'Escape');
    time = 300;
    input.onReplay(plainClick(1));
    expect(intents.map((intent) => intent.type)).toEqual(['choose', 'pause', 'replay']);
  });

  it('stops a held Enter or Space from pressing a button again', () => {
    stop = adapter().listen(document);
    for (const key of ['Enter', ' ']) {
      expect(press(button, key).defaultPrevented).toBe(false);
      expect(press(button, key, true).defaultPrevented).toBe(true);
      expect(press(button.querySelector('span')!, key, true).defaultPrevented).toBe(true);
    }
  });

  it('leaves other held keys, and other elements, alone', () => {
    stop = adapter().listen(document);
    expect(press(button, 'Tab', true).defaultPrevented).toBe(false);
    expect(press(document.querySelector('input')!, ' ', true).defaultPrevented).toBe(false);
  });

  it('does nothing once stopped', () => {
    adapter().listen(document)();
    press(document.body, 'Escape');
    expect(press(button, 'Enter', true).defaultPrevented).toBe(false);
    expect(intents).toEqual([]);
  });
});
