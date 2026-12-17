import { app } from 'electron'
import { systemClock } from './clock'
import { broadcast, registerIpcHandlers } from './ipc'
import { installQuitGuard, showQuitConfirmation } from './quit-guard'
import { resolveRitualConfig } from './ritual-config'
import { createRitualController } from './ritual-controller'
import { createRitualWindows } from './ritual-windows'
import { createSignals } from './signals'
import { createSettingsStore } from './store'
import { subscribeSystemEvents } from './system-events'
import { resolveTimerConfig } from './timer-config'
import { createTimerService } from './timer-service'
import { createTimerWindow } from './window'

function start(): void {
  createSettingsStore(app.getPath('userData')).load()

  // Called only after the window below exists: by a notification click, the Dock or a relaunch.
  const showTimerWindow = () => timerWindow.show()

  const signals = createSignals({ onClick: showTimerWindow })
  const ritual = createRitualController({
    now: () => systemClock.now(),
    signals,
    createWindows: createRitualWindows,
    broadcast: (snapshot) => broadcast('ritualState', snapshot),
    assistiveTechActive: () => app.accessibilitySupportEnabled,
    config: resolveRitualConfig(app.isPackaged, process.env['POMODORO_TEST_RITUAL_CONFIG'])
  })
  const timer = createTimerService({
    clock: systemClock,
    signals: ritual.timerSignals,
    broadcast: (snapshot) => {
      // First, because it never throws and the broadcast may: the ritual holds the end signal of
      // a focus session until it sees this snapshot.
      ritual.timerChanged(snapshot)
      broadcast('timerState', snapshot)
    },
    config: resolveTimerConfig(app.isPackaged, process.env['POMODORO_TEST_TIMER_CONFIG'])
  })
  registerIpcHandlers({ timer, ritual })
  const timerWindow = createTimerWindow()

  // Before the quit guard, so that its confirmation is never under the sunset.
  app.on('before-quit', () => ritual.closeNow())
  const quitGuard = installQuitGuard({
    app,
    getLoss: () => timer.getRestartLoss(),
    showConfirm: showQuitConfirmation,
    onQuitAllowed: () => timerWindow.allowClose()
  })
  subscribeSystemEvents({
    onSleep: () => timer.sleep(),
    onWake: () => {
      timer.wake()
      ritual.wake()
    },
    onClockChanged: () => timer.clockChanged(),
    onShutdown: () => quitGuard.markOsInitiatedQuit()
  })

  // The Dock icon and a second launch reopen the one timer window (ADR-0009).
  app.on('activate', showTimerWindow)
  app.on('second-instance', showTimerWindow)
}

// One process per macOS account (AC-03): a second launch hands over to the first and quits.
if (app.requestSingleInstanceLock()) {
  void app.whenReady().then(start)
} else {
  app.quit()
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
