import { useEffect, useState } from 'react';
import type { Skill, SkillItem } from '@/core';
import type { Speech } from '@/platform';
import styles from './SettingsPanel.module.css';

/** Speaks each letter's prompt, so that misread letters can be found by ear. */
export function VoiceCheck({ skill, speech, volume }: { skill: Skill; speech: Speech; volume: number }) {
  const [status, setStatus] = useState('');

  useEffect(() => () => speech.stop(), [speech]);

  async function play({ label, spoken }: SkillItem) {
    setStatus(`${label}: “${spoken}”`);
    const result = await speech.speak(spoken, { volume });
    if (result === 'failed') setStatus(`${label}: the voice did not play.`);
  }

  return (
    <section className="stack" aria-labelledby="voice-title">
      <h2 id="voice-title">Check the voice</h2>
      <p>
        Computer voices can misread a letter on its own, such as &ldquo;A&rdquo; as &ldquo;uh&rdquo;. Choose a
        letter to hear its prompt. To respell one, edit its <code>spoken</code> field
        in <code>content/skills/{skill.skill_id}.json</code>.
      </p>
      {!speech.available && (
        <p className="notice">This device has no voice of its own, so there is nothing to check here.</p>
      )}
      <div className={styles.letters}>
        {skill.items.map((item) => (
          <button
            key={item.item_id}
            type="button"
            className={`button ${styles.letterButton}`}
            aria-label={`Hear ${item.label}`}
            disabled={!speech.available}
            onClick={() => void play(item)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <p role="status" className={styles.status}>{status}</p>
    </section>
  );
}
