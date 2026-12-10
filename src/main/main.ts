import path from 'node:path';
import { app, BrowserWindow, ipcMain } from 'electron';
import type { ScheduleProvider } from '../shared/provider';
import { deriveStatus } from '../shared/schedule-logic';
import type {
  AddressConfig,
  AppState,
  MockScenario,
  ProviderMode,
  UpdateMode,
} from '../shared/types';
import { checkAndSendNotifications } from './notifications';
import { DtekScheduleProvider } from './providers/dtek-provider';
import { MockScheduleProvider } from './providers/mock-provider';
import { appStore } from './store';
import { StatusTray } from './tray';
import { AppUpdater } from './updater';

const POLL_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const TICK_INTERVAL_MS = 15 * 1000; // 15 seconds for accurate countdown & push triggers

const mockProvider = new MockScheduleProvider(appStore.getMockScenario());
const dtekProvider = new DtekScheduleProvider();

let mainWindow: BrowserWindow | null = null;
let statusTray: StatusTray | null = null;
let appUpdater: AppUpdater | null = null;
let isQuitting = false;
let pollTimer: NodeJS.Timeout | null = null;
let tickTimer: NodeJS.Timeout | null = null;

const runtimeState: AppState = {
  address: appStore.getAddress(),
  providerMode: appStore.getProviderMode(),
  mockScenario: appStore.getMockScenario(),
  alwaysOnTop: appStore.getAlwaysOnTop(),
  snapshot: appStore.getCachedSnapshot(),
  isOffline: false,
  lastError: null,
  isRefreshing: false,
  update: {
    currentVersion: app.getVersion(),
    mode: appStore.getUpdateMode(),
    status: 'idle',
  },
};

function getActiveProvider(): ScheduleProvider {
  return runtimeState.providerMode === 'mock' ? mockProvider : dtekProvider;
}

function showWindow(): void {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function toggleWindow(): void {
  if (!mainWindow) return;
  if (mainWindow.isVisible()) {
    mainWindow.hide();
  } else {
    showWindow();
  }
}

function syncTrayAndBroadcast(): void {
  const status = runtimeState.snapshot ? deriveStatus(runtimeState.snapshot) : null;
  statusTray?.update(status, runtimeState.alwaysOnTop, runtimeState.isOffline, runtimeState.update);

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('dtek:state-changed', { ...runtimeState });
  }
}

async function refreshSchedule(): Promise<AppState> {
  if (!runtimeState.address) {
    syncTrayAndBroadcast();
    return { ...runtimeState };
  }

  runtimeState.isRefreshing = true;
  syncTrayAndBroadcast();

  try {
    const provider = getActiveProvider();
    const snapshot = await provider.fetchSchedule(runtimeState.address, new Date());
    runtimeState.snapshot = snapshot;
    runtimeState.isOffline = false;
    runtimeState.lastError = null;
    appStore.setCachedSnapshot(snapshot);

    checkAndSendNotifications(snapshot, showWindow);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Не вдалося оновити дані ДТЕК';
    runtimeState.isOffline = true;
    runtimeState.lastError = message;
    if (!runtimeState.snapshot) {
      runtimeState.snapshot = appStore.getCachedSnapshot();
    }
  } finally {
    runtimeState.isRefreshing = false;
    syncTrayAndBroadcast();
  }

  return { ...runtimeState };
}

function setAlwaysOnTop(enabled: boolean): AppState {
  runtimeState.alwaysOnTop = enabled;
  appStore.setAlwaysOnTop(enabled);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(enabled, 'floating');
  }
  syncTrayAndBroadcast();
  return { ...runtimeState };
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 320,
    height: 220,
    resizable: false,
    maximizable: false,
    minimizable: true,
    fullscreenable: false,
    frame: false,
    alwaysOnTop: runtimeState.alwaysOnTop,
    backgroundColor: '#161618',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (runtimeState.alwaysOnTop) {
    mainWindow.setAlwaysOnTop(true, 'floating');
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Hide to Menu Bar / System Tray instead of quitting on close
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('dtek:get-state', () => ({ ...runtimeState }));

  ipcMain.handle('dtek:save-address', async (_event, address: AddressConfig) => {
    const cleaned: AddressConfig = {
      region: address.region,
      city: address.city.trim(),
      street: address.street.trim(),
      house: address.house.trim(),
      ...(address.queue?.trim() ? { queue: address.queue.trim() } : {}),
    };
    runtimeState.address = cleaned;
    appStore.setAddress(cleaned);
    return refreshSchedule();
  });

  ipcMain.handle('dtek:refresh-now', async () => refreshSchedule());

  ipcMain.handle('dtek:set-always-on-top', (_event, enabled: boolean) =>
    setAlwaysOnTop(Boolean(enabled)),
  );

  ipcMain.handle('dtek:set-provider-mode', async (_event, mode: ProviderMode) => {
    runtimeState.providerMode = mode;
    appStore.setProviderMode(mode);
    return refreshSchedule();
  });

  ipcMain.handle('dtek:set-mock-scenario', async (_event, scenario: MockScenario) => {
    runtimeState.providerMode = 'mock';
    runtimeState.mockScenario = scenario;
    appStore.setProviderMode('mock');
    appStore.setMockScenario(scenario);
    mockProvider.setScenario(scenario);

    // Allow instant re-testing of OS push notifications when user explicitly picks a mock scenario
    appStore.clearMockNotificationKeys();
    return refreshSchedule();
  });

  ipcMain.handle('dtek:set-update-mode', (_event, mode: UpdateMode) => {
    if (appUpdater) {
      runtimeState.update = appUpdater.setMode(mode);
    }
    syncTrayAndBroadcast();
    return { ...runtimeState };
  });

  ipcMain.handle('dtek:check-for-updates', async () => {
    if (appUpdater) {
      runtimeState.update = await appUpdater.checkForUpdates(true);
    }
    syncTrayAndBroadcast();
    return { ...runtimeState };
  });

  ipcMain.handle('dtek:install-update', async () => {
    if (appUpdater) {
      await appUpdater.installOrDownloadUpdate();
    }
  });

  ipcMain.handle('dtek:minimize-to-tray', () => {
    mainWindow?.hide();
  });
}

function startSchedulers(): void {
  pollTimer = setInterval(() => {
    void refreshSchedule();
  }, POLL_INTERVAL_MS);

  tickTimer = setInterval(() => {
    if (runtimeState.snapshot) {
      checkAndSendNotifications(runtimeState.snapshot, showWindow);
      syncTrayAndBroadcast();
    }
  }, TICK_INTERVAL_MS);
}

app.setAppUserModelId('com.dtek.outage.widget');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showWindow();
  });

  app.whenReady().then(() => {
    registerIpcHandlers();
    createWindow();

    appUpdater = new AppUpdater(
      (nextUpdateState) => {
        runtimeState.update = nextUpdateState;
        syncTrayAndBroadcast();
      },
      () => {
        showWindow();
        if (runtimeState.update.status === 'downloaded') {
          void appUpdater?.installOrDownloadUpdate();
        }
      },
    );
    appUpdater.init();
    runtimeState.update = appUpdater.getState();

    statusTray = new StatusTray({
      onToggleWindow: toggleWindow,
      onToggleAlwaysOnTop: () => setAlwaysOnTop(!runtimeState.alwaysOnTop),
      onRefreshNow: () => {
        void refreshSchedule();
      },
      onToggleAutoUpdate: () => {
        const nextMode: UpdateMode = runtimeState.update.mode === 'auto' ? 'manual' : 'auto';
        if (appUpdater) {
          runtimeState.update = appUpdater.setMode(nextMode);
          syncTrayAndBroadcast();
        }
      },
      onCheckOrInstallUpdate: () => {
        if (
          runtimeState.update.status === 'available' ||
          runtimeState.update.status === 'downloaded'
        ) {
          void appUpdater?.installOrDownloadUpdate();
        } else {
          void appUpdater?.checkForUpdates(true);
        }
      },
      onQuit: () => {
        isQuitting = true;
        app.quit();
      },
    });

    syncTrayAndBroadcast();
    startSchedulers();

    if (runtimeState.address) {
      void refreshSchedule();
    }
  });

  app.on('activate', () => {
    showWindow();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (pollTimer) clearInterval(pollTimer);
    if (tickTimer) clearInterval(tickTimer);
    appUpdater?.dispose();
    statusTray?.destroy();
  });

  app.on('window-all-closed', () => {
    // Keep app running in System Tray / Menu Bar
  });
}
