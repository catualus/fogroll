# What's new in Fogroll Helper

For players: a line for each change they'll notice, in plain words, as the helper shows it as it is.
It does when it offers an update and once after it, and the release page has the list too. What isn't
released yet goes under "Next", which becomes the version's number when it is
([how](../../docs/maintaining.md#making-a-release)).

## 0.2.21

- Fogroll Setup says it's installed only once the new version is really there, and what's in the way
  when it isn't.
- Fogroll Setup stays open until it's done, and never puts an older version over a newer one.
- Fogroll Setup cleans up after itself, and the Enter key works in it from the start.

## 0.2.20

- The Run page opens again after you skip something and then ban it, or ban the same thing twice;
  before, it stayed shut until a restart.
- Undo after a ban or skip brings back the loadout you had, not only what was banned.
- The hatch and gates buttons go by the side of your last match, also when the next loadout is for
  the other side.
- Undo next to a daily copy no longer takes back a match you fixed after going back to it.
- The Run and History pages no longer show messages that belong to other pages.
- The note that nobody can be rolled goes away once you unban someone or change sides.
- The Run page names your own hotkeys for hooks and kills after you change them.
- Correcting an icon on the Scoreboard page no longer carries over to the next match.
- The boxes for running in the background go back to how they were when Windows refuses a change.
- New addresses for OBS stay hidden until you ask to see them.

## 0.2.19

- The perks of the Halloween, Hellraiser and Chucky characters are rolled as general ones, under the
  names the game gives them, for players without those characters.
- Picking a hotkey takes the key you press on a German, French or other keyboard, and shows it as
  it's printed there. If one of yours never worked, pick it again.
- Numpad hotkeys with Shift held are refused, as Windows never passes them on.
- New Adepts are noticed after you play, not only when the helper starts, and it tries again when
  Steam couldn't be reached.
- The Adept challenge leaves out characters who have no Adept on Steam, while anyone else is left.
- The box for starting with Windows shows when Task Manager has it switched off, and ticking it
  switches it on again.

## 0.2.18

- The History page opens again when the PC's clock was wrong over midnight, or two synced PCs' clocks
  differ. It lists matches by their time.
- A result entered by hotkey, button or phone after you rolled the next build goes with the character
  you played, also in Ironman.
- Randomizer keeps the build you rolled yourself when you enter the match before it.
- A match from before you changed the mode is no longer offered for the new mode's streak.
- Undoing a change to Ironman brings back the side and build you had, until the helper is closed.
- When hatch escapes don't count, marking the hatch now takes one off a team's escapes.
- Your best streak is right on the History page of a PC that doesn't have your older matches.
- Randomizer rolls the next build when you change your last match from void to a win or loss.

## 0.2.17

- Offerings that are no longer in the game aren't rolled anymore, nor are those that only come with an
  event. With sync on, the website's settings can bring both back.
- What you skip for now stays out when "No repeats" runs out of characters or perks, and "No repeats"
  leaves out as much as it still can.
- Re-rolling single slots no longer makes "No repeats" forget the loadouts before.
- Re-rolling one slot of a themed build keeps its theme, even when you own few characters.
- Re-rolling only the character keeps the build's challenge when you've chosen another on the website
  since.

## 0.2.16

- A match you didn't enter stays on offer when the next scoreboard comes, and goes in its own place in
  your streak.
- A result entered as soon as you died is recognised when the scoreboard comes up to ten minutes later,
  so the match isn't counted twice.
- Icons the helper doesn't know yet have nothing chosen until you say escaped, died or disconnected.
- An offered result has a "Read wrong?" link, which takes you to where its icons are put right.
- Hooks you count in the next match no longer go with the last one's result.
- Reading an older saved picture no longer replaces the result on offer.
- The Scoreboard page says when the game's exclusive fullscreen may keep the helper from seeing it.
- A saved picture that can't be opened is no longer said to be something other than the scoreboard.
- Two matches with nearly the same scores are told apart.

## 0.2.15

- Perks you ban in the helper stay banned when you've changed settings on the website too. The website's
  whole settings used to replace the helper's.
- A streak or settings file damaged on one PC no longer replaces the good synced copy with an older one.
- When you choose which streak to keep without a connection, matches you enter afterwards aren't lost:
  you're asked again instead.
- You're no longer asked which streak to keep just because the connection dropped while syncing.
- Lifting a ban, or turning "No repeats" on or off, syncs within seconds, also while you play.

## 0.2.14

- Phone control no longer gets stuck on "No answer from the helper" after a moment without internet,
  and connects again by itself in more cases.
- Unpairing all phones hides the pairing code, so whoever saw the old one doesn't see the new one too.

## 0.2.13

- A chat vote changes only the perk your chat chose. After you'd picked another challenge on the
  website, it could change all four, and so could rolling one perk again yourself.
- Ending a chat vote no longer starts another by accident, and a vote goes on when you change an
  add-on, the item or the offering.
- When the connection to your chat is lost, the card says so instead of "Nobody voted". If Twitch ends
  a vote, your phone shows why.
- Your Twitch sign-in is no longer lost when another program has its file open for a moment.

## 0.2.12

- Streaming on Twitch? Your chat can vote on which perk is rolled again. Sign in on the Overlay page,
  then start a vote from the Run page, with a hotkey or from your phone.
- The big portrait beside your loadout is sharper, most of all on high-resolution screens.
- The OBS sources look right in OBS 28 to 30 too. There, the diamonds were squares and the letters
  for wins and losses couldn't be read.
- With a challenge on, the overlay's lower edge is no longer cut off while a hotkey's message takes
  two lines.

## 0.2.11

- The helper says what's new when it offers an update, and once more after it.
- The window comes back after an update, even when the helper was started with Windows.
- Syncing stays off once you stop it, and a deleted copy stays deleted, even in the middle of a sync.
  If Windows can't save that, the helper tells you.
- When the synced copy can't be deleted, or a new sync code can't be saved, the Sync page says so and
  you can try again.
- The helper waits when a virus scanner or other program is using its files as it starts. Before,
  syncing could stay off, hotkeys and settings go back to the defaults, or OBS sources stay blank.
- A hotkey that another program was using works again a few seconds after it's free, whichever key it
  is.
- The helper starts even when its streak or settings file is damaged beyond reading, and goes back to
  the copy from before.
- The helper's version is at the foot of every page.

## 0.2.10

- Characters, perks and items have their names in the language you play in, on the overlay and your
  phone too. You can pick another one at the foot of the window.
- The Epic version gets the warning about exclusive fullscreen too, where no overlay can show.
- A long character name gets smaller letters on the overlay instead of being cut off.
- A number key that another program was using works again a few seconds after it's free.
- The helper says so when it can't save your settings, and a full disk no longer keeps new game
  data out.
