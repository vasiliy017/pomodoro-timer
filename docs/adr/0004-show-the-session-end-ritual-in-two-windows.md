---
status: Accepted
owner: "Vasiliy"
reviewers: []
updated_at: "2026-12-17"
feature_size: "M"
ticket: ""
---

# 0004 — Show the session-end ritual in two windows: a small invitation and a sunset scene

- **Status:** Accepted
- **Date:** 2026-12-17
- **Deciders:** Vasiliy (owner), with Claude during the session-end ritual design. The owner chose
  approach 1 and ran the window check on their Mac.
- **Not to be confused with** the ADR-0004 of `focus-timer-core`
  ([disable App Nap](../features/focus-timer-core/adr/0004-disable-app-nap-in-the-app-bundle.md)),
  which is a different record in that feature's own folder.
- **Design:** [session-end ritual design](../superpowers/specs/2026-12-16-session-end-ritual-design.md)
  (roadmap step 5). This ADR answers roadmap decision D1.

## Context

When a focus session ends, the app should lead the user out of work gently. A system notification and
one Dock bounce were judged "soulless" (idea-brief §2). The app's own window can show more, but it
must not take away a keystroke meant for the user's document, and it must not leave an invisible
layer over their work. The ritual has two parts that need different windows: a small invitation that
may wait for minutes, and a scene that dims one display for about 30 seconds after a click.

## Decision drivers

- A keystroke meant for the user's document is never lost and never goes to our window. The design
  lists this first under "This has failed if".
- An invisible window never blocks the mouse in other apps.
- The invitation floats above full-screen apps and appears on the current Space.
- The ritual works while the timer window is closed or hidden (ADR-0002, focus-timer-core AC-13).
- Both windows stay sandboxed and show the one renderer bundle (CLAUDE.md, process boundary).

## Considered options

1. **Two windows: the invitation and the scene.** A small `panel` window holds the invitation. A
   click opens a second, transparent window over one display for the dimming and the sunset. The
   large window exists only after a click and only for the exhale and its ending. Trade-off: the
   card cannot grow into the scene, so the dimming covers the change.
2. **One transparent full-screen window for both.** The smoothest transition, but an invisible layer
   would lie over the user's work for as long as the invitation waits, and one mistake in passing
   clicks through would block the mouse everywhere.
3. **Reuse the timer window.** The least code, but an ordinary window cannot sit above full-screen
   apps or dim the work, and half the ritual would be lost.

## Decision outcome

**Chosen:** option 1, two windows. Main runs the ritual through one controller; its rules are pure
and live in `src/shared/ritual.ts`. The windows only display the snapshots main sends them, over the
IPC contract, like the timer window does.

Options 2 and 3 fail on the decision drivers: option 2 puts an invisible layer over the user's work
while the invitation waits, and option 3 cannot float above full-screen apps.

### Window options and what the check showed

Electron's documentation says a `panel` window floats above full-screen apps and appears on all
Spaces, and that `showInactive()` shows a window without focusing it. It does not promise that
typing stays undisturbed, or that the previous app comes back to the front. So the options were
tried first on the owner's Mac (Darwin 27.2.0, Electron 45.2.1) with two throwaway windows and a
third, hidden window standing in for the timer window. The owner ran it on 2026-12-17 with TextEdit in
a normal window and in full screen, and reported that everything passed. That is one confirmation
for all six checks together, with no notes per row, plus a partial log. These were the checks, and
each one had to pass:

| Check | What it had to show |
|---|---|
| Type without stopping while the invitation appears | No letter lost, the caret stays |
| One click on the invitation | The sunset opens on the first click (see the caveat below) |
| Sunset over a full-screen app | Covers it, no Space switch |
| Esc in the sunset | Closes it, and the next letter typed goes to the previous app |
| Switching apps during the sunset | Closes it |
| The hidden third window | Never appears |

The options that passed. The product windows use them too, with the two additions described below:

- **Invitation:** `type: 'panel'`, `frame: false`, `transparent: true`, `resizable: false`,
  `movable: false`, `fullscreenable: false`, `skipTaskbar: true`, `acceptFirstMouse: true`,
  `show: false`, then `showInactive()`. The window is exactly the card (320 × 84), bottom centre of
  the work area of the display that holds the pointer.
- **Sunset:** the same options without `acceptFirstMouse`, the bounds of the whole display that
  held the invitation, then `show()`. It takes the keyboard when it opens, and a `blur` ends it.

The check needed no extra options. `setAlwaysOnTop` and `setVisibleOnAllWorkspaces` stay in reserve
if a later check fails.

**Caveat on the first click.** The owner's log does not show a clean first click every time. The
first invitation got focus at 14.5 s, and no sunset opened until 76.5 s; the second invitation
opened the sunset on the first click. What happened in that run is not known. The final review found
that the same thing was possible in the product: a mouse press that is not a click, such as one
beside × or one dragged off a button, could give the invitation the keyboard and do nothing else.
The first click on the real card is a row of its own in
[the verification checklist](../features/session-end-ritual/verification.md).

### Added after the check: no focus, and no early clicks

The owner's check ran without these two, and **neither has been checked on a Mac yet**. The checklist
has rows for both.

- **The invitation is `focusable: false`.** `showInactive()` only keeps it from taking the keyboard
  when it appears; this option is there to keep a later press from doing so. Electron's documentation
  says that the window then cannot be focused. It does not say how a `panel` window that cannot be
  focused handles a click, or whether VoiceOver still reaches it. The sunset stays focusable. The two
  buttons also share the whole card now, so no press on it lands beside both.
- **The invitation lets clicks through for its first 700 ms** (`CLICK_THROUGH_MS`). It fades in over
  2 seconds at a place where a chat or prompt input often sits, and a click meant for that input must
  not land on a card that can hardly be seen yet. By the animation curve the card is at about 90%
  opacity when it starts to take clicks.

### Deviation from the design: the keyboard decides how a window closes

The design says the sunset "fades out within about a second". The throwaway windows closed at once,
without a fade, and that is what the owner's check covered. A window that is fading is still a
window: if it has the keyboard, the user's next letters go to it instead of their document. Ignoring
the mouse does not release the keyboard, and dropping focus without closing was not tried on a Mac.
So the rule, in `src/main/ritual-windows.ts`, is:

- When the ritual goes to idle, a ritual window that has the keyboard is destroyed at once.
- A window without the keyboard fades for 800 ms and ignores the mouse meanwhile.
- When the invitation gives way to the sunset, the invitation fades, because the sunset takes the
  keyboard.

The sunset normally has the keyboard, so Esc, × and Start break end it abruptly. By this rule a
switch to another app ends it with the fade, because the sunset has lost the keyboard by then. The
invitation cannot be focused, so × should always fade it; an invitation that vanishes at once had the
keyboard, which is a failure of that option. None of this has been tried on a Mac yet; the
checklist has rows for it. A letter in the right document matters more than the fade, and the design
lists lost keystrokes under failure. If the abrupt end feels wrong, the way back is a spike that
tries `hide()` followed by `showInactive()` or an equivalent on a Mac, to keep the fade without the
keyboard.

### Quit

A quit closes the ritual first, without a fade, so the quit confirmation is never hidden under the
sunset. If the quit is cancelled, the ritual does not come back: the timer window still shows the
notice, and the user loses that one invitation.

## Consequences

**Positive**
- Nothing invisible lies over the user's work while the invitation waits.
- The invitation floats above full-screen apps without taking the keyboard. The owner's check
  showed this on their Mac with throwaway windows that had the same options except
  `focusable: false`. In the product dev build the owner has since run four checks with TextEdit in
  front, and all four passed (see the [roadmap](../roadmap.md)); the full checklist and the
  packaged app are still to run.
- The ritual's rules are pure and unit-tested; main only applies their effects.
- The same renderer bundle serves three windows, chosen by `?view=` in the page URL.

**Negative**
- Two windows to place, show and close, including when a display is unplugged.
- The card cannot grow into the scene; the dimming has to cover the change.
- Esc, × and Start break end the sunset abruptly, with no fade.
- A click on the card in its first 700 ms does nothing to it and goes to the app below.
- A cancelled quit costs the user the invitation that was showing.
- The result of the check depends on one Mac and one version of macOS and Electron. Later macOS or
  Electron versions can change it, so the checklist is run again on the packaged app.

**Neutral**
- The ritual state lives in main's memory only. Nothing is written to disk and no schema changes.
- The chime is not part of this decision. It is chosen and recorded under roadmap decision D4.

## Links

- Design: [[../superpowers/specs/2026-12-16-session-end-ritual-design.md]]
- Plan: [[../superpowers/plans/2026-12-16-session-end-ritual.md]]
- Checks only a person can do: [[../features/session-end-ritual/verification.md]]
- Related ADR: [[0002-run-the-timer-engine-in-the-main-process]]
- Amended spec: [[../features/focus-timer-core/spec.md]] (AC-05, AC-06, AC-13, §6)
