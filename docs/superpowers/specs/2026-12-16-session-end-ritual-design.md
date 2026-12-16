# Session-end ritual — design

Status: draft, waiting for the owner's approval · 2026-12-16 · Roadmap step 5

Decisions marked **(owner)** were made by the owner. Everything marked **(proposed)** was filled in
while writing the design and can be overruled.

## Intent

When a focus session ends, the app should gently lead the user out of work and let them exhale
**(owner)**. Today the end is a system notification, one Dock bounce and a line of text: the moment
the idea brief calls "soulless".

The ritual is not a reward and not an alarm. It shows no streaks, counts or praise, because those
pull attention back to work **(proposed)**.

### Goals

- The user finishes their thought, then chooses the moment to let go of work.
- The end of a session is noticed without being forced on anyone.
- The exhale asks nothing of the user and leads naturally to the break.

### Non-goals

- What happens during the break (roadmap step 6).
- A ritual for the end of a break. It keeps today's notification, Dock bounce and message.
- A settings screen, a choice of scenes or sounds, ambient audio (steps 7 and 8).
- The final palette and motion language (step 3).

### This has failed if

- A keystroke meant for the user's document is lost or goes to our window.
- An invisible window blocks the mouse in other apps.
- The user starts closing the invitation by reflex, as they would any other notification.
- A focus session ends with no signal at all.

## What the user experiences

```
 0 min     focus ends → one soft chime, the invitation fades in at the bottom of the screen
 3 min     the ember on the invitation slowly "inhales" once, without sound
 8 min     once more; after that the invitation only waits
 click     the invitation fades, the work dims, the sun sets for about 30 s
 sunset    "Short break, 5 minutes" and a Start break button
```

### The invitation

- A small card near the bottom centre of the screen that holds the mouse pointer, with an ember, the
  line "Focus session complete" and a short invitation ("Finish your thought, then come breathe" in
  the sketch; final wording open). It has a × button.
- It floats above other apps, full-screen ones included, and **never takes the keyboard (proposed)**.
- It fades in over about two seconds. It does not slide across the screen or move afterwards.
- It reminds twice, at 3 and 8 minutes **(owner)**: the ember inhales once, silently. Then it waits
  with no time limit.
- Clicking the card starts the sunset. × closes the card.

### The sunset

- The screen holding the invitation dims, and a rounded scene opens in the middle: the sun goes
  down behind a hill and the sky turns to dusk over about 30 seconds **(scene: owner)**. One short
  line of text appears early and fades. There is no countdown.
- Other displays are left alone.
- Esc, or a small × in the scene, leaves at any time. Clicking the dimmed area does nothing, so a
  stray click does not end the moment.
- Switching to another app, by Cmd-Tab or a click on another display, counts as leaving: the scene
  fades out within about a second and the break is left ready. The dimmed layer never stays over an
  app the user is working in. **(proposed)**
- At the end the scene offers the break and a **Start break** button. It waits there until the user
  acts. The break never starts by itself, so the ritual does not use up break time.
- A long break uses the same scene with its own name and length.

### Leaving early

The invitation closes with ×. The sunset closes with ×, Esc or a switch to another app. Either way
the break is left ready in the timer window, with today's "Focus session complete" message. Nothing
is skipped or lost.

### Quiet mode (owner)

A switch on the timer screen for calls and screen sharing. While it is on, a focus session ends with
today's notification and Dock bounce instead of the ritual. It turns off when the app restarts.

- In quiet mode the app's notifications are silent, at break ends too. A notification sound on a
  call would defeat the switch. **(proposed)**
- Turning it on while an invitation or sunset is showing closes it. **(proposed)**
- Hiding the window from screen sharing is not an option: Electron's documentation says newer macOS
  apps capture a window even when content protection is on.

### Signals

The ritual **replaces** the notification and the Dock bounce at the end of a focus session. They stay
as the fallback: if the invitation cannot be shown within 3 seconds, or its page crashes, the app
sends both. **(proposed)**

This changes the `focus-timer-core` spec, which needs amendments pointing here:

- AC-05 and AC-13 promise a notification when a focus session ends, also with the window closed.
- AC-06 promises a Dock bounce at every phase end. Its rule that the app never raises the *timer*
  window by itself still holds.
- The "≤ 1 s from a phase's scheduled end to its notification" target now applies to the invitation
  at the end of a focus session. The fallback may take up to 3 seconds. The matching manual check in
  `verification.md` changes too.

## Edge cases

| Situation | What happens |
|---|---|
| The session ended while the Mac was asleep | No ritual. Today's message and notification |
| The focus session was skipped | Nothing, as today |
| The break ends | Today's notification and Dock bounce |
| The user starts or skips the break, or restarts the cycle, in the timer window | Any change of the timer state closes the invitation or the sunset |
| Midnight passes while the invitation waits | The new-day rule changes the timer state, so the invitation closes. The message stays in the timer window |
| A session runs out after midnight, so the timer offers no break | Same invitation and sunset. The ending has a Close button instead of Start break |
| The Mac sleeps while the invitation waits | It is still there on wake. A reminder that came due during sleep is dropped, never replayed |
| The timer window is open or in front | The ritual behaves the same |
| The display is unplugged | The invitation moves to a remaining display; a running sunset closes |
| The user quits during the ritual | The ritual closes first, so the quit confirmation is never hidden under the sunset. Then the quit guard works as today |

## Accessibility

- The invitation never takes the keyboard, so it cannot be the only way in. While it waits, the
  timer window shows a button that opens the sunset. **(proposed)**
- When macOS reports that assistive technology is in use, the app sends the system notification as
  well, so that the end of the session is announced. **(proposed)**
- In the sunset, Esc, × and Start break all work from the keyboard, with visible focus.
- With reduced motion, the sunset is a still dusk scene for the same time, and a reminder is a gentle
  change of the card's text instead of the ember's movement.
- The chime is never the only signal.

## Constraints

- The project rules in `CLAUDE.md`, `.claude/rules/` and ADR-0001 to 0003 hold: main owns state,
  `src/shared` stays pure, every call goes through the IPC contract, windows stay sandboxed.
- macOS only. The repo has Electron 45.2.1.
- The chime is a CC0 sound from Freesound, with its source and licence recorded beside the file
  (roadmap D4).
- UI text is in English, like the rest of the app.

## Approaches

1. **Two windows: the invitation and the scene. Chosen by the owner.** A small panel holds the
   invitation. A click opens a second, transparent window over the whole display for the dimming and
   the sunset. The large window exists only after a click and only for the exhale and its ending.
   Trade-off: the card cannot literally grow into the scene, so the dimming covers the change.
2. **One transparent full-screen window for both.** The smoothest transition, but an invisible layer
   would lie over the user's work for as long as the invitation waits, and one mistake in passing
   clicks through would block the mouse everywhere.
3. **Reuse the timer window.** The least code, but an ordinary window cannot sit above full-screen
   apps or dim the work, and half the ritual would be lost.

## How it is built

- **Main runs the ritual.** One ritual controller, beside the timer service, holds the stage (none,
  invitation, sunset), the time the invitation appeared and quiet mode. Reminders are worked out from
  timestamps, like the timer's deadlines. Its rules are pure and live in `src/shared`, next to the
  timer rules but separate from them: the timer rules and `TimerSnapshot` do not change.
- **It starts from the existing phase-end effect**: `notify` with `kind: 'phaseEnded'` and
  `endedPhase: 'focus'`. It is tied to the timer revision at that moment, and closes when the
  revision changes.
- **The invitation window** is an Electron `panel`, shown with `showInactive()`. Electron's
  online documentation says a panel floats above full-screen apps and appears on all Spaces, and
  `showInactive()` shows a window without focusing it. By default macOS does not pass the first
  click on an inactive window to its page, so the panel needs `acceptFirstMouse`.
- **The sunset window** is transparent, covers one display and takes the keyboard when it opens,
  because the user has just clicked it. When it closes, the app the user was in should be in front
  again; the documentation does not promise this, so the first step checks it.
- **Start break** sends the ordinary `start` command with the revision. There is no new way to
  change the timer.
- **Scene colours** go into `tokens.css` as their own tokens, so that step 3 can replace them without
  touching the scene.
- **Quiet mode** lives in main's memory. Nothing is written to disk, so no schema changes.
- An ADR records the two-window decision. Roadmap decision D1 is answered by this design.

### First step: prove the windows

Before anything else, a throwaway check on the owner's Mac with the two bare windows: type in another
app while the invitation appears, in a normal and in a full-screen app; click it once; press Esc in
the scene; switch apps during the scene; see which app is in front afterwards. The documentation
covers floating and showing without focus, but not that typing stays undisturbed or that the
previous app returns to the front, and none of it has been tried here. If typing is disturbed, stop
and come back to the approaches.

### Left to the builder

File and channel names, how the renderer serves three windows, the exact easing and layout, the
animation tool (within the styling rule), and how tests shorten the timings (the timer already has a
seam for this).

## How we know it works

- **Automated:** the ritual rules, including every row of the edge-case table that does not need a
  real display; the controller with fake windows and clock; the components, including reduced motion
  and keyboard; an end-to-end run from the end of a focus session through the sunset to a running
  break, plus quiet mode and the fallback.
- **By hand on a Mac:** typing while the invitation appears, full-screen apps, Spaces, a second
  display, VoiceOver.
- **By the owner only:** whether it feels calm. The owner picks the chime from three candidates,
  judges the real sunset's pace, and then uses the ritual for several working days. The sign of
  failure to watch for is closing the invitation by reflex.

## Sketch

A clickable sketch of the invitation and three scenes was used to choose the sunset. It was a
throwaway: its colours and its 26-second sunset are not requirements.
