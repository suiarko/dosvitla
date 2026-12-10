import path from 'node:path';
import { app, BrowserWindow, ipcMain, nativeTheme, screen } from 'electron';
import type { ScheduleProvider } from '../shared/provider';
import { deriveStatus } from '../shared/schedule-logic';
import type {
  AddressConfig,
  AppState,
  MockScenario,
  ProviderMode,
  ThemeMode,
  UpdateMode,
} from '../shared/types';
import { computeSnappedPosition, getWidgetGeometry } from '../shared/window-snap';
import { checkAndSendNotifications } from './notifications';
import { DtekScheduleProvider } from './providers/dtek-provider';
import { MockScheduleProvider } from './providers/mock-provider';
import { appStore } from './store';
import { StatusTray } from './tray';
import { AppUpdater } from './updater';

const POLL_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const TICK_INTERVAL_MS = 15 * 1000; // 15 seconds for accurate countdown & push triggers

const widgetGeometry = getWidgetGeometry(process.platform);
const mockProvider = new MockScheduleProvider(appStore.getMockScenario());
const dtekProvider = new DtekScheduleProvider();

let mainWindow: BrowserWindow | null = null;
let statusTray: StatusTray | null = null;
let appUpdater: AppUpdater | null = null;
let isQuitting = false;
let isSnapping = false;
let devExpanded = false;
let pollTimer: NodeJS.Timeout | null = null;
let tickTimer: NodeJS.Timeout | null = null;
let moveDebounceTimer: NodeJS.Timeout | null = null;

const runtimeState: AppState = {
  address: appStore.getAddress(),
  providerMode: appStore.getProviderMode(),
  mockScenario: appStore.getMockScenario(),
  alwaysOnTop: appStore.getAlwaysOnTop(),
  themeMode: appStore.getThemeMode(),
  snapEnabled: appStore.getSnapEnabled(),
  dimensions: {
    platform: widgetGeometry.platform,
    width: widgetGeometry.width,
    height: widgetGeometry.height,
    cornerRadius: widgetGeometry.cornerRadius,
  },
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

function setThemeMode(mode: ThemeMode): AppState {
  runtimeState.themeMode = mode;
  appStore.setThemeMode(mode);
  nativeTheme.themeSource = mode;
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

function setDevExpanded(expanded: boolean): void {
  if (devExpanded === expanded) return;
  devExpanded = expanded;
  if (!mainWindow || mainWindow.isDestroyed()) return;

  const targetHeight =
    widgetGeometry.height + (expanded ? widgetGeometry.devExtraHeight : 0);
  const bounds = mainWindow.getBounds();
  mainWindow.setContentSize(widgetGeometry.width, targetHeight, true);

  // Re-clamp inside display workArea so expanding near bottom edge never clips
  const display = screen.getDisplayMatching(bounds);
  const maxY = display.workArea.y + display.workArea.height - targetHeight;
  if (bounds.y > maxY) {
    mainWindow.setPosition(bounds.x, Math.max(display.workArea.y, maxY), true);
  }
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

  // Default to top-right standard desktop widget slot (matches macOS/Windows desktop grid)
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

  // Magnetic snap to standard widget grid & screen edges after dragging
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

  ipcMain.handle('dtek:set-theme-mode', (_event, mode: ThemeMode) => setThemeMode(mode));

  ipcMain.handle('dtek:set-snap-enabled', (_event, enabled: boolean) =>
    setSnapEnabled(Boolean(enabled)),
  );

  ipcMain.handle('dtek:set-dev-expanded', (_event, expanded: boolean) => {
    setDevExpanded(Boolean(expanded));
  });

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
    if (moveDebounceTimer) clearTimeout(moveDebounceTimer);
    appUpdater?.dispose();
    statusTray?.destroy();
  });

  app.on('window-all-closed', () => {
    // Keep app running in System Tray / Menu Bar
  });
}
