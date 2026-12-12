import path from 'node:path';
import { app, BrowserWindow, ipcMain, nativeTheme, screen, shell } from 'electron';
import { deriveStatus } from '../shared/schedule-logic';
import {
  getRegionMeta,
  type AddressConfig,
  type AppState,
  type DtekRegion,
  type ThemeMode,
  type UpdateMode,
} from '../shared/types';
import { computeSnappedPosition, getWidgetGeometry } from '../shared/window-snap';
import { checkAndSendNotifications } from './notifications';
import {
  DtekScheduleProvider,
  extractQueueFromText,
  QueueDiscoveryRequiredError,
} from './providers/dtek-provider';
import { appStore } from './store';
import { StatusTray } from './tray';
import { AppUpdater } from './updater';

const POLL_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const TICK_INTERVAL_MS = 15 * 1000; // 15 seconds for accurate countdown & push triggers

const widgetGeometry = getWidgetGeometry(process.platform);
const dtekProvider = new DtekScheduleProvider();

let mainWindow: BrowserWindow | null = null;
let lookupWindow: BrowserWindow | null = null;
let statusTray: StatusTray | null = null;
let appUpdater: AppUpdater | null = null;
let isQuitting = false;
let isSnapping = false;
let pollTimer: NodeJS.Timeout | null = null;
let tickTimer: NodeJS.Timeout | null = null;
let moveDebounceTimer: NodeJS.Timeout | null = null;

const runtimeState: AppState = {
  address: appStore.getAddress(),
  alwaysOnTop: appStore.getAlwaysOnTop(),
  themeMode: appStore.getThemeMode(),
  monoMode: appStore.getMonoMode(),
  snapEnabled: appStore.getSnapEnabled(),
  dimensions: {
    platform: widgetGeometry.platform,
    width: widgetGeometry.width,
    height: widgetGeometry.height,
    cornerRadius: widgetGeometry.cornerRadius,
  },
  snapshot: appStore.getCachedSnapshot(),
  isOffline: false,
  needsQueueDiscovery: false,
  lastError: null,
  isRefreshing: false,
  update: {
    currentVersion: app.getVersion(),
    mode: appStore.getUpdateMode(),
    status: 'idle',
  },
};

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
  statusTray?.update(
    status,
    runtimeState.alwaysOnTop,
    runtimeState.isOffline,
    runtimeState.themeMode,
    runtimeState.snapEnabled,
    runtimeState.update,
  );

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('dtek:state-changed', { ...runtimeState });
  }
}

async function refreshSchedule(allowOpenLookup = false): Promise<AppState> {
  if (!runtimeState.address) {
    syncTrayAndBroadcast();
    return { ...runtimeState };
  }

  runtimeState.isRefreshing = true;
  syncTrayAndBroadcast();

  try {
    const resolvedQueue = appStore.getResolvedQueueFor(runtimeState.address);
    const snapshot = await dtekProvider.fetchSchedule(
      runtimeState.address,
      new Date(),
      resolvedQueue,
    );

    // Remember queue automatically whenever resolved from DTEK
    if (snapshot.queueName) {
      const detected = extractQueueFromText(snapshot.queueName);
      if (detected) {
        appStore.setResolvedQueue(runtimeState.address, detected);
      }
    }

    runtimeState.snapshot = snapshot;
    runtimeState.isOffline = false;
    runtimeState.needsQueueDiscovery = false;
    runtimeState.lastError = null;
    appStore.setCachedSnapshot(snapshot);

    checkAndSendNotifications(snapshot, showWindow);
  } catch (error) {
    if (error instanceof QueueDiscoveryRequiredError) {
      runtimeState.needsQueueDiscovery = true;
      runtimeState.isOffline = Boolean(runtimeState.snapshot);
      runtimeState.lastError =
        'Підтвердіть адресу на офіційній сторінці ДТЕК для автоматичного визначення черги';

      if (allowOpenLookup) {
        openOfficialDtekQueueWindow(runtimeState.address);
      }
    } else {
      const message = error instanceof Error ? error.message : 'Не вдалося оновити дані ДТЕК';
      runtimeState.isOffline = true;
      runtimeState.lastError = message;
      if (!runtimeState.snapshot) {
        runtimeState.snapshot = appStore.getCachedSnapshot();
      }
    }
  } finally {
    runtimeState.isRefreshing = false;
    syncTrayAndBroadcast();
  }

  return { ...runtimeState };
}

/**
 * Opens a visible official DTEK shutdowns page when the regional site gates automated
 * requests. Once the user looks up their address on DTEK's page, DoSvitla reads the
 * displayed queue automatically, saves it, closes the helper window, and refreshes.
 */
function openOfficialDtekQueueWindow(
  address: AddressConfig | null,
  overrideRegion?: DtekRegion,
): void {
  if (lookupWindow && !lookupWindow.isDestroyed()) {
    lookupWindow.show();
    lookupWindow.focus();
    return;
  }

  const targetRegion = overrideRegion ?? address?.region ?? 'kyiv-region';
  const regionMeta = getRegionMeta(targetRegion);
  const url = regionMeta.lookupUrl;
  const shouldAutoCapture = Boolean(address && address.region === targetRegion && regionMeta.inputMode === 'address');

  lookupWindow = new BrowserWindow({
    width: 560,
    height: 700,
    title: address && shouldAutoCapture
      ? `ДоСвітла — Визначення черги (${address.city}, ${address.street}, ${address.house})`
      : `ДоСвітла — Пошук черги (${regionMeta.shortLabel})`,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  let watcher: NodeJS.Timeout | null = null;
  let captured = false;

  const stopWatcher = () => {
    if (watcher) {
      clearInterval(watcher);
      watcher = null;
    }
  };

  if (shouldAutoCapture && address) {
    lookupWindow.webContents.on('did-finish-load', () => {
      stopWatcher();
      watcher = setInterval(async () => {
        if (!lookupWindow || lookupWindow.isDestroyed() || captured) {
          stopWatcher();
          return;
        }
        try {
          const visibleText = (await lookupWindow.webContents.executeJavaScript(
            'document.body ? document.body.innerText : ""',
          )) as string;
          const detected = extractQueueFromText(visibleText);
          if (detected) {
            captured = true;
            stopWatcher();
            appStore.setResolvedQueue(address, detected);
            runtimeState.needsQueueDiscovery = false;
            lookupWindow.close();
            await refreshSchedule(false);
            showWindow();
          }
        } catch {
          // Page navigating; retry on next tick
        }
      }, 1500);
    });
  }

  lookupWindow.on('closed', () => {
    stopWatcher();
    lookupWindow = null;
  });

  void lookupWindow.loadURL(url);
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

function setThemeMode(mode: ThemeMode): AppState {
  runtimeState.themeMode = mode;
  appStore.setThemeMode(mode);
  nativeTheme.themeSource = mode;
  syncTrayAndBroadcast();
  return { ...runtimeState };
}

function setMonoMode(enabled: boolean): AppState {
  runtimeState.monoMode = enabled;
  appStore.setMonoMode(enabled);
  syncTrayAndBroadcast();
  return { ...runtimeState };
}

function snapWindowToGrid(force = false): void {
  if (!mainWindow || mainWindow.isDestroyed() || isSnapping) return;

  const bounds = mainWindow.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const target = computeSnappedPosition(
    bounds,
    display.workArea,
    widgetGeometry,
    force || runtimeState.snapEnabled,
  );

  if (target.x !== bounds.x || target.y !== bounds.y) {
    isSnapping = true;
    mainWindow.setPosition(target.x, target.y, true);
    setTimeout(() => {
      isSnapping = false;
    }, 80);
  }

  appStore.setWindowPosition({ x: target.x, y: target.y });
}

function setSnapEnabled(enabled: boolean): AppState {
  runtimeState.snapEnabled = enabled;
  appStore.setSnapEnabled(enabled);
  if (enabled) {
    snapWindowToGrid(true);
  }
  syncTrayAndBroadcast();
  return { ...runtimeState };
}

function getInitialPosition(): { x: number; y: number } {
  const primary = screen.getPrimaryDisplay().workArea;
  const saved = appStore.getWindowPosition();

  if (saved) {
    const candidate = {
      x: saved.x,
      y: saved.y,
      width: widgetGeometry.width,
      height: widgetGeometry.height,
    };
    const display = screen.getDisplayMatching(candidate);
    const snapped = computeSnappedPosition(
      candidate,
      display.workArea,
      widgetGeometry,
      runtimeState.snapEnabled,
    );
    return { x: snapped.x, y: snapped.y };
  }

  return {
    x: Math.round(primary.x + primary.width - widgetGeometry.width - widgetGeometry.outerMargin),
    y: Math.round(primary.y + widgetGeometry.outerMargin),
  };
}

function createWindow(): void {
  const initialPos = getInitialPosition();

  mainWindow = new BrowserWindow({
    x: initialPos.x,
    y: initialPos.y,
    width: widgetGeometry.width,
    height: widgetGeometry.height,
    resizable: false,
    maximizable: false,
    minimizable: true,
    fullscreenable: false,
    frame: false,
    transparent: true,
    hasShadow: true,
    alwaysOnTop: runtimeState.alwaysOnTop,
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

  mainWindow.on('moved', () => {
    if (moveDebounceTimer) {
      clearTimeout(moveDebounceTimer);
      moveDebounceTimer = null;
    }
    snapWindowToGrid(false);
  });

  mainWindow.on('move', () => {
    if (isSnapping) return;
    if (moveDebounceTimer) clearTimeout(moveDebounceTimer);
    moveDebounceTimer = setTimeout(() => {
      snapWindowToGrid(false);
    }, 180);
  });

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
    return refreshSchedule(true);
  });

  ipcMain.handle('dtek:refresh-now', async () => refreshSchedule(false));

  ipcMain.handle('dtek:open-queue-lookup', async (_event, region?: DtekRegion) => {
    openOfficialDtekQueueWindow(runtimeState.address, region);
    return { ...runtimeState };
  });

  ipcMain.handle('dtek:open-outage-page', async (_event, region: DtekRegion) => {
    // The URL comes from our own region table, never from the renderer
    await shell.openExternal(getRegionMeta(region).lookupUrl);
  });

  ipcMain.handle('dtek:set-always-on-top', (_event, enabled: boolean) =>
    setAlwaysOnTop(Boolean(enabled)),
  );

  ipcMain.handle('dtek:set-theme-mode', (_event, mode: ThemeMode) => setThemeMode(mode));

  ipcMain.handle('dtek:set-mono-mode', (_event, enabled: boolean) =>
    setMonoMode(Boolean(enabled)),
  );

  ipcMain.handle('dtek:set-snap-enabled', (_event, enabled: boolean) =>
    setSnapEnabled(Boolean(enabled)),
  );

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
    void refreshSchedule(false);
  }, POLL_INTERVAL_MS);

  tickTimer = setInterval(() => {
    if (runtimeState.snapshot) {
      checkAndSendNotifications(runtimeState.snapshot, showWindow);
      syncTrayAndBroadcast();
    }
  }, TICK_INTERVAL_MS);
}

app.setAppUserModelId('com.dosvitla.widget');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showWindow();
  });

  app.whenReady().then(() => {
    nativeTheme.themeSource = runtimeState.themeMode;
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
      onToggleSnap: () => setSnapEnabled(!runtimeState.snapEnabled),
      onSetThemeMode: (mode) => setThemeMode(mode),
      onRefreshNow: () => {
        void refreshSchedule(false);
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
      void refreshSchedule(false);
    }
  });

  app.on('activate', () => {
    showWindow();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (pollTimer) clearInterval(pollTimer);
    if (tickTimer) clearInterval(tickTimer);
    if (moveDebounceTimer) clearTimeout(moveDebounceTimer);
    if (lookupWindow && !lookupWindow.isDestroyed()) lookupWindow.close();
    appUpdater?.dispose();
    statusTray?.destroy();
  });

  app.on('window-all-closed', () => {
    // Keep app running in System Tray / Menu Bar
  });
}
