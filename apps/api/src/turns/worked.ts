import type { UIMessage } from 'ai';

/**
 * How long the agent worked on a reply, saved on the message (metadata.worked).
 * `since` is when the current stretch of work started (epoch ms), so the UI can count up
 * live, even after a refresh; it is null once the work stopped.
 */
export type Worked = { ms: number; since: number | null };

/**
 * Times one turn. A reply continued after a question starts from the time it had already
 * worked, so the time spent waiting for the answer doesn't count.
 */
export class WorkClock {
  private readonly since = Date.now();

  constructor(private readonly before = 0) {}

  running(): Worked {
    return { ms: this.before, since: this.since };
  }

  stopped(): Worked {
    return { ms: this.before + Date.now() - this.since, since: null };
  }
}

export const workedOf = (message: UIMessage) => (message.metadata as { worked?: Worked } | undefined)?.worked;

/** The message with the time worked so far, as saved: never "still running". */
export const withWorked = (message: UIMessage, clock: WorkClock): UIMessage => ({
  ...message,
  metadata: { ...(message.metadata as object | undefined), worked: clock.stopped() },
});
