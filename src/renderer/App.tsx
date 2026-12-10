import { useEffect, useState } from 'react';
import type {
  AddressConfig,
  AppState,
  MockScenario,
  ProviderMode,
  UpdateMode,
} from '../shared/types';
import { SetupScreen } from './components/SetupScreen';
import { WidgetView } from './components/WidgetView';

export function App() {
  const [appState, setAppState] = useState<AppState | null>(null);
  const [editingAddress, setEditingAddress] = useState(false);

  useEffect(() => {
    let active = true;

    void window.dtekApi.getState().then((initial) => {
      if (active) setAppState(initial);
    });

    const unsubscribe = window.dtekApi.onStateChange((next) => {
      if (active) setAppState(next);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  if (!appState) {
    return (
      <div
        className="w-[320px] h-[220px] flex items-center justify-center text-xs"
        style={{ color: 'var(--text-muted)' }}
      >
        Завантаження…
      </div>
    );
  }

  const showSetup = !appState.address || editingAddress;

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
        canCancel={Boolean(appState.address)}
        isSaving={appState.isRefreshing}
        onSave={handleSaveAddress}
        onCancel={() => setEditingAddress(false)}
        onMinimize={handleMinimize}
        onSetUpdateMode={handleSetUpdateMode}
        onCheckForUpdates={handleCheckForUpdates}
        onInstallUpdate={handleInstallUpdate}
      />
    );
  }

  return (
    <WidgetView
      state={appState}
      onOpenSettings={() => setEditingAddress(true)}
      onRefresh={handleRefresh}
      onTogglePin={handleTogglePin}
      onMinimize={handleMinimize}
      onChangeMode={handleChangeMode}
      onPickMockScenario={handlePickMockScenario}
      onInstallUpdate={handleInstallUpdate}
    />
  );
}
