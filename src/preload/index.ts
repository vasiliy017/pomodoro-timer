import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { eventChannels, invokeChannels, type Api } from '@shared/ipc'
import type { RitualSnapshot } from '@shared/ritual'
import type { TimerSnapshot } from '@shared/timer'

const api: Api = {
  ping: (...args) => ipcRenderer.invoke(invokeChannels.ping, ...args),
  timerGetState: (...args) => ipcRenderer.invoke(invokeChannels.timerGetState, ...args),
  timerCommand: (...args) => ipcRenderer.invoke(invokeChannels.timerCommand, ...args),
  ritualGetState: (...args) => ipcRenderer.invoke(invokeChannels.ritualGetState, ...args),
  ritualCommand: (...args) => ipcRenderer.invoke(invokeChannels.ritualCommand, ...args),
  onTimerState: (listener) => {
    const handler = (_event: IpcRendererEvent, snapshot: TimerSnapshot) => listener(snapshot)
    ipcRenderer.on(eventChannels.timerState, handler)
    return () => {
      ipcRenderer.removeListener(eventChannels.timerState, handler)
    }
  },
  onRitualState: (listener) => {
    const handler = (_event: IpcRendererEvent, snapshot: RitualSnapshot) => listener(snapshot)
    ipcRenderer.on(eventChannels.ritualState, handler)
    return () => {
      ipcRenderer.removeListener(eventChannels.ritualState, handler)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
