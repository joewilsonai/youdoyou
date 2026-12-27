/** Title a card shows while its link is being read. */
export const PULLING_PROOF_TITLE = "Pulling proof summary...";
export const DEFAULT_PROOF_TITLE = "Shipped Proof";

/** Swaps the "Pulling..." title out once a link could not be read; keeps any other title. */
export function titleAfterFailedPull(title: string | undefined): string {
  return !title || title === PULLING_PROOF_TITLE ? DEFAULT_PROOF_TITLE : title;
}

/**
 * Says why a proof link could not be read and what to do next. GitHub answers
 * 404 for private repos too, so the two cannot be told apart from outside.
 */
export function unreadableLinkMessage(url: URL, status: number): string {
  const isGitHub = /^(www\.)?github\.com$/i.test(url.hostname);
  if (isGitHub && status === 404) {
    return "GitHub can't find that repo. It's either private or the link has a typo. If it's private, type what you built into the card yourself.";
  }
  if (status === 404 || status === 410) {
    return `That page doesn't exist (HTTP ${status}). Check the link for a typo.`;
  }
  if (status === 401 || status === 403) {
    return `That page is blocked or needs a sign-in (HTTP ${status}). Type the details into the card yourself.`;
  }
  return `Could not reach link (HTTP ${status}).`;
}
