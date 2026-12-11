import { createWriteStream, existsSync, readFileSync, renameSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { app, Notification, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import { isNewerVersion } from '../shared/schedule-logic';
import type { UpdateMode, UpdateState } from '../shared/types';
import { appStore } from './store';

const AUTO_CHECK_DELAY_MS = 15_000;
const AUTO_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours

interface GithubRepoInfo {
  owner: string;
  repo: string;
}

interface GithubReleasePayload {
  tag_name?: string;
  html_url?: string;
  assets?: Array<{
    name?: string;
    browser_download_url?: string;
  }>;
}

function readConfiguredGithubRepo(): GithubRepoInfo | null {
  const candidates = [
    path.join(process.resourcesPath ?? '', 'app-update.yml'),
    path.join(app.getAppPath(), 'electron-builder.yml'),
  ];

  for (const filePath of candidates) {
    if (!filePath || !existsSync(filePath)) continue;
    try {
      const content = readFileSync(filePath, 'utf8');
      const ownerMatch = content.match(/^\s*owner:\s*([^\s#]+)/m);
      const repoMatch = content.match(/^\s*repo:\s*([^\s#]+)/m);
      const owner = ownerMatch?.[1]?.replace(/^['"]|['"]$/g, '');
      const repo = repoMatch?.[1]?.replace(/^['"]|['"]$/g, '');
      if (owner && repo && owner !== 'YOUR_GITHUB_USERNAME') {
        return { owner, repo };
      }
    } catch {
      // ignore unreadable file
    }
  }
  return null;
}

export class AppUpdater {
  private state: UpdateState;
  private onChange: (state: UpdateState) => void;
  private onNotifyClick: () => void;
  private startupTimer: NodeJS.Timeout | null = null;
  private intervalTimer: NodeJS.Timeout | null = null;
  private initialized = false;
  private downloadedAssetPath: string | null = null;
  private downloadedAssetName: string | null = null;
  private downloadingMac = false;

  constructor(onChange: (state: UpdateState) => void, onNotifyClick: () => void) {
    this.onChange = onChange;
    this.onNotifyClick = onNotifyClick;
    this.state = {
      currentVersion: app.getVersion(),
      mode: appStore.getUpdateMode(),
      status: 'idle',
    };
  }

  getState(): UpdateState {
    return { ...this.state };
  }

  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.autoDownload = this.state.mode === 'auto' && process.platform !== 'darwin';

    autoUpdater.on('checking-for-update', () => {
      this.patchState({ status: 'checking', message: 'Перевірка оновлень…' });
    });

    autoUpdater.on('update-available', (info) => {
      const repo = readConfiguredGithubRepo();
      const releaseUrl = repo
        ? `https://github.com/${repo.owner}/${repo.repo}/releases/tag/v${info.version}`
        : undefined;

      this.patchState({
        status: 'available',
        availableVersion: info.version,
        releaseUrl,
        message: `Доступна v${info.version}`,
      });

      if (Notification.isSupported()) {
        const n = new Notification({
          title: `Доступне оновлення ДоСвітла v${info.version}`,
          body:
            this.state.mode === 'auto' && process.platform !== 'darwin'
              ? 'Завантаження розпочато у фоні.'
              : 'Натисніть, щоб оновити ДоСвітла.',
        });
        n.on('click', () => this.onNotifyClick());
        n.show();
      }
    });

    autoUpdater.on('update-not-available', () => {
      this.patchState({
        status: 'up_to_date',
        availableVersion: undefined,
        downloadPercent: undefined,
        message: 'Актуальна версія',
      });
    });

    autoUpdater.on('download-progress', (progress) => {
      const pct = Math.max(0, Math.min(100, Math.round(progress.percent)));
      this.patchState({
        status: 'downloading',
        downloadPercent: pct,
        message: `Завантаження ${pct}%`,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      this.patchState({
        status: 'downloaded',
        availableVersion: info.version,
        downloadPercent: 100,
        message: `Готово до встановлення v${info.version}`,
      });

      if (Notification.isSupported()) {
        const n = new Notification({
          title: `Оновлення v${info.version} готове`,
          body: 'Натисніть, щоб перезапустити й встановити.',
        });
        n.on('click', () => this.onNotifyClick());
        n.show();
      }
    });

    autoUpdater.on('error', (err) => {
      const message = err instanceof Error ? err.message : 'Помилка перевірки оновлень';
      this.patchState({ status: 'error', message });
    });

    this.scheduleAutoChecks();
  }

  setMode(mode: UpdateMode): UpdateState {
    appStore.setUpdateMode(mode);
    autoUpdater.autoDownload = mode === 'auto' && process.platform !== 'darwin';
    this.patchState({ mode });
    this.scheduleAutoChecks();
    return this.getState();
  }

  async checkForUpdates(manual = true): Promise<UpdateState> {
    const repo = readConfiguredGithubRepo();

    if (!repo) {
      if (manual) {
        this.patchState({
          status: 'error',
          message: 'Вкажіть GitHub repo у electron-builder.yml',
        });
      }
      return this.getState();
    }

    this.patchState({ status: 'checking', message: 'Перевірка оновлень…' });

    // In packaged builds with app-update.yml, try electron-updater first (native on Windows & signed macOS)
    const hasUpdateYml =
      app.isPackaged && existsSync(path.join(process.resourcesPath ?? '', 'app-update.yml'));

    if (hasUpdateYml && process.platform !== 'darwin') {
      try {
        autoUpdater.autoDownload = this.state.mode === 'auto';
        await autoUpdater.checkForUpdates();
        return this.getState();
      } catch {
        // Fall through to GitHub Releases API check
      }
    }

    // Universal fallback (macOS unsigned builds & dev preview): GitHub Releases latest API
    try {
      const res = await fetch(`https://api.github.com/repos/${repo.owner}/${repo.repo}/releases/latest`, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'DoSvitla-Updater',
        },
      });

      if (res.status === 404) {
        this.patchState({
          status: 'up_to_date',
          message: 'Релізів ще немає',
        });
        return this.getState();
      }

      if (!res.ok) {
        throw new Error(`GitHub HTTP ${res.status}`);
      }

      const release = (await res.json()) as GithubReleasePayload;
      const latestTag = release.tag_name ?? '';
      const latestVersion = latestTag.replace(/^v/i, '');

      if (latestVersion && isNewerVersion(latestVersion, this.state.currentVersion)) {
        const preferredAsset =
          process.platform === 'darwin'
            ? (release.assets?.find((a) => {
                const name = (a.name ?? '').toLowerCase();
                return name.endsWith('.dmg') && name.includes(process.arch.toLowerCase());
              }) ??
              release.assets?.find((a) => (a.name ?? '').toLowerCase().endsWith('.dmg')))
            : release.assets?.find((a) => (a.name ?? '').toLowerCase().endsWith('.exe'));
        const releaseUrl = preferredAsset?.browser_download_url ?? release.html_url;
        const assetName = preferredAsset?.name;

        this.downloadedAssetName = assetName ?? null;
        this.patchState({
          status: 'available',
          availableVersion: latestVersion,
          releaseUrl,
          message: `Доступна v${latestVersion}`,
        });

        if (
          process.platform === 'darwin' &&
          this.state.mode === 'auto' &&
          releaseUrl &&
          assetName?.toLowerCase().endsWith('.dmg')
        ) {
          void this.downloadMacDmg(releaseUrl, assetName, latestVersion, false);
        } else if (!manual && Notification.isSupported()) {
          const n = new Notification({
            title: `Доступне оновлення ДоСвітла v${latestVersion}`,
            body: 'Натисніть, щоб завантажити нову версію.',
          });
          n.on('click', () => {
            if (releaseUrl) void shell.openExternal(releaseUrl);
            else this.onNotifyClick();
          });
          n.show();
        }
      } else {
        this.patchState({
          status: 'up_to_date',
          availableVersion: undefined,
          releaseUrl: undefined,
          message: 'Актуальна версія',
        });
      }
    } catch (error) {
      if (manual) {
        const msg = error instanceof Error ? error.message : 'Не вдалося перевірити оновлення';
        this.patchState({ status: 'error', message: msg });
      } else {
        this.patchState({ status: 'idle', message: undefined });
      }
    }

    return this.getState();
  }

  async installOrDownloadUpdate(): Promise<void> {
    if (this.state.status === 'downloaded') {
      if (process.platform === 'darwin' && this.downloadedAssetPath && existsSync(this.downloadedAssetPath)) {
        const openError = await shell.openPath(this.downloadedAssetPath);
        if (openError) {
          shell.showItemInFolder(this.downloadedAssetPath);
        }
        return;
      }
      autoUpdater.quitAndInstall(false, true);
      return;
    }

    if (this.state.status === 'available') {
      if (
        process.platform === 'darwin' &&
        this.state.releaseUrl &&
        this.state.releaseUrl.toLowerCase().endsWith('.dmg') &&
        this.state.availableVersion
      ) {
        const fileName =
          this.downloadedAssetName ?? `DoSvitla-${this.state.availableVersion}-mac-${process.arch}.dmg`;
        await this.downloadMacDmg(this.state.releaseUrl, fileName, this.state.availableVersion, true);
        return;
      }

      const hasUpdateYml =
        app.isPackaged && existsSync(path.join(process.resourcesPath ?? '', 'app-update.yml'));

      if (hasUpdateYml && process.platform !== 'darwin') {
        try {
          await autoUpdater.downloadUpdate();
          return;
        } catch {
          // Fall back to opening release link
        }
      }

      if (this.state.releaseUrl) {
        await shell.openExternal(this.state.releaseUrl);
      }
    }
  }

  private async downloadMacDmg(
    url: string,
    fileName: string,
    version: string,
    openWhenDone: boolean,
  ): Promise<void> {
    if (this.downloadingMac) return;
    this.downloadingMac = true;

    const downloadsDir = app.getPath('downloads');
    const safeName = path.basename(fileName);
    const destPath = path.join(downloadsDir, safeName);
    const tmpPath = `${destPath}.part`;

    try {
      if (existsSync(destPath)) {
        this.downloadedAssetPath = destPath;
        this.patchState({
          status: 'downloaded',
          availableVersion: version,
          downloadPercent: 100,
          message: `Готово до встановлення v${version}`,
        });
        if (openWhenDone) {
          const openError = await shell.openPath(destPath);
          if (openError) shell.showItemInFolder(destPath);
        }
        return;
      }

      this.patchState({
        status: 'downloading',
        downloadPercent: 0,
        message: 'Завантаження 0%',
      });

      const res = await fetch(url, {
        headers: { 'User-Agent': 'DoSvitla-Updater' },
      });
      if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status}`);
      }

      const totalBytes = Number(res.headers.get('content-length') ?? '0');
      const writer = createWriteStream(tmpPath);
      const reader = res.body.getReader();
      let received = 0;
      let lastPct = -1;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;

        writer.write(Buffer.from(value));
        received += value.byteLength;

        if (totalBytes > 0) {
          const pct = Math.max(0, Math.min(99, Math.round((received / totalBytes) * 100)));
          if (pct !== lastPct && (pct === 0 || pct - lastPct >= 5)) {
            lastPct = pct;
            this.patchState({
              status: 'downloading',
              downloadPercent: pct,
              message: `Завантаження ${pct}%`,
            });
          }
        }
      }

      await new Promise<void>((resolve, reject) => {
        writer.on('finish', resolve);
        writer.on('error', reject);
        writer.end();
      });

      renameSync(tmpPath, destPath);
      this.downloadedAssetPath = destPath;

      this.patchState({
        status: 'downloaded',
        availableVersion: version,
        downloadPercent: 100,
        message: `Готово до встановлення v${version}`,
      });

      if (openWhenDone) {
        const openError = await shell.openPath(destPath);
        if (openError) shell.showItemInFolder(destPath);
      } else if (Notification.isSupported()) {
        const n = new Notification({
          title: `Оновлення ДоСвітла v${version} завантажено`,
          body: 'Натисніть, щоб відкрити .dmg і перетягнути в Applications.',
        });
        n.on('click', () => {
          void shell.openPath(destPath);
        });
        n.show();
      }
    } catch {
      try {
        if (existsSync(tmpPath)) unlinkSync(tmpPath);
      } catch {
        // ignore cleanup error
      }
      this.patchState({
        status: 'available',
        availableVersion: version,
        message: `Доступна v${version}`,
      });
    } finally {
      this.downloadingMac = false;
    }
  }

  dispose(): void {
    if (this.startupTimer) clearTimeout(this.startupTimer);
    if (this.intervalTimer) clearInterval(this.intervalTimer);
    this.startupTimer = null;
    this.intervalTimer = null;
  }

  private scheduleAutoChecks(): void {
    this.dispose();
    if (this.state.mode !== 'auto' || !app.isPackaged) return;

    this.startupTimer = setTimeout(() => {
      void this.checkForUpdates(false);
    }, AUTO_CHECK_DELAY_MS);

    this.intervalTimer = setInterval(() => {
      void this.checkForUpdates(false);
    }, AUTO_CHECK_INTERVAL_MS);
  }

  private patchState(patch: Partial<UpdateState>): void {
    this.state = { ...this.state, ...patch };
    this.onChange(this.getState());
  }
}
