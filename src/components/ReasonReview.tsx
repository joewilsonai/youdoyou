"use client";

import { useRef, useState } from "react";
import { requestAi } from "@/lib/ai-request-client";
import { demoReasonReview, feedback, parseReasonReview, type ReasonReview } from "@/lib/reason-review";
import type { StoredAiSettings } from "@/lib/storage";

interface Props {
  sentence: string; company: string; title: string;
  settings?: StoredAiSettings; demo: boolean; change: (text: string) => void;
}

export function ReviewReason({sentence, company, title, settings, demo, change}: Props) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<{original:string; suggestion:string}>();
  const [result, setResult] = useState<{ sentence: string; review?: ReasonReview; error?: string }>();
  const current = result?.sentence === sentence ? result : undefined;
  const review = current?.review;
  const local = demo || !settings;
  const charge = settings?.mode === "byok" ? "Uses your API key. Provider charges may apply." : "Uses one AI run.";
  async function check() {
    if (!sentence || pending.current) return;
    if (demo || !settings) {
      setResult({sentence,review:demoReasonReview(sentence)});
      return;
    }
    pending.current = true;
    setBusy(true);
    setResult(undefined);
    try {
      const res = await requestAi("review-reason", settings, {sentence, title, company});
      const data = await res.json();
      if (!res.ok) {
        setResult({sentence, error: res.status === 429 ? "The AI allowance has been reached. You can still edit and save your sentence."
          : res.status === 401 ? "Sign in again to use AI review. You can still edit your sentence."
          : "Review unavailable. Check your AI settings or keep editing on your own."});
        return;
      }
      const result = data.review;
      // Rebuild the suggestion locally too. A response cannot supply prose.
      const review = parseReasonReview(sentence, { focus: result?.focus, quote: result?.quote, option: result?.suggestion ? 1 : 0 });
      if (!review || review.suggestion !== result.suggestion) throw new Error();
      setResult({ sentence, review });
    } catch {
      setResult({sentence,error:"Couldn’t finish the review. Your words are unchanged. Check your allowance before retrying."});
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return <div className="reason-review">
    <small id="reason-terms" className="flow-note">{local
      ? "Try a local wording check. This sample uses no AI."
      : "Optional. Shares your sentence, job title and company with " +
        (settings?.mode === "byok" ? settings.provider : "OpenRouter and the model provider") + ". " + charge}</small>
    <div className="flow-inline">
      <button type="button" className="flow-link" aria-describedby="reason-terms"
        disabled={!sentence || busy || !!review} onClick={check}>
        {busy ? "Reviewing…" : local ? "Check wording" : "Review my sentence with AI"}
      </button>
      {undo && sentence === undo.suggestion && <button type="button" className="flow-link" onClick={() => {
        change(undo.original);
        setUndo(undefined);
        setResult(undefined);
      }}>Undo suggestion</button>}
    </div>
    <div role="status">
      {current?.error && <p className="flow-note">{current.error}</p>}
      {review && <article>
        <strong>{feedback[review.focus][0]}</strong>
        {review.quote && <q>{review.quote}</q>}
        <p>{feedback[review.focus][1]}</p>
        {review.suggestion && <>
          <strong>Suggested wording</strong>
          <p>{review.suggestion}</p>
          <button type="button" className="flow-button" onClick={() => {
            if (!review.suggestion) return;
            setUndo({original:sentence, suggestion:review.suggestion});
            change(review.suggestion);
            setResult(undefined);
          }}>Try this wording</button>
        </>}
        <button type="button" className="flow-link" onClick={() => setResult(undefined)}>Keep mine</button>
      </article>}
    </div>
  </div>;
}
