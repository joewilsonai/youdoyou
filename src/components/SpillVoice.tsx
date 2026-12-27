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
  },[name,master,job]);

  function toggle() {
    if (session.current) return session.current.hang();
    if (!options) return;
    setError("");
    setCaption(sample?"Starting the sample…":"Opening your microphone…");
    setActive(true);
    callbacks.current.onActive(true);
    const context=hints?.length?master+"\nOptional topics from the résumé review. Let the applicant lead.\n"+hints.slice(0,3).join("\n"):master;
    session.current=beginVoice(options,{name,master:context,job},{
      volume(level){
        face.current?.style.setProperty("--open",level.toFixed(2));
        face.current?.classList.toggle(styles.says,level>0.05);
      },
      caption:setCaption,
      done(text,message){
        session.current=null;
        face.current?.classList.remove(styles.says);
        setActive(false);
        setCaption("");
        setError(message || "");
        if (text) callbacks.current.onTranscript(text);
        callbacks.current.onActive(false);
      },
    });
  }

  return <div className={styles.container} data-active={active}>
    <svg ref={face} aria-hidden="true" className={styles.face} viewBox="0 0 128 128">
      <g>
        <path d="M38 12H76L106 42V100a16 16 0 0 1-16 16H38a16 16 0 0 1-16-16V28a16 16 0 0 1 16-16Z" fill="#FFC629"/>
        <path d="M76 12L106 42H88a12 12 0 0 1-12-12Z" fill="#E59A00"/>
        <path d="M37 56v8a10 10 0 0 0 20 0v-8M71 56v8a10 10 0 0 0 20 0v-8" fill="none" stroke="#101A33" strokeWidth="8" strokeLinecap="round"/>
        <path className={styles.smile} d="M54 90q10 8 20 0" fill="none" stroke="#101A33" strokeWidth="8" strokeLinecap="round"/>
        <path className={styles.mouth} d="M49 85q15 5 30 0q3-1 3 2.5a18 17 0 0 1-36 0q0-3.5 3-2.5Z" fill="#101A33"/>
      </g>
    </svg>
    <p role="status">{active ? caption : !options ? "Voice is paused. Type your notes below."
      : sample ? "Hear a fictional welder’s example. Your microphone stays off."
      : "Talk to an AI. Your voice, résumé and job go to OpenAI. You choose what stays."}</p>
    {options && <button type="button" className={styles.button} onClick={toggle}>
      {active ? (sample?"Stop sample":"Hang up") : sample?"Play sample":"Talk to Spill It"}
    </button>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
