import { contextBridge, ipcRenderer } from 'electron';
import type {
  AddressConfig,
  AppState,
  DtekApi,
  MockScenario,
  ProviderMode,
  UpdateMode,
} from '../shared/types';

const api: DtekApi = {
  getState: () => ipcRenderer.invoke('dtek:get-state') as Promise<AppState>,
  saveAddress: (address: AddressConfig) =>
    ipcRenderer.invoke('dtek:save-address', address) as Promise<AppState>,
  refreshNow: () => ipcRenderer.invoke('dtek:refresh-now') as Promise<AppState>,
  setAlwaysOnTop: (enabled: boolean) =>
    ipcRenderer.invoke('dtek:set-always-on-top', enabled) as Promise<AppState>,
  setProviderMode: (mode: ProviderMode) =>
    ipcRenderer.invoke('dtek:set-provider-mode', mode) as Promise<AppState>,
  setMockScenario: (scenario: MockScenario) =>
    ipcRenderer.invoke('dtek:set-mock-scenario', scenario) as Promise<AppState>,
  setUpdateMode: (mode: UpdateMode) =>
    ipcRenderer.invoke('dtek:set-update-mode', mode) as Promise<AppState>,
  checkForUpdates: () => ipcRenderer.invoke('dtek:check-for-updates') as Promise<AppState>,
  installUpdate: () => ipcRenderer.invoke('dtek:install-update') as Promise<void>,
  minimizeToTray: () => ipcRenderer.invoke('dtek:minimize-to-tray') as Promise<void>,
  onStateChange: (listener: (state: AppState) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: AppState) => {
      listener(state);
    };
    ipcRenderer.on('dtek:state-changed', handler);
    return () => {
      ipcRenderer.removeListener('dtek:state-changed', handler);
    };
  },
};

contextBridge.exposeInMainWorld('dtekApi', api);
