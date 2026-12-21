<script lang="ts">
  import {
    ADDON_SLOTS,
    addonSlot,
    challengeLabel,
    decodeLoadout,
    describeRollError,
    encodeLoadout,
    lockLoadout,
    newSeed,
    NO_ITEM,
    PERK_SLOTS,
    recentIds,
    rerollSlot,
    roll,
    type Loadout,
    type RoleChoice,
    type RollResult,
    type RollSettings,
    type Slot,
  } from "@fogroll/engine";
  import SlotMenu, { type SlotMenuItem } from "@fogroll/theme/SlotMenu.svelte";
  import type { Rarity } from "@fogroll/schema";
  import { goto } from "$app/navigation";
  import { onMount, tick, untrack } from "svelte";
  import CharacterPicker from "#lib/components/CharacterPicker.svelte";
  import Crows from "#lib/components/Crows.svelte";
  import Embers from "#lib/components/Embers.svelte";
  import HistoryPanel from "#lib/components/HistoryPanel.svelte";
  import Portrait from "#lib/components/Portrait.svelte";
  import SettingsPanel from "#lib/components/SettingsPanel.svelte";
  import SlotControls from "#lib/components/SlotControls.svelte";
  import { iconUrl, siteData, type SiteData } from "#lib/data.ts";
  import { itemTypeLabel, rarityLabel } from "#lib/labels.ts";
  import { Reveal } from "#lib/reveal.svelte.ts";
  import { motion } from "#lib/motion.svelte.ts";
  import { chapterName } from "#lib/roster.ts";
  import { session } from "#lib/session.ts";
  import { sound } from "#lib/sound.svelte.ts";

  type Data =
    | { status: "loading" }
    | ({ status: "ready" } & SiteData)
    | { status: "failed"; message: string };

  /** One cell of the item, add-ons and offering row. */
  interface Extra {
    /** Null when it can't be locked or re-rolled: a killer's power, an empty add-on slot. */
    slot: Slot | null;
    /** For screen readers: "item", "add-on 2", ... */
    label: string;
    /** Changes when the content does, to replay the motion. */
    key: string;
    shape: "square" | "hexagon";
    name: string;
    detail: string;
    /** Null for an empty slot. */
    rarity: Rarity | null;
    icon: string | null;
  }

  const ALL_SLOTS: readonly Slot[] = [
    "character",
    ...Array.from({ length: PERK_SLOTS }, (_, i) => i),
    "item",
    ...Array.from({ length: ADDON_SLOTS }, (_, i) => addonSlot(i)),
    "offering",
  ];

  const { settings, history, sync } = session;
  let data = $state.raw<Data>({ status: "loading" });
  let loadout = $state.raw<Loadout | null>(null);
  let problem = $state<string | null>(null);
  let notice = $state<string | null>(null);
  /** What was just banned or skipped from a slot, to offer an undo. */
  let lastBan = $state<{
    id: string;
    name: string;
    how: "ban" | "skip";
    /** A perk's side, for the link to the perk list. */
    perkRole: string | null;
  } | null>(null);
  let slotMenu: SlotMenu | undefined = $state();
  let undoButton: HTMLButtonElement | undefined = $state();
  /** The slots the person locked. Replaced, never mutated. */
  let pinned = $state.raw<ReadonlySet<Slot>>(new Set());
  let copied = $state(false);
  /** Perk slots whose effect text is open. Replaced, never mutated. */
  let openEffects = $state.raw<ReadonlySet<number>>(new Set());
  let settingsPanel: SettingsPanel | undefined = $state();
  let picker: CharacterPicker | undefined = $state();
  let historyPanel: HistoryPanel | undefined = $state();

  const index = $derived(data.status === "ready" ? data.index : null);
  const icons = $derived(data.status === "ready" ? data.icons : null);
  const character = $derived(
    index && loadout ? index.snapshot.characters[loadout.characterId] : undefined,
  );
  const perks = $derived(
    index && loadout
      ? loadout.perkIds.flatMap((id, slot) => {
          const perk = id ? index.snapshot.perks[id] : undefined;
          return perk ? [{ perk, slot }] : [];
        })
      : [],
  );
  /** Slots a challenge left empty. They come after the filled ones. */
  const emptySlots = $derived(
    loadout ? loadout.perkIds.flatMap((id, slot) => (id === null ? [slot] : [])) : [],
  );
  const challenge = $derived(loadout?.challenge ? challengeLabel(loadout.challenge) : null);
  /** Adept's perks come with the character, so there's nothing to lock, re-roll or ban. */
  const fixedPerks = $derived(loadout?.challenge?.kind === "adept");

  const extras = $derived.by((): Extra[] => {
    if (!index || !loadout || !character) return [];
    const { snapshot } = index;
    const cells: Extra[] = [];
    let noAddons: string;
    if (loadout.role === "killer") {
      const power = character.powerId ? snapshot.powers[character.powerId] : undefined;
      cells.push({
        slot: null,
        label: "power",
        key: power?.id ?? "power",
        shape: "square",
        name: power?.name ?? "Power",
        detail: `${character.name}’s power`,
        rarity: "none",
        icon: iconUrl(power && icons?.powers[power.id]),
      });
      noAddons = "No add-ons fit this power";
    } else {
      const item = loadout.itemId ? snapshot.items[loadout.itemId] : undefined;
      cells.push(
        item
          ? {
              slot: "item",
              label: "item",
              key: item.id,
              shape: "square",
              name: item.name,
              detail: rarityLabel(item.rarity, itemTypeLabel(item.itemType)),
              rarity: item.rarity,
              icon: iconUrl(icons?.items[item.id]),
            }
          : {
              slot: "item",
              label: "item",
              key: NO_ITEM,
              shape: "square",
              name: "No item",
              detail: "Going in empty-handed",
              rarity: null,
              icon: null,
            },
      );
      noAddons = item
        ? `${itemTypeLabel(item.itemType).replace(/^./, (c) => c.toUpperCase())}s take no add-ons`
        : "No item to put one on";
    }
    const anyAddon = loadout.addonIds.some((id) => id !== null);
    loadout.addonIds.forEach((id, i) => {
      const addon = id ? snapshot.addons[id] : undefined;
      cells.push(
        addon
          ? {
              slot: addonSlot(i),
              label: `add-on ${i + 1}`,
              key: addon.id,
              shape: "square",
              name: addon.name,
              detail: rarityLabel(addon.rarity, "add-on"),
              rarity: addon.rarity,
              icon: iconUrl(icons?.addons[addon.id]),
            }
          : {
              slot: null,
              label: `add-on ${i + 1}`,
              key: `none-${i}`,
              shape: "square",
              name: "No add-on",
              detail: anyAddon ? "No other add-on fits" : noAddons,
              rarity: null,
              icon: null,
            },
      );
    });
    const offering = loadout.offeringId ? snapshot.offerings[loadout.offeringId] : undefined;
    cells.push(
      offering
        ? {
            slot: "offering",
            label: "offering",
            key: offering.id,
            shape: "hexagon",
            name: offering.name,
            detail: rarityLabel(offering.rarity, "offering"),
            rarity: offering.rarity,
            icon: iconUrl(icons?.offerings[offering.id]),
          }
        : {
            slot: null,
            label: "offering",
            key: "none",
            shape: "hexagon",
            name: "No offering",
            detail: "None fit your settings",
            rarity: null,
            icon: null,
          },
    );
    return cells;
  });

  const anyLocked = $derived(pinned.size > 0);
  /** The slot the last single re-roll changed, so only that is read out; null after a full roll. */
  let rerolled = $state<Slot | null>(null);

  const reveal = new Reveal();
  /** Whether the latest full roll played the slot spin (rather than the quieter turn-up). */
  let spun = $state(false);
  /** Bumped on each spin, to send the crows up. */
  let flight = $state(0);
  /** Per side, the faces and perk icons the spin cycles through: a few, loaded ahead. */
  let pools: Record<"survivor" | "killer", { faces: string[]; perkIcons: string[] }> | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined;

  /**
   * A full roll spins (or, with motion off, turns up quietly); a single re-roll only clears
   * its slot out of the fog.
   */
  const entrance = $derived(rerolled !== null ? "fog-clear" : spun ? "" : "turn-up");
  const announcement = $derived.by(() => {
    // Nothing is read out until the spin has landed.
    if (!character || reveal.active) return "";
    // Re-rolling the character or item can change other slots too, so those read it all.
    if (typeof rerolled === "number") {
      const perk = perks.find(({ slot }) => slot === rerolled)?.perk;
      if (perk) return `Perk ${rerolled + 1}: ${perk.name}.`;
    } else if (rerolled !== null && rerolled !== "character" && rerolled !== "item") {
      const extra = extras.find((e) => e.slot === rerolled);
      if (extra) return `${extra.label.replace(/^./, (c) => c.toUpperCase())}: ${extra.name}.`;
    }
    const kept = extras.filter((e) => e.rarity !== null).map((e) => e.name);
    const withPerks =
      perks.length > 0 ? `with ${perks.map(({ perk }) => perk.name).join(", ")}` : "with no perks";
    return (
      (challenge && loadout?.challenge?.kind !== "fewer" ? `${challenge}. ` : "") +
      `${character.name}, ${withPerks}.` +
      (kept.length > 0 ? ` ${kept.join(", ")}.` : "")
    );
  });
  let rollButton: HTMLButtonElement | undefined = $state();
  /** Non-uniform stagger, so the perks turn up one after another without feeling mechanical. */
  const STAGGER_MS = [90, 150, 200, 240];
  const EXTRA_STAGGER_MS = [260, 285, 305, 320];

  onMount(() => {
    const leave = session.use();
    siteData().then(
      (loaded) => {
        data = { status: "ready", ...loaded };
        pools = spinPools(loaded);
        const query = new URLSearchParams(location.search);
        const linked = decodeLoadout(query);
        const chosen = query.get("character");
        const perk = query.get("perk");
        const side = query.get("role");
        if (linked) {
          // A shared link opens its loadout, with the side switch on its character's side, as
          // when bringing one back from the history.
          const own = linked.characterId
            ? loaded.index.snapshot.characters[linked.characterId]
            : undefined;
          if (own && settings.role !== "any" && settings.role !== own.role) {
            settings.setRole(own.role);
          }
          if (apply(roll(loaded.index, rollSettings(), newSeed(), linked), new Set(), true)) {
            beginReveal();
          }
        } else if (chosen && loaded.index.snapshot.characters[chosen]) {
          // From the roster: this character, the rest rolled.
          pickCharacter(chosen);
        } else if (perk && loaded.index.snapshot.perks[perk]) {
          // From the perk browser: this perk locked, the rest rolled.
          pickPerk(perk);
        } else {
          // From the landing page's two doors, or its link that leaves the side to the fog.
          const door = roles.find((r) => r.value === side);
          if (door) settings.setRole(door.value);
          rollAll();
        }
      },
      (error: unknown) => {
        data = {
          status: "failed",
          message:
            error instanceof Error
              ? `${error.message} Reload the page to try again.`
              : "Couldn't load game data. Reload the page to try again.",
        };
      },
    );
    return leave;
  });

  // A sync link asks before it does anything (or says why it can't be used), in Settings once
  // that's there.
  $effect(() => {
    if (settingsPanel && (sync.offered || sync.linkError)) untrack(() => openSettings("sync"));
  });

  /** The settings to roll with; with "no repeats" on, the last few rolls are left out too. */
  function rollSettings(): RollSettings {
    const recent = settings.noRepeats
      ? recentIds(history.entries.map((entry) => decodeLoadout(entry.code)))
      : new Set<string>();
    return settings.rollSettingsAvoiding(recent);
  }

  /**
   * Shows a roll's result. `kept` holds the ids the person locked: if the engine had to drop one,
   * say so (dropping a slot that was only kept, like an offering the new killer can't burn, is
   * expected). A link reports every dropped id: the game no longer has it.
   */
  function apply(
    result: RollResult,
    kept: ReadonlySet<string>,
    fromLink = false,
    tuned = false,
  ): boolean {
    if (!result.ok) {
      problem = describeRollError(result.error);
      return false;
    }
    problem = null;
    const before = loadout ? encodeLoadout(loadout) : null;
    loadout = result.loadout;
    // Adept's perks can't be locked, and their lock buttons are hidden: drop any perk locks, so
    // none comes back unseen once the challenge changes.
    if (
      result.loadout.challenge?.kind === "adept" &&
      [...pinned].some((s) => typeof s === "number")
    ) {
      pinned = new Set([...pinned].filter((s) => typeof s !== "number"));
    }
    copied = false;
    lastBan = null;
    const dropped = fromLink
      ? result.ignoredLocks
      : result.ignoredLocks.filter((id) => kept.has(id));
    notice =
      dropped.length === 0
        ? null
        : fromLink
          ? "Parts of this link aren’t in the game anymore, so those slots were rolled fresh."
          : "Some locked slots no longer fit your settings, so they were rolled again.";
    // The address bar always holds this loadout's link, without adding browser history entries;
    // the roll history keeps it instead.
    const code = encodeLoadout(result.loadout);
    void goto(`?${code}`, { shallow: true, replace: true });
    // A single re-roll or ban tunes the build just rolled: it takes that build's place in the
    // history, so tuning one build doesn't push the others out.
    if (tuned && before) history.amend(before, code);
    else history.add(code);
    return true;
  }

  /** Brings back a loadout from the history, as it was: no locks, no spin. */
  function restore(code: string) {
    if (!index) return;
    const locks = decodeLoadout(code);
    if (!locks) return;
    const chosen = locks.characterId ? index.snapshot.characters[locks.characterId] : undefined;
    // Keep the side switch truthful, as when picking a character.
    if (chosen && settings.role !== "any" && settings.role !== chosen.role) {
      settings.setRole(chosen.role);
    }
    reveal.settle();
    pinned = new Set();
    rerolled = null;
    spun = false;
    apply(roll(index, rollSettings(), newSeed(), locks), new Set(), true);
  }

  /**
   * The spin's material: per side, a handful of random portraits and perk icons, loaded now so the
   * spin never waits on the network (all 100 portraits would be about 3 MB).
   */
  function spinPools(loaded: SiteData) {
    const pick = (urls: (string | null)[], count: number) => {
      const shuffled = urls.filter((url): url is string => url !== null);
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
      }
      const chosen = shuffled.slice(0, count);
      for (const url of chosen) new Image().src = url;
      return chosen;
    };
    const { snapshot } = loaded.index;
    const side = (role: "survivor" | "killer") => ({
      faces: pick(
        Object.values(snapshot.characters)
          .filter((c) => c.role === role)
          .map((c) => iconUrl(loaded.icons.characters[c.id])),
        10,
      ),
      perkIcons: pick(
        Object.values(snapshot.perks)
          .filter((p) => p.role === role)
          .map((p) => iconUrl(loaded.icons.perks[p.id])),
        16,
      ),
    });
    return { survivor: side("survivor"), killer: side("killer") };
  }

  /**
   * Plays a full roll out as a slot spin: every unlocked slot whirls and lands in turn, with a
   * thud (if sound is on) and a heartbeat under a killer. Skipped when motion is off.
   */
  function beginReveal() {
    spun = false;
    clearInterval(heartbeatTimer);
    motion.load();
    if (!loadout || !pools || !motion.on) return;
    const pool = pools[loadout.role];
    const started = reveal.start({
      faces: pool.faces,
      perkIcons: pool.perkIcons,
      character: !pinned.has("character"),
      perks: loadout.perkIds.map((id, slot) => id !== null && !pinned.has(slot)),
      onLand: (slot) => sound.thud(slot === "character" ? 1 : 0.75),
      onDone: () => clearInterval(heartbeatTimer),
    });
    if (!started) return;
    spun = true;
    flight += 1;
    if (loadout.role === "killer" && sound.enabled) {
      sound.heartbeat();
      heartbeatTimer = setInterval(() => sound.heartbeat(), 430);
    }
  }

  /**
   * While a spin plays, any click lands it at once, then does what it does (turning motion off
   * mid-spin, locking a perk...). Only Roll is held back: pressed again it just lands this roll.
   */
  function skipSpin(event: MouseEvent) {
    if (!reveal.active) return;
    reveal.finish();
    if (rollButton && event.target instanceof Node && rollButton.contains(event.target)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  /** The ids in the slots the person locked. */
  function pinnedIds(): Set<string> {
    if (!loadout) return new Set();
    const locks = lockLoadout(loadout, new Set(ALL_SLOTS.filter((s) => !pinned.has(s))));
    const ids = [
      locks.characterId,
      ...(locks.perkIds ?? []),
      locks.itemId,
      ...(locks.addonIds ?? []),
      locks.offeringId,
    ];
    return new Set(ids.filter((id): id is string => typeof id === "string"));
  }

  function rollAll() {
    if (!index) return;
    rerolled = null;
    const free = new Set(ALL_SLOTS.filter((s) => !pinned.has(s)));
    const locks = loadout ? lockLoadout(loadout, free) : {};
    if (apply(roll(index, rollSettings(), newSeed(), locks), pinnedIds())) beginReveal();
  }

  /** This character, locked, with everything else rolled for them. */
  function pickCharacter(characterId: string) {
    if (!index) return;
    const chosen = index.snapshot.characters[characterId];
    if (!chosen) return;
    // Keep the side switch truthful: picking a killer while it says "Survivor" moves it.
    if (settings.role !== "any" && settings.role !== chosen.role) settings.setRole(chosen.role);
    pinned = new Set<Slot>(["character"]);
    rerolled = null;
    const result = roll(index, rollSettings(), newSeed(), { characterId });
    if (apply(result, new Set([characterId]))) beginReveal();
  }

  /** Rolls a loadout around one perk, locked in the first slot, for its side. */
  function pickPerk(perkId: string) {
    if (!index) return;
    const perk = index.snapshot.perks[perkId];
    if (!perk) return;
    if (settings.role !== perk.role) settings.setRole(perk.role);
    pinned = new Set<Slot>([0]);
    rerolled = null;
    const result = roll(index, rollSettings(), newSeed(), { perkIds: [perkId] });
    if (apply(result, new Set([perkId]))) beginReveal();
  }

  function valueIn(l: Loadout, slot: Slot): string | null {
    if (slot === "character") return l.characterId;
    if (slot === "item") return l.itemId ?? NO_ITEM;
    if (slot === "offering") return l.offeringId;
    if (typeof slot === "number") return l.perkIds[slot] ?? null;
    return l.addonIds[Number(slot.slice("addon-".length))] ?? null;
  }

  function rerollOne(slot: Slot | null) {
    if (!index || !loadout || slot === null) return;
    const before = loadout;
    rerolled = slot;
    spun = false;
    reveal.settle();
    apply(
      rerollSlot(index, rollSettings(), before, slot, newSeed(), pinned),
      pinnedIds(),
      false,
      true,
    );
    // Say why a re-roll changed nothing, rather than leave the button looking broken.
    if (loadout !== before && valueIn(loadout, slot) === valueIn(before, slot)) {
      const addonPinned = [...pinned].some((s) => typeof s === "string" && s.startsWith("addon-"));
      notice =
        slot === "character" && before.role === "killer" && addonPinned
          ? "The locked add-ons belong to this killer’s power. Unlock them to change killer."
          : "Nothing else fits this slot with your settings.";
    }
  }

  /** What a slot holds, by id and name; null for an empty slot or "no item". */
  function thingIn(slot: Slot): { id: string; name: string; perkRole: string | null } | null {
    if (!index || !loadout) return null;
    const id = valueIn(loadout, slot);
    if (!id || id === NO_ITEM) return null;
    const { snapshot } = index;
    const found =
      slot === "character"
        ? snapshot.characters[id]
        : slot === "item"
          ? snapshot.items[id]
          : slot === "offering"
            ? snapshot.offerings[id]
            : typeof slot === "number"
              ? snapshot.perks[id]
              : snapshot.addons[id];
    if (!found) return null;
    return { id, name: found.name, perkRole: typeof slot === "number" ? loadout.role : null };
  }

  /**
   * Bans what's in a slot (never rolled again), or skips it until the tab closes, and rolls
   * something else in its place.
   */
  function dropFrom(slot: Slot, how: "ban" | "skip") {
    const thing = thingIn(slot);
    if (!thing || reveal.active) return;
    if (how === "ban") settings.setBanned([thing.id], true);
    else settings.setAvoided(thing.id, true);
    if (pinned.has(slot)) togglePin(slot);
    rerollOne(slot);
    lastBan = { ...thing, how };
    // The slot's Ban button now holds something else: move focus off it, so a double click
    // doesn't ban that one too.
    void tick().then(() => undoButton?.focus());
  }

  function undoBan() {
    if (!lastBan) return;
    if (lastBan.how === "ban") settings.setBanned([lastBan.id], false);
    else settings.setAvoided(lastBan.id, false);
    lastBan = null;
    rollButton?.focus();
  }

  /** The slot an event happened in, from the `data-slot` on its box. */
  function slotAt(target: EventTarget | null): { slot: Slot; box: HTMLElement } | null {
    if (!(target instanceof Element)) return null;
    const box = target.closest<HTMLElement>("[data-slot]");
    const raw = box?.dataset.slot;
    if (!box || raw === undefined) return null;
    return { slot: /^\d+$/.test(raw) ? Number(raw) : (raw as Slot), box };
  }

  const SLOT_NAMES: Record<string, string> = {
    character: "character",
    item: "item",
    offering: "offering",
  };
  const slotName = (slot: Slot) =>
    typeof slot === "number"
      ? "perk"
      : (SLOT_NAMES[slot] ?? (slot.startsWith("addon-") ? "add-on" : "slot"));

  /** A rolled slot's own menu, in place of the browser's (which stays for selected text). */
  function openSlotMenu(event: MouseEvent) {
    const hit = slotAt(event.target);
    if (!hit || !loadout || reveal.active) return;
    if (window.getSelection()?.toString()) return;
    const { slot, box } = hit;
    const thing = thingIn(slot);
    const fixed = typeof slot === "number" && fixedPerks;
    if (fixed || (!thing && slot !== "item")) return;
    event.preventDefault();
    const name = slotName(slot);
    const locked = pinned.has(slot);
    const items: SlotMenuItem[] = [];
    if (!locked) {
      items.push({ label: `Re-roll this ${name}`, action: () => rerollOne(slot) });
    }
    items.push({
      label: locked ? "Unlock" : "Lock",
      hint: locked ? "Rolls will change it again" : "Rolls keep it",
      action: () => togglePin(slot),
    });
    if (thing) {
      items.push(
        {
          label: "Skip for now",
          hint: "Not rolled again until you close this tab",
          action: () => dropFrom(slot, "skip"),
        },
        {
          label: "Ban",
          hint: "Never rolled again. Middle-click bans too",
          danger: true,
          action: () => dropFrom(slot, "ban"),
        },
      );
    }
    // From the keyboard's menu key the point is 0, 0: open at the slot's corner instead.
    const rect = box.getBoundingClientRect();
    const fromKeyboard = event.clientX === 0 && event.clientY === 0;
    void slotMenu?.show(
      thing?.name ?? "No item",
      items,
      fromKeyboard ? rect.left + 16 : event.clientX,
      fromKeyboard ? rect.top + 16 : event.clientY,
    );
  }

  /** Middle-click bans what's in a slot, with an undo. */
  function middleClick(event: MouseEvent) {
    if (event.button !== 1) return;
    const hit = slotAt(event.target);
    if (!hit || (typeof hit.slot === "number" && fixedPerks)) return;
    event.preventDefault();
    dropFrom(hit.slot, "ban");
  }

  function togglePin(slot: Slot | null) {
    if (slot === null) return;
    const next = new Set(pinned);
    if (!next.delete(slot)) next.add(slot);
    else notice = null; // It may say to unlock this.
    pinned = next;
  }

  function toggleEffect(slot: number) {
    const next = new Set(openEffects);
    if (!next.delete(slot)) next.add(slot);
    openEffects = next;
  }

  const allEffectsOpen = $derived(openEffects.size === PERK_SLOTS);

  const COPY_FAILED = "Couldn’t copy the link. Copy it from your browser’s address bar instead.";

  let copiedTimer: ReturnType<typeof setTimeout> | undefined;

  async function copyLink() {
    if (!loadout) return;
    const link = `${location.origin}${location.pathname}?${encodeLoadout(loadout)}`;
    try {
      await navigator.clipboard.writeText(link);
      // Off, then on once the DOM has caught up, so a second copy is read out again.
      copied = false;
      await tick();
      copied = true;
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => (copied = false), 2500);
      if (notice === COPY_FAILED) notice = null;
    } catch {
      notice = COPY_FAILED;
    }
  }

  function chooseRole(role: RoleChoice) {
    settings.setRole(role);
    // Locks pin the role, so switching to the other side starts from a clean slate.
    if (loadout && role !== "any" && role !== loadout.role) unlockAll();
    rollAll();
  }

  function unlockAll() {
    pinned = new Set();
  }

  /** The roll settings as they were when Settings opened, to tell on closing if they changed. */
  let settingsBefore = "";

  function openSettings(tab?: Parameters<SettingsPanel["open"]>[0]) {
    settingsBefore = JSON.stringify([settings.role, settings.prefs]);
    settingsPanel?.open(tab);
  }

  /** Done in Settings: a change shows at once (locks kept) rather than at the next Roll. */
  function settingsClosed() {
    if (!loadout || JSON.stringify([settings.role, settings.prefs]) !== settingsBefore) rollAll();
  }

  /**
   * Keys for rolling, when no field or panel has them: R rolls (or lands a spin), 1 to 4 re-roll
   * a perk, C chooses a character and H opens the history.
   */
  function onKey(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || !index) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
    ) {
      return;
    }
    if (document.querySelector("dialog[open]")) return;
    const key = event.key.toLowerCase();
    if (key === "r") {
      if (reveal.active) reveal.finish();
      else rollAll();
    } else if (/^[1-4]$/.test(key) && loadout?.perkIds[Number(key) - 1]) {
      if (reveal.active) reveal.finish();
      const slot = Number(key) - 1;
      if (fixedPerks) notice = "Adept’s perks come with the character, so they can’t be re-rolled.";
      else if (pinned.has(slot)) notice = `Perk ${key} is locked. Unlock it to re-roll it.`;
      else rerollOne(slot);
    } else if (key === "c") {
      picker?.open(loadout?.role);
    } else if (key === "h") {
      historyPanel?.open();
    } else {
      return;
    }
    event.preventDefault();
  }

  /** Points of a flat-topped hexagon centred in a 48×48 box. */
  function hexagon(radius: number): string {
    return Array.from({ length: 6 }, (_, i) => {
      const angle = (Math.PI / 3) * i;
      const x = 24 + radius * Math.cos(angle);
      const y = 24 + radius * Math.sin(angle);
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    }).join(" ");
  }

  function ownerLabel(ownerId: string | null): string {
    if (ownerId === null) return "General perk";
    const owner = index?.snapshot.characters[ownerId];
    return owner ? `${owner.name}’s perk` : "Unique perk";
  }

  const roles: { value: RoleChoice; label: string }[] = [
    { value: "any", label: "Either side" },
    { value: "survivor", label: "Survivor" },
    { value: "killer", label: "Killer" },
  ];

  const pressable =
    "transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97]";
  const quietButton = [
    "rounded-md px-2.5 py-1.5 text-quiet hover:bg-raised hover:text-ink disabled:opacity-50 sm:px-3",
    pressable,
  ];
</script>

<svelte:head>
  <title>Roll a loadout · Fogroll</title>
  <meta property="og:title" content="A Dead by Daylight loadout, rolled on Fogroll" />
  <meta
    property="og:description"
    content="Open it to see the character, perks, item or power, add-ons and offering, or roll your own."
  />
</svelte:head>

<svelte:window
  onclickcapture={skipSpin}
  onkeydown={onKey}
  oncontextmenu={openSlotMenu}
  onauxclick={middleClick}
  onmousedown={(event) => {
    // Middle-click on a slot bans it: keep the browser from starting to scroll.
    if (event.button === 1 && slotAt(event.target)) event.preventDefault();
  }}
/>
<SlotMenu bind:this={slotMenu} />

<div class="mx-auto max-w-6xl px-5 pt-8 pb-16 sm:px-8">
  <h1 class="sr-only">Roll a Dead by Daylight loadout</h1>

  <div
    class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-lg border border-rule bg-raised p-2"
  >
    <fieldset class="flex gap-1 font-display text-base sm:text-lg" disabled={!settings.ready}>
      <legend class="sr-only">Play as</legend>
      {#each roles as option (option.value)}
        {const selected = $derived(settings.ready && settings.role === option.value)}
        <label
          class={[
            "cursor-pointer rounded-md px-3 py-1 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
            pressable,
            selected ? "bg-ink text-paper" : "text-quiet hover:bg-lifted hover:text-ink",
          ]}
        >
          <input
            type="radio"
            name="role"
            class="sr-only"
            value={option.value}
            checked={selected}
            onchange={() => chooseRole(option.value)}
          />
          {option.label}
        </label>
      {/each}
    </fieldset>

    <div class="flex flex-wrap items-center gap-1 font-display text-base sm:text-lg">
      {#if anyLocked}
        <button
          type="button"
          class={quietButton}
          onclick={() => {
            unlockAll();
            // This button disappears once nothing is locked; keep focus somewhere useful.
            rollButton?.focus();
          }}
        >
          Unlock all
        </button>
      {/if}
      <button
        type="button"
        class={quietButton}
        disabled={!index}
        onclick={() => picker?.open(loadout?.role)}
      >
        Choose character
      </button>
      <button
        type="button"
        class={[...quietButton, "min-w-[6.5rem]"]}
        disabled={!loadout}
        onclick={copyLink}
      >
        {copied ? "Link copied" : "Copy link"}
      </button>
      <button
        type="button"
        class={quietButton}
        disabled={!index}
        onclick={() => historyPanel?.open()}
      >
        History
      </button>
      <button
        type="button"
        class={[
          "rounded-md border border-rule px-3.5 py-1.5 text-ink hover:border-quiet hover:bg-lifted disabled:opacity-50",
          pressable,
        ]}
        disabled={!index}
        onclick={() => openSettings()}
      >
        Settings
      </button>
      <!-- On phones this becomes a bar pinned to the bottom of the screen, always in thumb reach. -->
      <div
        class="max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-10 max-sm:border-t max-sm:border-rule max-sm:bg-paper max-sm:px-5 max-sm:pt-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        <button
          type="button"
          class={[
            "min-w-36 rounded-md bg-accent px-5 py-1.5 font-semibold text-on-accent shadow-[0_0_24px_-6px_var(--accent)] hover:bg-accent-hover disabled:opacity-50 max-sm:w-full max-sm:py-3",
            pressable,
          ]}
          disabled={!index}
          aria-keyshortcuts="R"
          bind:this={rollButton}
          onclick={rollAll}
        >
          {anyLocked ? "Roll the rest" : "Roll"}
          <kbd
            class="ml-1.5 hidden rounded border border-on-accent/30 px-1 font-display text-sm font-medium opacity-70 [@media(hover:hover)_and_(pointer:fine)]:inline"
            aria-hidden="true"
          >
            R
          </kbd>
        </button>
      </div>
    </div>
  </div>

  <p class="sr-only" aria-live="polite">{announcement}</p>
  <p class="sr-only" aria-live="polite">{copied ? "Link copied." : ""}</p>

  <div aria-live="polite" class="mt-5 max-w-[70ch] space-y-2 empty:hidden">
    {#if data.status === "failed"}
      <div
        class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border-l-4 border-accent bg-raised px-4 py-3"
      >
        <p>{data.message}</p>
        <button
          type="button"
          class={[...quietButton, "font-display text-lg text-ink underline underline-offset-4"]}
          onclick={() => location.reload()}
        >
          Try again
        </button>
      </div>
    {/if}
    {#if problem}
      <div
        class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border-l-4 border-accent bg-raised px-4 py-3"
      >
        <p>{problem}</p>
        <button
          type="button"
          class={[...quietButton, "font-display text-lg text-ink underline underline-offset-4"]}
          onclick={() => openSettings()}
        >
          Open settings
        </button>
      </div>
    {/if}
    {#if notice}
      <p class="rounded-md border-l-4 border-rule bg-raised px-4 py-3 text-quiet">{notice}</p>
    {/if}
    {#if lastBan}
      <div
        class={[
          "flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border-l-4 bg-raised px-4 py-3 text-quiet",
          lastBan.how === "ban" ? "border-stain/70" : "border-rule",
        ]}
      >
        <p role="status">
          <span class="text-ink" translate="no">{lastBan.name}</span>
          {lastBan.how === "ban"
            ? "is banned and won’t be rolled again."
            : "is skipped until you close this tab."}
        </p>
        <span class="flex gap-3 font-display text-lg">
          <button
            type="button"
            bind:this={undoButton}
            class="rounded text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent"
            onclick={undoBan}
          >
            Undo
          </button>
          {#if lastBan.how === "ban" && lastBan.perkRole}
            <a
              href="/perks/?side={lastBan.perkRole}#perk-{encodeURIComponent(lastBan.id)}"
              class="rounded text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent"
            >
              See banned perks
            </a>
          {:else if lastBan.how === "ban"}
            <button
              type="button"
              class="rounded text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent"
              onclick={() => openSettings("banned")}
            >
              See all bans
            </button>
          {/if}
        </span>
      </div>
    {/if}
  </div>

  {#if data.status === "loading"}
    <p class="mt-24 text-center text-quiet italic">Walking into the fog…</p>
  {:else if loadout && character}
    <!-- The stage: the character in their side's light. -->
    <section
      data-slot="character"
      aria-label="Character"
      class={[
        "relative mt-8 flex items-end gap-4 border-b border-rule sm:gap-8",
        character.role === "killer" ? "light-killer" : "light-survivor",
      ]}
    >
      <Crows {flight} />
      {const phase = $derived(reveal.phase("character"))}
      {#key character.id}
        <div class="rise relative size-36 shrink-0 sm:size-64">
          <!-- The side's light: a killer's beats (racing while the roll lands), a survivor's flickers. -->
          <span
            class={[
              "glow absolute inset-x-[-25%] top-[10%] bottom-[-30%]",
              character.role === "killer" ? "heartbeat" : "flicker",
              character.role === "killer" && reveal.active && "racing",
            ]}
          ></span>
          <Embers />
          <span class={["relative block size-full", phase === "landed" && "slam"]}>
            {#if phase === "spinning" && reveal.face}
              {#key reveal.face}
                <Portrait src={reveal.face} class="reel size-full" />
              {/key}
            {:else}
              <Portrait src={iconUrl(icons?.characters[character.id])} class="size-full" />
            {/if}
            <span class="flash"></span>
          </span>
        </div>
        <div class="rise min-w-0 flex-1 pb-6 sm:pb-10" style:--delay="60ms">
          <p
            class={[
              "font-display text-lg",
              character.role === "killer" ? "text-stain" : "text-accent",
            ]}
          >
            {character.role === "killer" ? "Killer" : "Survivor"}
          </p>
          <div class={["veil", phase === "spinning" && "veiled"]}>
            <h2
              class="font-display text-5xl leading-[0.92] font-bold tracking-tight text-ink sm:text-8xl"
              translate="no"
            >
              {character.name}
            </h2>
            <p class="mt-2 text-lg text-quiet italic" translate="no">
              {chapterName(index!.snapshot, character.dlcId)}
            </p>
          </div>
        </div>
      {/key}
      <div
        class={[
          "absolute top-0 right-0 rounded-md border-2 transition-[border-color] duration-150",
          pinned.has("character") ? "border-accent" : "border-transparent",
        ]}
      >
        <SlotControls
          label="character"
          locked={pinned.has("character")}
          onToggleLock={() => togglePin("character")}
          onReroll={() => rerollOne("character")}
        />
      </div>
    </section>

    <section aria-labelledby="perks-title" class="mt-8">
      <div class="flex items-baseline justify-between gap-4">
        <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id="perks-title" class="font-display text-2xl font-semibold text-ink">Perks</h2>
          {#if challenge}
            <p class="font-display text-lg text-accent">
              <span class="sr-only">Challenge:</span>
              {challenge}
            </p>
          {/if}
        </div>
        {#if perks.length > 0}
          <button
            type="button"
            class="rounded px-1.5 py-0.5 font-display text-base text-quiet underline decoration-rule underline-offset-2 transition-colors hover:text-ink"
            onclick={() =>
              (openEffects = allEffectsOpen
                ? new Set()
                : new Set(Array.from({ length: PERK_SLOTS }, (_, i) => i)))}
          >
            {allEffectsOpen ? "Hide all effects" : "Show all effects"}
          </button>
        {/if}
      </div>
      <ul class="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <!--
          Keyed by slot, with only the perk's content re-created when it changes: the slot buttons
          stay in place, so keyboard focus survives a re-roll.
        -->
        {#each perks as { perk, slot } (slot)}
          {const locked = $derived(pinned.has(slot))}
          {const delay = $derived(`${STAGGER_MS[slot] ?? 0}ms`)}
          {const icon = $derived(iconUrl(icons?.perks[perk.id]))}
          {const open = $derived(openEffects.has(slot))}
          {const phase = $derived(reveal.phase(slot))}
          {const face = $derived(reveal.perkFaces[slot] ?? null)}
          <li
            data-slot={slot}
            class={[
              "flex flex-col rounded-lg border bg-raised p-4 transition-[border-color] duration-150",
              locked ? "border-accent" : "border-rule",
            ]}
          >
            <div class="flex items-start justify-between gap-2">
              {#key perk.id}
                <!--
                  The perk slot: a bevelled diamond in tier III purple, like the game's, with the
                  perk's line art on top. While it spins, other perks whirl through it.
                -->
                <span
                  class={[entrance, "relative grid size-20 place-items-center"]}
                  style:--delay={delay}
                  aria-hidden="true"
                >
                  <span
                    class={[
                      "relative grid size-20 place-items-center",
                      phase === "landed" && "slam",
                    ]}
                  >
                    <span class="tile-frame size-[3.6rem] rotate-45" data-rarity="veryrare"></span>
                    {#if phase === "spinning" && face}
                      {#key face}
                        <img
                          src={face}
                          alt=""
                          width="128"
                          height="128"
                          class="reel relative size-20"
                        />
                      {/key}
                    {:else if icon}
                      <img src={icon} alt="" width="128" height="128" class="relative size-20" />
                    {/if}
                    <span class="flash"></span>
                  </span>
                </span>
              {/key}
              {#if !fixedPerks}
                <SlotControls
                  label={`perk ${slot + 1}, ${perk.name}`}
                  {locked}
                  onToggleLock={() => togglePin(slot)}
                  onReroll={() => rerollOne(slot)}
                />
              {/if}
            </div>
            {#key perk.id}
              <div
                class={[entrance, "veil mt-2 min-w-0", phase === "spinning" && "veiled"]}
                style:--delay={delay}
              >
                <h3
                  class="font-display text-2xl leading-tight font-semibold text-ink"
                  translate="no"
                >
                  {perk.name}
                </h3>
                <p class="text-sm text-quiet italic">{ownerLabel(perk.ownerId)}</p>
              </div>
            {/key}
            <div class="mt-3 flex items-center justify-between gap-3 font-display text-base">
              <button
                type="button"
                class="flex items-center gap-1 rounded text-quiet transition-colors hover:text-ink"
                aria-expanded={open}
                aria-controls="effect-{slot}"
                onclick={() => toggleEffect(slot)}
              >
                <svg
                  viewBox="0 0 12 12"
                  class={["size-3 transition-transform duration-150", open && "rotate-90"]}
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M4 2.5 8.5 6 4 9.5z" />
                </svg>
                {open ? "Hide effect" : "Show effect"}
              </button>
              {#if !fixedPerks}
                <button
                  type="button"
                  class="rounded px-1 text-quiet transition-colors hover:text-stain-text disabled:opacity-50"
                  disabled={!settings.ready || reveal.active}
                  onclick={() => dropFrom(slot, "ban")}
                >
                  Ban<span class="sr-only">{` ${perk.name} and roll another`}</span>
                </button>
              {/if}
            </div>
            <!-- Sanitized at build time to b, em, br, ul and li with no attributes. -->
            <div
              id="effect-{slot}"
              hidden={!open}
              class="perk-text mt-2 text-sm leading-relaxed text-quiet"
            >
              {@html perk.descriptionHtml}
            </div>
          </li>
        {/each}
        {#each emptySlots as slot (slot)}
          <li
            class="flex flex-col rounded-lg border border-dashed border-rule p-4 text-quiet"
            aria-label={`Perk ${slot + 1}: empty`}
          >
            <span class="relative grid size-20 place-items-center" aria-hidden="true">
              <span class="tile-frame size-[3.6rem] rotate-45 opacity-35" data-rarity="none"></span>
            </span>
            <p class="mt-2 font-display text-2xl leading-tight font-semibold">Empty slot</p>
            <p class="text-sm italic">
              {fixedPerks ? "Adept builds take only their own three." : "Go in without it."}
            </p>
          </li>
        {/each}
      </ul>
    </section>

    <section aria-labelledby="extras-title" class="mt-8">
      <h2 id="extras-title" class="font-display text-2xl font-semibold text-ink">
        {loadout.role === "killer" ? "Power, add-ons and offering" : "Item, add-ons and offering"}
      </h2>
      <ul class="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <!-- Keyed by position, like the perks, so focus survives a re-roll. -->
        {#each extras as extra, i (i)}
          {const locked = $derived(extra.slot !== null && pinned.has(extra.slot))}
          {const delay = $derived(`${EXTRA_STAGGER_MS[i] ?? 0}ms`)}
          <!-- During a spin the unlocked extras wait in the fog, then clear one after another. -->
          {const veiled = $derived(reveal.active && !locked)}
          <li
            data-slot={extra.slot ?? undefined}
            class={[
              "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg border p-3 transition-[border-color] duration-150",
              extra.rarity === null ? "border-dashed border-rule" : "bg-raised",
              locked ? "border-accent" : "border-rule",
            ]}
          >
            {#key extra.key}
              <!--
                Squares for items and add-ons, a hexagon for the offering, as in the game; tinted
                by rarity. An empty slot is a dashed outline.
              -->
              <span
                class={[
                  entrance,
                  "veil relative grid size-12 shrink-0 place-items-center",
                  veiled && "veiled",
                ]}
                style:--delay={delay}
                style:transition-delay={spun && !veiled ? delay : null}
                aria-hidden="true"
              >
                {#if extra.shape === "hexagon"}
                  <svg
                    viewBox="0 0 48 48"
                    class="absolute inset-0 size-12"
                    data-rarity={extra.rarity}
                  >
                    {#if extra.rarity === null}
                      <polygon
                        points={hexagon(21)}
                        class="fill-none stroke-rule [stroke-dasharray:3_3]"
                      />
                    {:else}
                      <!-- The bloodweb look in SVG: rarity glow, dark rim, lit inner edge. -->
                      <defs>
                        <radialGradient id="offering-tile" cx="50%" cy="42%" r="60%">
                          <stop
                            offset="0%"
                            style="stop-color: color-mix(in oklab, var(--rarity) 78%, #0b0e10)"
                          />
                          <stop
                            offset="100%"
                            style="stop-color: color-mix(in oklab, var(--rarity) 30%, #07090a)"
                          />
                        </radialGradient>
                      </defs>
                      <polygon
                        points={hexagon(21)}
                        fill="url(#offering-tile)"
                        stroke="black"
                        stroke-opacity="0.75"
                        stroke-width="3"
                      />
                      <polygon
                        points={hexagon(21)}
                        fill="none"
                        stroke-width="1"
                        style="stroke: color-mix(in oklab, var(--rarity) 55%, #9aa9af)"
                      />
                      <polygon
                        points={hexagon(19.2)}
                        fill="none"
                        stroke="white"
                        stroke-opacity="0.16"
                        stroke-width="1"
                      />
                    {/if}
                  </svg>
                {:else if extra.rarity === null}
                  <span class="absolute size-11 rounded-[3px] border border-dashed border-rule"
                  ></span>
                {:else}
                  <span class="tile-frame size-11 rounded-[3px]" data-rarity={extra.rarity}></span>
                {/if}
                {#if extra.icon}
                  <img src={extra.icon} alt="" width="128" height="128" class="relative size-12" />
                {/if}
              </span>
              <div
                class={[entrance, "veil min-w-0", veiled && "veiled"]}
                style:--delay={delay}
                style:transition-delay={spun && !veiled ? delay : null}
              >
                {#if extra.rarity === null}
                  <p class="font-display text-lg leading-tight font-semibold text-quiet">
                    {extra.name}
                  </p>
                {:else}
                  <h3
                    class="font-display text-lg leading-tight font-semibold text-ink"
                    translate="no"
                  >
                    {extra.name}
                  </h3>
                {/if}
                <p class="text-sm text-quiet italic">{extra.detail}</p>
              </div>
            {/key}
            {#if extra.slot !== null}
              <SlotControls
                label={`${extra.label}, ${extra.name}`}
                {locked}
                onToggleLock={() => togglePin(extra.slot)}
                onReroll={() => rerollOne(extra.slot)}
              />
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

{#if index && icons}
  <SettingsPanel
    bind:this={settingsPanel}
    snapshot={index.snapshot}
    {icons}
    {settings}
    {sync}
    onClose={settingsClosed}
  />
  <CharacterPicker
    bind:this={picker}
    snapshot={index.snapshot}
    {icons}
    current={pinned.has("character") ? (loadout?.characterId ?? null) : null}
    onPick={pickCharacter}
    onRandom={() => {
      const next = new Set(pinned);
      next.delete("character");
      pinned = next;
      rollAll();
    }}
  />
  <HistoryPanel
    bind:this={historyPanel}
    snapshot={index.snapshot}
    {icons}
    entries={history.entries}
    current={loadout ? encodeLoadout(loadout) : null}
    onRestore={restore}
    onClear={() => history.clear()}
  />
{/if}
