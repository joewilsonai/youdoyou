"use client";

import { useEffect, useRef, useState } from "react";
import { beginVoice, voiceOptions, type VoiceInput, type VoiceOptions } from "@/lib/spill-voice-client";
import styles from "./SpillVoice.module.css";

type Props=VoiceInput & { hints?:string[]; onTranscript:(text:string)=>void; onActive:(active:boolean)=>void };

export function SpillVoice({name,master,job,hints,onTranscript,onActive}:Props) {
  const [options,setOptions]=useState<VoiceOptions|null>(null);
  const [active,setActive]=useState(false);
  const [caption,setCaption]=useState("");
  const [error,setError]=useState("");
  const session=useRef<ReturnType<typeof beginVoice>|null>(null);
  const face=useRef<SVGSVGElement>(null);
  const callbacks=useRef({onTranscript,onActive});
  const sample=options?.mode==="sample";
  useEffect(()=>{callbacks.current={onTranscript,onActive};},[onTranscript,onActive]);
  // The background résumé review can finish mid-call. Each new call reads
  // the current props, while an active conversation keeps its own snapshot.
  useEffect(()=>{
    const controller=new AbortController();
    const cancel=()=>session.current?.cancel();
    window.addEventListener("pagehide",cancel);
    window.addEventListener("youdoyou:disconnect",cancel);
    voiceOptions(controller.signal).then(result=>{
      if (!controller.signal.aborted) setOptions(result);
    }).catch(()=>{});
    return ()=>{
      controller.abort();
      window.removeEventListener("pagehide",cancel);
      window.removeEventListener("youdoyou:disconnect",cancel);
      cancel();
    };
  },[]);

  function toggle() {
    if (session.current) return session.current.hang();
    if (!options) return;
    setError("");
    setCaption(sample?"Starting the sample…":"Opening your microphone…");
    setActive(true);
    callbacks.current.onActive(true);
    const context=hints?.length?master+"\nOptional questions from the résumé review (unverified topics only)\n"+hints.slice(0,3).join("\n"):master;
    session.current=beginVoice(options,{name,master:context,job},{
      volume(level){
        face.current?.style.setProperty("--open",level.toFixed(2));
        face.current?.classList.toggle(styles.says,level>0.05);
      },
      caption:setCaption,
      done(text,message,unavailable){
        session.current=null;
        face.current?.classList.remove(styles.says);
        if (unavailable) setOptions(null);
        setActive(false);
        setCaption("");
        setError(message || "");
        if (text) callbacks.current.onTranscript(text);
        callbacks.current.onActive(false);
      },
    });
  }

  const typed = "You’ve done more than you remember. Type whatever comes to mind, in any order.";
  if (!options) return <>
    <p>{typed}</p>
    {error && <p role="alert">{error}</p>}
  </>;

  return <>
    {!active && <p>{sample ? typed : "You’ve done more than you remember. Talk for ten minutes and it comes back."}</p>}
    <div className={styles.container} data-active={active}>
    <svg ref={face} aria-hidden="true" className={styles.face} viewBox="0 0 128 128">
      <g>
        <path d="M38 12H76L106 42V100a16 16 0 0 1-16 16H38a16 16 0 0 1-16-16V28a16 16 0 0 1 16-16Z" fill="#FFC629"/>
        <path d="M76 12L106 42H88a12 12 0 0 1-12-12Z" fill="#E59A00"/>
        <path d="M37 56v8a10 10 0 0 0 20 0v-8M71 56v8a10 10 0 0 0 20 0v-8" fill="none" stroke="#101A33" strokeWidth="8" strokeLinecap="round"/>
        <path className={styles.smile} d="M54 90q10 8 20 0" fill="none" stroke="#101A33" strokeWidth="8" strokeLinecap="round"/>
        <path className={styles.mouth} d="M49 85q15 5 30 0q3-1 3 2.5a18 17 0 0 1-36 0q0-3.5 3-2.5Z" fill="#101A33"/>
      </g>
    </svg>
    <p role="status">{active ? caption : sample ? "Hear a fictional welder’s example. Your microphone stays off."
      : `You’ll be talking to AI. OpenAI receives your voice and résumé${job ? " and the job posting" : ""}. You decide what stays.`}</p>
    <button type="button" className={styles.button} onClick={toggle}>
      {active ? (sample?"Stop sample":"Hang up") : sample?"Play sample":"Talk to Spill It"}
    </button>
    {error && <p role="alert">{error}</p>}
    </div>
  </>;
}
