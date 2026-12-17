import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Content, Overrides, Skill } from '@/core';
import { SettingsPanel } from '@/settings/SettingsPanel';
import { Header } from './Header';
import { ROUTES, useRoute, type Route } from './route';
import { findSkill, resolveFor, type Services, type SessionChoice } from './services';
import type { SessionController } from './session/controller';
import { SessionScreen } from './session/SessionScreen';
import { SessionsScreen } from './SessionsScreen';
import { StartScreen } from './StartScreen';
import { UnsavedNotice } from './UnsavedNotice';

interface RunningSession {
  controller: SessionController;
  skill: Skill;
}

/**
 * Holds the running session. It is not a route: going to any other address
 * leaves it unfinished in the log, to be continued or stopped later.
 */
function useRunningSession() {
  const [running, setRunning] = useState<RunningSession | null>(null);
  const controller = useRef<SessionController | null>(null);

  const leave = useCallback(() => {
    controller.current?.dispose();
    controller.current = null;
    setRunning(null);
  }, []);

  const run = useCallback((session: RunningSession) => {
    controller.current = session.controller;
    setRunning(session);
  }, []);

  useEffect(() => {
    window.addEventListener('hashchange', leave);
    return () => {
      window.removeEventListener('hashchange', leave);
      controller.current?.dispose();
    };
  }, [leave]);

  return { running, run, leave };
}

/** On a change of screen, names the page and moves focus to its heading. */
function useScreenChange(screen: Route | 'session') {
  const previous = useRef(screen);
  useEffect(() => {
    const name = screen === 'session' ? 'Session' : ROUTES[screen].name;
    document.title = screen === 'start' ? 'Gnome Village' : `${name} · Gnome Village`;
    if (previous.current === screen) return;
    previous.current = screen;
    // The session screen puts focus on the choices itself.
    if (screen !== 'session') document.querySelector<HTMLElement>('main h1')?.focus();
  }, [screen]);
}

function firstChoice({ profiles }: Content): SessionChoice {
  const profile = profiles[0];
  return {
    student_code: profile?.student_code ?? '',
    goal_id: profile?.goal_ids[0] ?? '',
    session_type: 'play',
  };
}

export function App({ services }: { services: Services }) {
  const { content, log, speech } = services;
  const route = useRoute();
  const { events, unsaved } = useSyncExternalStore(log.subscribe, log.getSnapshot);
  const { running, run, leave } = useRunningSession();
  const [choice, setChoice] = useState(() => firstChoice(content));
  const [overrides, setOverrides] = useState<Overrides>(services.savedOverrides);
  useScreenChange(running ? 'session' : route);

  if (running) {
    return (
      <SessionScreen
        controller={running.controller}
        skill={running.skill}
        phrases={content.phrases}
        onExit={leave}
      />
    );
  }

  function settingsScreen() {
    const { config: base } = resolveFor(services, choice, {});
    const skill = findSkill(content, base.skill_id);
    return skill && (
      <SettingsPanel
        skill={skill}
        base={base}
        overrides={overrides}
        speech={speech}
        onSave={(next) => {
          const saved = services.saveOverrides(next);
          if (saved) setOverrides(next);
          return saved;
        }}
        onClose={() => {
          window.location.hash = ROUTES.start.href;
        }}
      />
    );
  }

  return (
    <>
      <Header current={route} />
      <main className="page">
        {unsaved.length > 0 && <UnsavedNotice log={log} unsaved={unsaved} />}
        {route === 'start' && (
          <StartScreen
            services={services}
            events={events}
            overrides={overrides}
            choice={choice}
            onChoose={setChoice}
            onRun={(controller, skill) => run({ controller, skill })}
          />
        )}
        {route === 'settings' && settingsScreen()}
        {route === 'sessions' && (
          <SessionsScreen services={services} events={events} overrides={overrides} />
        )}
      </main>
    </>
  );
}
