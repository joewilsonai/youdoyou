// This module runs in the persistent Node relay. Only the relay can open or
// close the provider connection. Browser messages carry PCM or a hangup.
export const CALL_MS = 600_000;
const IDLE_MS = 60_000;
const FINALIZE_MS = 1_500;
// A timer callback and transport both take time. Request closure before
// the ceiling, including a bounded receipt wait and a scheduling margin.
const STOP_AT_MS = CALL_MS - FINALIZE_MS - 500;
const FRAME_BYTES = 4800; // 100 ms of 24 kHz, mono PCM16
const BYE = /(?:^|[.!?,]\s*)(?:(?:ok(?:ay)?|well|thanks|thank you|alright)[, ]+)*(?:good ?bye|bye(?: bye)?|good ?night|take care|talk (?:to you )?(?:soon|later)|see (?:you|ya)(?: later)?|that'?s (?:it|all)(?: for (?:now|today|tonight))?|i'?m (?:done|out)(?: for (?:now|today|tonight))?|(?:i(?:'ve)? )?(?:got to|have to|need to|gotta) (?:go|run)|(?:please )?hang up|done for (?:today|tonight|now))[.! ,]*$/i;
export const leaving = text => BYE.test(text.trim().replace(/’/g, "'").replace(/\s+/g, " ").slice(-160));
const hello = hasJob => ({
  type: "session.instructions.append", delegation_id: null,
  content: "Read these words once, then wait. <say>Hey, I’m an AI. Job hunting sucks, so let’s make this part easy. You’ve done more than you remember, and talking brings it back. Spill it in any order. If a number’s fuzzy, we can leave it out. You’ll get to review your notes after the call. "
    + (hasJob ? "Want to go over what this job asks for, or do you want to drive?" : "What’s on your mind?") + "</say>",
});

// limitMs is private test configuration. Clamp even a mistaken server setting.
export function startCall({ client, connect, instructions, hasJob, limitMs = CALL_MS, finalize }) {
  const limit = Number.isSafeInteger(limitMs) && limitMs > 0 ? Math.min(limitMs, STOP_AT_MS) : STOP_AT_MS;
  const opened = performance.now();
  const wall = Date.now();
  const elapsed = () => Math.max(Date.now() - wall, performance.now() - opened);
  let upstream, started = false, reason, finished = false, heard = false;
  let input = "", output = "", speaker = "", pendingBye = false;
  let lastActivity = 0, chars = 0, allowance = 12, lastFrame = 0;
  let closeTimer, watch, startup, retry;
  const pending = new Map();
  const emit = value => {
    if (client.readyState === 1) client.send(Buffer.isBuffer(value) ? value : JSON.stringify(value));
  };
  const send = value => {
    if (upstream?.readyState === 1) upstream.send(JSON.stringify(value));
  };
  function finish(event) {
    if (finished) return;
    finished = true;
    clearTimeout(closeTimer);
    if (upstream && upstream.readyState < 3) upstream.terminate();
    const seconds = event?.usage?.seconds;
    const confirmed = event?.type === "session.closed" && Number.isSafeInteger(seconds) && seconds >= 0;
    if (client.readyState === 1) {
      emit({ type: "end", reason });
      client.close(1000);
    }
    // Never assume a dropped transport means billing was finalized.
    finalize({ reason, confirmed, seconds: confirmed ? seconds : null });
  }
  function end(why = "hangup", event) {
    if (finished) return;
    // A wipe in a second tab also discards corrections still in flight.
    if (reason && why === "cancel") reason = "cancel";
    if (!reason) {
      reason = why;
      clearTimeout(deadline);
      clearInterval(watch);
      clearTimeout(startup);
      clearTimeout(retry);
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
      if (!event && started && upstream?.readyState === 1) {
        closeTimer = setTimeout(finish, FINALIZE_MS);
        send({ type: "session.close" });
        return;
      }
    } else if (!event && upstream?.readyState === 1) {
      return;
    }
    finish(event);
  }
  const deadline = setTimeout(() => end("timeout"), limit);
  const accepting = () => {
    if (elapsed() >= limit) end("timeout");
    return !reason;
  };
  startup = setTimeout(() => end("unavailable"), 12_000);
  watch = setInterval(() => {
    if (!accepting() || !started) return;
    const quiet = elapsed() - lastActivity;
    if (pendingBye && quiet > 3000) end("goodbye");
    else if (quiet > IDLE_MS) end("quiet");
  }, 250);
  client.on("error", () => end("disconnect"));
  client.on("close", () => end("disconnect"));
  client.on("message", (data, binary) => {
    if (!accepting()) return;
    if (!binary) return end(data.toString() === "hang" ? "hangup" : "invalid");
    if (!started || data.length !== FRAME_BYTES || upstream.bufferedAmount > 128_000) return end("invalid");
    const now = elapsed();
    allowance = Math.min(12, allowance + (now - lastFrame) / 100) - 1;
    lastFrame = now;
    if (allowance < 0) return end("invalid");
    send({ type: "session.input_audio.append", audio: data.toString("base64") });
  });

  function onEvent(event) {
    if (finished) return;
    if (event?.type === "session.closed") return end("disconnected", event);
    if (reason === "hangup" && event?.type === "session.input_transcript.delta" &&
        typeof event.delta === "string" && (chars += event.delta.length) <= 64_000) {
      // There is no transcript-done event. Retain a last spoken correction
      // during the bounded finalization window, never after cancellation.
      emit({type:"user",text:event.delta,first:speaker!=="user"});
      speaker="user";
      return;
    }
    if (!accepting()) return;
    if (!event || typeof event.type !== "string" || event.type === "error") return end("unavailable");
    if (client.bufferedAmount > 256_000) return end("disconnect");
    if (event.type === "session.started") {
      if (started) return end("invalid");
      started = true;
      clearTimeout(startup);
      emit({ type: "ready" });
      send(hello(hasJob));
      retry = setTimeout(() => {
        if (accepting() && !heard && !input && !output) send(hello(hasJob));
      }, 5000);
      return;
    }
    if (!started) return;
    switch (event.type) {
      case "session.usage.updated":
        if (event.usage?.seconds >= CALL_MS / 1000) end("timeout");
        break;
      case "session.output_audio.delta": {
        if (typeof event.delta !== "string" || event.delta.length > 256_000) return end("invalid");
        const audio = Buffer.from(event.delta, "base64");
        if (audio.length % 2 !== 0) return end("invalid");
        for (let i = 0; i < audio.length; i += 40) {
          if (Math.abs(audio.readInt16LE(i)) > 500) {
            heard = true;
            lastActivity = elapsed();
            break;
          }
        }
        emit(audio);
        break;
      }
      case "session.input_transcript.delta":
      case "session.output_transcript.delta": {
        if (typeof event.delta !== "string" || (chars += event.delta.length) > 64_000) return end("invalid");
        const type = event.type === "session.input_transcript.delta" ? "user" : "assistant";
        if (type === "user") {
          input = ((speaker === type ? input : "") + event.delta).slice(-256);
          // A new word cancels even a previously requested goodbye.
          if (event.delta.trim()) {
            pendingBye = false;
            lastActivity = elapsed();
          }
        } else {
          output = ((speaker === type ? output : "") + event.delta).slice(-256);
        }
        emit({ type, text: event.delta, first: speaker !== type });
        speaker = type;
        break;
      }
      case "session.delegation.created": {
        // A delegation has no intent field. Check actual speech, including
        // transcript fragments that may arrive just after the hand-off.
        const id = event.delegation?.id;
        if (typeof id !== "string" || !id || id.length > 200 || pending.size >= 8) return end("invalid");
        if (pending.has(id)) break;
        send({ type: "session.thinking.append", delegation_id: id, content: "" });
        const detect = () => leaving(input) || (speaker === "assistant" && leaving(output));
        if (detect()) {
          pendingBye = true;
          lastActivity = elapsed();
          break;
        }
        pending.set(id, setTimeout(() => {
          pending.delete(id);
          if (!accepting() || pendingBye) return;
          if (detect()) {
            pendingBye = true;
            lastActivity = elapsed();
            return;
          }
          send({ type: "session.instructions.append", delegation_id: id,
            content: "There is no lookup tool. Answer the question from the posting and résumé. Say when the information is missing. Do not make up facts." });
        }, 1200));
        break;
      }
    }
  }
  try {
    upstream = connect();
    upstream.on("error", () => end("unavailable"));
    upstream.on("close", () => end("disconnect"));
    upstream.on("open", () => {
      if (!accepting()) return;
      send({ type: "session.start", session: {
        model: "gpt-live-1.2", instructions,
        audio: { format: { type: "audio/pcm", rate: 24000 }, output: { voice: "marin" } },
        speech_eagerness: "low", delegation: { type: "client" },
      } });
    });
    upstream.on("message", raw => {
      try { onEvent(JSON.parse(raw.toString())); } catch { end("invalid"); }
    });
  } catch {
    end("unavailable");
  }
  return () => end("cancel");
}
