/** The learning core's public interface. Other layers import from "@/core" only. */
export * from './schema';
export type * from './types';
export { parseContent } from './content';
export { resolveConfig, hashConfig, checkOverrides, withoutSpeech } from './config';
export { buildQuestions } from './questions';
export { startSession, step, restoreSession, voidSession, showsLetter } from './machine';
export { upgradeEvents } from './upgrade';
export { summarizeSessions, playProgress, goalStatus, openSessionIds } from './results';
