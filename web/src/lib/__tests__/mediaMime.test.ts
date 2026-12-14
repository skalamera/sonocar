import { describe, expect, it } from "vitest";
import { inferMediaMimeType, isAudioMimeType } from "@/lib/models";

describe("inferMediaMimeType & isAudioMimeType", () => {
  it("normalizes audio MIME aliases and codecs cleanly", () => {
    expect(inferMediaMimeType("clip.m4a", "audio/x-m4a")).toBe("audio/mp4");
    expect(inferMediaMimeType("clip.wav", "audio/x-wav")).toBe("audio/wav");
    expect(inferMediaMimeType("clip.mp3", "audio/mp3")).toBe("audio/mpeg");
    expect(inferMediaMimeType("rec.webm", "audio/webm;codecs=opus")).toBe(
      "audio/webm"
    );
  });

  it("infers MIME from filename when browser leaves mime empty", () => {
    expect(inferMediaMimeType("engine-knock.m4a", "")).toBe("audio/mp4");
    expect(inferMediaMimeType("whine.wav", null)).toBe("audio/wav");
    expect(inferMediaMimeType("belt.mp3", "")).toBe("audio/mpeg");
    expect(inferMediaMimeType("exhaust.ogg", "")).toBe("audio/ogg");
    expect(inferMediaMimeType("turbo.flac", "")).toBe("audio/flac");
    expect(inferMediaMimeType("clip.mov", "")).toBe("video/quicktime");
    expect(inferMediaMimeType("clip.mp4", "")).toBe("video/mp4");
  });

  it("distinguishes audio-only files vs video files accurately", () => {
    expect(isAudioMimeType("audio/mp4", "rec.m4a")).toBe(true);
    expect(isAudioMimeType("audio/webm;codecs=opus", "rec.webm")).toBe(true);
    expect(isAudioMimeType("", "voice-memo.wav")).toBe(true);
    expect(isAudioMimeType("video/mp4", "underhood.mp4")).toBe(false);
    expect(isAudioMimeType("video/webm", "sonocar-live.webm")).toBe(false);
    expect(isAudioMimeType("", "unknown.mov")).toBe(false);
  });
});
