/**
 * Counting a chat's votes. Everyone has one vote, and their last one counts. Where the messages
 * come from is chat.ts, and what's voted on is vote.svelte.ts.
 */

/**
 * What chat programs add to a message and nobody sees: Chatterino and 7TV put U+E0000 after one
 * sent twice, as Twitch refuses repeats. And what turns a digit into a "2️⃣" emoji.
 */
const UNSEEN = /[\u{E0000}-\u{E007F}\u200B-\u200D\u2060\u034F\uFEFF\uFE0F\u20E3]/gu;

/**
 * The number a message votes for, from 1 to `options`; null when it's about something else. Only a
 * message that's nothing but the number votes ("2", "!2", "2 2 2", "vote 2", or "@name 2" as an
 * answer to someone), so that talking during a vote doesn't.
 */
export function choiceIn(message: string, options: number): number | null {
  const words = message
    .normalize("NFKC")
    .replace(UNSEEN, "")
    .trim()
    .replace(/^@\S+\s+/, "")
    .replace(/^!?vote\s+/i, "")
    .split(/\s+/);
  const numbers = new Set(words.map((word) => /^[!#]?(\d{1,2})[.!)]*$/.exec(word)?.[1]));
  const [number] = numbers;
  const choice = Number(number);
  return numbers.size === 1 && choice >= 1 && choice <= options ? choice : null;
}

export class Ballot {
  /** What each voter chose last. Their IDs are kept only here, and go with the vote. */
  readonly #choices = new Map<string, number>();
  readonly #counts: number[];

  constructor(options: number) {
    this.#counts = Array<number>(options).fill(0);
  }

  /** Takes a message as a vote, if it's one; says whether that changed the count. */
  cast(voter: string, message: string): boolean {
    const choice = choiceIn(message, this.#counts.length);
    const before = this.#choices.get(voter);
    if (choice === null || choice === before) return false;
    if (before !== undefined) this.#counts[before - 1]!--;
    this.#counts[choice - 1]!++;
    this.#choices.set(voter, choice);
    return true;
  }

  /** The votes for each option, in order. */
  get counts(): number[] {
    return [...this.#counts];
  }
}

/**
 * Which option won, by its place from 0: the one with the most votes, or one of those at random in
 * a tie. Null when nobody voted.
 */
export function winner(counts: readonly number[], random = Math.random): number | null {
  const most = Math.max(0, ...counts);
  if (most === 0) return null;
  const tied = counts.flatMap((count, i) => (count === most ? [i] : []));
  return tied[Math.floor(random() * tied.length)]!;
}
