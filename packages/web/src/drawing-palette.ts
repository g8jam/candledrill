// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Collapsible floating drawing-tool palette inside each chart pane (UX Option A).

import * as overlays from './overlays.js';
import { t, type MessageKey } from './i18n.js';
import { el } from './format.js';
import { getSettings, onSettings, saveSettings } from './settings.js';

/** Phone / short-screen layout (the tools become a bottom sheet there, see phone.css). */
export const PaletteLayout = {
  compact: (): boolean =>
    typeof window !== 'undefined' &&
    !!window.matchMedia?.('(max-width: 899px), (max-height: 520px)').matches,
};

/** Local: on-screen stand-in for holding Shift (keeps trendlines / rays horizontal), for
 * touch screens without a Shift key. Shared by every chart pane. */
export const HorizontalLock = {
  on: false,
  listeners: new Set<() => void>(),
  toggle(): void {
    this.on = !this.on;
    for (const f of this.listeners) f();
  },
};

const EXTEND_KEY = 'candledrill.extendRight';

/** Palette toggle: new rectangles, Fib, CE and 1/8 extend to the right edge. Remembered. */
export const ExtendRight = {
  on: (() => {
    try {
      return localStorage.getItem(EXTEND_KEY) === '1';
    } catch {
      return false;
    }
  })(),
  listeners: new Set<() => void>(),
  toggle(): void {
    this.on = !this.on;
    try {
      localStorage.setItem(EXTEND_KEY, this.on ? '1' : '0');
    } catch {
      // Preference only.
    }
    for (const f of this.listeners) f();
  },
};

const LOCK_KEY = 'candledrill.drawingLock';

/** Palette toggle: drawings are picked only by a 1-second press, so swipes pan the chart. */
export const DrawingLock = {
  on: (() => {
    try {
      return localStorage.getItem(LOCK_KEY) === '1';
    } catch {
      return false;
    }
  })(),
  listeners: new Set<() => void>(),
  toggle(): void {
    this.on = !this.on;
    try {
      localStorage.setItem(LOCK_KEY, this.on ? '1' : '0');
    } catch {
      // Preference only.
    }
    for (const f of this.listeners) f();
  },
};

export type PaletteTool =
  | 'hline'
  | 'tline'
  | 'ray'
  | 'vline'
  | 'channel'
  | 'fib'
  | 'ce'
  | 'eighth'
  | 'fifth'
  | 'measure'
  | 'prange'
  | 'rect'
  | 'text'
  | 'arrow'
  | 'freehand'
  | 'long'
  | 'short'
  | null;

export interface DrawingPaletteHooks {
  select: (tool: PaletteTool) => void;
  clear: () => void;
  /** Clear drawings that end more than three days before the current bar. */
  clearOlder: () => void;
}

export const PALETTE_EXPANDED_KEY = 'candledrill.paletteExpanded';

export function readPaletteExpanded(storage: Pick<Storage, 'getItem'> = localStorage): boolean {
  return storage.getItem(PALETTE_EXPANDED_KEY) === '1';
}

export function writePaletteExpanded(
  on: boolean,
  storage: Pick<Storage, 'setItem'> = localStorage,
): void {
  storage.setItem(PALETTE_EXPANDED_KEY, on ? '1' : '0');
}

const TOOLS: { key: Exclude<PaletteTool, null>; i18n: MessageKey }[] = [
  { key: 'hline', i18n: 'pr.hline' },
  { key: 'tline', i18n: 'pr.tline' },
  { key: 'ray', i18n: 'v1.toolRay' },
  { key: 'vline', i18n: 'v1.toolVline' },
  { key: 'channel', i18n: 'v1.toolChannel' },
  { key: 'fib', i18n: 'v1.toolFib' },
  { key: 'ce', i18n: 'v1.toolCe' },
  { key: 'eighth', i18n: 'v1.toolEighth' },
  { key: 'fifth', i18n: 'v1.toolFifth' },
  { key: 'measure', i18n: 'v1.toolMeasure' },
  { key: 'rect', i18n: 'pr.rect' },
  { key: 'prange', i18n: 'pr.prange' },
  { key: 'text', i18n: 'pr.textTool' },
  { key: 'arrow', i18n: 'pr.arrowTool' },
  { key: 'freehand', i18n: 'pr.freehandTool' },
  { key: 'long', i18n: 'pr.longTool' },
  { key: 'short', i18n: 'pr.shortTool' },
];

export class DrawingPalette {
  private root: HTMLElement;
  private toggleBtn: HTMLButtonElement;
  private toolsEl: HTMLElement;
  private buttons = new Map<PaletteTool, HTMLButtonElement>();
  private active: PaletteTool = null;
  private expanded: boolean;
  private offSettings: () => void = () => undefined;
  private syncHLock: () => void = () => undefined;
  private syncExtend: () => void = () => undefined;
  private syncLock: () => void = () => undefined;

  constructor(
    container: HTMLElement,
    private readonly hooks: DrawingPaletteHooks,
  ) {
    // Always start folded: an open palette covers the chart and must be opened on purpose.
    this.expanded = false;
    void readPaletteExpanded;
    this.root = el('div', {
      class: 'drawing-palette',
      'data-testid': 'drawing-palette',
    });
    this.toggleBtn = el(
      'button',
      {
        type: 'button',
        class: 'small drawing-palette-toggle',
        'data-testid': 'drawing-palette-toggle',
        'data-i18n': 'pr.drawTools',
        'data-i18n-title': 'pr.drawTools',
        title: t('pr.drawTools'),
        'aria-expanded': String(this.expanded),
        'aria-controls': '',
      },
      t('pr.drawTools'),
    );
    this.toolsEl = el('div', {
      class: 'drawing-palette-tools',
      role: 'toolbar',
      'aria-label': t('pr.drawTools'),
      'data-i18n-aria': 'pr.drawTools',
    });
    const toolsId = `drawing-palette-tools-${Math.random().toString(36).slice(2, 9)}`;
    this.toolsEl.id = toolsId;
    this.toggleBtn.setAttribute('aria-controls', toolsId);

    for (const { key, i18n } of TOOLS) {
      const label = t(i18n);
      const b = el(
        'button',
        {
          type: 'button',
          class: 'small',
          title: label,
          'data-tool': key,
          'data-testid': `palette-${key}`,
          'data-i18n': i18n,
          'data-i18n-title': i18n,
        },
        label,
      );
      b.addEventListener('click', () => this.toggleTool(key));
      this.buttons.set(key, b);
      this.toolsEl.append(b);
    }

    // Shortcut for the Settings magnet (snap drawing points to the bar's open/high/low/close).
    const magnetBtn = el(
      'button',
      {
        type: 'button',
        class: 'small',
        title: t('pr.magnet'),
        'data-testid': 'palette-magnet',
        'data-i18n': 'pr.magnet',
        'data-i18n-title': 'pr.magnet',
      },
      t('pr.magnet'),
    );
    const syncMagnet = () => magnetBtn.setAttribute('aria-pressed', String(getSettings().magnet));
    syncMagnet();
    this.offSettings = onSettings(syncMagnet);
    magnetBtn.addEventListener('click', () =>
      saveSettings({ ...getSettings(), magnet: !getSettings().magnet }),
    );
    this.toolsEl.append(magnetBtn);

    const hLockBtn = el(
      'button',
      {
        type: 'button',
        class: 'small',
        title: t('pr.hLock'),
        'data-testid': 'palette-hlock',
        'data-i18n': 'pr.hLock',
        'data-i18n-title': 'pr.hLock',
      },
      t('pr.hLock'),
    );
    this.syncHLock = () => hLockBtn.setAttribute('aria-pressed', String(HorizontalLock.on));
    this.syncHLock();
    HorizontalLock.listeners.add(this.syncHLock);
    hLockBtn.addEventListener('click', () => HorizontalLock.toggle());
    this.toolsEl.append(hLockBtn);

    const extendBtn = el(
      'button',
      {
        type: 'button',
        class: 'small',
        title: t('pr.extendRight'),
        'data-testid': 'palette-extend',
        'data-i18n': 'pr.extendRight',
        'data-i18n-title': 'pr.extendRight',
      },
      t('pr.extendRight'),
    );
    this.syncExtend = () => extendBtn.setAttribute('aria-pressed', String(ExtendRight.on));
    this.syncExtend();
    ExtendRight.listeners.add(this.syncExtend);
    extendBtn.addEventListener('click', () => ExtendRight.toggle());
    this.toolsEl.append(extendBtn);

    const lockBtn = el(
      'button',
      {
        type: 'button',
        class: 'small',
        title: t('pr.drawingLockHint'),
        'data-testid': 'palette-lock',
        'data-i18n': 'pr.drawingLock',
        'data-i18n-title': 'pr.drawingLockHint',
      },
      t('pr.drawingLock'),
    );
    this.syncLock = () => lockBtn.setAttribute('aria-pressed', String(DrawingLock.on));
    this.syncLock();
    DrawingLock.listeners.add(this.syncLock);
    lockBtn.addEventListener('click', () => DrawingLock.toggle());
    this.toolsEl.append(lockBtn);

    const clear = el(
      'button',
      {
        type: 'button',
        class: 'small ghost drawing-palette-clear',
        title: t('pr.clearDrawings'),
        'data-tool': 'clear',
        'data-testid': 'drawing-palette-clear',
        'data-i18n': 'pr.clearDrawings',
        'data-i18n-title': 'pr.clearDrawings',
      },
      t('pr.clearDrawings'),
    );
    // Clear opens two choices: everything, or drawings older than three days.
    const choice = (key: MessageKey, testid: string, run: () => void) => {
      const b = el(
        'button',
        {
          type: 'button',
          class: 'small ghost',
          'data-testid': testid,
          'data-i18n': key,
          hidden: '',
        },
        t(key),
      );
      b.addEventListener('click', () => {
        clearAll.hidden = true;
        clearOld.hidden = true;
        clear.setAttribute('aria-expanded', 'false');
        run();
      });
      return b;
    };
    const clearAll = choice('pr.clearAll', 'drawing-palette-clear-all', () => {
      if (!confirm(t('pr.clearDrawingsConfirm'))) return;
      this.hooks.clear();
    });
    const clearOld = choice('pr.clearOlder3d', 'drawing-palette-clear-old', () =>
      this.hooks.clearOlder(),
    );
    clear.setAttribute('aria-expanded', 'false');
    clear.addEventListener('click', () => {
      const open = clearAll.hidden;
      clearAll.hidden = !open;
      clearOld.hidden = !open;
      clear.setAttribute('aria-expanded', String(open));
    });
    this.toolsEl.append(clear, clearAll, clearOld);

    this.toggleBtn.addEventListener('click', () => this.setExpanded(!this.expanded));
    this.root.append(this.toggleBtn, this.toolsEl);
    this.applyExpanded();
    container.append(this.root);
  }

  private toggleTool(tool: Exclude<PaletteTool, null>): void {
    const next = this.active === tool ? null : tool;
    this.setActive(next);
    this.hooks.select(next);
    // Phones: picking a tool folds the tools sheet so the chart is free to draw on (the Draw
    // button names the active tool). Desktop keeps the palette open for repeated drawing.
    // Local: touch screens of any size fold it too (the chart takes the drawing gestures).
    if (
      next !== null &&
      (PaletteLayout.compact() || window.matchMedia?.('(pointer: coarse)').matches)
    )
      this.setExpanded(false);
  }

  setActive(tool: PaletteTool): void {
    this.active = tool;
    for (const [key, b] of this.buttons) b.setAttribute('aria-pressed', String(key === tool));
    // The folded Draw button names the tool in use, so a folded palette is never ambiguous.
    const label = tool ? (this.buttons.get(tool)?.textContent ?? '') : '';
    this.toggleBtn.textContent = tool ? `${t('pr.drawTools')} · ${label}` : t('pr.drawTools');
    this.toggleBtn.classList.toggle('active-tool', tool !== null);
  }

  isExpanded(): boolean {
    return this.expanded;
  }

  private readonly overlayId = `pal-${Math.random().toString(36).slice(2, 8)}`;

  setExpanded(on: boolean): void {
    this.expanded = on;
    writePaletteExpanded(on);
    this.applyExpanded();
    // Phones only: the tools sheet closes on an outside tap. On desktop the palette is a
    // toolbar you keep open while drawing, so a chart click must reach the chart.
    if (on && PaletteLayout.compact())
      overlays.opened({
        id: this.overlayId,
        // Only the Draw button and the tools count as inside (the palette root sits in the
        // chart body, so root.contains() would treat every chart tap as inside).
        contains: (n) => this.toggleBtn.contains(n) || this.toolsEl.contains(n),
        close: () => this.setExpanded(false),
      });
    else overlays.closed(this.overlayId);
  }

  expand(): void {
    this.setExpanded(true);
  }

  collapse(): void {
    this.setExpanded(false);
  }

  private applyExpanded(): void {
    this.root.classList.toggle('collapsed', !this.expanded);
    this.toggleBtn.setAttribute('aria-expanded', String(this.expanded));
    this.toolsEl.hidden = !this.expanded;
  }

  destroy(): void {
    this.offSettings();
    HorizontalLock.listeners.delete(this.syncHLock);
    ExtendRight.listeners.delete(this.syncExtend);
    DrawingLock.listeners.delete(this.syncLock);
    this.root.remove();
  }
}
