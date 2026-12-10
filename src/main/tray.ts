import { deflateSync } from 'node:zlib';
import { Menu, Tray, nativeImage, type NativeImage } from 'electron';
import type { DerivedStatus, PowerState, UpdateState } from '../shared/types';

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

/**
 * Generates a crisp 32x32 (@2x for 16x16) monochrome DoSvitla Menu Bar / System Tray glyph:
 * - power_on: solid rising sun semicircle above a horizon line
 * - power_off: outline rising arc (hollow) above a horizon line
 * - emergency: bold ring with exclamation bar
 * - idle: horizon line with small dawn dot
 *
 * Uses black RGB with alpha on macOS (`setTemplateImage(true)` lets macOS adapt to light/dark bars)
 * and crisp white RGB on Windows dark taskbar.
 */
function createMonochromeTrayPng(tone: TrayTone, size = 32): Buffer {
  const isMac = process.platform === 'darwin';
  const [r, g, b] = isMac ? [0, 0, 0] : [255, 255, 255];
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = (size - 1) / 2;
  const horizonY = size * 0.68;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      let alpha = 0;

      // Crisp horizon bar (shared dawn motif across power_on / power_off / idle)
      if (tone !== 'emergency') {
        const onHorizonY = Math.abs(y - horizonY) <= 1.3;
        const onHorizonX = Math.abs(x - cx) <= size * 0.36;
        if (onHorizonY && onHorizonX) {
          alpha = Math.max(alpha, 1);
        }
      }

      if (tone === 'power_on') {
        // Solid rising sun semicircle above the horizon
        const dy = horizonY - 2.2 - y;
        const dx = x - cx;
        const dist = Math.hypot(dx, dy);
        const radius = size * 0.25;
        if (dy >= 0 && dist <= radius + 0.8) {
          const edge = dist <= radius - 0.5 ? 1 : Math.max(0, 1 - (dist - (radius - 0.5)) / 1.3);
          alpha = Math.max(alpha, edge);
        }
      } else if (tone === 'power_off') {
        // Hollow semicircle arc (light off) above the horizon
        const dy = horizonY - 2.2 - y;
        const dx = x - cx;
        const dist = Math.hypot(dx, dy);
        const radius = size * 0.25;
        if (dy >= 0 && Math.abs(dist - radius) <= 1.5) {
          alpha = Math.max(alpha, 0.9);
        }
      } else if (tone === 'emergency') {
        // Bold monochrome alert circle with "!" inside
        const dx = x - cx;
        const dy = y - (size - 1) / 2;
        const dist = Math.hypot(dx, dy);
        const outerR = size * 0.38;
        if (Math.abs(dist - outerR) <= 1.6) {
          alpha = Math.max(alpha, 1);
        }
        // Exclamation stem + dot
        if (Math.abs(dx) <= 1.3 && y >= size * 0.28 && y <= size * 0.55) {
          alpha = Math.max(alpha, 1);
        }
        if (Math.hypot(dx, y - size * 0.68) <= 1.7) {
          alpha = Math.max(alpha, 1);
        }
      } else {
        // Idle: tiny dot above horizon
        const dist = Math.hypot(x - cx, y - (horizonY - 5));
        if (dist <= 2.4) {
          alpha = Math.max(alpha, 0.9);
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

    this.update(null, true, false);
  }

  update(
    status: DerivedStatus | null,
    alwaysOnTop: boolean,
    isOffline: boolean,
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
