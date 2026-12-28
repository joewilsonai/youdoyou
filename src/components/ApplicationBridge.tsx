"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  acceptedMessage, nextApplication, preparePacket, readAnswers, recordApproval,
  removeAnswer, saveAnswer, saveProgress, targetFor, type Review,
} from "@/lib/application-handoff";
import type { ApplicationWorkspace, MasterResume } from "@/lib/types";

interface Props {
  owner: string;
  version: string;
  master: MasterResume;
  workspaces: ApplicationWorkspace[];
  active: ApplicationWorkspace | null;
  review: Review | null;
  post: (type: string, payload: Record<string, unknown>) => void;
  notify: (kind: "ok" | "error", message: string) => void;
}
type Reminder = Awaited<ReturnType<typeof nextApplication>>;
const packetType = "YOUDOYOU_WEB_SET_APPLY_PACKET";

// This component stays mounted across room changes, but only inside an authenticated private build.
function useApplicationBridge({ owner, version, master, workspaces, active, review, post, notify }: Props) {
  const target = active && review && review.workspaceId === active.id && review.master === master &&
    review.tailored === active.tailored ? targetFor(active)?.url : undefined;
  const [ready, setReady] = useState(false);
  const [reminder, setReminder] = useState<Reminder>(null);
  const [answers, setAnswers] = useState(() => readAnswers(owner));
  const [revision, refresh] = useState(0);
  const [status, setStatus] = useState<"idle" | "preparing" | "waiting" | "shared">("idle");
  const flight = useRef<AbortController | null>(null);
  const sent = useRef<{ id: string; confirmed: boolean } | null>(null);
  const paired = useRef(false);

  // Only the original reviewed render may publish the asynchronously generated file.
  useLayoutEffect(() => {
    return () => {
      flight.current?.abort();
      flight.current = null;
      if (sent.current) post(packetType, { packet: null });
      sent.current = null;
      setStatus("idle");
    };
  }, [active?.id, master, review, target, owner, post]);

  useEffect(() => {
    if (target && active && review) {
      void recordApproval(owner, master, active, review).catch(() => {
        notify("error", "Couldn’t remember this application on this device.");
      });
    }
  }, [owner, target, master, active, review, notify]);

  useEffect(() => {
    if (target) return;
    let cancelled = false;
    const update = () => refresh(n => n + 1);
    const now = new Date();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timer = setTimeout(update, tomorrow.getTime() - now.getTime() + 100);
    window.addEventListener("focus", update);
    void nextApplication(owner, master, workspaces, now).then(next => {
      if (!cancelled) setReminder(next);
    }).catch(() => { if (!cancelled) setReminder(null); });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener("focus", update);
    };
  }, [master, owner, workspaces, target, revision]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const msg = acceptedMessage(event, owner, version);
      if (!msg) return;
      const handshake = msg.type === "YOUDOYOU_EXT_READY";
      if (handshake) {
        paired.current = true;
        setReady(true);
        // A returning tab may recover progress, never permission to use an old packet.
        if (msg.applyPacket && !sent.current) post(packetType, { packet: null });
      }
      if (!paired.current) return;
      if (msg.type === "YOUDOYOU_EXT_APPLY_PACKET") {
        if (!sent.current) return;
        if (msg.ok === true && msg.applyPacket?.workspaceId === sent.current.id) {
          sent.current.confirmed = true;
          setStatus("shared");
        } else if (msg.ok === false || msg.applyPacket === null) {
          sent.current = null;
          setStatus("idle");
          notify("error", "The side panel didn’t receive your resume. Try again.");
        }
        return;
      }
      if (msg.type === "YOUDOYOU_EXT_SAVE_ANSWER") {
        if (!sent.current?.confirmed || msg.workspaceId !== sent.current.id || msg.answerSource !== "user") return;
        if (saveAnswer(owner, { question: msg.question, answer: msg.answer, source: msg.answerSource })) {
          setAnswers(readAnswers(owner));
          notify("ok", "Saved your answer on this device.");
        } else notify("error", "This answer couldn’t be saved. Keep it on the application page.");
        return;
      }
      const progress = handshake ? msg.applicationProgress : msg;
      if (!progress || (!handshake && (!sent.current?.confirmed || progress.workspaceId !== sent.current.id))) return;
      const ws = workspaces.find(item => item.id === progress.workspaceId);
      if (!ws) return;
      void saveProgress(owner, master, ws, progress).then(saved => {
        if (saved) refresh(n => n + 1);
      }).catch(() => notify("error", "Couldn’t remember the last application page."));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [master, owner, version, workspaces, notify, post]);

  function revoke() {
    flight.current?.abort();
    flight.current = null;
    if (sent.current) post(packetType, { packet: null });
    sent.current = null;
    setStatus("idle");
  }

  useEffect(() => {
    if (status !== "waiting") return;
    const timer = setTimeout(() => {
      post(packetType, { packet: null });
      sent.current = null;
      setStatus("idle");
      notify("error", "The side panel didn’t respond. Open it and try again.");
    }, 10000);
    return () => clearTimeout(timer);
  }, [notify, status, post]);

  async function share() {
    if (!active || !target || !paired.current || !review || flight.current || sent.current) return;
    const controller = new AbortController();
    flight.current = controller;
    setStatus("preparing");
    try {
      const packet = await preparePacket(owner, master, active, review);
      if (controller.signal.aborted) return;
      if (!packet || !await recordApproval(owner, master, active, review, new Date(), true)) {
        throw new Error("Unavailable");
      }
      if (controller.signal.aborted) return;
      sent.current = { id: active.id, confirmed: false };
      setStatus("waiting");
      post(packetType, { packet });
    } catch {
      if (controller.signal.aborted) return;
      sent.current = null;
      notify("error", "Couldn’t share this resume. Check your details and try downloading Word instead.");
      setStatus("idle");
    } finally {
      if (flight.current === controller) flight.current = null;
    }
  }

  function forget(question: string) {
    if (!removeAnswer(owner, question)) {
      notify("error", "Couldn’t remove this answer from this device.");
      return;
    }
    revoke();
    setAnswers(readAnswers(owner));
  }
  return { ready, target, reminder, status, answers, share, revoke, forget };
}

export function ApplicationBridge(props: Props) {
  const { ready, target, reminder, status, answers, share, revoke, forget } = useApplicationBridge(props);
  if (props.review) {
    if (!ready || !target) return null;
    return (
      <section className="flow-fold mb-5" aria-label="Application side panel">
        <div className="flow-between">
          <p role="status" className="flow-note">
            {status === "shared" ? "Open this application and review the page in the side panel. You decide what to fill."
              : "Share this Word resume, contact details and saved answers with the side panel for " +
              new URL(target).hostname + ". You review each page and submit it yourself."}
          </p>
          {status === "shared" ? (
            <button className="flow-button" type="button" onClick={revoke}>Stop sharing</button>
          ) : (
            <button className="flow-button" type="button" disabled={status !== "idle"} onClick={() => void share()}>
              {status === "preparing" ? "Preparing…" : status === "waiting" ? "Connecting…" : "Share with side panel"}
            </button>
          )}
        </div>
        {!!answers.length && <details className="mt-3">
          <summary>Answers saved on this device ({answers.length})</summary>
          {answers.map(({ question, answer }) => (
            <div key={question} className="flow-between mt-3">
              <div className="min-w-0 break-words"><strong>{question}</strong><p>{answer}</p></div>
              <button type="button" className="flow-button" onClick={() => forget(question)}>Forget answer</button>
            </div>
          ))}
        </details>}
      </section>
    );
  }
  if (!reminder || !props.workspaces.includes(reminder.ws)) return null;
  return (
    <aside className="flow-between mb-5 rounded-2xl border border-hairline p-4">
      <div>
        <strong>{reminder.ws.job.title} at {reminder.ws.job.company}</strong>
        <p className="flow-note">{reminder.step ? "Last reviewed · " + reminder.step + " · " : ""}{new URL(reminder.url).hostname}</p>
      </div>
      <a className="flow-button" href={reminder.url} target="_blank" rel="noopener noreferrer">Finish this one</a>
    </aside>
  );
}
