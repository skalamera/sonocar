"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  AudioWaveform,
  PlusSquare,
  RotateCcw,
  Share,
  Smartphone,
  Sparkles,
  Video,
  Volume2,
  VolumeX,
} from "lucide-react";

const REVEAL_CTA_AT_SEC = 3.35;

export function LandingRevealView({
  isStandalone,
  canNativeInstall,
  onTriggerNativeInstall,
  onEnter,
}: {
  isStandalone: boolean;
  canNativeInstall: boolean;
  onTriggerNativeInstall: () => Promise<boolean>;
  onEnter: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const installDialogRef = useRef<HTMLDialogElement | null>(null);

  const [muted, setMuted] = useState(true);
  const [showLandingCta, setShowLandingCta] = useState(false);
  const [videoEnded, setVideoEnded] = useState(false);
  const [useStaticFallback, setUseStaticFallback] = useState(false);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const ua = window.navigator.userAgent || "";
      setIsIos(
        /iPad|iPhone|iPod/.test(ua) ||
          (window.navigator.platform === "MacIntel" &&
            window.navigator.maxTouchPoints > 1)
      );

      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setUseStaticFallback(true);
        setShowLandingCta(true);
        setVideoEnded(true);
        return;
      }
    }

    const timer = window.setTimeout(() => {
      setShowLandingCta(true);
    }, 4500);

    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const dlg = installDialogRef.current;
    if (!dlg) return;
    if (installHelpOpen && !dlg.open) {
      dlg.showModal();
    } else if (!installHelpOpen && dlg.open) {
      dlg.close();
    }
  }, [installHelpOpen]);

  const handleToggleMute = () => {
    const v = videoRef.current;
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (v) {
      v.muted = nextMuted;
      if (!nextMuted && v.paused && !videoEnded) {
        v.play().catch(() => {});
      }
    }
  };

  const handleSkip = () => {
    const v = videoRef.current;
    if (v) {
      if (Number.isFinite(v.duration) && v.duration > 0.2) {
        v.currentTime = v.duration - 0.05;
      }
      v.pause();
    }
    setVideoEnded(true);
    setShowLandingCta(true);
  };

  const handleReplay = () => {
    setUseStaticFallback(false);
    setVideoEnded(false);
    setShowLandingCta(false);
    const v = videoRef.current;
    if (v) {
      v.currentTime = 0;
      v.muted = muted;
      v.play().catch(() => {
        setUseStaticFallback(true);
        setShowLandingCta(true);
      });
    }
  };

  const handleAddToHomeScreen = async () => {
    if (canNativeInstall) {
      await onTriggerNativeInstall();
      return;
    }
    setInstallHelpOpen(true);
  };

  return (
    <div className="relative flex min-h-[100dvh] w-full flex-col items-center justify-center overflow-hidden bg-[#030A10] text-[#F8FAFC]">
      {/* Ambient cyan radial backdrop for wide/desktop screens */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 50% 42%, rgba(0, 229, 255, 0.14), rgba(8, 145, 178, 0.05) 45%, #030A10 78%)",
        }}
      />

      {/* Centered 9:16 video stage that blends into #030A10 edges */}
      <div className="relative flex h-[100dvh] w-full max-w-[520px] items-center justify-center overflow-hidden">
        {useStaticFallback ? (
          <img
            src="/sonocar-logo-reveal-end.jpg"
            alt="SonoCar AI Vehicle Diagnostics"
            className="h-full w-full object-cover object-center"
          />
        ) : (
          <video
            ref={videoRef}
            src="/sonocar-logo-reveal.mp4"
            poster="/sonocar-logo-reveal-end.jpg"
            autoPlay
            muted={muted}
            playsInline
            preload="auto"
            onTimeUpdate={(e) => {
              if (e.currentTarget.currentTime >= REVEAL_CTA_AT_SEC) {
                setShowLandingCta(true);
              }
            }}
            onEnded={() => {
              setVideoEnded(true);
              setShowLandingCta(true);
            }}
            onError={() => {
              setUseStaticFallback(true);
              setVideoEnded(true);
              setShowLandingCta(true);
            }}
            className="h-full w-full object-cover object-center"
          />
        )}

        {/* Side feathering so desktop never shows harsh vertical seams */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-[#030A10] to-transparent sm:w-14"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[#030A10] to-transparent sm:w-14"
        />

        {/* Top subtle glass controls */}
        <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between px-4 pt-4">
          {videoEnded ? (
            <button
              type="button"
              onClick={handleReplay}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#00E5FF]/30 bg-[#06131E]/75 px-3 py-1.5 text-xs font-semibold text-[#A5F3FC] backdrop-blur-md transition hover:border-[#00E5FF]/70 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#00E5FF]" />
              Replay
            </button>
          ) : (
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={muted ? "Unmute reveal audio" : "Mute reveal audio"}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#00E5FF]/30 bg-[#06131E]/75 px-3 py-1.5 text-xs font-semibold text-[#A5F3FC] backdrop-blur-md transition hover:border-[#00E5FF]/70 hover:text-white"
            >
              {muted ? (
                <>
                  <VolumeX className="h-3.5 w-3.5 text-[#00E5FF]" />
                  Sound Off
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5 text-[#00E5FF]" />
                  Sound On
                </>
              )}
            </button>
          )}

          {!showLandingCta && (
            <button
              type="button"
              onClick={handleSkip}
              className="rounded-full border border-white/15 bg-[#06131E]/75 px-3.5 py-1.5 text-xs font-semibold text-[#94A3B8] backdrop-blur-md transition hover:border-[#00E5FF]/50 hover:text-white"
            >
              Skip
            </button>
          )}
        </div>

        {/* Bottom landing overlay positioned over the reflective dark floor below the logo */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-80 bg-gradient-to-t from-[#030A10] via-[#030A10]/85 to-transparent transition-opacity duration-700 ${
            showLandingCta ? "opacity-100" : "opacity-0"
          }`}
        />

        <div
          className={`absolute inset-x-0 bottom-0 z-20 px-5 pb-7 pt-6 transition-all duration-700 ease-out ${
            showLandingCta
              ? "translate-y-0 opacity-100"
              : "pointer-events-none translate-y-5 opacity-0"
          }`}
        >
          <div className="mb-4 flex flex-wrap items-center justify-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#00E5FF]/30 bg-[#061826]/80 px-3 py-1 text-[11px] font-semibold text-[#A5F3FC] backdrop-blur-md">
              <AudioWaveform className="h-3.5 w-3.5 text-[#00E5FF]" />
              Audio FFT
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#00E5FF]/30 bg-[#061826]/80 px-3 py-1 text-[11px] font-semibold text-[#A5F3FC] backdrop-blur-md">
              <Video className="h-3.5 w-3.5 text-[#00E5FF]" />
              Video Vision
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#00E5FF]/30 bg-[#061826]/80 px-3 py-1 text-[11px] font-semibold text-[#A5F3FC] backdrop-blur-md">
              <Sparkles className="h-3.5 w-3.5 text-[#00E5FF]" />
              AI Mechanic
            </span>
          </div>

          <button
            type="button"
            onClick={onEnter}
            className="cyan-gradient-btn flex h-[54px] w-full items-center justify-center gap-2 rounded-2xl text-base font-bold shadow-[0_0_28px_rgba(0,229,255,0.38)] transition"
          >
            <span>Enter SonoCar</span>
            <ArrowRight className="h-5 w-5" />
          </button>

          {!isStandalone && (
            <button
              type="button"
              onClick={handleAddToHomeScreen}
              className="mt-2.5 flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-[#00E5FF]/30 bg-[#061826]/75 text-sm font-semibold text-[#A5F3FC] backdrop-blur-md transition hover:border-[#00E5FF]/65 hover:text-white"
            >
              <PlusSquare className="h-4 w-4 text-[#00E5FF]" />
              <span>Add to Home Screen</span>
            </button>
          )}

          <p className="mt-3 text-center text-xs text-[#94A3B8]">
            Pinpoint car noises with audio spectrum &amp; video AI.
          </p>
        </div>
      </div>

      {/* Native <dialog> for iOS Safari / fallback Add to Home Screen instructions */}
      <dialog
        ref={installDialogRef}
        aria-labelledby="install-dialog-title"
        onClose={() => {
          const dlg = installDialogRef.current;
          if (dlg) dlg.returnValue = "";
          setInstallHelpOpen(false);
        }}
        className="m-auto w-[min(92vw,390px)] rounded-3xl border border-[#00E5FF]/35 bg-[#08131E] p-5 text-[#F8FAFC] shadow-[0_0_40px_rgba(0,229,255,0.2)]"
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#00E5FF]/40 bg-[#00E5FF]/15">
            <Smartphone className="h-4 w-4 text-[#00E5FF]" />
          </div>
          <h1 id="install-dialog-title" className="text-base font-bold">
            Add SonoCar to Home Screen
          </h1>
        </div>

        {isIos ? (
          <ol className="mt-4 space-y-2.5 text-sm text-[#CBD5E1]">
            <li className="flex items-start gap-2.5 rounded-xl border border-[#1E2B3E] bg-[#0E141F] p-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#00E5FF]/20 text-xs font-bold text-[#00E5FF]">
                1
              </span>
              <span>
                Tap the <strong className="text-white">Share</strong> button{" "}
                <Share className="inline h-3.5 w-3.5 text-[#00E5FF]" /> in
                Safari&apos;s toolbar.
              </span>
            </li>
            <li className="flex items-start gap-2.5 rounded-xl border border-[#1E2B3E] bg-[#0E141F] p-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#00E5FF]/20 text-xs font-bold text-[#00E5FF]">
                2
              </span>
              <span>
                Scroll down and tap{" "}
                <strong className="text-white">Add to Home Screen</strong>, then
                tap <strong className="text-white">Add</strong>.
              </span>
            </li>
          </ol>
        ) : (
          <ol className="mt-4 space-y-2.5 text-sm text-[#CBD5E1]">
            <li className="flex items-start gap-2.5 rounded-xl border border-[#1E2B3E] bg-[#0E141F] p-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#00E5FF]/20 text-xs font-bold text-[#00E5FF]">
                1
              </span>
              <span>
                Open your browser menu (⋮ or address bar install icon).
              </span>
            </li>
            <li className="flex items-start gap-2.5 rounded-xl border border-[#1E2B3E] bg-[#0E141F] p-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#00E5FF]/20 text-xs font-bold text-[#00E5FF]">
                2
              </span>
              <span>
                Tap <strong className="text-white">Add to Home Screen</strong>{" "}
                or <strong className="text-white">Install App</strong>.
              </span>
            </li>
          </ol>
        )}

        <p className="mt-3 text-xs text-[#94A3B8]">
          Installing gives SonoCar a Home Screen icon, full-screen launch, and
          persistent saved diagnostics on iOS.
        </p>

        <form method="dialog" className="mt-4">
          <button
            value="close"
            autoFocus
            className="cyan-gradient-btn flex h-11 w-full items-center justify-center rounded-xl text-sm font-bold"
          >
            Got it
          </button>
        </form>
      </dialog>
    </div>
  );
}
