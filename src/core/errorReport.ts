/**
 * Error reports, for fixing what players actually run into. Nothing leaves the browser unless
 * analytics is configured (`track` is a no-op without VITE_GA_ID); no personal data, only the
 * message, trimmed, each one once per session and never more than MAX of them.
 */
import { track } from '../online/analytics';

const MAX = 12;
const sent = new Set<string>();

/** Strips addresses, queries and long numbers so the same bug groups together. Pure. */
export function cleanMessage(m: string): string {
  return m.replace(/https?:\/\/[^\s)]+/g, 'URL').replace(/\d{5,}/g, 'N').slice(0, 140);
}

export function reportError(message: string, fatal = false): void {
  const m = cleanMessage(message);
  if (sent.has(m) || sent.size >= MAX) return;
  sent.add(m);
  track('exception', { description: m, fatal });
}

/** Catch what nothing else caught (title screen included). */
export function installErrorReporting(): void {
  window.addEventListener('error', (e) => {
    if (e.message) reportError(e.message);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as { name?: string; message?: string } | undefined;
    // pointer lock / fullscreen / autoplay refusals are normal browser behaviour, not bugs
    if (r?.name === 'NotAllowedError' || r?.name === 'AbortError' || r?.name === 'SecurityError') {
      e.preventDefault();
      return;
    }
    reportError(String(r?.message ?? e.reason));
  });
}
