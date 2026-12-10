import { deflateSync } from 'node:zlib';
import { Menu, Tray, nativeImage, type NativeImage } from 'electron';
import type { DerivedStatus, PowerState, ThemeMode, UpdateState } from '../shared/types';

type TrayTone = PowerState | 'idle';

// Precomputed CRC32 table for minimal dependency-free PNG encoding
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function strokeAlpha(dist: number, halfWidth: number): number {
  if (dist <= halfWidth - 0.4) return 1;
  if (dist >= halfWidth + 0.6) return 0;
  return 1 - (dist - (halfWidth - 0.4));
}

/**
 * Generates a crisp 32x32 (@2x for 16x16) monochrome DoSvitla Menu Bar / System Tray glyph
 * matching the official DoSvitla_logo.svg geometry:
 * - power_on: rising sun arc + 5 dawn rays + double horizon line
 * - power_off: horizon line + dim hollow arc (no rays)
 * - emergency: bold alert circle with "!"
 * - idle: horizon line + dawn arc
 */
function createMonochromeTrayPng(tone: TrayTone, size = 32): Buffer {
  const isMac = process.platform === 'darwin';
  const [r, g, b] = isMac ? [0, 0, 0] : [255, 255, 255];
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const scale = size / 64;

  // Maximized rays in 64x64 coordinate space for crisp 16px tray visibility
  const rays: Array<[number, number, number, number]> = [
    [32, 22, 32, 10],
    [18.5, 28, 10.5, 20],
    [45.5, 28, 53.5, 20],
    [13.5, 38, 5.5, 36],
    [50.5, 38, 58.5, 36],
  ];

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    const sy = y / scale;

    for (let x = 0; x < size; x++) {
      const sx = x / scale;
      let alpha = 0;

      if (tone === 'emergency') {
        const dx = sx - 32;
        const dy = sy - 32;
        const dist = Math.hypot(dx, dy);
        alpha = Math.max(alpha, strokeAlpha(Math.abs(dist - 23), 2.8));
        alpha = Math.max(alpha, strokeAlpha(distToSegment(sx, sy, 32, 16, 32, 36), 2.8));
        alpha = Math.max(alpha, strokeAlpha(Math.hypot(sx - 32, sy - 45), 3.0));
      } else {
        // Main horizon line (5,44 -> 59,44)
        alpha = Math.max(alpha, strokeAlpha(distToSegment(sx, sy, 5, 44, 59, 44), 2.6));
        // Secondary subtle horizon line (16,53 -> 48,53)
        alpha = Math.max(
          alpha,
          0.6 * strokeAlpha(distToSegment(sx, sy, 16, 53, 48, 53), 2.1),
        );

        // Maximized rising sun semicircle arc centered at (32, 44), radius 14.5
        if (sy <= 44) {
          const arcDist = Math.abs(Math.hypot(sx - 32, sy - 44) - 14.5);
          const arcStrength = tone === 'power_off' ? 0.55 : 1;
          alpha = Math.max(alpha, arcStrength * strokeAlpha(arcDist, 2.6));
        }

        // 5 bold dawn rays when power is ON
        if (tone === 'power_on') {
          for (const [x1, y1, x2, y2] of rays) {
            alpha = Math.max(
              alpha,
              strokeAlpha(distToSegment(sx, sy, x1, y1, x2, y2), 2.4),
            );
          }
        }
      }

      if (alpha > 0) {
        const px = rowStart + 1 + x * 4;
        raw[px] = r;
        raw[px + 1] = g;
        raw[px + 2] = b;
        raw[px + 3] = Math.round(Math.min(1, alpha) * 255);
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const iconCache = new Map<TrayTone, NativeImage>();

function getTrayIcon(tone: TrayTone): NativeImage {
  const existing = iconCache.get(tone);
  if (existing) return existing;

  const png = createMonochromeTrayPng(tone, 32);
  const img = nativeImage.createFromBuffer(png, {
    width: 16,
    height: 16,
    scaleFactor: 2,
  });
  if (process.platform === 'darwin') {
    img.setTemplateImage(true);
  }
  iconCache.set(tone, img);
  return img;
}

export interface TrayCallbacks {
  onToggleWindow: () => void;
  onToggleAlwaysOnTop: () => void;
  onToggleSnap: () => void;
  onSetThemeMode: (mode: ThemeMode) => void;
  onRefreshNow: () => void;
  onToggleAutoUpdate: () => void;
  onCheckOrInstallUpdate: () => void;
  onQuit: () => void;
}

export class StatusTray {
  private tray: Tray;
  private callbacks: TrayCallbacks;

  constructor(callbacks: TrayCallbacks) {
    this.callbacks = callbacks;
    this.tray = new Tray(getTrayIcon('idle'));
    this.tray.setToolTip('ДоСвітла (DoSvitla)');

    if (process.platform === 'darwin') {
      this.tray.setTitle(' ДоСвітла');
    }

    this.tray.on('click', () => {
      this.callbacks.onToggleWindow();
    });

    this.update(null, true, false, 'system', true);
  }

  update(
    status: DerivedStatus | null,
    alwaysOnTop: boolean,
    isOffline: boolean,
    themeMode: ThemeMode = 'system',
    snapEnabled = true,
    updateState?: UpdateState,
  ): void {
    const tone: TrayTone = status ? status.state : 'idle';
    this.tray.setImage(getTrayIcon(tone));

    const offlineTag = isOffline ? ' [Офлайн]' : '';
    const title = status ? `${status.trayTitle}${isOffline ? ' !' : ''}` : 'ДоСвітла';
    const tooltip = status
      ? `${status.trayTooltip.replace(/^ДТЕК:/, 'ДоСвітла:')}${offlineTag}`
      : 'ДоСвітла — вкажіть адресу';

    this.tray.setToolTip(tooltip);
    if (process.platform === 'darwin') {
      this.tray.setTitle(` ${title}`);
    }

    const updateActionLabel =
      updateState?.status === 'downloaded'
        ? `Перезапустити й оновити (v${updateState.availableVersion})`
        : updateState?.status === 'available'
          ? `Оновити до v${updateState.availableVersion}`
          : updateState?.status === 'downloading'
            ? `Завантаження оновлення (${updateState.downloadPercent ?? 0}%)…`
            : updateState?.status === 'checking'
              ? 'Перевірка оновлень…'
              : `Перевірити оновлення (v${updateState?.currentVersion ?? ''})`;

    const menu = Menu.buildFromTemplate([
      { label: tooltip, enabled: false },
      { type: 'separator' },
      {
        label: 'Показати / Сховати віджет',
        click: () => this.callbacks.onToggleWindow(),
      },
      {
        label: 'Поверх усіх вікон',
        type: 'checkbox',
        checked: alwaysOnTop,
        click: () => this.callbacks.onToggleAlwaysOnTop(),
      },
      {
        label: 'Магніт до сітки віджетів',
        type: 'checkbox',
        checked: snapEnabled,
        click: () => this.callbacks.onToggleSnap(),
      },
      {
        label: 'Тема оформлення',
        submenu: [
          {
            label: 'Системна',
            type: 'radio',
            checked: themeMode === 'system',
            click: () => this.callbacks.onSetThemeMode('system'),
          },
          {
            label: 'Світла',
            type: 'radio',
            checked: themeMode === 'light',
            click: () => this.callbacks.onSetThemeMode('light'),
          },
          {
            label: 'Темна',
            type: 'radio',
            checked: themeMode === 'dark',
            click: () => this.callbacks.onSetThemeMode('dark'),
          },
        ],
      },
      {
        label: 'Оновити графік зараз',
        click: () => this.callbacks.onRefreshNow(),
      },
      { type: 'separator' },
      {
        label: 'Автооновлення програми',
        type: 'checkbox',
        checked: (updateState?.mode ?? 'auto') === 'auto',
        click: () => this.callbacks.onToggleAutoUpdate(),
      },
      {
        label: updateActionLabel,
        enabled: updateState?.status !== 'checking' && updateState?.status !== 'downloading',
        click: () => this.callbacks.onCheckOrInstallUpdate(),
      },
      { type: 'separator' },
      {
        label: 'Вийти',
        click: () => this.callbacks.onQuit(),
      },
    ]);

    this.tray.setContextMenu(menu);
  }

  destroy(): void {
    this.tray.destroy();
  }
}
