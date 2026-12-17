// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBrowserSpeech } from './speech';

class FakeUtterance {
  voice: SpeechSynthesisVoice | null = null;
  lang = '';
  rate = 1;
  volume = 1;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

class FakeSynth extends EventTarget {
  voices: SpeechSynthesisVoice[] = [];
  log: string[] = [];
  spoken: FakeUtterance[] = [];
  getVoices = () => this.voices;
  cancel = () => void this.log.push('cancel');
  speak = (utterance: FakeUtterance) => {
    this.log.push(`speak ${utterance.text}`);
    this.spoken.push(utterance);
  };
}

function voice(name: string, lang: string, options: { local?: boolean; default?: boolean } = {}) {
  const { local = true, default: isDefault = false } = options;
  return { name, lang, localService: local, default: isDefault, voiceURI: name } as SpeechSynthesisVoice;
}

const LOUD = { volume: 1 };
let synth: FakeSynth;

beforeEach(() => {
  vi.useFakeTimers();
  synth = new FakeSynth();
  synth.voices = [voice('Local', 'en-US')];
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('choosing a voice', () => {
  async function chosenVoice(voices: SpeechSynthesisVoice[]): Promise<string | undefined> {
    synth.voices = voices;
    const speech = await createBrowserSpeech();
    void speech.speak('Find B', LOUD);
    return synth.spoken.at(-1)?.voice?.name;
  }

  it('prefers the browser default, then US English, then any English', async () => {
    const british = voice('British', 'en-GB');
    const american = voice('American', 'en-US');
    const defaultIrish = voice('Irish', 'en-IE', { default: true });
    expect(await chosenVoice([british, american, defaultIrish])).toBe('Irish');
    expect(await chosenVoice([british, american])).toBe('American');
    expect(await chosenVoice([voice('French', 'fr-FR', { default: true }), british])).toBe('British');
    expect(await chosenVoice([british, voice('Android', 'en_US')])).toBe('Android');
  });

  it('never uses a voice that is not on the device, even the default', async () => {
    const remote = voice('Remote', 'en-US', { local: false, default: true });
    expect(await chosenVoice([remote, voice('Local', 'en-GB')])).toBe('Local');
  });

  it('is unavailable when there is no on-device English voice', async () => {
    synth.voices = [voice('Remote', 'en-US', { local: false }), voice('French', 'fr-FR')];
    const pending = createBrowserSpeech();
    await vi.advanceTimersByTimeAsync(5000);
    const speech = await pending;
    expect(speech.available).toBe(false);
    expect(await speech.speak('Find B', LOUD)).toBe('failed');
    expect(synth.spoken).toEqual([]);
  });

  it('waits for voices that arrive late', async () => {
    synth.voices = [];
    const pending = createBrowserSpeech();
    await vi.advanceTimersByTimeAsync(100);
    synth.voices = [voice('Late', 'en-US')];
    synth.dispatchEvent(new Event('voiceschanged'));
    expect((await pending).available).toBe(true);
  });

  it('is unavailable when the browser cannot speak', async () => {
    vi.stubGlobal('speechSynthesis', undefined);
    const speech = await createBrowserSpeech();
    expect(speech.available).toBe(false);
    expect(await speech.speak('Find B', LOUD)).toBe('failed');
    expect(() => speech.stop()).not.toThrow();
  });
});

describe('speaking', () => {
  it('cancels first, then speaks with the volume and a slower rate', async () => {
    const speech = await createBrowserSpeech();
    const result = speech.speak('Find B', { volume: 0.4 });
    expect(synth.log).toEqual(['cancel', 'speak Find B']);
    expect(synth.spoken[0]).toMatchObject({ volume: 0.4, rate: 0.9, lang: 'en-US' });
    synth.spoken[0]!.onend!();
    expect(await result).toBe('ended');
  });

  it('settles as stopped when stopped', async () => {
    const speech = await createBrowserSpeech();
    const result = speech.speak('Find B', LOUD);
    synth.log = [];
    speech.stop();
    expect(await result).toBe('stopped');
    expect(synth.log).toEqual(['cancel']);
  });

  it('a newer prompt stops the older one, whose late callbacks change nothing', async () => {
    const speech = await createBrowserSpeech();
    const older = speech.speak('Find B', LOUD);
    const newer = speech.speak('Find C', LOUD);
    expect(await older).toBe('stopped');

    let settled = false;
    void newer.then(() => (settled = true));
    synth.spoken[0]!.onerror!({ error: 'synthesis-failed' });
    synth.spoken[0]!.onend!();
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);

    speech.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(true);
    expect(await newer).toBe('stopped');
  });

  it.each([
    ['interrupted', 'stopped'],
    ['canceled', 'stopped'],
    ['synthesis-failed', 'failed'],
    ['not-allowed', 'failed'],
  ])('reports the browser error "%s" as %s', async (error, expected) => {
    const speech = await createBrowserSpeech();
    const result = speech.speak('Find B', LOUD);
    synth.spoken[0]!.onerror!({ error });
    expect(await result).toBe(expected);
  });

  it('settles as failed when the browser throws', async () => {
    synth.speak = () => {
      throw new Error('broken');
    };
    const speech = await createBrowserSpeech();
    expect(await speech.speak('Find B', LOUD)).toBe('failed');
  });
});

describe('when the browser never reports an end', () => {
  async function msUntilFailed(text: string): Promise<number> {
    const speech = await createBrowserSpeech();
    const startedAt = Date.now();
    const pending = speech.speak(text, LOUD).then((result) => ({ result, ms: Date.now() - startedAt }));
    await vi.advanceTimersByTimeAsync(60_000);
    const { result, ms } = await pending;
    expect(result).toBe('failed');
    return ms;
  }

  it('gives up by itself, after longer for a longer text', async () => {
    const short = await msUntilFailed('Find B');
    const long = await msUntilFailed('Find the letter B. It is the one that starts the word ball.');
    expect(short).toBeLessThan(10_000);
    expect(long).toBeGreaterThan(short);
  });

  it('cancels the stuck utterance', async () => {
    const speech = await createBrowserSpeech();
    void speech.speak('Find B', LOUD);
    synth.log = [];
    await vi.advanceTimersByTimeAsync(60_000);
    expect(synth.log).toEqual(['cancel']);
  });

  it('does not let an old timer cut off a newer prompt', async () => {
    const limit = await msUntilFailed('Find B');
    const speech = await createBrowserSpeech();
    void speech.speak('Find B', LOUD);
    await vi.advanceTimersByTimeAsync(limit - 1);
    const newer = speech.speak('Find C', LOUD);
    await vi.advanceTimersByTimeAsync(limit - 1);
    synth.spoken.at(-1)!.onend!();
    expect(await newer).toBe('ended');
  });
});
