// One long-lived process alongside the app. Browsers can send audio, never
// instructions, prices, user IDs or provider tokens. Only the app can claim
// an open socket via a private Unix socket shared with this process.
import { createHash, randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { chmodSync, lstatSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname } from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import { startCall } from "./spill-voice-call.mjs";

const digest = text => createHash("sha256").update(text).digest("hex");
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const LOCAL = /^http:\/\/127\.0\.0\.1:\d{1,5}$/;
const REMOTE = /^https:\/\/(?:getyoudoyou\.com|youdoyou\.joewilson\.ai)$/;
const queueTime = 15_000;
const sampleText = "A welder told me he built a jig to keep duct flanges square. I’d keep that detail. It shows how he checked the fit, without needing to guess at any numbers.";

// Deliberate local playback. No recording, no credentials and no user lines.
function example(pcm) {
  const socket = new EventEmitter();
  socket.readyState = 1;
  const signal = event => socket.emit("message", JSON.stringify(event));
  let n = 0, audio;
  socket.send = data => {
    const { type } = JSON.parse(data);
    if (type === "session.close") signal({type: "session.closed", usage:{seconds: 0}});
    if (type !== "session.start") return;
    signal({type: "session.started"});
    signal({type: "session.output_transcript.delta", delta: sampleText});
    audio = setInterval(() => {
      if (n < pcm.length) {
        signal({type: "session.output_audio.delta", delta: pcm.subarray(n,n+4800).toString("base64")});
      } else if (n >= pcm.length + 9600) {
        signal({type: "session.closed", usage:{seconds: 0}});
      }
      n += 4800;
    }, 100);
  };
  socket.terminate = () => {
    clearInterval(audio);
    socket.readyState = 3;
  };
  queueMicrotask(() => socket.emit("open"));
  return socket;
}

export async function launchRelay({mode, origin, path, port, connect, receipt}) {
  const sample = mode === "sample";
  if (!(sample ? LOCAL.test(origin) : mode === "paid" && REMOTE.test(origin))) throw Error("Unexpected Spill It origin.");
  const directory = lstatSync(dirname(path));
  if (!directory.isDirectory() || (directory.mode & 0o077) || directory.uid !== process.getuid() ||
      !path.startsWith("/") || Buffer.byteLength(path) > 100) throw Error("Use a short private socket directory.");

  const challenges = new Map(), callers = new Map(), used = new Set();
  const server = createServer((_,res) => res.writeHead(404).end());
  const wss = new WebSocketServer({noServer:true, maxPayload:4800, perMessageDeflate:false});
  let address;
  server.on("upgrade",(req,socket,head)=>{
    const host = sample ? "127.0.0.1:" + address.port : new URL(origin).host;
    const cookie = req.headers.cookie;
    if (req.url !== "/api/spill-voice/socket" || req.headers.origin !== origin ||
        req.headers.host !== host || !cookie || wss.clients.size >= 64) return socket.destroy();
    wss.handleUpgrade(req,socket,head,client=>{
      const challenge = randomUUID();
      const slot = {client, binding:digest(cookie), deadline:performance.now()+queueTime};
      challenges.set(challenge, slot);
      const reject = () => client.terminate();
      const forget = () => {
        clearTimeout(expire);
        challenges.delete(challenge);
        if (slot.owner && callers.get(slot.owner) === slot) callers.delete(slot.owner);
      };
      const expire = setTimeout(reject,queueTime);
      client.once("close",forget);
      client.once("error",reject);
      client.once("message",reject);
      slot.start = message => {
        challenges.delete(challenge);
        clearTimeout(expire);
        client.off("close",forget);
        client.off("message",reject);
        client.off("error",reject);
        slot.stop = startCall({
          client, connect:()=>connect(slot.owner),
          instructions:message.instructions, hasJob:message.hasJob,
          finalize:data=>{
            forget();
            receipt({mode, ...data, reservation:message.reservation});
          },
        });
      };
      client.send(JSON.stringify({type:"challenge",challenge}));
    });
  });
  server.listen(port,"127.0.0.1");
  await once(server,"listening");
  address=server.address();
  const ws = sample ? "ws://127.0.0.1:"+address.port : origin.replace("https:", "wss:");
  function command(msg) {
    if (msg.mode !== mode) return null;
    if (msg.op === "status") return {origin,ws};
    if (!UUID.test(msg.owner)) return null;
    if (msg.op === "cancel") {
      const slot = callers.get(msg.owner);
      if (slot?.stop) slot.stop();
      else if (slot) {
        challenges.delete(slot.challenge);
        slot.client.terminate();
      }
      return {ok:true};
    }
    const slot=challenges.get(msg.challenge);
    if (!slot || slot.deadline <= performance.now() || slot.client.readyState!==1 ||
        msg.origin!==origin || slot.binding!==msg.binding) return null;
    if (msg.op === "hold" && !slot.owner && !callers.has(msg.owner)) {
      slot.owner=msg.owner;
      slot.challenge=msg.challenge;
      callers.set(msg.owner,slot);
      return {ok:true};
    }
    if (msg.op!=="start" || slot.owner!==msg.owner || callers.get(msg.owner)!==slot) return null;
    if (!sample) {
      if (!UUID.test(msg.reservation) || used.has(msg.reservation) ||
          typeof msg.instructions!=="string" || !msg.instructions) return null;
      used.add(msg.reservation);
      setTimeout(used.delete.bind(used,msg.reservation), 600_000).unref();
    }
    slot.start(msg);
    return {ok:true};
  }
  const control=createServer(async(req,res)=>{
    if (req.url!=="/" || req.method!=="POST") return res.writeHead(403).end();
    try {
      let body="";
      req.setEncoding("utf8");
      for await(const chunk of req) {
        body+=chunk;
        if (body.length>70_000) return res.writeHead(413).end();
      }
      const result=command(JSON.parse(body));
      res.writeHead(result?200:409,{"Content-Type":"application/json","Cache-Control":"no-store"}).end(JSON.stringify(result));
    } catch { res.writeHead(400).end(); }
  });
  control.listen(path);
  try {
    await once(control,"listening");
    chmodSync(path,0o600);
  } catch (err) {
    server.close();
    throw err;
  }
  return {ws,close(){
    for(const slot of callers.values()) slot.stop?.();
    for(const client of wss.clients) client.terminate();
    control.close();
    server.close();
    wss.close();
  }};
}

if (import.meta.main) {
  process.umask(0o077);
  const {YDY_SPILL_MODE:mode,YDY_SPILL_ORIGIN:origin,YDY_SPILL_SOCKET:path} = process.env;
  const port=Number(process.env.YDY_SPILL_PORT || 43319);
  let connect;
  if (mode==="sample") {
    const pcm=readFileSync(process.env.YDY_SPILL_AUDIO);
    if (pcm.length<4800 || pcm.length>960000 || pcm.length%2) throw Error("Check the PCM sample.");
    connect=()=>example(pcm);
  } else if (mode==="paid" && process.env.YDY_SPILL_LIVE_VERIFIED==="true" && process.env.OPENAI_API_KEY) {
    connect=owner=>new WebSocket("wss://api.openai.com/v1/live/sessions",{
      handshakeTimeout:10_000, maxPayload:512_000, followRedirects:false,
      headers:{Authorization:"Bearer "+process.env.OPENAI_API_KEY,"OpenAI-Safety-Identifier":digest(owner)},
    });
  } else throw Error("Voice is off.");
  const relay=await launchRelay({mode,origin,path,port,connect,receipt:event=>console.log(JSON.stringify(event))});
  console.log("Spill It relay ready", mode, relay.ws);
  for (const signal of ["SIGINT","SIGTERM"]) process.once(signal,()=>relay.close());
}
