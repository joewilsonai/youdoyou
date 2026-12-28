export interface InterviewTurn {
  id: string;
  source: "user" | "model";
  text: string;
}

interface SpeechEvent {
  event_type?: string;
  transcript_id?: string;
  source?: string;
  transcription_type?: string;
  text?: string;
}

// The speaker belongs to the start event. A stop closes an utterance, but
// doesn't commit any interim guesses that the recognizer hasn't resolved.
export function createSpeechReader() {
  const turns = new Map<string, (InterviewTurn & { pending: boolean }) | null>();
  return (event: SpeechEvent): InterviewTurn | undefined => {
    const id = event.transcript_id;
    if (typeof id !== "string" || !id.trim()) return;
    const { source, event_type: type } = event;
    const turn = turns.get(id);
    if (type === "output.transcript.start") {
      if (turn !== undefined || (source !== "user" && source !== "model")) {
        turns.set(id, null);
      } else {
        turns.set(id, { id: "speech-" + id, source, text: "", pending: false });
      }
      return;
    }
    if (!turn) return;
    if (source !== undefined && source !== turn.source) {
      turns.set(id, null);
      return;
    }
    if (type === "output.transcript.delta") {
      if (event.transcription_type === "interim") {
        // If the call cuts off during a correction, don't present just the
        // earlier fragment. An explicit empty string retracts a pending tail.
        turn.pending = event.text !== "";
        return;
      }
      if (event.transcription_type !== "final" || typeof event.text !== "string") {
        turns.set(id, null);
        return;
      }
      turn.pending = false;
      turn.text += event.text;
    } else if (type === "output.transcript.stop") {
      turns.set(id, null);
      if (!turn.pending && turn.text.trim()) {
        return { id: turn.id, source: turn.source, text: turn.text };
      }
    }
  };
}

export function answersForReview(turns: InterviewTurn[]) {
  return turns.filter(turn => turn.source === "user" && turn.text.trim());
}

// getUserMedia itself can't be cancelled while the browser asks for permission.
export async function openMicrophone(signal: AbortSignal, request: () => Promise<MediaStream>) {
  if (signal.aborted) return;
  const stream = await request();
  const stop = () => stream.getTracks().forEach(track => track.stop());
  if (signal.aborted) {
    stop();
    return;
  }
  signal.addEventListener("abort", stop, { once: true });
  return stream;
}

interface VoiceConnection {
  cancel: () => Promise<void>;
  detach: () => void;
}

// Ask the provider to stop, but don't wait on transport acknowledgements to
// release local devices or block the next call.
export function disconnectVoice(session: VoiceConnection) {
  const fallback = setTimeout(() => session.detach(), 1000);
  void session.cancel().catch(() => session.detach()).finally(() => clearTimeout(fallback));
}
