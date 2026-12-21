; Fogroll's words for the plain installer's welcome and finish pages. Tauri includes this file
; before it declares the pages, so these take the place of the stock "Setup will guide you..."
; text. Most people install with Fogroll Setup (apps/setup), which runs this installer silently;
; these pages are for anyone who runs it directly. Updates skip them: a progress bar only.

!define MUI_WELCOMEPAGE_TITLE "Welcome to Fogroll Helper"
!define MUI_WELCOMEPAGE_TEXT "A streak overlay for Dead by Daylight. It rolls your loadout, keeps your streak, and shows both over the game while you play.$\r$\n$\r$\nIt installs just for you, without administrator rights. It never changes the game or reads its memory.$\r$\n$\r$\nClick Next to continue."

; Uninstalling takes the helper off the list of programs Windows starts at sign-in ("Start with
; Windows" in the helper). If an update's reinstall removes it, the helper puts it back on start.
!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Fogroll Helper"
!macroend

!macro NSIS_HOOK_PREFINISHPAGE
  !define MUI_FINISHPAGE_TITLE "Fogroll Helper is ready"
  !define MUI_FINISHPAGE_TEXT "After each match, enter the result in the helper, or in game with its hotkeys: Ctrl+Alt+W for a win and Ctrl+Alt+L for a loss, by default.$\r$\n$\r$\nThe overlay shows over Dead by Daylight in borderless windowed mode. New versions are offered in the helper's window, never mid-game."
  !define MUI_FINISHPAGE_RUN_TEXT "Start Fogroll Helper"
!macroend
