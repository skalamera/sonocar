export const INTRO_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes
export const IDLE_REPLAY_MS = 4 * 60 * 60 * 1000; // 4 hours

const SESSION_KEY_SEEN = "sonocar_intro_seen";
const STORAGE_KEY_LAST_ACTIVE = "sonocar_last_active_ms";

export interface IntroDecisionInput {
  forceIntro: boolean;
  seenInTab: boolean;
  lastActiveMs: number | null;
  nowMs: number;
}

export function shouldShowIntro({
  forceIntro,
  seenInTab,
  lastActiveMs,
  nowMs,
}: IntroDecisionInput): boolean {
  if (forceIntro) return true;
  if (lastActiveMs === null) return true;
  const elapsed = Math.max(0, nowMs - lastActiveMs);
  if (!seenInTab && elapsed >= INTRO_COOLDOWN_MS) return true;
  if (elapsed >= IDLE_REPLAY_MS) return true;
  return false;
}

export function checkShouldShowIntroOnBoot(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const forceIntro = params.get("intro") === "1";
    const seenInTab = window.sessionStorage.getItem(SESSION_KEY_SEEN) === "1";
    const rawLast = window.localStorage.getItem(STORAGE_KEY_LAST_ACTIVE);
    const parsedLast = rawLast !== null ? Number(rawLast) : NaN;
    const lastActiveMs = Number.isFinite(parsedLast) ? parsedLast : null;
    return shouldShowIntro({
      forceIntro,
      seenInTab,
      lastActiveMs,
      nowMs: Date.now(),
    });
  } catch {
    return true;
  }
}

export function markIntroCompleted(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(SESSION_KEY_SEEN, "1");
    window.localStorage.setItem(STORAGE_KEY_LAST_ACTIVE, String(Date.now()));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function touchLastActive(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY_LAST_ACTIVE, String(Date.now()));
  } catch {
    // Ignore storage errors
  }
}
