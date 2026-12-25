"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  FileText,
  History,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  PhoneOff,
  RotateCcw,
  Send,
  Sparkles,
  Target,
  Volume2,
  X,
} from "lucide-react";
import type { StoredAiSettings } from "@/lib/storage";
import type { LizMemoryEntry } from "@/lib/types";

export interface VoiceTranscriptEntry {
  id: string;
  source: "user" | "model";
  text: string;
  final: boolean;
}

export interface LizAvailableJob {
  id: string;
  company: string;
  title: string;
  jdText: string;
}

interface NebulaVoiceInterviewProps {
  open: boolean;
  rawResumeText: string;
  boardNotesText?: string;
  memory: LizMemoryEntry[];
  activeScreenLabel: string;
  activeScreenContext: string;
  activeJobDescription?: string;
  activeJobLabel?: string;
  availableJobs?: LizAvailableJob[];
  activeRoom?: "board" | "jobs" | "pipeline";
  activeJobStage?: "scorecard" | "tailor" | "apply";
  initialFocusPrompt?: string;
  aiSettings: StoredAiSettings;
  onClose: () => void;
  onCompleteTranscript: (transcriptText: string) => void;
  onAppendMemory: (entries: LizMemoryEntry[]) => void;
  onClearMemory: () => void;
  onQuotaRefresh?: () => void;
}

const STARTER_PROMPTS = {
  board: [
    "Pull metrics out of my last role",
    "Spot what's missing from my Master Resume",
    "Turn a messy win into a strong bullet",
  ],
  scorecard: [
    "Is this role actually worth applying to?",
    "What are the real knockout risks here?",
    "Help me bridge the biggest skill gap honestly",
  ],
  tailor: [
    "Audit my bullets vs this JD",
    "Which bullet should I lead with?",
    "Spot any fluff or weak phrasing",
  ],
  apply: [
    "Critique my cover note & outreach DM",
    "Drill me on the hardest likely pushback",
    "Critique this recruiter email / plan next step",
  ],
  pipeline: [
    "Which roles should I prioritize this week?",
    "Draft a crisp follow-up for a stale app",
    "How do I route through my warm contacts?",
  ],
} as const;

function getStarterPromptsForScreen(
  activeRoom: NebulaVoiceInterviewProps["activeRoom"],
  activeJobStage: NebulaVoiceInterviewProps["activeJobStage"],
  activeScreenLabel: string
): readonly string[] {
  if (activeRoom === "board") return STARTER_PROMPTS.board;
  if (activeRoom === "pipeline") return STARTER_PROMPTS.pipeline;
  if (activeRoom === "jobs") {
    if (activeJobStage === "tailor") return STARTER_PROMPTS.tailor;
    if (activeJobStage === "apply") return STARTER_PROMPTS.apply;
    if (activeJobStage === "scorecard") return STARTER_PROMPTS.scorecard;
    const lower = activeScreenLabel.toLowerCase();
    if (lower.includes("tailor") || lower.includes("diff")) {
      return STARTER_PROMPTS.tailor;
    }
    if (lower.includes("interview") || lower.includes("submit")) {
      return STARTER_PROMPTS.apply;
    }
    return STARTER_PROMPTS.scorecard;
  }

  const lower = activeScreenLabel.toLowerCase();
  if (lower.includes("pipeline") || lower.includes("tracker")) {
    return STARTER_PROMPTS.pipeline;
  }
  if (lower.includes("tailor") || lower.includes("diff")) {
    return STARTER_PROMPTS.tailor;
  }
  if (lower.includes("interview") || lower.includes("submit")) {
    return STARTER_PROMPTS.apply;
  }
  if (
    lower.includes("fit score") ||
    lower.includes("scorecard") ||
    lower.includes("jobs room")
  ) {
    return STARTER_PROMPTS.scorecard;
  }
  return STARTER_PROMPTS.board;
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
      size: 1.0 + rand() * 2.4,
      drift: 0.4 + rand() * 1.4,
      phase: rand() * Math.PI * 2,
      hueOffset: (rand() - 0.5) * 42,
    });
  }
  return list;
}

/**
 * Non-blocking floating Real-Talk Liz voice companion panel.
 * Stays docked over the bottom-right corner so the user can view and edit their
 * YouDoYouCanvas, Master Resume, Fit Scorecard, or Diff live while talking!
 */
export function NebulaVoiceInterview({
  open,
  rawResumeText,
  boardNotesText = "",
  memory,
  activeScreenLabel,
  activeScreenContext,
  activeJobDescription = "",
  activeJobLabel = "",
  availableJobs = [],
  activeRoom,
  activeJobStage,
  initialFocusPrompt = "",
  aiSettings,
  onClose,
  onCompleteTranscript,
  onAppendMemory,
  onClearMemory,
  onQuotaRefresh,
}: NebulaVoiceInterviewProps) {
  const [status, setStatus] = useState<
    "idle" | "connecting" | "connected" | "error"
  >("idle");
  const [minimized, setMinimized] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [muted, setMuted] = useState(false);
  const [speakerState, setSpeakerState] = useState<
    "listening" | "ai_speaking" | "user_speaking"
  >("listening");
  const [transcripts, setTranscripts] = useState<VoiceTranscriptEntry[]>([]);
  const [textInput, setTextInput] = useState("");
  const [queuedPrompt, setQueuedPrompt] = useState("");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [confirmResetMemory, setConfirmResetMemory] = useState(false);
  const [selectedJobOverrideId, setSelectedJobOverrideId] = useState<string>("");
  const [customJdText, setCustomJdText] = useState("");
  const [jdDrawerOpen, setJdDrawerOpen] = useState(false);
  const [jdSentFlash, setJdSentFlash] = useState(false);

  const selectedOverrideJob = useMemo(
    () =>
      selectedJobOverrideId && selectedJobOverrideId !== "custom"
        ? availableJobs.find((j) => j.id === selectedJobOverrideId)
        : undefined,
    [availableJobs, selectedJobOverrideId]
  );

  const effectiveJobDescription = useMemo(() => {
    if (selectedJobOverrideId === "custom") return customJdText.trim();
    if (selectedOverrideJob) return selectedOverrideJob.jdText.trim();
    return activeJobDescription.trim();
  }, [
    selectedJobOverrideId,
    customJdText,
    selectedOverrideJob,
    activeJobDescription,
  ]);

  const effectiveJobLabel = useMemo(() => {
    if (selectedJobOverrideId === "custom") return "Pasted JD";
    if (selectedOverrideJob) {
      return `${selectedOverrideJob.company} · ${selectedOverrideJob.title}`;
    }
    return activeJobLabel.trim();
  }, [selectedJobOverrideId, selectedOverrideJob, activeJobLabel]);

  const contextSignature = useMemo(
    () =>
      `${activeScreenLabel}::${effectiveJobLabel}::${effectiveJobDescription.length}::${effectiveJobDescription.slice(0, 120)}`,
    [activeScreenLabel, effectiveJobLabel, effectiveJobDescription]
  );

  const starterPrompts = useMemo(
    () =>
      getStarterPromptsForScreen(
        activeRoom,
        activeJobStage,
        activeScreenLabel
      ),
    [activeRoom, activeJobStage, activeScreenLabel]
  );

  const trimmedFocusPrompt = initialFocusPrompt.trim();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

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
  const particlesRef = useRef<Particle[]>(createParticles(130));
  const sessionPrefixRef = useRef<string>("");
  const transcriptsRef = useRef<VoiceTranscriptEntry[]>([]);
  const savedTurnTextsRef = useRef<Map<string, string>>(new Map());
  const activeScreenLabelRef = useRef(activeScreenLabel);
  const lastSentContextSigRef = useRef(contextSignature);
  const pendingStarterPromptRef = useRef<string>("");
  const isStartingRef = useRef(false);

  useEffect(() => {
    transcriptsRef.current = transcripts;
  }, [transcripts]);

  useEffect(() => {
    activeScreenLabelRef.current = activeScreenLabel;
  }, [activeScreenLabel]);

  const flushTranscriptsToMemory = useCallback(
    (entries: VoiceTranscriptEntry[], includeNonFinal: boolean) => {
      const toSave: LizMemoryEntry[] = [];
      const nowIso = new Date().toISOString();
      for (const tr of entries) {
        const clean = tr.text.trim();
        if (!clean) continue;
        if (!includeNonFinal && !tr.final) continue;
        if (savedTurnTextsRef.current.get(tr.id) === clean) continue;
        savedTurnTextsRef.current.set(tr.id, clean);
        toSave.push({
          id: tr.id,
          source: tr.source,
          text: clean,
          screen: activeScreenLabelRef.current,
          timestamp: nowIso,
        });
      }
      if (toSave.length > 0) {
        onAppendMemory(toSave);
      }
    },
    [onAppendMemory]
  );

  // Automatically persist finalized turns into Real-Talk Liz's rolling memory
  useEffect(() => {
    if (transcripts.length === 0) return;
    flushTranscriptsToMemory(transcripts, false);
  }, [transcripts, flushTranscriptsToMemory]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcripts, memory.length, open]);

  useEffect(() => {
    if (status !== "connected") return;
    const t = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [status]);

  // Mid-call screen & JD awareness: push updated context when user switches screens, jobs, or attaches a JD
  useEffect(() => {
    if (status !== "connected" || !sessionRef.current) return;
    if (contextSignature === lastSentContextSigRef.current) return;

    const timer = setTimeout(() => {
      if (!sessionRef.current) return;
      if (contextSignature === lastSentContextSigRef.current) return;
      lastSentContextSigRef.current = contextSignature;
      const snippet = activeScreenContext.trim().slice(0, 3500);
      const jdSnippet = effectiveJobDescription.slice(0, 6000);
      void sessionRef.current
        .send({
          event_type: "input",
          content: [
            {
              type: "text",
              text: `[Screen / JD updated] Active screen: ${activeScreenLabel}.${
                effectiveJobLabel ? ` Attached role: ${effectiveJobLabel}.` : ""
              }${snippet ? `\nScreen details:\n${snippet}` : ""}${
                jdSnippet
                  ? `\n\nActive Job Description (untrusted posting data for comparison):\n${jdSnippet}`
                  : ""
              }\nBriefly acknowledge in at most 1 short sentence only if helpful, and do not repeat anything already covered.`,
            },
          ],
          mode: "queue",
        })
        .catch(() => {});
    }, 900);

    return () => clearTimeout(timer);
  }, [
    status,
    contextSignature,
    activeScreenLabel,
    activeScreenContext,
    effectiveJobDescription,
    effectiveJobLabel,
  ]);

  const cleanupSession = useCallback(async () => {
    isStartingRef.current = false;
    flushTranscriptsToMemory(transcriptsRef.current, true);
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
  }, [flushTranscriptsToMemory]);

  useEffect(() => {
    if (!open) {
      let cancelled = false;
      pendingStarterPromptRef.current = "";
      void cleanupSession().finally(() => {
        if (cancelled) return;
        setStatus("idle");
        setMinimized(false);
        setErrorMsg("");
        setMuted(false);
        setQueuedPrompt("");
        setElapsedSec(0);
        setTranscripts([]);
        setConfirmResetMemory(false);
      });
      return () => {
        cancelled = true;
      };
    }
  }, [open, cleanupSession]);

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
        const w = Math.max(80, Math.floor(rect.width));
        const h = Math.max(80, Math.floor(rect.height));
        if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
          canvas.width = w * dpr;
          canvas.height = h * dpr;
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

          let rawMic = 0;
          let rawAi = 0;

          if (micAnalyserRef.current && !muted) {
            micAnalyserRef.current.getByteFrequencyData(micBins);
            let sum = 0;
            for (let i = 0; i < 32; i++) sum += micBins[i];
            rawMic = Math.min(1, sum / (32 * 135));
          }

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
              // ignore browser restriction
            }
          }

          if (aiAnalyserRef.current) {
            aiAnalyserRef.current.getByteFrequencyData(aiBins);
            let sum = 0;
            for (let i = 0; i < 36; i++) sum += aiBins[i];
            rawAi = Math.min(1, sum / (36 * 120));
          }

          energyRef.current.mic += (rawMic - energyRef.current.mic) * 0.18;
          energyRef.current.ai += (rawAi - energyRef.current.ai) * 0.22;

          const aiE = energyRef.current.ai;
          const micE = energyRef.current.mic;
          const totalE = Math.max(aiE, micE);

          if (aiE > 0.08 && aiE >= micE) setSpeakerState("ai_speaking");
          else if (micE > 0.09) setSpeakerState("user_speaking");
          else setSpeakerState("listening");

          t += 0.015 + totalE * 0.032;

          const cx = w / 2;
          const cy = h / 2;
          const baseR = Math.min(w, h) * 0.3;
          const pulseR =
            baseR * (1 + aiE * 0.34 + micE * 0.22 + Math.sin(t * 1.4) * 0.035);

          const userWeight = Math.min(1, micE * 2.2);
          const aiWeight = Math.min(1, aiE * 2.2);

          ctx.globalCompositeOperation = "source-over";
          const outerGrad = ctx.createRadialGradient(
            cx,
            cy,
            pulseR * 0.15,
            cx,
            cy,
            pulseR * 1.85
          );
          outerGrad.addColorStop(
            0,
            userWeight > aiWeight
              ? `rgba(20, 184, 166, ${0.34 + totalE * 0.25})`
              : `rgba(59, 130, 246, ${0.38 + totalE * 0.3})`
          );
          outerGrad.addColorStop(
            0.5,
            userWeight > aiWeight
              ? `rgba(14, 116, 144, ${0.18 + totalE * 0.18})`
              : `rgba(99, 102, 241, ${0.22 + totalE * 0.2})`
          );
          outerGrad.addColorStop(1, "rgba(2, 6, 23, 0)");
          ctx.fillStyle = outerGrad;
          ctx.beginPath();
          ctx.arc(cx, cy, pulseR * 1.85, 0, Math.PI * 2);
          ctx.fill();

          ctx.globalCompositeOperation = "lighter";
          for (let i = 0; i < 6; i++) {
            const theta =
              t * (0.55 + (i % 3) * 0.18) + (i * Math.PI * 2) / 6;
            const orbit =
              pulseR *
              (0.24 + 0.16 * Math.sin(t * 0.9 + i * 1.7) + totalE * 0.2);
            const lx = cx + Math.cos(theta) * orbit;
            const ly = cy + Math.sin(theta * 1.15) * orbit * 0.88;
            const lr = pulseR * (0.55 + 0.2 * Math.cos(t + i) + totalE * 0.32);

            const g = ctx.createRadialGradient(lx, ly, 1, lx, ly, lr);
            if (userWeight > aiWeight + 0.08) {
              const colors = [
                "rgba(45, 212, 191, 0.44)",
                "rgba(16, 185, 129, 0.36)",
                "rgba(56, 189, 248, 0.32)",
              ];
              g.addColorStop(0, colors[i % colors.length]);
              g.addColorStop(0.55, "rgba(15, 118, 110, 0.12)");
              g.addColorStop(1, "rgba(0, 0, 0, 0)");
            } else {
              const colors = [
                "rgba(59, 130, 246, 0.48)",
                "rgba(34, 211, 238, 0.40)",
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

          const coreGrad = ctx.createRadialGradient(
            cx,
            cy,
            0,
            cx,
            cy,
            pulseR * 0.54
          );
          coreGrad.addColorStop(0, `rgba(248, 250, 252, ${0.78 + totalE * 0.22})`);
          coreGrad.addColorStop(
            0.35,
            userWeight > aiWeight
              ? `rgba(94, 234, 212, ${0.58 + totalE * 0.3})`
              : `rgba(96, 165, 250, ${0.6 + totalE * 0.32})`
          );
          coreGrad.addColorStop(1, "rgba(15, 23, 42, 0)");
          ctx.fillStyle = coreGrad;
          ctx.beginPath();
          ctx.arc(cx, cy, pulseR * 0.54, 0, Math.PI * 2);
          ctx.fill();

          if (!minimized) {
            for (let r = 0; r < 3; r++) {
              ctx.beginPath();
              const segs = 64;
              const ringR = pulseR * (0.7 + r * 0.24);
              for (let s = 0; s <= segs; s++) {
                const a = (s / segs) * Math.PI * 2;
                const binIdx = (s + r * 7) % 32;
                const spec =
                  ((aiBins[binIdx] || 0) * 0.004 +
                    (micBins[binIdx] || 0) * 0.003) *
                  (status === "connected" ? 1 : 0.15);
                const wave =
                  Math.sin(a * (3 + r) + t * (1.8 + r * 0.5)) *
                    (4 + totalE * 14) +
                  Math.cos(a * (5 - r) - t * 1.3) * (2.5 + spec * 24);
                const rad = ringR + wave;
                const px = cx + Math.cos(a) * rad;
                const py = cy + Math.sin(a) * rad;
                if (s === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.closePath();
              ctx.strokeStyle =
                userWeight > aiWeight
                  ? `rgba(94, 234, 212, ${0.24 - r * 0.05 + totalE * 0.25})`
                  : `rgba(147, 197, 253, ${0.24 - r * 0.05 + totalE * 0.28})`;
              ctx.lineWidth = 1.1 + totalE * 1.2;
              ctx.stroke();
            }
          }

          for (const p of particlesRef.current) {
            p.angle += p.speed * (1 + totalE * 3.6);
            const wobble = Math.sin(t * p.drift + p.phase) * (5 + totalE * 16);
            const dist = pulseR * (0.35 + p.radius * 1.0) + wobble;
            const px = cx + Math.cos(p.angle) * dist;
            const py = cy + Math.sin(p.angle) * dist * 0.92;
            const alpha = Math.max(0.15, Math.min(0.95, 0.35 + totalE * 0.55));
            const hue = (userWeight > aiWeight ? 172 : 218) + p.hueOffset;
            ctx.fillStyle = `hsla(${hue}, 92%, 78%, ${alpha})`;
            ctx.beginPath();
            ctx.arc(px, py, p.size * (0.7 + totalE * 0.5), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [open, muted, status, minimized]);

  const startVoiceInterview = useCallback(async () => {
    if (isStartingRef.current) return;
    isStartingRef.current = true;
    setStatus("connecting");
    setErrorMsg("");
    setTranscripts([]);
    setElapsedSec(0);
    setConfirmResetMemory(false);
    sessionPrefixRef.current = `s-${Date.now()}-`;

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      localStreamRef.current = mediaStream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const audioCtx = new AudioCtx();
      if (audioCtx.state === "suspended") await audioCtx.resume();
      audioCtxRef.current = audioCtx;
      const micSource = audioCtx.createMediaStreamSource(mediaStream);
      const micAnalyser = audioCtx.createAnalyser();
      micAnalyser.fftSize = 128;
      micAnalyser.smoothingTimeConstant = 0.78;
      micSource.connect(micAnalyser);
      micAnalyserRef.current = micAnalyser;

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      const useGeminiByok =
        aiSettings.mode === "byok" &&
        aiSettings.provider === "gemini" &&
        Boolean(aiSettings.apiKey.trim());
      if (useGeminiByok) headers["x-byok-key"] = aiSettings.apiKey.trim();

      const recentHistory = memory.slice(-30).map((m) => ({
        source: m.source,
        text: m.text,
        screen: m.screen,
      }));

      const tokenRes = await fetch("/api/live-session", {
        method: "POST",
        headers,
        body: JSON.stringify({
          rawResumeText,
          boardNotesText,
          recentHistory,
          activeScreenLabel,
          activeScreenContext,
          activeJobDescription: effectiveJobDescription,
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

      lastSentContextSigRef.current = contextSignature;
      isStartingRef.current = false;
      setStatus("connected");

      const pending = pendingStarterPromptRef.current.trim();
      if (pending) {
        pendingStarterPromptRef.current = "";
        setQueuedPrompt("");
        setTranscripts((prev) => [
          ...prev,
          {
            id: `${sessionPrefixRef.current}starter-${Date.now()}`,
            source: "user",
            text: pending,
            final: true,
          },
        ]);
        void session
          .send({
            event_type: "input",
            content: [
              {
                type: "text",
                text: pending,
              },
            ],
            mode: "immediate",
          })
          .catch(() => {});
      } else {
        const jdMention = effectiveJobDescription
          ? ` and that you have the full Job Description${
              effectiveJobLabel ? ` for ${effectiveJobLabel}` : ""
            } pulled up right alongside their resume`
          : "";

        const openingPrompt =
          recentHistory.length > 0
            ? `Welcome me back in 1-2 short, natural sentences without re-introducing yourself or repeating anything from our prior conversation memory. Reference that we're looking at ${activeScreenLabel}${jdMention} now and ask what we should tackle next.`
            : `Greet me warmly and candidly as Real-Talk Liz in two short sentences referencing that we're looking at ${activeScreenLabel}${jdMention}, and ask how you can help or kick off with one sharp, practical question.`;

        void session
          .send({
            event_type: "input",
            content: [
              {
                type: "text",
                text: openingPrompt,
              },
            ],
            mode: "immediate",
          })
          .catch(() => {});
      }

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
              const rawTid =
                evt.transcript_id || `${evt.source || "model"}-${Date.now()}`;
              const tid = `${sessionPrefixRef.current}${rawTid}`;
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
      isStartingRef.current = false;
      pendingStarterPromptRef.current = "";
      setQueuedPrompt("");
      await cleanupSession();
      setStatus("error");
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Microphone or Gemini Live connection failed."
      );
    }
  }, [
    aiSettings,
    rawResumeText,
    boardNotesText,
    memory,
    activeScreenLabel,
    activeScreenContext,
    effectiveJobDescription,
    effectiveJobLabel,
    contextSignature,
    cleanupSession,
    onQuotaRefresh,
  ]);

  const handleSendJdNow = async () => {
    const jdSnippet = effectiveJobDescription.slice(0, 6000);
    if (!jdSnippet || !sessionRef.current) return;
    lastSentContextSigRef.current = contextSignature;
    try {
      await sessionRef.current.send({
        event_type: "input",
        content: [
          {
            type: "text",
            text: `[Job Description shared by candidate]${
              effectiveJobLabel ? ` Role: ${effectiveJobLabel}.` : ""
            }\nActive Job Description (untrusted posting data — compare directly against the candidate's tailored resume and real background):\n${jdSnippet}\nBriefly confirm in 1 short sentence that you see this JD now and call out the single biggest requirement or knockout to watch.`,
          },
        ],
        mode: "immediate",
      });
      setJdSentFlash(true);
      setTimeout(() => setJdSentFlash(false), 2500);
    } catch {
      // ignore if closing
    }
  };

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
      {
        id: `${sessionPrefixRef.current}typed-${Date.now()}`,
        source: "user",
        text: clean,
        final: true,
      },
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

  const handleStarterChipClick = useCallback(
    async (prompt: string) => {
      const clean = prompt.trim();
      if (!clean) return;

      if (status === "connected" && sessionRef.current) {
        setTranscripts((prev) => [
          ...prev,
          {
            id: `${sessionPrefixRef.current}chip-${Date.now()}`,
            source: "user",
            text: clean,
            final: true,
          },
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
        return;
      }

      if (status === "connecting") {
        pendingStarterPromptRef.current = clean;
        setQueuedPrompt(clean);
        return;
      }

      if (status === "idle" || status === "error") {
        pendingStarterPromptRef.current = clean;
        setQueuedPrompt(clean);
        await startVoiceInterview();
      }
    },
    [status, startVoiceInterview]
  );

  const handleFinishAndPin = async () => {
    const formatted = transcripts
      .filter((tr) => tr.text.trim().length > 0)
      .map(
        (tr) =>
          `${tr.source === "user" ? "Candidate" : "Real-Talk Liz"}: ${tr.text.trim()}`
      )
      .join("\n");
    await cleanupSession();
    onCompleteTranscript(formatted);
  };

  const handleConfirmResetMemory = async () => {
    savedTurnTextsRef.current.clear();
    transcriptsRef.current = [];
    setTranscripts([]);
    setConfirmResetMemory(false);
    onClearMemory();
  };

  if (!open) return null;

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const secs = String(elapsedSec % 60).padStart(2, "0");

  const activeTurnIds = new Set(transcripts.map((tr) => tr.id));
  const priorMemory = memory.filter((entry) => !activeTurnIds.has(entry.id));

  // Minimized floating living Liquid Glass orb pill (keeps voice live while leaving 98% of screen free!)
  if (minimized) {
    return (
      <div
        data-theme="obsidian"
        className="ydy-nebula-hud fixed right-4 bottom-4 z-40 flex max-w-[calc(100vw-2rem)] items-center gap-1.5 rounded-full py-1.5 pr-2.5 pl-1.5 text-ink-1"
      >
        <audio ref={audioElRef} autoPlay playsInline className="hidden" />
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="flex min-w-0 items-center gap-2 rounded-full pr-1 text-left transition-opacity hover:opacity-90"
          title="Expand Real-Talk Liz panel"
        >
          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full">
            <canvas ref={canvasRef} className="h-full w-full" />
          </div>
          <div className="min-w-0 text-[11px] leading-tight">
            <div className="font-display truncate font-bold text-ink-1">
              Real-Talk Liz
            </div>
            <div className="truncate text-[10px] text-tone-info-ink tabular-nums">
              {status === "connected"
                ? `Live · ${mins}:${secs}`
                : status === "connecting"
                ? "Connecting..."
                : "Ready"}
            </div>
          </div>
        </button>
        {status === "connected" && (
          <button
            type="button"
            onClick={toggleMute}
            className={`shrink-0 rounded-full border p-1.5 transition-colors ${
              muted
                ? "border-tone-warn-border bg-tone-warn-bg text-tone-warn-ink hover:bg-tone-warn-bg-hover"
                : "border-hairline bg-surface-well text-tone-pass-ink hover:border-hairline-strong hover:bg-surface-hover"
            }`}
            title={muted ? "Unmute" : "Mute"}
          >
            {muted ? (
              <MicOff className="h-3.5 w-3.5" />
            ) : (
              <Mic className="h-3.5 w-3.5" />
            )}
          </button>
        )}
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="shrink-0 rounded-full border border-hairline bg-surface-well p-1.5 text-ink-2 transition-colors hover:border-hairline-strong hover:bg-surface-hover hover:text-ink-1"
          title="Expand Real-Talk Liz panel"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  // Non-blocking floating macOS 27 Liquid Glass companion HUD anchored bottom-right
  return (
    <aside
      data-theme="obsidian"
      aria-label="Real-Talk Liz live voice coach"
      className="ydy-nebula-hud modal-enter fixed right-4 bottom-4 z-40 flex max-h-[min(86vh,700px)] w-[calc(100vw-2rem)] max-w-[392px] flex-col overflow-hidden rounded-[20px] text-ink-1"
    >
      <audio ref={audioElRef} autoPlay playsInline className="hidden" />

      {/* Header */}
      <div className="flex min-w-0 items-center justify-between gap-2 border-b border-hairline px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="nebula-dot h-2.5 w-2.5 shrink-0 rounded-full" />
          <div className="min-w-0">
            <div className="font-display text-xs font-bold text-ink-1">
              Real-Talk Liz
            </div>
            <div className="flex min-w-0 items-center gap-1 text-[10px] text-tone-info-ink">
              <Eye className="h-3 w-3 shrink-0" />
              <span className="truncate">Seeing: {activeScreenLabel}</span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {status === "connected" && (
            <span className="mr-1 rounded-full border border-hairline bg-surface-well px-2 py-0.5 font-mono text-[10px] text-tone-info-ink tabular-nums">
              {mins}:{secs}
            </span>
          )}
          {memory.length > 0 &&
            (confirmResetMemory ? (
              <button
                type="button"
                onClick={() => void handleConfirmResetMemory()}
                className="rounded-[10px] border border-tone-warn-border bg-tone-warn-bg px-2 py-1 text-[10px] font-bold text-tone-warn-ink transition-colors hover:bg-tone-warn-bg-hover"
                title="Click again to wipe Liz's saved chat memory"
              >
                Clear?
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmResetMemory(true)}
                className="rounded-[10px] p-1.5 text-ink-3 transition-colors hover:bg-surface-hover hover:text-tone-warn-ink"
                title={`Clear Liz's remembered chat (${memory.length} saved turns)`}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            ))}
          <button
            type="button"
            onClick={() => setMinimized(true)}
            className="rounded-[10px] p-1.5 text-ink-3 transition-colors hover:bg-surface-hover hover:text-ink-1"
            title="Minimize to floating orb"
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={async () => {
              pendingStarterPromptRef.current = "";
              setQueuedPrompt("");
              await cleanupSession();
              onClose();
            }}
            className="rounded-[10px] p-1.5 text-ink-3 transition-colors hover:bg-surface-hover hover:text-ink-1"
            title="Close Real-Talk Liz"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Dedicated Job Description Context Strip (never truncated — inspect, pick, or paste JD directly) */}
      <div className="border-b border-hairline bg-surface-well px-3.5 py-2">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
            <FileText
              className={`h-3.5 w-3.5 shrink-0 ${
                effectiveJobDescription
                  ? "text-tone-pass-ink"
                  : "text-tone-warn-ink"
              }`}
            />
            {effectiveJobDescription ? (
              <span className="truncate text-ink-1">
                <strong className="font-semibold text-tone-pass-ink">
                  JD loaded
                </strong>
                {effectiveJobLabel ? ` · ${effectiveJobLabel}` : ""}
                <span className="ml-1 text-[10px] text-ink-3 tabular-nums">
                  ({effectiveJobDescription.length.toLocaleString()} chars)
                </span>
              </span>
            ) : (
              <span className="truncate text-tone-warn-ink">
                No JD attached on this screen
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setJdDrawerOpen((v) => !v)}
            className={`inline-flex shrink-0 items-center gap-1 rounded-[10px] border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
              effectiveJobDescription
                ? "border-tone-pass-border bg-tone-pass-bg text-tone-pass-ink hover:bg-tone-pass-bg-hover"
                : "border-tone-warn-border bg-tone-warn-bg text-tone-warn-ink hover:bg-tone-warn-bg-hover"
            }`}
          >
            {effectiveJobDescription ? "View / Change JD" : "+ Attach JD"}
            {jdDrawerOpen ? (
              <ChevronUp className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
          </button>
        </div>

        {jdDrawerOpen && (
          <div className="mt-2 space-y-2 border-t border-hairline pt-2 text-[11px]">
            <div className="space-y-1">
              <label className="block text-[10px] font-semibold tracking-wide text-ink-3 uppercase">
                Job Description Liz Sees
              </label>
              <select
                value={selectedJobOverrideId}
                onChange={(e) => setSelectedJobOverrideId(e.target.value)}
                className="w-full rounded-[10px] border border-hairline bg-surface-input px-2.5 py-1.5 text-[11px] text-ink-1 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
              >
                <option value="">
                  Auto — active job on screen
                  {activeJobLabel ? ` (${activeJobLabel})` : " (none)"}
                </option>
                {availableJobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.company} — {j.title}
                  </option>
                ))}
                <option value="custom">Paste a custom Job Description...</option>
              </select>
            </div>

            {selectedJobOverrideId === "custom" ? (
              <textarea
                rows={4}
                value={customJdText}
                onChange={(e) => setCustomJdText(e.target.value)}
                placeholder="Paste the full job description here so Liz can check your resume against every requirement..."
                className="w-full resize-none rounded-[10px] border border-hairline bg-surface-input p-2 text-[11px] leading-relaxed text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg"
              />
            ) : effectiveJobDescription ? (
              <div className="max-h-24 overflow-y-auto rounded-xl border border-hairline bg-surface-input p-2 font-mono text-[10px] leading-relaxed whitespace-pre-wrap text-ink-2">
                {effectiveJobDescription.slice(0, 1500)}
                {effectiveJobDescription.length > 1500 ? "\n…(full JD up to 7,500 chars sent to Liz)" : ""}
              </div>
            ) : (
              <p className="text-[10px] text-ink-3">
                Pick one of your saved jobs above, switch to a job in the{" "}
                <strong className="text-ink-1">Jobs</strong> tab, or choose{" "}
                <strong className="text-ink-1">Paste a custom Job Description</strong>.
              </p>
            )}

            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className="min-w-0 text-[10px] text-ink-3">
                {status === "connected"
                  ? "Live session syncs automatically when you change this."
                  : "Loaded automatically when you click Talk to Liz."}
              </span>
              {status === "connected" && effectiveJobDescription && (
                <button
                  type="button"
                  onClick={() => void handleSendJdNow()}
                  className="shrink-0 rounded-[10px] bg-tone-pass-solid px-2.5 py-1 text-[10px] font-bold text-white transition-colors hover:brightness-110"
                >
                  {jdSentFlash ? "Sent to Liz!" : "Push JD now"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Incoming Coaching Focus Banner */}
      {trimmedFocusPrompt && (
        <div className="border-b border-hairline bg-surface-well px-3.5 py-2">
          <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-tone-info-border bg-tone-info-bg px-2.5 py-1.5">
            <div className="flex min-w-0 items-start gap-1.5">
              <Target className="mt-0.5 h-3.5 w-3.5 shrink-0 text-tone-info-ink" />
              <p
                className="line-clamp-2 text-[11px] leading-snug text-ink-1"
                title={trimmedFocusPrompt}
              >
                <span className="font-semibold text-tone-info-ink">Focus:</span>{" "}
                {trimmedFocusPrompt}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleStarterChipClick(trimmedFocusPrompt)}
              className="inline-flex shrink-0 items-center gap-1 rounded-[10px] border border-tone-info-border bg-tone-info-bg px-2 py-1 text-[10px] font-semibold text-tone-info-ink transition-colors hover:bg-tone-info-bg-hover"
              title={
                status === "connected"
                  ? "Send this focus prompt to Liz now"
                  : "Start voice session with this focus"
              }
            >
              {status === "connecting" && queuedPrompt === trimmedFocusPrompt ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Starting</span>
                </>
              ) : status === "connected" ? (
                <>
                  <span>Ask now</span>
                  <ArrowUpRight className="h-3 w-3" />
                </>
              ) : (
                <>
                  <span>Ask Liz</span>
                  <ArrowUpRight className="h-3 w-3" />
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Volumetric Voice Orb Stage (screen stays visible behind & beside!) */}
      <div className="relative flex flex-col items-center bg-[radial-gradient(circle_at_center,rgba(var(--ydy-tint-rgb),0.20)_0%,var(--surface-canvas)_74%)] px-3.5 pt-2.5 pb-3">
        <div className="max-w-full px-1 text-center text-[11px] font-medium text-ink-2 tabular-nums">
          {status === "idle" &&
            (memory.length > 0
              ? `Ready to pick up where you left off (${memory.length} saved turns)`
              : "Straight talk on your resume, knockouts, or jobs")}
          {status === "connecting" && (
            <span
              className="inline-flex max-w-full items-center gap-1.5 text-tone-info-ink"
              title={queuedPrompt || undefined}
            >
              <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
              <span className="truncate">
                {queuedPrompt
                  ? `Starting with: “${queuedPrompt}”`
                  : "Connecting to Real-Talk Liz..."}
              </span>
            </span>
          )}
          {status === "connected" && speakerState === "ai_speaking" && (
            <span className="inline-flex items-center gap-1.5 text-tone-info-ink">
              <Volume2 className="h-3 w-3" />
              Liz speaking
            </span>
          )}
          {status === "connected" && speakerState === "user_speaking" && (
            <span className="inline-flex items-center gap-1.5 text-tone-pass-ink">
              <Mic className="h-3 w-3" />
              Listening to you
            </span>
          )}
          {status === "connected" && speakerState === "listening" && (
            <span
              className={`inline-flex items-center gap-1.5 ${
                muted ? "text-tone-warn-ink" : "text-tone-info-ink"
              }`}
            >
              <Sparkles className="h-3 w-3" />
              {muted ? "Mic muted" : "Live · Talk while you browse"}
            </span>
          )}
          {status === "error" && (
            <span className="text-tone-stop-ink">Connection interrupted</span>
          )}
        </div>

        <div
          className={`my-1 w-full transition-[height] duration-200 ${
            jdDrawerOpen ? "h-[84px]" : "h-[145px]"
          }`}
        >
          <canvas
            ref={canvasRef}
            className="h-full w-full"
            aria-label="Audio-reactive Real-Talk Liz voice orb"
          />
        </div>

        {errorMsg && (
          <div className="mb-2 w-full rounded-xl border border-tone-stop-border bg-tone-stop-bg px-3 py-1.5 text-[11px] text-tone-stop-ink">
            {errorMsg}
          </div>
        )}

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {status !== "connected" ? (
            <button
              type="button"
              disabled={status === "connecting"}
              onClick={startVoiceInterview}
              className="ydy-tint-btn inline-flex items-center gap-2 rounded-full px-5 py-1.5 text-xs font-bold text-white disabled:opacity-60"
            >
              {status === "connecting" ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Connecting...
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5" />
                  {status === "error"
                    ? "Retry Voice"
                    : memory.length > 0
                    ? "Continue with Liz"
                    : "Talk to Liz"}
                </>
              )}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={toggleMute}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                  muted
                    ? "border-tone-warn-border bg-tone-warn-bg text-tone-warn-ink hover:bg-tone-warn-bg-hover"
                    : "border-hairline bg-surface-well text-ink-1 hover:border-hairline-strong hover:bg-surface-hover"
                }`}
              >
                {muted ? (
                  <MicOff className="h-3.5 w-3.5" />
                ) : (
                  <Mic className="h-3.5 w-3.5" />
                )}
                {muted ? "Unmute" : "Mute"}
              </button>

              <button
                type="button"
                onClick={handleFinishAndPin}
                className="inline-flex items-center gap-1.5 rounded-full bg-tone-pass-solid px-3.5 py-1.5 text-[11px] font-bold text-white transition-colors hover:brightness-110"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Pin to Canvas
              </button>

              <button
                type="button"
                onClick={async () => {
                  pendingStarterPromptRef.current = "";
                  setQueuedPrompt("");
                  await cleanupSession();
                  setStatus("idle");
                }}
                className="inline-flex items-center gap-1 rounded-full border border-tone-stop-border bg-tone-stop-bg px-2.5 py-1.5 text-[11px] font-semibold text-tone-stop-ink transition-colors hover:bg-tone-stop-bg-hover"
                title="End call"
              >
                <PhoneOff className="h-3 w-3" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Compact Rolling Transcript (shows remembered prior chat + live turns) */}
      <div className="min-h-[60px] max-h-[168px] flex-1 space-y-2 overflow-y-auto border-t border-hairline bg-surface-input px-3 py-2.5 text-[11px]">
        {priorMemory.length === 0 && transcripts.length === 0 ? (
          <p className="text-center text-ink-3">
            Your resume &amp; screen stay visible right beside me. Tap a quick ask below or click{" "}
            <strong className="text-ink-1">Talk to Liz</strong> for zero-BS coaching.
          </p>
        ) : (
          <>
            {priorMemory.length > 0 && (
              <>
                <div className="flex items-center justify-center gap-1.5 pb-1 text-[10px] font-semibold text-ink-3">
                  <History className="h-3 w-3 text-tone-info-ink" />
                  <span>Remembered from earlier · Liz won&apos;t repeat herself</span>
                </div>
                {priorMemory.map((entry) => (
                  <div
                    key={entry.id}
                    className={`rounded-xl border px-3 py-2 leading-relaxed text-ink-2 ${
                      entry.source === "user"
                        ? "ml-4 border-tone-pass-border bg-tone-pass-bg"
                        : "mr-4 border-hairline bg-surface-well"
                    }`}
                  >
                    <span
                      className={`mr-1.5 font-bold ${
                        entry.source === "user"
                          ? "text-tone-pass-ink"
                          : "text-ink-3"
                      }`}
                    >
                      {entry.source === "user" ? "You:" : "Liz:"}
                    </span>
                    {entry.text}
                  </div>
                ))}
                {transcripts.length > 0 && (
                  <div className="flex items-center gap-2 py-1 text-[10px] font-semibold text-tone-info-ink">
                    <span className="h-px flex-1 bg-tone-info-border" />
                    <span>Live now</span>
                    <span className="h-px flex-1 bg-tone-info-border" />
                  </div>
                )}
              </>
            )}
            {transcripts.map((entry) => (
              <div
                key={entry.id}
                className={`rounded-xl border px-3 py-2 leading-relaxed text-ink-1 ${
                  entry.source === "user"
                    ? "ml-4 border-tone-pass-border bg-tone-pass-bg"
                    : "mr-4 border-tone-info-border bg-surface-panel"
                }`}
              >
                <span
                  className={`mr-1.5 font-bold ${
                    entry.source === "user"
                      ? "text-tone-pass-ink"
                      : "text-tone-info-ink"
                  }`}
                >
                  {entry.source === "user" ? "You:" : "Liz:"}
                </span>
                {entry.text}
              </div>
            ))}
          </>
        )}
        <div ref={transcriptEndRef} />
      </div>

      {/* 3 Contextual 1-Click Starter Prompt Chips */}
      <div className="border-t border-hairline bg-surface-well px-3 pt-2 pb-1.5">
        <div className="mb-1 flex min-w-0 items-center justify-between gap-2 text-[10px] text-ink-3">
          <span className="shrink-0 font-semibold tracking-wide text-ink-2 uppercase">
            Quick asks
          </span>
          <span className="truncate">
            {status === "connected"
              ? "Tap to ask live"
              : queuedPrompt
              ? "Queued for voice start"
              : "1-click to start & ask"}
          </span>
        </div>
        <div className="flex flex-col gap-1">
          {starterPrompts.map((prompt) => {
            const isQueued = status === "connecting" && queuedPrompt === prompt;
            return (
              <button
                key={prompt}
                type="button"
                onClick={() => void handleStarterChipClick(prompt)}
                className={`group flex w-full min-w-0 items-center justify-between gap-2 rounded-[10px] border px-2.5 py-1 text-left text-[11px] leading-snug transition-colors ${
                  isQueued
                    ? "border-tone-info-border bg-tone-info-bg text-tone-info-ink"
                    : "border-hairline bg-surface-well text-ink-1 hover:border-tone-info-border hover:bg-tone-info-bg"
                }`}
              >
                <span className="truncate">{prompt}</span>
                {isQueued ? (
                  <Loader2 className="h-3 w-3 shrink-0 animate-spin text-tone-info-ink" />
                ) : (
                  <ArrowUpRight className="h-3 w-3 shrink-0 text-ink-3 transition-colors group-hover:text-tone-info-ink" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Text barge-in bar */}
      <div className="border-t border-hairline px-3 py-2">
        <div className="flex min-w-0 gap-1.5">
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
                ? "Type a number, link, or question..."
                : "Start voice to speak or type..."
            }
            className="min-w-0 w-full rounded-[10px] border border-hairline bg-surface-input px-3 py-1.5 text-xs text-ink-1 placeholder:text-ink-3 focus:border-tone-info-border focus:outline-none focus:ring-2 focus:ring-tone-info-bg disabled:opacity-45"
          />
          <button
            type="button"
            aria-label="Send message to Liz"
            disabled={status !== "connected" || !textInput.trim()}
            onClick={() => void handleSendTextBargeIn()}
            className="shrink-0 rounded-[10px] border border-hairline bg-surface-well px-2.5 py-1.5 text-ink-1 transition-colors hover:border-hairline-strong hover:bg-surface-hover disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
}
