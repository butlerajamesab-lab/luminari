type KeptAnswerLimits = {
  /** A copy this young is given without asking the database. */
  fresh_ms: number;
  /** An older copy is still given while a new one is read, up to this age. */
  oldest_ms: number;
  /** After a read fails, this long passes before another is tried. */
  retry_ms: number;
};

/**
 * Keeps one answer that is the same for everyone and slow to read, so that people
 * share one read. Never use it for anything a person typed or that is theirs alone.
 */
export function kept_answer<T extends object>(read: () => Promise<T>, limits: KeptAnswerLimits): () => Promise<T> {
  let kept: { answer: T; at: number } | null = null;
  let failed: { error: unknown; at: number } | null = null;
  let in_flight: Promise<T> | null = null;

  function read_again(): Promise<T> {
    in_flight ??= read().then(
      answer => {
        kept = { answer, at: Date.now() };
        failed = null;
        return answer;
      },
      error => {
        failed = { error, at: Date.now() };
        throw error;
      },
    ).finally(() => { in_flight = null; });
    return in_flight;
  }

  return async () => {
    const age = kept ? Date.now() - kept.at : Infinity;
    if (kept && age <= limits.fresh_ms) return kept.answer;
    const may_read = !failed || Date.now() - failed.at >= limits.retry_ms;
    if (kept && age <= limits.oldest_ms) {
      // The failure is remembered above. This person already has an answer.
      if (may_read) read_again().catch(() => undefined);
      return kept.answer;
    }
    if (may_read) return read_again();
    throw failed!.error;
  };
}
