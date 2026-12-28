import { openMicrophone } from "./liz-session";

export type VoiceOptions = { mode:"paid"|"sample"; owner:string; ws:string };
export type VoiceInput = { name:string; master:string; job:string };
type Events = {
  caption:(text:string)=>void;
  volume:(level:number)=>void;
  done:(text:string,error?:string,unavailable?:boolean)=>void;
};

// Capture audio only, in 100 ms frames. No document, user or AI text enters
// the worklet. Keep capture isolated from the playback channel.
const captureCode = `registerProcessor("spill",class extends AudioWorkletProcessor{
  constructor(){super();this.samples=new Int16Array(2400);this.count=0}
  process(inputs){
    const channel=inputs[0][0];
    if(channel)for(const x of channel){
      this.samples[this.count++]=Math.max(-1,Math.min(1,x))*32767;
      if(this.count===2400){this.port.postMessage(this.samples);this.count=0}
    }
    return true;
  }
})`;

const request:RequestInit={cache:"no-store",credentials:"same-origin",redirect:"error",mode:"same-origin"};
export async function voiceOptions(signal:AbortSignal):Promise<VoiceOptions|null> {
  const response=await fetch("/api/spill-voice",{...request,signal});
  if (!response.ok) return null;
  const data=await response.json();
  if (typeof data?.owner!=="string" || typeof data.ws!=="string") return null;
  if (data.mode==="sample" && location.hostname==="127.0.0.1" && /^ws:\/\/127\.0\.0\.1:\d{1,5}$/.test(data.ws)) return data;
  if (data.mode==="paid" && location.protocol==="https:" && data.ws==="wss://"+location.host) return data;
  return null;
}

export function beginVoice(options:VoiceOptions, input:VoiceInput, events:Events) {
  const controller=new AbortController(), { signal }=controller;
  const sample=options.mode==="sample";
  let socket:WebSocket|undefined, ctx:AudioContext|undefined, mic:MediaStream|undefined;
  let frame=0, next=0, ready=false, requested=false;
  let transcript="", assistant="";
  let settling:ReturnType<typeof setTimeout>|undefined;
  const failed="That didn’t connect. You can still type your notes.";
  const timeout=setTimeout(()=>stop("That took too long. Try again or type your notes."),30_000);
  function stop(error?:string,reason?:"discard"|"unavailable") {
    if (signal.aborted) return;
    clearTimeout(timeout);
    clearTimeout(settling);
    cancelAnimationFrame(frame);
    controller.abort(); // also stops a microphone opened after cancellation
    if (!settling && socket?.readyState===WebSocket.OPEN) socket.send("hang");
    socket?.close();
    if (ctx && ctx.state!=="closed") void ctx.close().catch(()=>{});
    const words=reason==="discard" || sample ? "" : transcript.trim();
    transcript="";
    assistant="";
    events.done(words,error,reason==="unavailable");
  }
  async function prepare() {
    const audio=ctx=new AudioContext({sampleRate:24000});
    await audio.resume();
    if (signal.aborted) return;
    if (!sample) {
      const url=URL.createObjectURL(new Blob([captureCode],{type:"text/javascript"}));
      try { await audio.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
      mic=await openMicrophone(signal,()=>navigator.mediaDevices.getUserMedia({
        audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}, video:false,
      }));
      if (!mic || signal.aborted) return;
      mic.getAudioTracks()[0]?.addEventListener("ended",()=>stop("Your microphone disconnected."),{signal});
      const capture=new AudioWorkletNode(audio,"spill");
      audio.createMediaStreamSource(mic).connect(capture);
      const muted=audio.createGain();
      muted.gain.value=0;
      capture.connect(muted).connect(audio.destination);
      capture.port.onmessage=event=>{
        if (!ready || settling || signal.aborted || socket?.readyState!==WebSocket.OPEN) return;
        if (socket.bufferedAmount>96_000) return stop("The connection is slow. Try again when it settles.");
        socket.send(event.data.buffer);
      };
      signal.addEventListener("abort",()=>capture.port.close(),{once:true});
    }
    const analyser=audio.createAnalyser();
    analyser.connect(audio.destination);
    const samples=new Float32Array(256);
    function mouth(){
      if (signal.aborted) return;
      analyser.getFloatTimeDomainData(samples);
      let power=0;
      for (const x of samples) power+=x*x;
      events.volume(Math.min(1,Math.sqrt(power/samples.length)*7));
      frame=requestAnimationFrame(mouth);
    }
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) mouth();
    const ws=socket=new WebSocket(options.ws+"/api/spill-voice/socket");
    ws.binaryType="arraybuffer";
    // A relay can go offline between the availability check and the call.
    ws.onclose=()=>stop(ready?"The call dropped. Check your last line before continuing.":failed,ready?undefined:"unavailable");
    ws.onerror=()=>stop(failed,ready?undefined:"unavailable");
    ws.onmessage=async e=>{
      if (signal.aborted) return;
      try {
        if (e.data instanceof ArrayBuffer) {
          if (settling) return;
          if (!ready || e.data.byteLength>192_000 || next-audio.currentTime>4) return stop(failed);
          const values=new Int16Array(e.data);
          if (!values.length) return;
          const buffer=audio.createBuffer(1,values.length,24000), target=buffer.getChannelData(0);
          for (let i=0;i<values.length;i++) target[i]=values[i]/32768;
          const node=audio.createBufferSource();
          node.buffer=buffer;
          node.connect(analyser);
          next=Math.max(next,audio.currentTime+0.05);
          node.start(next);
          next+=buffer.duration;
          return;
        }
        const event=JSON.parse(e.data);
        if (event.type==="challenge" && !requested) {
          requested=true;
          const response=await fetch("/api/spill-voice",{
            ...request,method:"POST",signal,headers:{"Content-Type":"application/json"},
            body:JSON.stringify({mode:options.mode,owner:options.owner,challenge:event.challenge,
              ...(sample?{}:{name:input.name,master:input.master,job:input.job})}),
          });
          if (!response.ok) stop((await response.json()).error || failed,[413,429,503].includes(response.status)?"unavailable":undefined);
        } else if (event.type==="ready" && requested) {
          ready=true;
          clearTimeout(timeout);
          events.caption(sample?"Playing a sample…":"I’m listening.");
        } else if (event.type==="user" && ready && !sample) {
          transcript+=(event.first && transcript?"\n":"")+event.text;
        } else if (event.type==="assistant" && ready && !settling) {
          assistant=((event.first?"":assistant)+event.text).slice(-500);
          events.caption(assistant);
        } else if (event.type==="end") {
          if (event.reason==="cancel") stop(undefined,"discard");
          else if (event.reason==="timeout") stop("Time to take a break. Check what you said below.");
          else if (event.reason==="quiet") stop("It went quiet, so I ended the call.");
          else if (sample || ["hangup","goodbye"].includes(event.reason)) stop();
          else stop(ready?"The call ended early. Check your last line.":failed,ready?undefined:"unavailable");
        }
      } catch { stop(failed); }
    };
  }
  void prepare().catch(error=>stop(error?.name==="NotAllowedError"
    ?"Allow microphone access to talk, or type below.":failed));
  function hang(){
    if (settling || signal.aborted) return;
    if (sample || !ready || socket?.readyState!==WebSocket.OPEN) return stop();
    // Release hardware at the click. Wait only for in-flight applicant words.
    settling=setTimeout(()=>stop("Check your last line. The connection was slow."),2200);
    mic?.getTracks().forEach(t=>t.stop());
    cancelAnimationFrame(frame);
    if (ctx && ctx.state!=="closed") void ctx.close().catch(()=>{});
    events.volume(0);
    events.caption("Finishing your notes…");
    socket.send("hang");
  }
  return { hang, cancel:()=>stop(undefined,"discard") };
}
