// what a write control says on a board started with --read-only, so it is off before the click
// instead of failing after it
export const READ_ONLY_WHY = 'This board is read-only (started with --read-only), so nothing here saves.'

/** the title a write control carries: its own hint, or why it is off */
export const writeTitle = (readOnly: boolean, hint?: string): string | undefined => (readOnly ? READ_ONLY_WHY : hint)
