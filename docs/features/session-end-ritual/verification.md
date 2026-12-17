---
status: Draft
owner: "Vasiliy"
reviewers: []
updated_at: "2026-12-17"
feature_size: "M"
---

# On-device verification — session-end ritual

> The checks only a person at a Mac can do. Automated tests cover the ritual rules, the controller
> with fake windows and clock, the screens, and an end-to-end run through the invitation, the sunset
> and the break (`npm test`, `npm run test:e2e`). They cannot show whether a letter is lost while
> the invitation appears, where the keyboard goes after a window closes, how a full-screen app, a
> Space or a second display behaves, or whether the ritual feels calm. Those run here.
> Design: [session-end ritual design](../../superpowers/specs/2026-12-16-session-end-ritual-design.md).
> Decision and window options: [repo ADR-0004](../../adr/0004-show-the-session-end-ritual-in-two-windows.md).

Nobody has run this checklist in full, and nobody has run it on the packaged app. Only rows 2, 11, 15
and 19 hold a **Result** and a **Date**: they come from the owner's run in the dev build on
2026-12-17, before the chime was added, and say exactly which part was run. The other cells are
empty. The windows were also checked on 2026-12-17 with two throwaway windows (repo ADR-0004); that
does not stand in for any row below. The invitation has since become `focusable: false` and lets
clicks through for its first 700 ms. The dev-build run used the product windows, so
`focusable: false` was in play there; row 30, which tests the click-through, has not been run.

## Before you start

1. **Shorten a session in the dev build.** A focus session is 25 minutes, so for the checks run
   the dev build with a 10-second session:

   ```sh
   env -u ELECTRON_RUN_AS_NODE POMODORO_TEST_TIMER_CONFIG='{"focusMs":10000}' npm run dev
   ```

   `env -u ELECTRON_RUN_AS_NODE` is needed because VS Code and other Electron-based hosts set that
   variable, and the app does not start with it. For the reminders (check 14) shorten them too, for
   example `POMODORO_TEST_RITUAL_CONFIG='{"firstReminderMs":10000,"secondReminderMs":20000}'`; the
   sunset itself stays 30 seconds unless you set `sunsetMs`. **The packaged app ignores both
   variables**, so there a session is a real 25 minutes.
2. **The packaged app is needed for some rows** (`npm run dist:mac`, then open
   `dist/mac-arm64/Pomodoro Timer.app`, or `dist/mac` on Intel). The build is unsigned, so the first
   launch goes through System Settings → Privacy & Security → Open Anyway, as in the
   [focus-timer-core checklist](../focus-timer-core/verification.md). A session there is a real 25
   minutes, so run only these rows in it, in four sessions: (a) rows 1 and 15 and only the
   first click of row 2 (type, click the card once, press Esc and keep typing; the rest of row 2
   needs several cards and runs in the dev build); (b) row 3 (full-screen app); (c) rows 29 and 17
   (the whole ritual, ending with Start break); (d) rows 26, 24 and 25, in that order (VoiceOver and
   the screen reader: first without looking at the card; turn VoiceOver off after row 25). These
   rows depend on how the app is built and on the system's accessibility, and the working days
   (step 7 below) are in the packaged app too. Every other row runs in the dev build with a short
   session. Write the build you used (`dev` or `packaged`) at the start of each Result.
3. Allow notifications for Pomodoro Timer when macOS asks, and keep Quiet mode off. Rows 20 and 21
   change both; each puts them back at its end, and every later row expects "Quiet mode off,
   notifications allowed".
4. For the typing checks open TextEdit and type a numbered sequence ("1 2 3 4 …") without
   stopping, so that a lost letter shows up as a gap.
5. Before a check, start a focus session in the timer window and let it run out, unless the row
   says otherwise.

Fill **Result** with `pass` or `fail` plus what you saw, and **Date** with the run date. A `fail`
row names the fallback to take.

## Checks

| # | Check | Steps | Expected | If it fails | Result | Date |
|---|---|---|---|---|---|---|
| 1 | Typing while the invitation appears | TextEdit in a normal window, typing without stopping. Let the session end | No letter lost, the caret stays in TextEdit, TextEdit stays the front app. The card appears at the bottom centre of the screen without taking the keyboard | Stop and go back to the approaches in the design ([repo ADR-0004](../../adr/0004-show-the-session-end-ritual-in-two-windows.md)). The invitation is already `focusable: false`; the window options left to try are `setAlwaysOnTop` and `setVisibleOnAllWorkspaces`, one at a time | | |
| 2 | First click on the real card opens the sunset, and no press takes the keyboard | With the invitation showing for a second or more, click the card once, on the text. Repeat once with the card left waiting for a minute. Then, each with its own card and while typing in TextEdit: (a) click just beside ×, between it and the edge of the card; (b) press the mouse on the card, drag off it and let go; (c) the same from × | The sunset opens on the first click. In the throwaway check one invitation had focus for a while before the sunset opened, so look for a second click being needed. (a) closes the card as × does. (b) and (c) do nothing and the card stays. After each of the three the typing goes on in TextEdit, with no letter lost | Check `acceptFirstMouse`, `focusable` and which window has focus when the card is pressed (`src/main/ritual-windows.ts`) | Partial, dev: with TextEdit in front the first click on the card opened the sunset and no typed letter was lost; pressing the card, dragging off and letting go left typing in TextEdit (b). Not run: the card left waiting for a minute, (a), (c), the packaged app | 2026-12-17 |
| 3 | A full-screen app | TextEdit in full screen, typing. Let the session end, then click the card | The card floats above the full-screen app and no Space switches. The sunset covers the app, and Esc returns typing to TextEdit | As check 1 | | |
| 4 | Another Space | Switch to a different desktop than the one the timer was started on, and let the session end | The card appears on the current Space, and the sunset opens there | As check 1 | | |
| 5 | A second display | Two displays, the pointer on the second. Let the session end, then click the card | The card appears on the display that holds the pointer. The sunset covers that display only and leaves the other display alone | Check how the display is picked in `src/main/ritual-windows.ts` | | |
| 6 | Unplugging the display | With the card showing on the second display, unplug it. Repeat with the sunset running | The card moves to a remaining display. A running sunset closes and the break is left ready in the timer window | The `display-removed` handling in `src/main/ritual-windows.ts` | | |
| 7 | A locked screen at the session's end | Start a session, lock the screen (a locked screen is not sleep), and let the session end. Unlock | The session ends as usual ([AC-14](../focus-timer-core/spec.md)) and the invitation is waiting after unlocking. The design does not say whether it also shows over the lock screen: write down what you saw | If nothing at all signals the end, the fallback signals are not reaching the user: check `src/main/ritual-controller.ts` | | |
| 8 | Sleep while the invitation waits | With the invitation showing, close the lid for about a minute and open it | The invitation is still there, still answers a click, and the keyboard is not taken | Check `wake` in `src/main/ritual-controller.ts` | | |
| 9 | Waking the Mac with an invitation waiting (a reminder came due in sleep) | Let the card wait for about 2 minutes, close the lid for 3 or more minutes, then open it. Reminders are at 3 and 8 minutes after the card appeared | The reminder that came due during sleep is dropped, never replayed on wake. The one at 8 minutes still comes on time | The grace rule in `src/shared/ritual.ts` (`REMINDER_GRACE_MS`) and the wake handler in `src/main/index.ts` | | |
| 10 | A click on the desktop beside the card | With the card showing, click the desktop or an app window right beside it, and just above it. Then, a second or more after the card appeared, click once at one of its transparent rounded corners (inside the window, outside the curve of the card) | The click goes to what lies under it and the card stays. The window is exactly the card and catches no stray click. The corner click goes to the app below. This is not verified: `setIgnoreMouseEvents(false)` may end click-through there, and the invisible corner would then catch the click | The bounds in `invitationBounds` (`src/main/ritual-windows.ts`) | | |
| 11 | Closing the card with × | Click × on the card, and watch whether it fades or vanishes at once | The card fades out. One that vanishes at once had the keyboard, which it must never have (repo ADR-0004): that is a `fail`. The timer window shows the "Focus session complete" message and the break is ready. Nothing is skipped or lost | `src/main/ritual-windows.ts` | Partial, dev: × closed the card and typing went on in TextEdit. Not looked at: the fade, the message in the timer window, the break | 2026-12-17 |
| 12 | The sunset covers the menu bar | Open the sunset | The dimming and the scene cover the menu bar of that display, too | The sunset window uses the display's `bounds`, not its work area; check the window level | | |
| 13 | Switching apps during the sunset | During the sunset press ⌘Tab to another app, or click a window on another display. In another sunset use ⌘Tab to go back to the app that was already in front when the session ended | Each time the scene fades out within about a second, no dim layer stays over the app you went to, and the break is left ready in the timer window | The `blur` handler in `src/main/ritual-windows.ts` | | |
| 14 | Reminders | Show the card and wait, with reminders at 3 and 8 minutes (or shortened, see above) | At each, the ember inhales once, silently. After the second the card only waits, with no time limit | `nextReminderAt` in `src/shared/ritual.ts` | | |
| 15 | Typing right after Esc | During the sunset, with TextEdit as the app before it, press Esc and at once keep typing | The letters go to TextEdit, none lost. TextEdit is the front app again | The window closes at once when it has the keyboard (repo ADR-0004). If it still fails, the keyboard is not returning to the previous app | Partial, dev: Esc in the sunset, then typing went on in TextEdit. Not run: the packaged app | 2026-12-17 |
| 16 | Typing right after × | As check 15, closing the sunset with the × in the scene | As check 15 | As check 15 | | |
| 17 | Typing right after Start break | As check 15, finishing with Start break (wait for the ending at the end of the 30 seconds) | As check 15, and the break is running in the timer window | As check 15 | | |
| 18 | The abrupt end after Esc | Each of Esc, × and Start break needs its own sunset: end one with Esc, another with ×, another with Start break, and watch how each goes | The sunset is gone at once, with no fade. This is the cost recorded in ADR-0004 (the keyboard matters more than the fade). Judge whether it is acceptable; this is the owner's call | A spike to keep the fade without the keyboard: `hide()` then `showInactive()`, or an equivalent, tried on a Mac | | |
| 19 | The pace of the sunset | Watch a whole 30-second sunset, in a normal window and with nothing else on screen | The sun sets behind the hill and is out of sight after roughly 20 of the 30 seconds (an estimate from the animation curve, not a measured value); for the rest only the sky darkens. Judge whether this pace feels calm; this is the owner's call. The ending ("Short break, 5 minutes", Start break) appears at 30 seconds | The `set` animation in `src/renderer/src/screens/SunsetScreen.module.css` and `--motion-ease-sunset` in `tokens.css` | Pass, dev: the owner said the pace suits them | 2026-12-17 |
| 20 | Blocked notifications in quiet mode | Block the app's notifications in System Settings, turn Quiet mode on in the timer window, close the timer window, let the session end | No invitation and no sunset. The Dock icon bounces once and does not keep bouncing, and reopening the window shows the "Focus session complete" message. Afterwards turn Quiet mode off and allow the app's notifications again | The fallback signals in `src/main/signals.ts` | | |
| 21 | Quiet mode on a real call | Join a real call (FaceTime, Meet, Zoom) and share the screen, turn Quiet mode on, let the session end | Nothing appears on the screen or in the shared view except the usual notification, which is silent, and the Dock bounce. No sound plays on the call. Afterwards turn Quiet mode off | The silent flag passed to `notify` in `src/main/ritual-controller.ts` | | |
| 22 | ⌘Q during the sunset | During the sunset press ⌘Q, or choose Quit from the Dock icon's menu (it is not confirmed that ⌘Q reaches the app while the sunset has the keyboard; try both ways, each in its own sunset). A completed session in the cycle makes the app ask for confirmation | The sunset closes first, so the confirmation is never hidden under it. Cancel: the ritual does not come back, and the timer window still shows the notice. Confirm: the app quits | The order in `src/main/index.ts` (`before-quit` runs before the quit guard) | | |
| 23 | A focus session that ends while the quit confirmation is open | Start a session, press ⌘Q (a running phase asks for confirmation) and leave the dialog open until the session ends | Not seen before. The dialog stays visible and can be answered. If an invitation appears, it neither covers the dialog nor takes its keys | `closeNow` has already run by then, so an invitation can appear beside the dialog. Report what you saw before deciding on a fix | | |
| 24 | VoiceOver with the invitation and the keyboard's way in | VoiceOver on. Let the session end. In the timer window, Tab to "Take a breath" and press Enter | The card reads as one control with its text. × is announced as "Dismiss". Write down whether the VoiceOver cursor can reach the card at all, because its window cannot be focused. The "Take a breath" button opens the sunset from the keyboard. Leave VoiceOver on for rows 25 and 26 and turn it off after the last of them (in the packaged order, 26, 24, 25, that is after row 25) | The invitation never takes the keyboard, so this button is the only way in without a mouse (`src/renderer/src/components/RitualControls.tsx`). If only the card cannot be reached, report it before deciding on a fix | | |
| 25 | VoiceOver in the sunset | VoiceOver on, open the sunset, wait for the ending | The ending takes focus on Start break and the text is read with it. × is announced as "Leave". Esc leaves. The scene has no role or label of its own; write down whether that confuses you. Afterwards turn VoiceOver off again, if rows 24 and 26 are done | Add a label or a role to the scene in `src/renderer/src/screens/SunsetScreen.tsx` | | |
| 26 | A screen reader announces the ending | VoiceOver on, with the invitation not looked at. Let the session end | The end of the session is announced: with assistive technology on, the app also sends the system notification (the Dock does not bounce for it). Leave VoiceOver on for rows 24 and 25 and turn it off after the last of them | `assistiveTechActive` in `src/main/index.ts` (`app.accessibilitySupportEnabled`) | | |
| 27 | Reduced motion | System Settings → Accessibility → Display → Reduce motion on. Run the session end, a reminder and a sunset | The ember does not move and a reminder is a change of the card's text. The sunset is a still dusk scene for the same 30 seconds, then the ending. Afterwards turn Reduce motion off again | The reduced-motion path of `InvitationScreen` and `SunsetScreen` | | |
| 28 | Both colour schemes | Run the card and the sunset in light, then in dark (System Settings → Appearance) | Text is readable at every moment, the ember and the scene look right in both | The scene tokens in `src/renderer/src/styles/tokens.css` | | |
| 29 | Using the ritual from end to end | In the packaged app, a real 25-minute session: end, card, click, sunset, Start break | The break runs and the ritual windows are gone within 2 seconds of its start | The close order in `src/main/ritual-controller.ts` | | |
| 30 | A click while the card is still appearing | Put a window with a text field (a chat or prompt input) at the bottom centre of the screen. Let the session end, and click that spot within the first half second of the card's appearance. A second later click the card | The first click goes to the app below: its text field gets the caret, the card stays and no sunset opens. The later click opens the sunset | `CLICK_THROUGH_MS` in `src/main/ritual-windows.ts` | | |
| 31 | The chime | In the dev build, with the Mac's volume at a level you normally use and Quiet mode off, let a session end and keep the card for the reminders (shortened, see above). In another session click the card the moment it appears. In a third turn Quiet mode on and let it end | Heard once when the card appears, at a comfortable level (the file is not changed in level, so this is the owner's call). No sound at either reminder. Nothing in quiet mode. Opening the card at once may cut the tail of the chime: write down whether it does and whether that matters | A different CC0 sound, recorded in `src/renderer/src/assets/sounds/SOURCES.md` (roadmap D4). The code is `playChime` in `src/renderer/src/screens/InvitationScreen.tsx` | | |

## Step 7: the owner's judgement

After the rows above, the owner uses the ritual in the packaged app for several working days. The
sign of failure to watch for is closing the invitation by reflex, as one closes any notification.
Roadmap step 5 stays as it is until the owner accepts the ritual.

## Sign-off

Every row passes, or each failing row has its fallback decided and recorded as an ADR or a design
change, and the owner has accepted the ritual after the working days.

| Signed by | Date |
|---|---|
| | |
