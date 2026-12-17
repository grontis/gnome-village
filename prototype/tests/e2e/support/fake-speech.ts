/**
 * - `works`: prompts are recorded and end after a moment
 * - `no voices`: the browser has speech but no voice for it, as in headless Chromium
 * - `fails`: prompts are recorded, and the browser reports an error instead of playing them
 * - `never ends`: prompts start and nothing is ever heard of them again
 */
export type VoiceMode = 'works' | 'no voices' | 'fails' | 'never ends';

export interface FakeSpeech {
  mode: VoiceMode;
  /** Everything spoken since the page loaded, in order. */
  spoken: string[];
}

declare global {
  interface Window {
    fakeSpeech: FakeSpeech;
  }
}

/** Runs in the page before the app does, so it can use nothing from outside itself. */
export function installFakeSpeech(mode: VoiceMode): void {
  // Longer than the 300 ms in which a second tap is ignored, as any real prompt is.
  const HOW_LONG_MS = 350;
  const fake: FakeSpeech = { mode, spoken: [] };
  const voice = { name: 'Test voice', voiceURI: 'test', lang: 'en-US', localService: true, default: true };

  class FakeUtterance {
    voice: unknown = null;
    lang = '';
    rate = 1;
    volume = 1;
    onend: (() => void) | null = null;
    onerror: ((event: { error: string }) => void) | null = null;
    constructor(readonly text: string) {}
  }

  let current: FakeUtterance | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const synth = Object.assign(new EventTarget(), {
    getVoices: () => (fake.mode === 'no voices' ? [] : [voice]),
    speak(utterance: FakeUtterance) {
      fake.spoken.push(utterance.text);
      current = utterance;
      if (fake.mode === 'never ends') return;
      timer = setTimeout(() => {
        current = null;
        if (fake.mode === 'fails') utterance.onerror?.({ error: 'synthesis-failed' });
        else utterance.onend?.();
      }, HOW_LONG_MS);
    },
    /** Like Chrome, reports the cut-off prompt a moment later. */
    cancel() {
      const cut = current;
      current = null;
      clearTimeout(timer);
      if (cut) setTimeout(() => cut.onerror?.({ error: 'canceled' }));
    },
  });

  window.fakeSpeech = fake;
  Object.defineProperty(window, 'speechSynthesis', { value: synth });
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: FakeUtterance });
}
