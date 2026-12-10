import { useEffect, useState } from 'react';
import type {
  AddressConfig,
  AppState,
  MockScenario,
  ProviderMode,
  ThemeMode,
  UpdateMode,
} from '../shared/types';
import { SetupScreen } from './components/SetupScreen';
import { WidgetView } from './components/WidgetView';

function applyColorSchemeMeta(mode: ThemeMode): void {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const content = mode === 'system' ? 'light dark' : mode;
  if (meta) {
    meta.setAttribute('content', content);
  }
  try {
    if (mode === 'system') {
      localStorage.removeItem('color-scheme');
    } else {
      localStorage.setItem('color-scheme', mode);
    }
  } catch {
    // ignore storage errors
  }
}

export function App() {
  const [appState, setAppState] = useState<AppState | null>(null);
  const [editingAddress, setEditingAddress] = useState(false);

  useEffect(() => {
    let active = true;

    void window.dtekApi.getState().then((initial) => {
      if (active) {
        applyColorSchemeMeta(initial.themeMode);
        setAppState(initial);
      }
    });

    const unsubscribe = window.dtekApi.onStateChange((next) => {
      if (active) {
        applyColorSchemeMeta(next.themeMode);
        setAppState(next);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  if (!appState) {
    return (
      <div
        className="widget-shell items-center justify-center text-xs rounded-[20px]"
        style={{ color: 'var(--text-muted)' }}
      >
        Завантаження…
      </div>
    );
  }

  const showSetup = !appState.address || editingAddress;
  const cornerRadius = appState.dimensions.cornerRadius;

  const handleSaveAddress = async (address: AddressConfig) => {
    const next = await window.dtekApi.saveAddress(address);
    setAppState(next);
    setEditingAddress(false);
  };

  const handleRefresh = () => {
    void window.dtekApi.refreshNow();
  };

  const handleTogglePin = () => {
    void window.dtekApi.setAlwaysOnTop(!appState.alwaysOnTop);
  };

  const handleSetThemeMode = (mode: ThemeMode) => {
    applyColorSchemeMeta(mode);
    void window.dtekApi.setThemeMode(mode);
  };

  const handleToggleSnap = () => {
    void window.dtekApi.setSnapEnabled(!appState.snapEnabled);
  };

  const handleMinimize = () => {
    void window.dtekApi.minimizeToTray();
  };

  const handleChangeMode = (mode: ProviderMode) => {
    void window.dtekApi.setProviderMode(mode);
  };

  const handlePickMockScenario = (scenario: MockScenario) => {
    void window.dtekApi.setMockScenario(scenario);
  };

  const handleSetUpdateMode = (mode: UpdateMode) => {
    void window.dtekApi.setUpdateMode(mode);
  };

  const handleCheckForUpdates = () => {
    void window.dtekApi.checkForUpdates();
  };

  const handleInstallUpdate = () => {
    void window.dtekApi.installUpdate();
  };

  if (showSetup) {
    return (
      <SetupScreen
        initialAddress={appState.address}
        updateState={appState.update}
        themeMode={appState.themeMode}
        snapEnabled={appState.snapEnabled}
        cornerRadius={cornerRadius}
        canCancel={Boolean(appState.address)}
        isSaving={appState.isRefreshing}
        onSave={handleSaveAddress}
        onCancel={() => {
          setEditingAddress(false);
        }}
        onMinimize={handleMinimize}
        onSetThemeMode={handleSetThemeMode}
        onToggleSnap={handleToggleSnap}
        onSetUpdateMode={handleSetUpdateMode}
        onCheckForUpdates={handleCheckForUpdates}
        onInstallUpdate={handleInstallUpdate}
      />
    );
  }

  return (
    <WidgetView
      state={appState}
      onOpenSettings={() => {
        void window.dtekApi.setDevExpanded(false);
        setEditingAddress(true);
      }}
      onRefresh={handleRefresh}
      onTogglePin={handleTogglePin}
      onMinimize={handleMinimize}
      onChangeMode={handleChangeMode}
      onPickMockScenario={handlePickMockScenario}
      onInstallUpdate={handleInstallUpdate}
    />
  );
}
