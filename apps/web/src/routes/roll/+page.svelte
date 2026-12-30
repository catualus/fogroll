<script lang="ts">
  import {
    ADDON_SLOTS,
    addonSlot,
    challengeLabel,
    decodeLoadout,
    describeRollError,
    encodeLoadout,
    lockLoadout,
    locksAround,
    newSeed,
    NO_ITEM,
    PERK_SLOTS,
    recentIds,
    rerollSlot,
    roll,
    ROLES,
    serializePrefs,
    type EngineIndex,
    type Loadout,
    type RoleChoice,
    type RollResult,
    type RollSettings,
    type Slot,
  } from "@fogroll/engine";
  import { focusOn } from "@fogroll/theme/focus.ts";
  import SlotMenu, { type SlotMenuItem } from "@fogroll/theme/SlotMenu.svelte";
  import { onMount, tick, untrack } from "svelte";
  import { keepAddress } from "#lib/address.svelte.ts";
  import CharacterPicker from "#lib/components/CharacterPicker.svelte";
  import CharacterStage from "#lib/components/CharacterStage.svelte";
  import ExtraSlot, { type Extra } from "#lib/components/ExtraSlot.svelte";
  import HistoryPanel from "#lib/components/HistoryPanel.svelte";
  import PerkSlot from "#lib/components/PerkSlot.svelte";
  import SettingsPanel from "#lib/components/SettingsPanel.svelte";
  import TryAgain from "#lib/components/TryAgain.svelte";
  import { iconUrl, language, type SiteData } from "#lib/data.svelte.ts";
  import spin from "#lib/generated/spin.json";
  import { itemTypeLabel, rarityLabel } from "#lib/labels.ts";
  import { Reveal } from "#lib/reveal.svelte.ts";
  import { motion } from "#lib/motion.svelte.ts";
  import { Retry } from "#lib/retry.svelte.ts";
  import { chapterName } from "#lib/roster.ts";
  import { session } from "#lib/session.ts";
  import { pictureName, pictureWays, Sharing, type PictureWay } from "#lib/sharing.svelte.ts";
  import { sound } from "#lib/sound.svelte.ts";

  const ALL_SLOTS: readonly Slot[] = [
    "character",
    ...Array.from({ length: PERK_SLOTS }, (_, i) => i),
    "item",
    ...Array.from({ length: ADDON_SLOTS }, (_, i) => addonSlot(i)),
    "offering",
  ];

  const { settings, history, sync, forgetful } = session;
  let site = $state.raw<SiteData | null>(null);
  let loadout = $state.raw<Loadout | null>(null);
  let problem = $state<string | null>(null);
  let notice = $state<string | null>(null);
  /** What was just banned or skipped from a slot, and the build it was in, to offer an undo. */
  let lastBan = $state.raw<{
    slot: Slot;
    id: string;
    how: "ban" | "skip";
    from: Loadout;
    locked: boolean;
  } | null>(null);
  let slotMenu: SlotMenu | undefined = $state();
  let undoButton: HTMLButtonElement | undefined = $state();
  /** The slots the person locked. Replaced, never mutated. */
  let pinned = $state.raw<ReadonlySet<Slot>>(new Set());
  const sharing = new Sharing();
  /** Perk slots whose effect text is open. Replaced, never mutated. */
  let openEffects = $state.raw<ReadonlySet<number>>(new Set());
  let settingsPanel: SettingsPanel | undefined = $state();
  let picker: CharacterPicker | undefined = $state();
  let historyPanel: HistoryPanel | undefined = $state();
  /**
   * The side panels built so far. They hold a card for every character and more, which takes a slow
   * phone a while, so the first roll goes first: they follow one at a time once it has landed, or
   * as soon as one is opened.
   */
  const panels = $state({ settings: false, picker: false, history: false });

  const index = $derived(site?.index ?? null);
  const icons = $derived(site?.icons ?? null);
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
        // An English ending doesn't fit a name in another language.
        detail: language.shown === "en" ? `${character.name}’s power` : "Power",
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
  /** Per side, the pictures the spin whirls through, once loaded: kept, so no spin waits for one. */
  const spinPictures = new Map<Loadout["role"], HTMLImageElement[]>();
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined;

  const portrait = $derived(iconUrl(character && icons?.characters[character.id]));
  /** The last rolled portrait that has come. */
  let came = $state<string | null>(null);
  /**
   * Whether the icons of what still spins wait. The portrait lands first, and on a slow connection
   * they'd hold it up if they were asked for together with it.
   */
  const iconsWait = $derived(portrait !== null && came !== portrait);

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

  const loading = new Retry(async (loaded) => {
    const focused = document.activeElement;
    site = loaded;
    firstRoll(loaded.index);
    await tick();
    // The button to try again is gone, with its words.
    if (focused?.isConnected === false) focusOn(rollButton);
  });

  onMount(() => {
    const leave = session.use();
    loading.start();
    return () => {
      loading.stop();
      leave();
    };
  });

  /** What the address asks for, or anything. */
  function firstRoll(index: EngineIndex) {
    const query = new URLSearchParams(location.search);
    const linked = decodeLoadout(query);
    const chosen = query.get("character");
    const perk = query.get("perk");
    const side = query.get("role");
    if (linked) {
      // A shared link opens its loadout, with the side switch on its character's side, as when
      // bringing one back from the history.
      const own = linked.characterId ? index.snapshot.characters[linked.characterId] : undefined;
      if (own && settings.role !== "any" && settings.role !== own.role) settings.setRole(own.role);
      if (apply(roll(index, rollSettings(), newSeed(), linked), new Set(), true)) beginReveal();
    } else if (chosen && index.snapshot.characters[chosen]) {
      // From the roster: this character, the rest rolled.
      pickCharacter(chosen);
    } else if (perk && index.snapshot.perks[perk]) {
      // From the perk browser: this perk locked, the rest rolled.
      pickPerk(perk);
    } else {
      // From the landing page's two doors, or its link that leaves the side to the fog.
      const door = roles.find((r) => r.value === side);
      if (door) settings.setRole(door.value);
      rollAll();
    }
  }

  // The address bar always holds this loadout's link, without adding browser history entries; the
  // roll history keeps it instead.
  $effect(() => {
    if (loadout) keepAddress(`?${encodeLoadout(loadout)}`);
  });

  // A sync link asks before it does anything (or says why it can't be used), in Settings, as soon
  // as the game data is there.
  $effect(() => {
    if (index && (sync.offered || sync.linkError)) untrack(() => openSettings("sync"));
  });

  // Whenever a roll has been left alone for a moment, the next panel is built, ready to open.
  $effect(() => {
    const next = (["settings", "picker", "history"] as const).find((panel) => !panels[panel]);
    if (!next || !loadout || reveal.active) return;
    const timer = setTimeout(() => (panels[next] = true), 500);
    return () => clearTimeout(timer);
  });

  /** The settings to roll with; with "no repeats" on, the last few rolls are left out too. */
  function rollSettings(): RollSettings {
    const recent = settings.noRepeats
      ? recentIds(history.entries.map((entry) => decodeLoadout(entry.code)))
      : [];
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
    sharing.clear();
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
    const code = encodeLoadout(result.loadout);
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
   * Loads what a side's spin whirls through: a few small pictures the build made, about 55 kB.
   * Only once it spins: asked for sooner, they'd hold up the first roll on a slow connection.
   */
  function loadSpin(role: Loadout["role"]) {
    if (spinPictures.has(role)) return;
    const pictures = [...spin[role].faces, ...spin[role].perkIcons].map((url) => {
      const picture = new Image();
      picture.src = url;
      return picture;
    });
    spinPictures.set(role, pictures);
  }

  /** Notes when the rolled portrait has come: its `load` passes here on the way to it. */
  function noticePortrait({ target }: Event) {
    if (target instanceof HTMLImageElement && target.getAttribute("src") === portrait) {
      came = portrait;
    }
  }

  /**
   * Plays a full roll out as a slot spin: every unlocked slot whirls and lands in turn, with a
   * thud (if sound is on) and a heartbeat under a killer. Skipped when motion is off.
   */
  function beginReveal() {
    spun = false;
    clearInterval(heartbeatTimer);
    motion.load();
    if (!loadout || !motion.on) return;
    loadSpin(loadout.role);
    const started = reveal.start({
      faces: spin[loadout.role].faces,
      perkIcons: spin[loadout.role].perkIcons,
      character: !pinned.has("character"),
      perks: loadout.perkIds.map((id, slot) => id !== null && !pinned.has(slot)),
      onLand: (slot) => sound.thud(slot === "character" ? 1 : 0.75),
      onDone: () => {
        clearInterval(heartbeatTimer);
        // The next roll may be the other side's.
        if (settings.role === "any") ROLES.forEach(loadSpin);
      },
    });
    if (!started) return;
    spun = true;
    flight += 1;
    sound.wake();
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

  /**
   * Rolls a loadout around one perk for its side: locked in the first slot, or under Adept with its
   * own character locked.
   */
  function pickPerk(perkId: string) {
    if (!index) return;
    const perk = index.snapshot.perks[perkId];
    if (!perk) return;
    if (settings.role !== perk.role) settings.setRole(perk.role);
    const using = rollSettings();
    const { locks, without } = locksAround(index, using, perk);
    pinned = new Set<Slot>([locks.characterId ? "character" : 0]);
    rerolled = null;
    if (!apply(roll(index, using, newSeed(), locks), new Set([locks.characterId ?? perkId])))
      return;
    if (without) {
      const why =
        without === "adept"
          ? "Adept builds take only the character’s own perks"
          : "This perk isn’t a general one";
      notice = `${why}, so this loadout was rolled without your challenge.`;
    }
    beginReveal();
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

  /** What an id in a slot stands for. */
  function thing(slot: Slot, id: string) {
    if (!index) return undefined;
    const { characters, perks, items, addons, offerings } = index.snapshot;
    if (slot === "character") return characters[id];
    if (slot === "item") return items[id];
    if (slot === "offering") return offerings[id];
    return typeof slot === "number" ? perks[id] : addons[id];
  }

  /** What a slot holds; undefined for an empty slot or "no item". */
  function thingIn(slot: Slot) {
    const id = loadout && valueIn(loadout, slot);
    return id ? thing(slot, id) : undefined;
  }

  /**
   * Bans what's in a slot (never rolled again), or skips it until the tab closes, and rolls
   * something else in its place.
   */
  function dropFrom(slot: Slot, how: "ban" | "skip") {
    const id = thingIn(slot)?.id;
    if (!id || !loadout || reveal.active) return;
    const from = loadout;
    const locked = pinned.has(slot);
    if (how === "ban") settings.setBanned([id], true);
    else settings.setAvoided(id, true);
    if (locked) togglePin(slot);
    rerollOne(slot);
    lastBan = { slot, id, how, from, locked };
    // The slot's Ban button now holds something else: move focus off it, so a double click
    // doesn't ban that one too.
    void tick().then(() => focusOn(undoButton));
  }

  /** Lifts the ban or skip and brings the build back as it was, in the history too. */
  function undoBan() {
    if (!lastBan || !loadout) return;
    const { slot, id, how, from, locked } = lastBan;
    if (how === "ban") settings.setBanned([id], false);
    else settings.setAvoided(id, false);
    // Any other roll since would have taken the offer away, so what's on screen came of the ban.
    history.amend(encodeLoadout(loadout), encodeLoadout(from));
    reveal.settle();
    rerolled = slot;
    spun = false;
    loadout = from;
    if (locked) pinned = new Set([...pinned, slot]);
    problem = null;
    notice = null;
    sharing.clear();
    lastBan = null;
    focusOn(rollButton);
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

  /**
   * A rolled slot's own menu, in place of the browser's (which stays for selected text). Phones
   * and tablets open it from the slot's own button: on an iPhone or iPad even a long press is no
   * right-click.
   */
  function openSlotMenu(event: MouseEvent) {
    const hit = slotAt(event.target);
    if (!hit || !loadout || reveal.active) return;
    const rightClick = event.type === "contextmenu";
    if (rightClick && window.getSelection()?.toString()) return;
    const { slot, box } = hit;
    const held = thingIn(slot);
    const fixed = typeof slot === "number" && fixedPerks;
    if (fixed || (!held && slot !== "item")) return;
    event.preventDefault();
    const name = slotName(slot);
    const locked = pinned.has(slot);
    const items: SlotMenuItem[] = [];
    if (slot === "character") {
      items.push({
        label: "Choose another",
        hint: "Anyone from the roster",
        action: openPicker,
      });
    }
    if (!locked) {
      items.push({ label: `Re-roll this ${name}`, action: () => rerollOne(slot) });
    }
    items.push({
      label: locked ? "Unlock" : "Lock",
      hint: locked ? "Rolls will change it again" : "Rolls keep it",
      action: () => togglePin(slot),
    });
    if (held) {
      items.push(
        {
          label: "Skip for now",
          hint: "Not rolled again until you close this tab",
          action: () => dropFrom(slot, "skip"),
        },
        {
          label: "Ban",
          hint: rightClick ? "Never rolled again. Middle-click bans too" : "Never rolled again",
          danger: true,
          action: () => dropFrom(slot, "ban"),
        },
      );
    }
    // From the keyboard's menu key the point is 0, 0: open at the slot's corner instead.
    const rect = box.getBoundingClientRect();
    const fromKeyboard = event.clientX === 0 && event.clientY === 0;
    void slotMenu?.show(
      held?.name ?? "No item",
      items,
      fromKeyboard ? rect.left + 16 : event.clientX,
      fromKeyboard ? rect.top + 16 : event.clientY,
      held && language.shown,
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
    const opening = !next.delete(slot);
    if (opening) next.add(slot);
    openEffects = next;
    // The text may open past the screen's edge or, on a phone, behind the Roll bar.
    if (opening) {
      void tick().then(() =>
        document
          .getElementById(`effect-${slot}`)
          ?.scrollIntoView({ block: "nearest", behavior: motion.on ? "smooth" : "auto" }),
      );
    }
  }

  const allEffectsOpen = $derived(openEffects.size === PERK_SLOTS);

  function toggleAllEffects() {
    openEffects = allEffectsOpen
      ? new Set()
      : new Set(Array.from({ length: PERK_SLOTS }, (_, i) => i));
  }

  /** The actions a wide toolbar shows as buttons, which phones keep behind one. */
  function openMore(event: MouseEvent & { currentTarget: HTMLElement }) {
    const items: SlotMenuItem[] = [{ label: "Choose character", action: openPicker }];
    if (perks.length > 0) {
      items.push({
        label: allEffectsOpen ? "Hide all effects" : "Show all effects",
        action: toggleAllEffects,
      });
    }
    items.push(
      // Without their hints, as the others have none.
      ...shareItems().map(({ label, action }) => ({ label, action })),
      { label: "History", action: openHistory },
      { label: "Settings", action: () => openSettings() },
    );
    const { left, top } = event.currentTarget.getBoundingClientRect();
    void slotMenu?.show("", items, left, top - 8);
  }

  function openShare(event: MouseEvent & { currentTarget: HTMLElement }) {
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    void slotMenu?.show("", shareItems(), left, bottom + 8);
  }

  const PICTURE_ITEMS: Record<PictureWay, { label: string; hint: string }> = {
    share: { label: "Share picture", hint: "Send it with another app" },
    copy: { label: "Copy picture", hint: "To paste into a chat" },
    save: { label: "Save picture", hint: "As a PNG file" },
  };

  /** What this browser can do with the build's link and its picture. */
  function shareItems(): SlotMenuItem[] {
    if (!loadout) return [];
    const link = `${location.origin}${location.pathname}?${encodeLoadout(loadout)}`;
    return [
      {
        label: "Copy link",
        hint: "Whoever opens it sees this build",
        action: () => void sharing.link(link),
      },
      ...pictureWays().map((way) => ({ ...PICTURE_ITEMS[way], action: () => sharePicture(way) })),
    ];
  }

  function sharePicture(way: PictureWay) {
    if (!site || !index || !loadout || !character) return;
    const { snapshot } = index;
    const build = {
      role: loadout.role,
      character: character.name,
      portrait,
      challenge,
      perks: loadout.perkIds.map((id) => {
        const perk = id ? snapshot.perks[id] : undefined;
        return perk ? { name: perk.name, icon: iconUrl(icons?.perks[perk.id]) } : null;
      }),
      extras,
      lang: language.shown,
    };
    // The file has their English name, as not every program can cope with all letters.
    const { name } = site.english.characters[character.id] ?? character;
    void sharing.picture(way, build, pictureName(name));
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

  // Each opens its panel, which is built first if it isn't there yet.
  async function openPicker() {
    panels.picker = true;
    await tick();
    picker?.open(loadout?.role);
  }

  async function openHistory() {
    panels.history = true;
    await tick();
    historyPanel?.open();
  }

  /** The roll settings as they were when Settings opened, to tell on closing if they changed. */
  let settingsBefore = "";
  /** Written the same way whatever order things were ticked in: off and on again is no change. */
  const settingsNow = () => settings.role + serializePrefs(settings.prefs);

  async function openSettings(tab?: Parameters<SettingsPanel["open"]>[0]) {
    panels.settings = true;
    await tick();
    settingsBefore = settingsNow();
    settingsPanel?.open(tab);
  }

  /** Done in Settings: a change shows at once (locks kept) rather than at the next Roll. */
  function settingsClosed() {
    if (!loadout || settingsNow() !== settingsBefore) rollAll();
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
      void openPicker();
    } else if (key === "h") {
      void openHistory();
    } else {
      return;
    }
    event.preventDefault();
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
  <title>Roll a random Dead by Daylight build · Fogroll</title>
  <meta
    name="description"
    content="A random survivor or killer for Dead by Daylight, with four perks, an item or power, add-ons and an offering. Lock what you like, roll the rest, share it."
  />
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

<!-- Shown twice: in the toolbar on wide screens, and beside Roll in the phone's bar. -->
{#snippet unlock(look: string)}
  {#if anyLocked}
    <button
      type="button"
      class={[...quietButton, look]}
      onclick={() => {
        unlockAll();
        // This button disappears once nothing is locked; keep focus somewhere useful.
        focusOn(rollButton);
      }}
    >
      Unlock all
    </button>
  {/if}
{/snippet}

<!-- The whole build fits one screen: a phone's, under the Roll bar, and a laptop's window. -->
<div class="mx-auto max-w-6xl px-5 pt-3 pb-4 sm:px-8 sm:pt-5 sm:pb-12">
  <h1 class="sr-only">Roll a Dead by Daylight loadout</h1>

  <div
    class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-lg border border-rule bg-raised p-1 sm:p-2"
  >
    <fieldset
      class="flex gap-1 font-display text-lg max-sm:w-full max-sm:flex-wrap"
      disabled={!settings.ready}
    >
      <legend class="sr-only">Play as</legend>
      {#each roles as option (option.value)}
        {const selected = $derived(settings.ready && settings.role === option.value)}
        <label
          class={[
            "cursor-pointer rounded-md px-3 py-1 whitespace-nowrap has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent max-sm:flex-1 max-sm:px-1 max-sm:py-1.5 max-sm:text-center",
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

    <!-- On tablets these take a line of their own, with Roll at its end. -->
    <div
      class="flex flex-wrap items-center gap-1 font-display text-lg max-sm:contents sm:max-lg:grow"
    >
      {@render unlock("max-sm:hidden")}
      <button
        type="button"
        class={[...quietButton, "max-sm:hidden"]}
        disabled={!index}
        onclick={openPicker}
      >
        Choose character
      </button>
      <div class="relative max-sm:hidden">
        <button
          type="button"
          class={quietButton}
          aria-haspopup="menu"
          disabled={!loadout}
          onclick={openShare}
        >
          Share
        </button>
        {#if sharing.said}
          <!-- What was chosen has closed the menu, so it says so in its place. -->
          <p
            class="fog-clear absolute top-full left-1/2 z-20 mt-3 w-max -translate-x-1/2 rounded-md bg-ink px-3 py-1 text-paper"
            aria-hidden="true"
          >
            {sharing.said}
          </p>
        {/if}
      </div>
      <button
        type="button"
        class={[...quietButton, "max-sm:hidden"]}
        disabled={!index}
        onclick={openHistory}
      >
        History
      </button>
      <button
        type="button"
        class={[
          "rounded-md border border-rule px-3.5 py-1.5 text-ink hover:border-quiet hover:bg-lifted disabled:opacity-50 max-sm:hidden",
          pressable,
        ]}
        disabled={!index}
        onclick={() => openSettings()}
      >
        Settings
      </button>
      <!--
        On phones this becomes a bar pinned to the bottom of the screen, always in thumb reach,
        with the other actions behind one button beside Roll.
      -->
      <div
        class="max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-10 max-sm:flex max-sm:gap-2 max-sm:border-t max-sm:border-rule max-sm:bg-paper max-sm:px-5 max-sm:pt-2.5 max-sm:pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:max-lg:ml-auto"
      >
        <button
          type="button"
          class={[
            "grid size-12 shrink-0 place-items-center rounded-md border border-rule text-ink disabled:opacity-50 sm:hidden",
            pressable,
          ]}
          aria-label="More"
          aria-haspopup="menu"
          disabled={!index}
          onclick={openMore}
        >
          <svg viewBox="0 0 20 20" class="size-5" fill="currentColor" aria-hidden="true">
            <circle cx="4" cy="10" r="1.7" />
            <circle cx="10" cy="10" r="1.7" />
            <circle cx="16" cy="10" r="1.7" />
          </svg>
        </button>
        {@render unlock("border border-rule sm:hidden")}
        <button
          type="button"
          class={[
            "min-w-36 rounded-md bg-accent px-5 py-1.5 font-semibold text-on-accent shadow-[0_0_24px_-6px_var(--accent)] hover:bg-accent-hover disabled:opacity-50 max-sm:h-12 max-sm:min-w-0 max-sm:flex-1",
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
  <p class="sr-only" aria-live="polite">{sharing.said}</p>
  {#if sharing.said}
    <!-- On a phone, over the Roll bar. -->
    <p
      class="fog-clear fixed inset-x-0 bottom-22 z-20 mx-auto w-fit rounded-md bg-ink px-3.5 py-1.5 font-display text-lg text-paper sm:hidden"
      aria-hidden="true"
    >
      {sharing.said}
    </p>
  {/if}

  {#if !site}
    <TryAgain
      retry={loading}
      lost="The build didn’t load."
      later="the build comes by itself"
      boxed
    />
  {/if}
  <!-- As wide as what they say, so on a PC one takes a single line and the build stays in view. -->
  <div aria-live="polite" class="mt-3 space-y-2 empty:hidden sm:mt-5 sm:*:w-fit">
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
    {#each [notice, sharing.problem].filter((words) => words !== null) as words (words)}
      <!-- A problem with sharing may come while the page is scrolled down, on a phone. -->
      <p
        class="scroll-mt-4 rounded-md border-l-4 border-rule bg-raised px-4 py-2.5 text-quiet"
        {@attach words === sharing.problem && ((p) => p.scrollIntoView({ block: "nearest" }))}
      >
        {words}
      </p>
    {/each}
    {#if lastBan}
      {const { slot, id, how } = $derived(lastBan)}
      {const perk = $derived(typeof slot === "number" ? index?.snapshot.perks[id] : undefined)}
      <div
        class={[
          "flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border-l-4 bg-raised px-4 py-2.5 text-quiet",
          how === "ban" ? "border-stain/70" : "border-rule",
        ]}
      >
        <p role="status">
          <span class="text-ink" lang={language.shown} translate="no">{thing(slot, id)?.name}</span>
          {how === "ban"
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
          {#if how === "ban" && perk}
            <a
              href="/perks/?side={perk.role}#perk-{encodeURIComponent(id)}"
              class="rounded text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent"
            >
              See banned perks
            </a>
          {:else if how === "ban"}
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
    <!-- Comes with the build, not before it, so nothing jumps. -->
    {#if loadout && forgetful.note}
      <div
        class="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border-l-4 border-rule bg-raised px-4 py-2.5 text-quiet"
      >
        <p>
          {forgetful.note === "keep"
            ? "This browser can delete your characters and bans if you stay away for about a month."
            : "As an app, Fogroll starts empty. To bring everything over, copy the sync link from its settings in your browser."}
        </p>
        <span class="flex gap-3 font-display text-lg">
          <button
            type="button"
            class="rounded text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent"
            onclick={() => openSettings("sync")}
          >
            {forgetful.note === "keep" ? "Keep them" : "Bring it over"}
          </button>
          <button
            type="button"
            class="rounded text-ink underline decoration-rule underline-offset-2 transition-colors hover:decoration-accent"
            onclick={() => {
              forgetful.dismiss();
              // As with "Unlock all": this button goes too.
              focusOn(rollButton);
            }}
          >
            Got it
          </button>
        </span>
      </div>
    {/if}
  </div>

  {#if !site && !loading.trouble}
    <!-- As tall as a build, so the footer doesn't jump when one lands. -->
    <p class="grid min-h-[25rem] place-items-center text-quiet italic lg:min-h-[27rem]">
      Walking into the fog…
    </p>
  {:else if loadout && character}
    <div
      class="mt-3 sm:mt-5 lg:grid lg:grid-cols-[18.5rem_minmax(0,1fr)] lg:gap-x-7 xl:grid-cols-[22rem_minmax(0,1fr)] xl:gap-x-9"
      onloadcapture={noticePortrait}
    >
      <CharacterStage
        {character}
        chapter={chapterName(index!.snapshot, character.dlcId)}
        {portrait}
        locked={pinned.has("character")}
        phase={reveal.phase("character")}
        face={reveal.face}
        spinning={reveal.active}
        {flight}
        onToggleLock={() => togglePin("character")}
        onReroll={() => rerollOne("character")}
        onMenu={openSlotMenu}
      />

      <!-- What they carry, on one sheet. -->
      <div
        class={[
          "sheet @container/build relative flex flex-col rounded-xl border border-rule bg-raised/88",
          character.role === "killer" ? "light-killer" : "light-survivor",
        ]}
      >
        <section aria-labelledby="perks-title" class="flex flex-1 flex-col p-1 sm:p-1.5">
          <div class="flex items-baseline justify-between gap-4 px-2 sm:px-3 sm:pt-1.5 @2xl:px-4">
            <div class="flex flex-wrap items-baseline gap-x-3">
              <h2
                id="perks-title"
                class="font-display text-xl font-semibold text-ink max-sm:sr-only"
              >
                Perks
              </h2>
              {#if challenge}
                <p class="font-display text-lg text-accent max-sm:py-1">
                  <span class="sr-only">Challenge:</span>
                  {challenge}
                </p>
              {/if}
            </div>
            {#if perks.length > 0}
              <button
                type="button"
                class="rounded px-1.5 py-0.5 font-display text-base text-quiet underline decoration-rule underline-offset-2 transition-colors hover:text-ink max-sm:hidden"
                onclick={toggleAllEffects}
              >
                {allEffectsOpen ? "Hide all effects" : "Show all effects"}
              </button>
            {/if}
          </div>
          <ul
            class="grid flex-1 sm:grid-cols-2"
            data-reading={openEffects.size > 0 ? "" : undefined}
          >
            <!--
              Keyed by slot, with only the perk's content re-created when it changes: the slot
              buttons stay in place, so keyboard focus survives a re-roll.
            -->
            {#each perks as { perk, slot } (slot)}
              <PerkSlot
                {perk}
                {slot}
                icon={iconUrl(icons?.perks[perk.id])}
                iconWaits={iconsWait}
                owner={perk.ownerId ? (index?.snapshot.characters[perk.ownerId] ?? null) : null}
                locked={pinned.has(slot)}
                fixed={fixedPerks}
                open={openEffects.has(slot)}
                canDrop={settings.ready && !reveal.active}
                phase={reveal.phase(slot)}
                face={reveal.perkFaces[slot] ?? null}
                {entrance}
                delay="{STAGGER_MS[slot] ?? 0}ms"
                onToggleEffect={() => toggleEffect(slot)}
                onToggleLock={() => togglePin(slot)}
                onReroll={() => rerollOne(slot)}
                onDrop={(how) => dropFrom(slot, how)}
              />
            {/each}
            {#each emptySlots as slot (slot)}
              <li
                class="grid min-h-13.5 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 px-2 text-quiet in-data-reading:content-start sm:gap-x-3 sm:px-3 sm:py-3 @2xl:gap-x-4 @2xl:px-4 @2xl:py-3.5"
                aria-label={`Perk ${slot + 1}: empty`}
              >
                <span
                  class="relative grid size-12 place-items-center sm:size-16 @2xl:size-19"
                  aria-hidden="true"
                >
                  <span
                    class="tile-frame size-8 rotate-45 opacity-35 sm:size-11 @2xl:size-13"
                    data-rarity="none"
                  ></span>
                </span>
                <div>
                  <p class="font-display text-xl leading-[1.1] font-semibold @2xl:text-2xl">
                    Empty slot
                  </p>
                  <p class="text-sm italic max-sm:leading-tight">
                    {fixedPerks ? "Adept builds take only their own three." : "Go in without it."}
                  </p>
                </div>
              </li>
            {/each}
          </ul>
        </section>

        <section aria-labelledby="extras-title" class="border-t border-rule p-1 sm:p-1.5">
          <h2 id="extras-title" class="sr-only">
            {loadout.role === "killer"
              ? "Power, add-ons and offering"
              : "Item, add-ons and offering"}
          </h2>
          <ul class="grid grid-cols-2 max-[21rem]:grid-cols-1">
            <!-- Keyed by position, like the perks, so focus survives a re-roll. -->
            {#each extras as extra, i (i)}
              {const locked = $derived(extra.slot !== null && pinned.has(extra.slot))}
              {const delay = $derived(`${EXTRA_STAGGER_MS[i] ?? 0}ms`)}
              <!-- During a spin the unlocked extras wait in the fog, then clear one by one. -->
              {const veiled = $derived(reveal.active && !locked)}
              <ExtraSlot
                {extra}
                iconWaits={iconsWait}
                {locked}
                {veiled}
                {entrance}
                {delay}
                clearDelay={spun && !veiled ? delay : null}
                onToggleLock={() => togglePin(extra.slot)}
                onReroll={() => rerollOne(extra.slot)}
                onMenu={openSlotMenu}
              />
            {/each}
          </ul>
        </section>
      </div>
    </div>
  {/if}
</div>

{#if site && index && icons}
  {#if panels.settings}
    <SettingsPanel
      bind:this={settingsPanel}
      snapshot={index.snapshot}
      english={site.english}
      {icons}
      {settings}
      {sync}
      forgets={forgetful.here === "tab"}
      onClose={settingsClosed}
    />
  {/if}
  {#if panels.picker}
    <CharacterPicker
      bind:this={picker}
      snapshot={index.snapshot}
      english={site.english}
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
  {/if}
  {#if panels.history}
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
{/if}

<style>
  /*
   * The build's sheet, with the character's light on it: from above on narrow screens, where they
   * stand on its edge, and from the left where they stand beside it.
   */
  .sheet {
    --spill: 15rem 8rem at 4rem 0%;
    background-image: radial-gradient(ellipse var(--spill), var(--light-14), transparent);
  }
  @media (width >= 64rem) {
    .sheet {
      --spill: 16rem 24rem at 0% 60%;
    }
  }
</style>
