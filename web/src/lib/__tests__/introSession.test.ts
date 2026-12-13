import { describe, expect, it } from "vitest";
import {
  IDLE_REPLAY_MS,
  INTRO_COOLDOWN_MS,
  shouldShowIntro,
} from "@/lib/introSession";

describe("shouldShowIntro", () => {
  const now = 1_797_200_000_000;

  it("shows on first ever visit when lastActiveMs is null", () => {
    expect(
      shouldShowIntro({
        forceIntro: false,
        seenInTab: false,
        lastActiveMs: null,
        nowMs: now,
      })
    ).toBe(true);
  });

  it("skips on reload within the same tab session unless idle >= 4h", () => {
    expect(
      shouldShowIntro({
        forceIntro: false,
        seenInTab: true,
        lastActiveMs: now - 30 * 60 * 1000,
        nowMs: now,
      })
    ).toBe(false);
  });

  it("skips in a new tab if active within the 15-minute cooldown", () => {
    expect(
      shouldShowIntro({
        forceIntro: false,
        seenInTab: false,
        lastActiveMs: now - (INTRO_COOLDOWN_MS - 60_000),
        nowMs: now,
      })
    ).toBe(false);
  });

  it("shows in a new tab once 15 minutes have elapsed", () => {
    expect(
      shouldShowIntro({
        forceIntro: false,
        seenInTab: false,
        lastActiveMs: now - INTRO_COOLDOWN_MS,
        nowMs: now,
      })
    ).toBe(true);
  });

  it("shows even in the same tab after 4 hours of inactivity", () => {
    expect(
      shouldShowIntro({
        forceIntro: false,
        seenInTab: true,
        lastActiveMs: now - IDLE_REPLAY_MS,
        nowMs: now,
      })
    ).toBe(true);
  });

  it("always shows when forceIntro (?intro=1) is true", () => {
    expect(
      shouldShowIntro({
        forceIntro: true,
        seenInTab: true,
        lastActiveMs: now - 1000,
        nowMs: now,
      })
    ).toBe(true);
  });
});
