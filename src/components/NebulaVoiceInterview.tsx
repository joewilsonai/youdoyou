"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  Sparkles,
  Volume2,
  X,
} from "lucide-react";
import type { StoredAiSettings } from "@/lib/storage";

export interface VoiceTranscriptEntry {
  id: string;
  source: "user" | "model";
  text: string;
  final: boolean;
}

interface NebulaVoiceInterviewProps {
  open: boolean;
  rawResumeText: string;
  aiSettings: StoredAiSettings;
  onClose: () => void;
  onCompleteTranscript: (transcriptText: string) => void;
  onQuotaRefresh?: () => void;
}

interface Particle {
  angle: number;
  radius: number;
  speed: number;
  size: number;
  drift: number;
  phase: number;
  hueOffset: number;
}

function createParticles(count: number): Particle[] {
  const list: Particle[] = [];
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < count; i++) {
    list.push({
      angle: rand() * Math.PI * 2,
      radius: 0.22 + rand() * 0.78,
      speed: (0.002 + rand() * 0.006) * (rand() > 0.5 ? 1 : -1),
      size: 1.1 + rand() * 2.8,
      drift: 0.4 + rand() * 1.4,
      phase: rand() * Math.PI * 2,
      hueOffset: (rand() - 0.5) * 42,
    });
  }
  return list;
}

export function NebulaVoiceInterview({
  open,
  rawResumeText,
  aiSettings,
  onClose,
  onCompleteTranscript,
  onQuotaRefresh,
}: NebulaVoiceInterviewProps) {
  const [status, setStatus] = useState<
    "idle" | "connecting" | "connected" | "error"
  >("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [muted, setMuted] = useState(false);
  const [speakerState, setSpeakerState] = useState<
    "listening" | "ai_speaking" | "user_speaking"
  >("listening");
  const [transcripts, setTranscripts] = useState<VoiceTranscriptEntry[]>([]);
  const [textInput, setTextInput] = useState("");
  const [elapsedSec, setElapsedSec] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  // Live session & Web Audio refs
  const sessionRef = useRef<{
    send: (payload: unknown) => Promise<void>;
    complete: () => Promise<void>;
    detach: () => void;
  } | null>(null);
  const transportRef = useRef<{
    setAudioEnabled?: (enabled: boolean) => void;
    remoteMediaStream?: MediaStream;
  } | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const aiAnalyserRef = useRef<AnalyserNode | null>(null);
  const remoteBoundRef = useRef(false);
  const energyRef = useRef({ mic: 0, ai: 0 });
  const particlesRef = useRef<Particle[]>(createParticles(150));

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcripts]);

  // Session timer
  useEffect(() => {
    if (status !== "connected") return;
    const t = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [status]);

  const cleanupSession = useCallback(async () => {
    remoteBoundRef.current = false;
    try {
      if (sessionRef.current) {
        await sessionRef.current.complete().catch(() => {
          sessionRef.current?.detach();
        });
      }
    } catch {
      // ignore teardown errors
    }
    sessionRef.current = null;
    transportRef.current = null;

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((tr) => tr.stop());
      localStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    micAnalyserRef.current = null;
    aiAnalyserRef.current = null;
    energyRef.current = { mic: 0, ai: 0 };
  }, []);

  // Cleanup when modal closes
  useEffect(() => {
    if (!open) {
      void cleanupSession();
      setStatus("idle");
      setErrorMsg("");
      setMuted(false);
      setElapsedSec(0);
    }
  }, [open, cleanupSession]);

  // Unmount cleanup
  useEffect(() => {
    return () => {
      void cleanupSession();
    };
  }, [cleanupSession]);

  // 60fps Volumetric AI Nebula Canvas loop
  useEffect(() => {
    if (!open) return;
    let rafId = 0;
    const micBins = new Uint8Array(64);
    const aiBins = new Uint8Array(64);
    let t = 0;

    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(280, Math.floor(rect.width));
        const h = Math.max(240, Math.floor(rect.height));
        if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
          canvas.width = w * dpr;
          canvas.height = h * dpr;
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

          // Sample real-time Web Audio amplitudes
          let rawMic = 0;
          let rawAi = 0;

          if (micAnalyserRef.current && !muted) {
            micAnalyserRef.current.getByteFrequencyData(micBins);
            let sum = 0;
            for (let i = 0; i < 32; i++) sum += micBins[i];
            rawMic = Math.min(1, sum / (32 * 135));
          }

          // Bind remote audio analyser lazily once remote stream tracks arrive
          if (
            !remoteBoundRef.current &&
            audioCtxRef.current &&
            transportRef.current?.remoteMediaStream &&
            transportRef.current.remoteMediaStream.getAudioTracks().length > 0
          ) {
            try {
              const src = audioCtxRef.current.createMediaStreamSource(
                transportRef.current.remoteMediaStream
              );
              const analyser = audioCtxRef.current.createAnalyser();
              analyser.fftSize = 128;
              analyser.smoothingTimeConstant = 0.78;
              src.connect(analyser);
              aiAnalyserRef.current = analyser;
              remoteBoundRef.current = true;
            } catch {
              // fallback silently if browser restricts remote stream source
            }
          }

          if (aiAnalyserRef.current) {
            aiAnalyserRef.current.getByteFrequencyData(aiBins);
            let sum = 0;
            for (let i = 0; i < 36; i++) sum += aiBins[i];
            rawAi = Math.min(1, sum / (36 * 120));
          }

          // Smooth energy interpolation
          energyRef.current.mic += (rawMic - energyRef.current.mic) * 0.18;
          energyRef.current.ai += (rawAi - energyRef.current.ai) * 0.22;

          const aiE = energyRef.current.ai;
          const micE = energyRef.current.mic;
          const totalE = Math.max(aiE, micE);

          if (aiE > 0.08 && aiE >= micE) {
            setSpeakerState("ai_speaking");
          } else if (micE > 0.09) {
            setSpeakerState("user_speaking");
          } else {
            setSpeakerState("listening");
          }

          t += 0.014 + totalE * 0.032;

          const cx = w / 2;
          const cy = h / 2;
          const baseR = Math.min(w, h) * 0.28;
          const pulseR = baseR * (1 + aiE * 0.34 + micE * 0.22 + Math.sin(t * 1.4) * 0.035);

          // Blend palette between Cosmic Cobalt (AI) and Living Emerald-Teal (User)
          const userWeight = Math.min(1, micE * 2.2);
          const aiWeight = Math.min(1, aiE * 2.2);

          // Outer ambient halo
          ctx.globalCompositeOperation = "source-over";
          const outerGrad = ctx.createRadialGradient(cx, cy, pulseR * 0.15, cx, cy, pulseR * 1.9);
          outerGrad.addColorStop(
            0,
            userWeight > aiWeight
              ? `rgba(20, 184, 166, ${0.32 + totalE * 0.25})`
              : `rgba(59, 130, 246, ${0.36 + totalE * 0.3})`
          );
          outerGrad.addColorStop(
            0.48,
            userWeight > aiWeight
              ? `rgba(14, 116, 144, ${0.18 + totalE * 0.18})`
              : `rgba(99, 102, 241, ${0.22 + totalE * 0.2})`
          );
          outerGrad.addColorStop(1, "rgba(2, 6, 23, 0)");
          ctx.fillStyle = outerGrad;
          ctx.beginPath();
          ctx.arc(cx, cy, pulseR * 1.9, 0, Math.PI * 2);
          ctx.fill();

          // Additive plasma nebula lobes
          ctx.globalCompositeOperation = "lighter";
          const lobeCount = 7;
          for (let i = 0; i < lobeCount; i++) {
            const theta = t * (0.55 + (i % 3) * 0.18) + (i * Math.PI * 2) / lobeCount;
            const orbit = pulseR * (0.24 + 0.18 * Math.sin(t * 0.9 + i * 1.7) + totalE * 0.22);
            const lx = cx + Math.cos(theta) * orbit;
            const ly = cy + Math.sin(theta * 1.15) * orbit * 0.88;
            const lr = pulseR * (0.55 + 0.22 * Math.cos(t + i) + totalE * 0.35);

            const g = ctx.createRadialGradient(lx, ly, 2, lx, ly, lr);
            if (userWeight > aiWeight + 0.08) {
              // User speaking: aurora emerald + aqua + cyan
              const colors = [
                "rgba(45, 212, 191, 0.42)",
                "rgba(16, 185, 129, 0.34)",
                "rgba(56, 189, 248, 0.30)",
              ];
              g.addColorStop(0, colors[i % colors.length]);
              g.addColorStop(0.55, "rgba(15, 118, 110, 0.12)");
              g.addColorStop(1, "rgba(0, 0, 0, 0)");
            } else {
              // AI speaking or calm cosmic idle: electric cobalt + cyan + starlight violet
              const colors = [
                "rgba(59, 130, 246, 0.46)",
                "rgba(34, 211, 238, 0.38)",
                "rgba(129, 140, 248, 0.36)",
              ];
              g.addColorStop(0, colors[i % colors.length]);
              g.addColorStop(0.55, "rgba(30, 64, 175, 0.14)");
              g.addColorStop(1, "rgba(0, 0, 0, 0)");
            }
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(lx, ly, lr, 0, Math.PI * 2);
            ctx.fill();
          }

          // Luminous inner star core
          const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, pulseR * 0.56);
          coreGrad.addColorStop(0, `rgba(248, 250, 252, ${0.72 + totalE * 0.28})`);
          coreGrad.addColorStop(
            0.35,
            userWeight > aiWeight
              ? `rgba(94, 234, 212, ${0.55 + totalE * 0.3})`
              : `rgba(96, 165, 250, ${0.58 + totalE * 0.32})`
          );
          coreGrad.addColorStop(1, "rgba(15, 23, 42, 0)");
          ctx.fillStyle = coreGrad;
          ctx.beginPath();
          ctx.arc(cx, cy, pulseR * 0.56, 0, Math.PI * 2);
          ctx.fill();

          // Audio-reactive plasma filament rings
          const ringCount = 3;
          for (let r = 0; r < ringCount; r++) {
            ctx.beginPath();
            const segs = 72;
            const ringR = pulseR * (0.68 + r * 0.24);
            for (let s = 0; s <= segs; s++) {
              const a = (s / segs) * Math.PI * 2;
              const binIdx = (s + r * 7) % 32;
              const spec =
                ((aiBins[binIdx] || 0) * 0.0042 + (micBins[binIdx] || 0) * 0.003) *
                (status === "connected" ? 1 : 0.15);
              const wave =
                Math.sin(a * (3 + r) + t * (1.8 + r * 0.5)) * (5 + totalE * 18) +
                Math.cos(a * (5 - r) - t * 1.3) * (3 + spec * 28);
              const rad = ringR + wave;
              const px = cx + Math.cos(a) * rad;
              const py = cy + Math.sin(a) * rad;
              if (s === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.strokeStyle =
              userWeight > aiWeight
                ? `rgba(94, 234, 212, ${0.22 - r * 0.05 + totalE * 0.25})`
                : `rgba(147, 197, 253, ${0.24 - r * 0.05 + totalE * 0.28})`;
            ctx.lineWidth = 1.2 + totalE * 1.4;
            ctx.stroke();
          }

          // Orbiting stardust particles
          for (const p of particlesRef.current) {
            p.angle += p.speed * (1 + totalE * 3.8);
            const wobble = Math.sin(t * p.drift + p.phase) * (8 + totalE * 22);
            const dist = pulseR * (0.35 + p.radius * 1.05) + wobble;
            const px = cx + Math.cos(p.angle) * dist;
            const py = cy + Math.sin(p.angle) * dist * 0.92;
            const alpha = Math.max(0.15, Math.min(0.95, 0.35 + totalE * 0.55));
            const hue = (userWeight > aiWeight ? 172 : 218) + p.hueOffset;
            ctx.fillStyle = `hsla(${hue}, 92%, 78%, ${alpha})`;
            ctx.beginPath();
            ctx.arc(px, py, p.size * (0.75 + totalE * 0.6), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [open, muted, status]);

  const startVoiceInterview = useCallback(async () => {
    setStatus("connecting");
    setErrorMsg("");
    setTranscripts([]);
    setElapsedSec(0);

    try {
      // 1. Request microphone stream first (inside user click gesture so Safari/Chrome allow AudioContext)
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      localStreamRef.current = mediaStream;

      // Setup Web Audio analyser for live mic visualization
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const audioCtx = new AudioCtx();
      if (audioCtx.state === "suspended") {
        await audioCtx.resume();
      }
      audioCtxRef.current = audioCtx;
      const micSource = audioCtx.createMediaStreamSource(mediaStream);
      const micAnalyser = audioCtx.createAnalyser();
      micAnalyser.fftSize = 128;
      micAnalyser.smoothingTimeConstant = 0.78;
      micSource.connect(micAnalyser);
      micAnalyserRef.current = micAnalyser;

      // 2. Mint ephemeral Gemini Live interaction token from backend
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      const useGeminiByok =
        aiSettings.mode === "byok" &&
        aiSettings.provider === "gemini" &&
        Boolean(aiSettings.apiKey.trim());
      if (useGeminiByok) {
        headers["x-byok-key"] = aiSettings.apiKey.trim();
      }

      const tokenRes = await fetch("/api/live-session", {
        method: "POST",
        headers,
        body: JSON.stringify({
          rawResumeText,
          mode: useGeminiByok ? "byok" : "free_hosted",
          voice: "Fola",
        }),
      });

      const tokenJson = (await tokenRes.json()) as {
        interactionId?: string;
        authToken?: string;
        error?: string;
      };
      if (!tokenRes.ok || !tokenJson.interactionId || !tokenJson.authToken) {
        throw new Error(
          tokenJson.error || "Could not create Gemini Live session."
        );
      }

      onQuotaRefresh?.();

      // 3. Connect browser WebRTC directly to Gemini Live via @google/genai
      const { GoogleGenAI, InteractionWebRTCTransport } = await import(
        "@google/genai"
      );

      const clientAi = new GoogleGenAI({
        apiKey: tokenJson.authToken,
        apiVersion: "v1beta",
      });

      const transport = new InteractionWebRTCTransport({
        mediaStream,
        audioElement: audioElRef.current ?? undefined,
      });
      transportRef.current = transport as unknown as {
        setAudioEnabled?: (enabled: boolean) => void;
        remoteMediaStream?: MediaStream;
      };

      const session = await clientAi.interactions.connect(
        tokenJson.interactionId,
        {
          transport,
          api_version: "v1beta",
        }
      );

      sessionRef.current = session as unknown as {
        send: (payload: unknown) => Promise<void>;
        complete: () => Promise<void>;
        detach: () => void;
      };

      setStatus("connected");

      // Kick off the AI strategist opening question immediately
      void session
        .send({
          event_type: "input",
          content: [
            {
              type: "text",
              text: "Greet me warmly in two short sentences and ask your first Impact Interview question.",
            },
          ],
          mode: "immediate",
        })
        .catch(() => {});

      // Consume live transcripts and server events
      (async () => {
        try {
          for await (const rawEvt of session.receive()) {
            const evt = rawEvt as unknown as {
              event_type?: string;
              transcript_id?: string;
              source?: "user" | "model";
              transcription_type?: "interim" | "final";
              text?: string;
              delta?: string;
              error?: { message?: string };
            };

            if (
              evt.event_type === "output.transcript.delta" ||
              evt.event_type === "output.transcript.start" ||
              evt.event_type === "output.transcript.stop"
            ) {
              const tid =
                evt.transcript_id || `${evt.source || "model"}-${Date.now()}`;
              const src: "user" | "model" =
                evt.source === "user" ? "user" : "model";
              const chunk = evt.text ?? evt.delta ?? "";
              const isFinal =
                evt.transcription_type === "final" ||
                evt.event_type === "output.transcript.stop";

              if (!chunk && !isFinal) continue;

              setTranscripts((prev) => {
                const idx = prev.findIndex((item) => item.id === tid);
                if (idx === -1) {
                  if (!chunk.trim()) return prev;
                  return [
                    ...prev,
                    { id: tid, source: src, text: chunk, final: isFinal },
                  ];
                }
                const next = [...prev];
                const existing = next[idx];
                const mergedText =
                  evt.event_type === "output.transcript.delta"
                    ? existing.text + chunk
                    : chunk || existing.text;
                next[idx] = {
                  ...existing,
                  text: mergedText,
                  final: isFinal || existing.final,
                };
                return next;
              });
            }

            if (evt.event_type === "error" && evt.error?.message) {
              setErrorMsg(evt.error.message);
            }
          }
        } catch (loopErr) {
          if (sessionRef.current) {
            setErrorMsg(
              loopErr instanceof Error
                ? loopErr.message
                : "Voice stream disconnected."
            );
          }
        }
      })();
    } catch (err) {
      await cleanupSession();
      setStatus("error");
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Microphone or Gemini Live connection failed."
      );
    }
  }, [aiSettings, rawResumeText, cleanupSession, onQuotaRefresh]);

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (transportRef.current?.setAudioEnabled) {
      transportRef.current.setAudioEnabled(!nextMuted);
    } else if (localStreamRef.current) {
      localStreamRef.current
        .getAudioTracks()
        .forEach((tr) => (tr.enabled = !nextMuted));
    }
  };

  const handleSendTextBargeIn = async () => {
    const clean = textInput.trim();
    if (!clean || !sessionRef.current) return;
    setTextInput("");
    setTranscripts((prev) => [
      ...prev,
      { id: `typed-${Date.now()}`, source: "user", text: clean, final: true },
    ]);
    try {
      await sessionRef.current.send({
        event_type: "input",
        content: [{ type: "text", text: clean }],
        mode: "immediate",
      });
    } catch {
      // ignore if closing
    }
  };

  const handleFinishAndBuild = async () => {
    const formatted = transcripts
      .filter((tr) => tr.text.trim().length > 0)
      .map((tr) =>
        `${tr.source === "user" ? "Candidate" : "Interviewer"}: ${tr.text.trim()}`
      )
      .join("\n");
    await cleanupSession();
    onCompleteTranscript(formatted);
  };

  if (!open) return null;

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const secs = String(elapsedSec % 60).padStart(2, "0");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-3 backdrop-blur-md sm:p-6">
      <audio ref={audioElRef} autoPlay playsInline className="hidden" />

      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-[#050816] text-slate-100 shadow-2xl">
        {/* Top bar */}
        <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-2.5 w-2.5 rounded-full bg-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.9)]" />
            <div>
              <h3 className="font-display text-sm font-bold text-white">
                YouDoYou Voice Impact Interview
              </h3>
              <p className="text-[11px] text-slate-400">
                Powered by Gemini Live (gemini-live-1 WebRTC) · Voice: Fola
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {status === "connected" && (
              <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-xs text-cyan-300 tabular-nums">
                {mins}:{secs}
              </span>
            )}
            <button
              type="button"
              onClick={async () => {
                await cleanupSession();
                onClose();
              }}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="Close voice interview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main cosmic nebula stage + live rolling transcript */}
        <div className="grid flex-1 overflow-hidden md:grid-cols-12">
          {/* Left/Center: Living AI Nebula Orb */}
          <div className="relative flex flex-col items-center justify-between bg-[radial-gradient(circle_at_center,rgba(29,78,216,0.18)_0%,rgba(5,8,22,1)_72%)] p-6 md:col-span-7">
            <div className="w-full text-center">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/70 px-3 py-1 text-xs font-medium text-slate-200">
                {status === "idle" && "Ready to awaken Gemini Live strategist"}
                {status === "connecting" && (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-400" />
                    Connecting secure WebRTC audio...
                  </>
                )}
                {status === "connected" && speakerState === "ai_speaking" && (
                  <>
                    <Volume2 className="h-3.5 w-3.5 text-cyan-400" />
                    Strategist speaking
                  </>
                )}
                {status === "connected" && speakerState === "user_speaking" && (
                  <>
                    <Mic className="h-3.5 w-3.5 text-teal-400" />
                    Listening to you
                  </>
                )}
                {status === "connected" && speakerState === "listening" && (
                  <>
                    <Sparkles className="h-3.5 w-3.5 text-blue-400" />
                    {muted ? "Microphone muted" : "Live · Speak naturally anytime"}
                  </>
                )}
                {status === "error" && "Connection interrupted"}
              </span>
            </div>

            {/* Volumetric Nebula Canvas */}
            <div className="relative my-2 flex h-[280px] w-full items-center justify-center sm:h-[320px]">
              <canvas
                ref={canvasRef}
                className="h-full w-full"
                aria-label="Audio-reactive AI Nebula visualization"
              />
            </div>

            {errorMsg && (
              <div className="mb-3 w-full rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            {/* Voice Controls */}
            <div className="flex flex-wrap items-center justify-center gap-3">
              {status !== "connected" ? (
                <button
                  type="button"
                  disabled={status === "connecting"}
                  onClick={startVoiceInterview}
                  className="inline-flex items-center gap-2 rounded-full bg-[#1D4ED8] px-6 py-3 text-sm font-semibold text-white shadow-[0_0_32px_rgba(29,78,216,0.55)] transition hover:bg-blue-600 disabled:opacity-60"
                >
                  {status === "connecting" ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Summoning Nebula...
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4" />
                      {status === "error"
                        ? "Retry Voice Interview"
                        : "Start Live Voice Interview"}
                    </>
                  )}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={toggleMute}
                    className={`inline-flex items-center gap-2 rounded-full border px-4 py-2.5 text-xs font-semibold transition ${
                      muted
                        ? "border-amber-400/50 bg-amber-500/20 text-amber-200"
                        : "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
                    }`}
                  >
                    {muted ? (
                      <>
                        <MicOff className="h-4 w-4" />
                        Unmute
                      </>
                    ) : (
                      <>
                        <Mic className="h-4 w-4" />
                        Mute
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleFinishAndBuild}
                    className="inline-flex items-center gap-2 rounded-full bg-[#0F766E] px-5 py-2.5 text-xs font-semibold text-white shadow-[0_0_24px_rgba(15,118,110,0.45)] transition hover:bg-teal-600"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Finish & Build Master Resume
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await cleanupSession();
                      setStatus("idle");
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-950/60 px-3.5 py-2.5 text-xs font-semibold text-rose-200 hover:bg-rose-900/70"
                    title="End call without building"
                  >
                    <PhoneOff className="h-3.5 w-3.5" />
                    End
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Right: Live Transcript + Text Barge-In */}
          <div className="flex flex-col border-t border-slate-800/80 bg-slate-950/70 md:col-span-5 md:border-t-0 md:border-l">
            <div className="border-b border-slate-800/80 px-4 py-3">
              <div className="text-xs font-semibold text-slate-200">
                Live Interview Transcript
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Every concrete metric you mention flows straight into your verified Master Resume.
              </p>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
              {transcripts.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-slate-400">
                  <p className="font-semibold text-slate-200">
                    What we will cover in 3 minutes:
                  </p>
                  <ul className="mt-2 space-y-1.5 text-[11px]">
                    <li>1. Your proudest measurable win (real numbers)</li>
                    <li>2. Hardest problem you solved end to end</li>
                    <li>3. Target roles and seniority level</li>
                    <li>4. Non-negotiables & red flags to auto-skip</li>
                  </ul>
                </div>
              ) : (
                transcripts.map((entry) => (
                  <div
                    key={entry.id}
                    className={`rounded-xl px-3.5 py-2.5 leading-relaxed ${
                      entry.source === "user"
                        ? "ml-4 border border-teal-500/30 bg-teal-950/40 text-teal-50"
                        : "mr-4 border border-blue-500/25 bg-slate-900/90 text-slate-100"
                    }`}
                  >
                    <div className="mb-1 text-[10px] font-semibold text-slate-400">
                      {entry.source === "user" ? "You" : "YouDoYou Strategist"}
                    </div>
                    {entry.text}
                  </div>
                ))
              )}
              <div ref={transcriptEndRef} />
            </div>

            {/* Optional typed barge-in while on voice */}
            <div className="border-t border-slate-800/80 p-3">
              <div className="flex gap-2">
                <input
                  value={textInput}
                  disabled={status !== "connected"}
                  onChange={(e) => setTextInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleSendTextBargeIn();
                    }
                  }}
                  placeholder={
                    status === "connected"
                      ? "Or type an exact metric / company name..."
                      : "Start voice to speak or type..."
                  }
                  className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none disabled:opacity-50"
                />
                <button
                  type="button"
                  disabled={status !== "connected" || !textInput.trim()}
                  onClick={() => void handleSendTextBargeIn()}
                  className="rounded-lg bg-slate-800 px-3 py-2 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                  title="Send text turn"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
