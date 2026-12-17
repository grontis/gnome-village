import type { SpeakResult, Speech } from './types';

const VOICE_WAIT_MS = 2000;
/** Slightly slower than normal speech. */
const RATE = 0.9;
/** Generous, because cutting off a slow voice is worse than a short wait. */
const WATCHDOG_BASE_MS = 3000;
const WATCHDOG_PER_CHARACTER_MS = 150;

/** Waits briefly for the browser's voice list, which can arrive late. Never rejects. */
export async function createBrowserSpeech(): Promise<Speech> {
  const synth = window.speechSynthesis as SpeechSynthesis | undefined;
  const voice = synth ? await findVoice(synth) : null;
  return synth && voice ? speechWith(synth, voice) : noSpeech;
}

const noSpeech: Speech = {
  available: false,
  speak: () => Promise.resolve('failed'),
  stop: () => undefined,
};

function findVoice(synth: SpeechSynthesis): Promise<SpeechSynthesisVoice | null> {
  return new Promise((resolve) => {
    const finish = (voice: SpeechSynthesisVoice | null) => {
      clearTimeout(timer);
      synth.removeEventListener('voiceschanged', check);
      resolve(voice);
    };
    const check = () => {
      const voice = pickVoice(synth.getVoices());
      if (voice) finish(voice);
    };
    const timer = setTimeout(() => finish(null), VOICE_WAIT_MS);
    synth.addEventListener('voiceschanged', check);
    check();
  });
}

/** On-device voices only, so that prompts are never sent to a speech service. */
function pickVoice(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const usable = voices.filter((voice) => voice.localService === true && /^en(-|$)/.test(languageOf(voice)));
  return (
    usable.find((voice) => voice.default) ??
    usable.find((voice) => languageOf(voice) === 'en-us') ??
    usable[0] ??
    null
  );
}

/** Android reports "en_US" where other systems report "en-US". */
function languageOf(voice: SpeechSynthesisVoice): string {
  return voice.lang.toLowerCase().replace('_', '-');
}

interface Playback {
  /** Held so that the browser does not garbage collect it mid-sentence and drop its events. */
  utterance: SpeechSynthesisUtterance;
  settle: (result: SpeakResult) => void;
}

function speechWith(synth: SpeechSynthesis, voice: SpeechSynthesisVoice): Speech {
  let current: Playback | null = null;

  /** Settles before cancelling, so that the browser's own late callbacks find nothing to do. */
  function stop(): void {
    current?.settle('stopped');
    synth.cancel();
  }

  function speak(text: string, { volume }: { volume: number }): Promise<SpeakResult> {
    stop();
    return new Promise((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = RATE;
      utterance.volume = volume;

      const playback: Playback = {
        utterance,
        settle(result) {
          if (current !== playback) return;
          current = null;
          clearTimeout(watchdog);
          resolve(result);
        },
      };
      const giveUp = () => {
        playback.settle('failed');
        synth.cancel();
      };
      const watchdog = setTimeout(giveUp, WATCHDOG_BASE_MS + text.length * WATCHDOG_PER_CHARACTER_MS);
      current = playback;

      utterance.onend = () => playback.settle('ended');
      utterance.onerror = ({ error }) =>
        playback.settle(error === 'interrupted' || error === 'canceled' ? 'stopped' : 'failed');
      try {
        synth.speak(utterance);
      } catch {
        giveUp();
      }
    });
  }

  return { available: true, speak, stop };
}
