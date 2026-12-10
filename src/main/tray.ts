import { deflateSync } from 'node:zlib';
import { Menu, Tray, nativeImage, type NativeImage } from 'electron';
import type { DerivedStatus, PowerState, UpdateState } from '../shared/types';

type TrayTone = PowerState | 'idle';

const TONE_RGB: Record<TrayTone, [number, number, number]> = {
  power_on: [34, 197, 94],
  power_off: [239, 68, 68],
  emergency: [249, 115, 22],
  idle: [148, 163, 184],
};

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

function createDotPng(rgb: [number, number, number], size = 32): Buffer {
  const [r, g, b] = rgb;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const center = (size - 1) / 2;
  const radius = size * 0.34;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter type None
    for (let x = 0; x < size; x++) {
      const dx = x - center;
      const dy = y - center;
      const dist = Math.hypot(dx, dy);
      const px = rowStart + 1 + x * 4;

      if (dist <= radius + 1.2) {
        const edgeAlpha = dist <= radius - 0.5 ? 1 : Math.max(0, 1 - (dist - (radius - 0.5)) / 1.7);
        raw[px] = r;
        raw[px + 1] = g;
        raw[px + 2] = b;
        raw[px + 3] = Math.round(edgeAlpha * 255);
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

  const png = createDotPng(TONE_RGB[tone], 32);
  const img = nativeImage.createFromBuffer(png, {
    width: 16,
    height: 16,
    scaleFactor: 2,
  });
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
    this.tray.setToolTip('ДТЕК Віджет');

    if (process.platform === 'darwin') {
      this.tray.setTitle(' ДТЕК');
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
    const title = status ? `${status.trayTitle}${isOffline ? ' !' : ''}` : 'Налаштуйте';
    const tooltip = status ? `${status.trayTooltip}${offlineTag}` : 'ДТЕК Віджет — вкажіть адресу';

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
