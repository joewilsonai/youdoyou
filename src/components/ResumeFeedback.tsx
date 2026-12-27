"use client";

import { useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { isWorkspaceId, sendFeedback, type FeedbackStatus } from "@/lib/feedback";

type ResumeProps = { workspaceId: string; lastRefreshedAt?: string };

const messages = {
  idle: "Your answer won’t include resume text.",
  saving: "Saving your answer…",
  saved: "Thanks. You can change your answer.",
  denied: "Sign in with an active account to rate this resume.",
  missing: "Wait for this resume to finish saving, then try again.",
  limit: "You’ve reached today’s feedback limit. Try again tomorrow.",
  failed: "We couldn’t save your answer. Try again.",
};

export function ResumeFeedback({ workspaceId, lastRefreshedAt }: ResumeProps) {
  if (!isWorkspaceId(workspaceId)) return null;
  return (
    <Vote key={`${workspaceId}:${lastRefreshedAt ?? ""}`} workspaceId={workspaceId} lastRefreshedAt={lastRefreshedAt} />
  );
}

function Vote({ workspaceId, lastRefreshedAt }: ResumeProps) {
  const [answer, setAnswer] = useState<boolean | null>(null);
  const [status, setStatus] = useState<"idle" | "saving" | FeedbackStatus>("idle");

  async function submit(useful: boolean) {
    if (status === "saving" || (status === "saved" && useful === answer)) return;
    setStatus("saving");
    const result = await sendFeedback({
      kind: "resume", workspaceId, useful,
      ...(lastRefreshedAt ? { lastRefreshedAt } : {}),
    });
    if (result === "saved") setAnswer(useful);
    setStatus(result);
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
      <div>
        <p className="text-sm font-semibold text-ink-1">Was this useful?</p>
        <p role="status" className="mt-1 text-sm leading-relaxed text-ink-2">{messages[status]}</p>
      </div>
      <div role="group" aria-label="Was this resume useful?" className="flex gap-2">
        {[true, false].map((useful) => {
          const Icon = useful ? ThumbsUp : ThumbsDown;
          return (
            <Button key={String(useful)} size="md" className="min-h-11"
              aria-pressed={answer === useful} disabled={status === "saving"}
              variant={answer === useful ? "primary" : "secondary"}
              onClick={() => void submit(useful)}>
              <Icon aria-hidden="true" size={16} />
              {useful ? "Yes" : "No"}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
