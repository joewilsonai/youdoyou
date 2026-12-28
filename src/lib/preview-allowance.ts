// Server only. Ask for the larger member allowance explicitly. The database
// must agree before it can reserve money or increment the daily count.
export function hostedCeiling(owner: boolean) {
  return owner ? 30 : process.env.YDY_MEMBER_CALLS === "6" ? 6 : 3;
}

export function previewAction(owner: boolean, action: string) {
  return hostedCeiling(owner) === 6 && (action === "status" || action === "hosted")
    ? action + "6"
    : action;
}
