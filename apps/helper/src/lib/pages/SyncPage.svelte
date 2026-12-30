<script lang="ts">
  import { SyncError } from "@fogroll/remote";
  import { parseState, recentMatches, summarize, type StreakState } from "@fogroll/streak";
  import { tick } from "svelte";
  import type { Helper } from "../helper.svelte.ts";
  import { whyNot } from "../recover.ts";

  let { helper }: { helper: Helper } = $props();

  const sync = $derived(helper.sync);
  const on = $derived(sync.code !== null);
  /** The code is hidden until asked for: anyone who has it can read and change your streak. */
  let shown = $state(false);
  let input = $state("");
  let startError = $state<string | null>(null);
  let joinError = $state<string | null>(null);
  let busy = $state(false);
  let confirming = $state(false);
  let confirmButton = $state<HTMLButtonElement>();
  /** The copy couldn't be deleted when last asked, so it's still there. */
  let stillThere = $state(false);

  const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

  function ago(at: number): string {
    const minutes = Math.round((at - Date.now()) / 60_000);
    if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
    const hours = Math.round(minutes / 60);
    if (Math.abs(hours) < 48) return relative.format(hours, "hour");
    return relative.format(Math.round(hours / 24), "day");
  }

  const status = $derived.by(() => {
    const s = sync.status;
    switch (s.state) {
      case "off":
        return { tone: "off", text: "Not syncing." };
      case "syncing":
        return { tone: "ready", text: "Syncing…" };
      case "synced":
        if (sync.outdated.length > 0) {
          const what = sync.outdated.map((name) => (name === "settings" ? "roll settings" : name));
          return {
            tone: "bad",
            text: `Your ${what.join(" and ")} came from a newer version of Fogroll. Update this helper to sync again. Your data is safe on this PC.`,
          };
        }
        return sync.conflicts.length > 0
          ? { tone: "ready", text: "Waiting for you to choose a streak." }
          : { tone: "good", text: `Synced at ${clock.format(s.at)}.` };
      default:
        return { tone: "bad", text: `${s.message} Your data is safe on this PC.` };
    }
  });

  /** What a streak amounts to, for choosing between two. */
  function describe(state: StreakState) {
    const s = summarize(state);
    const matches = s.wins + s.losses + s.draws + s.voids;
    const last = state.log.at(-1)?.at;
    return {
      matches,
      current: s.current,
      best: s.best,
      last: last ? ago(last) : null,
      // The last few results, oldest first, so two copies with the same totals can be told apart.
      recent: recentMatches(state, 5)
        .reverse()
        .map((m) => LETTER[m.result])
        .join(" "),
      mode: MODE_NAME[state.mode],
    };
  }
  const LETTER = { win: "W", loss: "L", draw: "D", void: "V" } as const;
  const MODE_NAME = { classic: "Classic", randomizer: "Randomizer", ironman: "Ironman" } as const;

  const conflict = $derived(sync.conflicts.find((c) => c.name === "streak") ?? null);
  const sides = $derived(
    conflict
      ? {
          here: describe(parseState(conflict.local)),
          there: describe(parseState(conflict.remote.data)),
          saved: ago(conflict.remote.at),
        }
      : null,
  );
  /** True when both copies hold the same results, and differ only in settings. */
  const sameResults = $derived(
    sides !== null &&
      sides.here.matches === sides.there.matches &&
      sides.here.recent === sides.there.recent &&
      sides.here.best === sides.there.best,
  );

  /** Said once a streak was chosen but the synced copy couldn't be reached to settle it. */
  const waiting = $derived.by(() => {
    if (!sync.chosen || sync.status.state !== "failed") return "";
    const [streak, unless] =
      sync.chosen === "local"
        ? ["this PC's streak", "the synced one has changed by then"]
        : ["the synced streak", "this PC's changes before then"];
    return `You chose ${streak}. It's kept once Fogroll's server can be reached; if ${unless}, you're asked again.`;
  });

  /** How much of the roll settings this PC has, in a few words. Characters are banned too. */
  const counted = $derived.by(() => {
    const { owned, banned } = helper.prefs;
    const parts = [];
    if (owned)
      parts.push(`${owned.length} ${owned.length === 1 ? "character" : "characters"} owned`);
    if (banned.length > 0) parts.push(`${banned.length} ${banned.length === 1 ? "ban" : "bans"}`);
    return parts.join(", ");
  });

  /** For a code that can't be saved: it isn't used then, as it would be gone after a restart. */
  const unsaved = (error: unknown) =>
    `Couldn't save the code on this PC (${whyNot(error)}), so syncing didn't start. Try again.`;

  async function start() {
    busy = true;
    startError = joinError = null;
    try {
      await sync.create();
      helper.announcement = "Syncing is on. Use the code on your other PCs and on the website.";
    } catch (error) {
      startError = error instanceof SyncError ? error.message : unsaved(error);
    } finally {
      busy = false;
    }
  }

  async function join(event: SubmitEvent) {
    event.preventDefault();
    busy = true;
    startError = joinError = null;
    try {
      joinError = await sync.join(input);
      if (!joinError) {
        input = "";
        helper.announcement = "Joined. This PC now syncs with your other devices.";
      }
    } catch (error) {
      joinError = unsaved(error);
    } finally {
      busy = false;
    }
  }

  async function copy(text: string | null, what: string) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      helper.announcement = `Copied the ${what}. Keep it private: it opens your streak.`;
    } catch {
      helper.announcement = `Couldn't copy the ${what}.`;
    }
  }

  async function ask() {
    confirming = true;
    stillThere = false;
    await tick();
    confirmButton?.focus();
  }

  async function forget() {
    if (busy) return;
    busy = true;
    stillThere = false;
    let said = "Deleted the synced copy. This PC no longer syncs.";
    try {
      stillThere = !(await sync.forget());
    } catch (error) {
      said = `Deleted the copy, but couldn't save that syncing is off (${whyNot(error)}). It's on again after a restart: delete the copy once more then.`;
    } finally {
      busy = false;
    }
    if (stillThere) {
      // What went wrong is said above the button, which that may have moved out of sight.
      await tick();
      confirmButton?.scrollIntoView({ block: "nearest" });
      return;
    }
    confirming = false;
    shown = false;
    helper.announcement = said;
  }

  async function leave() {
    shown = false;
    helper.announcement = await sync.leave().then(
      () => "This PC no longer syncs. Your other devices still do.",
      (error: unknown) =>
        `This PC no longer syncs, but that couldn't be saved (${whyNot(error)}). The helper syncs again after a restart: stop it once more then.`,
    );
  }

  const button =
    "rounded-md border border-rule px-3 py-1.5 font-display text-base text-ink transition-[background-color,border-color,transform] duration-150 ease-out hover:border-quiet hover:bg-lifted active:scale-[0.97] disabled:opacity-50";
  const primary =
    "rounded-md bg-accent px-4 py-1.5 font-display text-lg font-semibold text-on-accent transition-[background-color,transform] duration-150 ease-out hover:bg-accent-hover active:scale-[0.97] disabled:opacity-50";
</script>

<div class="space-y-6">
  <header>
    <h1 class="font-display text-4xl leading-none font-bold">Sync</h1>
    <p class="mt-1.5 max-w-prose text-quiet">
      Keep your streak and roll settings the same on every PC and on the website. There's no
      account: one sync code links your devices, and everything is encrypted with it before it
      leaves this PC.
    </p>
  </header>

  {#if conflict && sides}
    <section
      aria-labelledby="conflict-title"
      class="rounded-lg border-l-4 border-accent bg-raised px-5 py-4"
    >
      <h2 id="conflict-title" class="font-display text-2xl font-semibold">Which streak to keep?</h2>
      <p class="mt-1 text-quiet">
        Your streak changed on this PC and on another device since they last synced. Choose one; the
        other is replaced everywhere.
      </p>
      {#if sameResults}
        <p class="mt-2 text-sm text-quiet">
          Both hold the same results. They differ only in settings, such as the mode, win rules or
          the loadout being played, so either is safe to keep.
        </p>
      {/if}
      <div class="mt-4 grid gap-3 sm:grid-cols-2">
        {#each [{ key: "local", title: "This PC", side: sides.here, note: null }, { key: "remote", title: "Synced copy", side: sides.there, note: `Saved ${sides.saved}` }] as const as option (option.key)}
          <div class="flex flex-col rounded-md border border-rule bg-sunk/60 p-4">
            <h3 class="font-display text-lg font-semibold">{option.title}</h3>
            <dl class="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-sm">
              <dt class="text-quiet">Matches</dt>
              <dd class="tabular-nums">{option.side.matches}</dd>
              <dt class="text-quiet">Current streak</dt>
              <dd class="tabular-nums">{option.side.current}</dd>
              <dt class="text-quiet">Best streak</dt>
              <dd class="tabular-nums">{option.side.best}</dd>
              <dt class="text-quiet">Last match</dt>
              <dd>{option.side.last ?? "None yet"}</dd>
              <dt class="text-quiet">Last results</dt>
              <dd class="font-display tracking-wide">{option.side.recent || "None yet"}</dd>
              <dt class="text-quiet">Mode</dt>
              <dd>{option.side.mode}</dd>
            </dl>
            <p class="mt-2 mb-3 min-h-4 text-xs text-quiet">{option.note ?? ""}</p>
            <button
              type="button"
              class={[primary, "mt-auto w-full"]}
              onclick={() => sync.choose("streak", option.key)}
            >
              Keep {option.key === "local" ? "this PC's" : "the synced one"}
            </button>
          </div>
        {/each}
      </div>
      <p class={waiting ? "mt-3" : "sr-only"} role="status">{waiting}</p>
    </section>
  {/if}

  <!-- Wide: setting it up and the code on the left; what syncs and where it's kept on the right. -->
  <div class="@container">
    <div
      class="grid grid-cols-1 gap-8 @3xl:grid-cols-[minmax(0,1fr)_19rem] @3xl:items-start @3xl:gap-10"
    >
      <div>
        <p class="flex items-start gap-2 font-display text-base text-quiet" role="status">
          <!-- By the first line of a message that takes several. -->
          <span
            class={[
              "mt-[calc(0.5lh-0.25rem)] size-2 shrink-0 rounded-full",
              status.tone === "good" && "bg-win",
              status.tone === "ready" && "bg-accent",
              status.tone === "bad" && "bg-stain",
              status.tone === "off" && "border border-quiet",
            ]}
            aria-hidden="true"
          ></span>
          {status.text}
        </p>

        {#if !on}
          <div class="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2">
            <section aria-labelledby="new-title">
              <h2 id="new-title" class="font-display text-xl font-semibold">First device</h2>
              <p class="mt-1 text-sm text-quiet">
                Make a code and send this PC's streak to it. Then enter the code on your other
                devices.
              </p>
              <button
                type="button"
                class={[primary, "mt-3"]}
                disabled={busy}
                onclick={() => void start()}
              >
                Start syncing
              </button>
              {#if startError}
                <p class="mt-2 text-sm text-stain-text" role="alert">{startError}</p>
              {/if}
            </section>
            <section aria-labelledby="join-title">
              <h2 id="join-title" class="font-display text-xl font-semibold">Already syncing</h2>
              <form class="mt-1" onsubmit={join}>
                <label for="sync-code" class="block text-sm text-quiet">
                  Enter the code from your other device, or paste its link. This PC's owned
                  characters, bans and filters are replaced by the synced ones. If the streaks
                  differ, you choose one.
                </label>
                <div class="mt-2 flex gap-2">
                  <input
                    id="sync-code"
                    bind:value={input}
                    autocomplete="off"
                    spellcheck="false"
                    placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
                    aria-invalid={joinError ? "true" : undefined}
                    aria-describedby={joinError ? "join-error" : undefined}
                    class="min-w-0 flex-1 rounded-md border border-rule bg-sunk px-3 py-1.5 font-mono text-base tracking-wider uppercase placeholder:text-quiet/60 focus-visible:border-accent focus-visible:outline-none"
                  />
                  <button type="submit" class={button} disabled={busy || input.trim() === ""}>
                    Join
                  </button>
                </div>
                {#if joinError}
                  <p id="join-error" class="mt-2 text-sm text-stain-text" role="alert">
                    {joinError}
                  </p>
                {/if}
              </form>
            </section>
          </div>
        {:else}
          <div class="mt-5">
            <h2 class="sr-only">Your sync code</h2>
            <p
              class="rounded-md border border-rule bg-sunk px-4 py-3 font-mono text-xl tracking-wider tabular-nums"
              aria-label={shown ? `Sync code ${sync.code}` : "Sync code, hidden"}
            >
              <!-- Too long for one line, it breaks between the groups; <wbr> isn't copied along. -->
              {#each ((shown && sync.code) || "••••-••••-••••-••••-••••").split("-") as group, at (at)}
                {at > 0 ? "-" : ""}<wbr />{group}
              {/each}
            </p>
            <div class="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                class={button}
                aria-pressed={shown}
                onclick={() => (shown = !shown)}
              >
                {shown ? "Hide the code" : "Show the code"}
              </button>
              <button
                type="button"
                class={button}
                onclick={() => void copy(sync.code, "sync code")}
              >
                Copy the code
              </button>
              <button
                type="button"
                class={button}
                onclick={() => void copy(sync.link, "website link")}
              >
                Copy the website link
              </button>
              <button
                type="button"
                class={button}
                disabled={sync.status.state === "syncing"}
                onclick={() => void sync.now()}
              >
                Sync now
              </button>
            </div>
            <p class="mt-2 text-sm text-quiet">
              The website link opens Fogroll in a browser and asks there before joining. The code is
              hidden so it isn't seen on stream.
            </p>

            <div class="mt-7 flex flex-wrap gap-2">
              <button type="button" class={button} disabled={busy} onclick={() => void leave()}>
                Stop syncing on this PC
              </button>
              {#if !confirming}
                <button type="button" class={button} onclick={() => void ask()}>
                  Delete the synced copy
                </button>
              {/if}
            </div>
            {#if confirming}
              <div class="mt-3 rounded-md border-l-4 border-stain bg-raised px-4 py-3">
                <p>
                  Delete the copy from Fogroll's server and stop syncing here? Use this if the code
                  was seen by someone else. Devices still using the code would save it again, so
                  stop syncing on them too, then start again with a new code. Every device keeps its
                  own data.
                </p>
                {#if stillThere}
                  <p class="mt-2 text-sm text-stain-text" role="alert">
                    Couldn't delete the copy: Fogroll's server didn't answer. Check your connection,
                    then try again. Until then this PC keeps the code.
                  </p>
                {/if}
                <div class="mt-2 flex flex-wrap gap-2">
                  <!-- Not disabled while it works: that would take the focus away. -->
                  <button
                    bind:this={confirmButton}
                    type="button"
                    class={[primary, "min-w-36 scroll-mb-5"]}
                    onclick={() => void forget()}
                  >
                    {busy ? "Deleting…" : "Delete the copy"}
                  </button>
                  <button
                    type="button"
                    class={button}
                    disabled={busy}
                    onclick={() => (confirming = false)}
                  >
                    Keep it
                  </button>
                </div>
              </div>
            {/if}
          </div>
        {/if}
      </div>

      <aside class="space-y-5">
        <section aria-labelledby="what-title">
          <h2 id="what-title" class="font-display text-lg font-semibold">What syncs</h2>
          <ul class="mt-1 list-disc space-y-0.5 pl-5 text-sm text-quiet">
            <li>Your streak, rules, mode and every result.</li>
            <li>
              Owned characters, perk pool, bans and filters. Set them on the website; this PC rolls
              from them{counted ? ` (${counted})` : ""}.
            </li>
            <li>The website's roll history.</li>
          </ul>
        </section>
        <section aria-labelledby="kept-title">
          <h2 id="kept-title" class="font-display text-lg font-semibold">Where it's kept</h2>
          <p class="mt-1 text-sm text-quiet">
            The server on fogroll.catualus.dev keeps one encrypted copy for each code. It can't read
            it, and deletes a copy no device has used for 180 days.
          </p>
        </section>
      </aside>
    </div>
  </div>
</div>
