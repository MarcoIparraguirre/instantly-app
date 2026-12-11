/** Allow short replies to feel immediate and longer replies a little more typing time. */
export function replyDelay(text: string): number {
  return Math.min(6500, Math.max(900, Array.from(text.trim()).length * 18));
}
