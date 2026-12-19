// Settings live in storage.local and are read directly by the popup, the
// settings page and every page's content script. Nothing waits for the
// background script.
import {getURLHostOrProtocol, isURLInList} from '../../upstream/src/utils/url';

export interface Settings {
    enabled: boolean;
    /** Darken only while macOS is in Dark Mode. */
    followSystem: boolean;
    /** Leave sites alone that already have a dark design. */
    detectDarkTheme: boolean;
    /** Sites that are never darkened. Dark Reader URL patterns. */
    disabledFor: string[];
    /** Sites that are darkened even if they look dark already. */
    enabledFor: string[];
    brightness: number;
    contrast: number;
    sepia: number;
    grayscale: number;
}

export const DEFAULTS: Settings = {
    enabled: true,
    followSystem: false,
    detectDarkTheme: true,
    disabledFor: [],
    enabledFor: [],
    brightness: 100,
    contrast: 100,
    sepia: 0,
    grayscale: 0,
};

export const LOOK_DEFAULTS = {brightness: 100, contrast: 100, sepia: 0, grayscale: 0};

const RANGES: Record<keyof typeof LOOK_DEFAULTS, [number, number]> = {
    brightness: [50, 150],
    contrast: [50, 150],
    sepia: [0, 100],
    grayscale: [0, 100],
};

function cleanList(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const seen = new Set<string>();
    for (const item of value) {
        if (typeof item === 'string' && item.trim()) {
            seen.add(item.trim());
        }
    }
    return [...seen].sort((a, b) => a.localeCompare(b));
}

function cleanNumber(value: unknown, fallback: number, [min, max]: [number, number]): number {
    const n = typeof value === 'number' ? value : Number.NaN;
    if (!Number.isFinite(n)) {
        return fallback;
    }
    return Math.min(max, Math.max(min, Math.round(n)));
}

/** Turns whatever is in storage (or an import) into a complete, valid Settings. */
export function normalise(raw: Record<string, unknown> | null | undefined): Settings {
    const r = raw ?? {};
    const bool = (key: 'enabled' | 'followSystem' | 'detectDarkTheme') =>
        typeof r[key] === 'boolean' ? r[key] as boolean : DEFAULTS[key];
    return {
        enabled: bool('enabled'),
        followSystem: bool('followSystem'),
        detectDarkTheme: bool('detectDarkTheme'),
        disabledFor: cleanList(r.disabledFor),
        enabledFor: cleanList(r.enabledFor),
        brightness: cleanNumber(r.brightness, DEFAULTS.brightness, RANGES.brightness),
        contrast: cleanNumber(r.contrast, DEFAULTS.contrast, RANGES.contrast),
        sepia: cleanNumber(r.sepia, DEFAULTS.sepia, RANGES.sepia),
        grayscale: cleanNumber(r.grayscale, DEFAULTS.grayscale, RANGES.grayscale),
    };
}

export const SETTINGS_KEYS = Object.keys(DEFAULTS) as Array<keyof Settings>;

export async function loadSettings(): Promise<Settings> {
    return normalise(await chrome.storage.local.get(SETTINGS_KEYS));
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
    await chrome.storage.local.set(patch);
}

/** The pattern stored for a page when it is added to a list: its host. */
export function sitePattern(url: string): string | null {
    try {
        if (!/^(https?|file):/.test(url)) {
            return null;
        }
        return getURLHostOrProtocol(url) || null;
    } catch {
        return null;
    }
}

export function isListed(url: string, list: string[]): boolean {
    if (!url || list.length === 0) {
        return false;
    }
    try {
        return isURLInList(url, list);
    } catch {
        return false;
    }
}

/** Returns the list with every pattern that matches the URL removed. */
export function withoutSite(url: string, list: string[]): string[] {
    return list.filter((pattern) => !isListed(url, [pattern]));
}

export function withSite(url: string, list: string[]): string[] {
    const pattern = sitePattern(url);
    if (!pattern || isListed(url, list)) {
        return list;
    }
    return cleanList([...list, pattern]);
}

export type PageState =
    | 'on'
    | 'off' // switched off everywhere
    | 'system-light' // follows macOS, which is in Light Mode
    | 'excluded' // the site is in disabledFor
    | 'dark-listed' // known dark site, left alone
    | 'dark-detected'; // the page looked dark already, left alone

export interface PageFacts {
    systemDark: boolean;
    /** The site is on Dark Reader's list of sites that are dark already. */
    darkListed: boolean;
    /** The page itself was found to be dark. */
    darkDetected: boolean;
}

export function pageState(settings: Settings, topURL: string, facts: PageFacts): PageState {
    if (!settings.enabled) {
        return 'off';
    }
    if (settings.followSystem && !facts.systemDark) {
        return 'system-light';
    }
    if (isListed(topURL, settings.disabledFor)) {
        return 'excluded';
    }
    if (isListed(topURL, settings.enabledFor)) {
        return 'on';
    }
    if (facts.darkListed) {
        return 'dark-listed';
    }
    if (settings.detectDarkTheme && facts.darkDetected) {
        return 'dark-detected';
    }
    return 'on';
}

/**
 * Reads a Dark Reader settings export (Settings → Advanced → Export settings)
 * and keeps the parts Nightglade has: on/off, the site lists and the look.
 */
export function fromDarkReaderExport(json: unknown): Settings {
    if (!json || typeof json !== 'object') {
        throw new Error('Not a settings file.');
    }
    const dr = json as Record<string, any>;
    const looksLikeNightglade = 'followSystem' in dr || 'brightness' in dr;
    if (looksLikeNightglade) {
        return normalise(dr);
    }
    if (!('theme' in dr) && !('disabledFor' in dr) && !('siteList' in dr) && !('enabled' in dr)) {
        throw new Error('This file has no Dark Reader or Nightglade settings.');
    }
    const theme = (dr.theme && typeof dr.theme === 'object') ? dr.theme : {};
    // Old exports: one list, whose meaning depends on applyToListedOnly.
    const legacyList = Array.isArray(dr.siteList) ? dr.siteList : [];
    const disabledFor = Array.isArray(dr.disabledFor) ? dr.disabledFor : (dr.applyToListedOnly ? [] : legacyList);
    const enabledFor = Array.isArray(dr.enabledFor) ? dr.enabledFor : [];
    const automation = dr.automation && typeof dr.automation === 'object' ? dr.automation : {};
    return normalise({
        enabled: dr.enabled,
        followSystem: automation.enabled === true && automation.mode === 'system',
        detectDarkTheme: dr.detectDarkTheme,
        disabledFor,
        enabledFor,
        brightness: theme.brightness,
        contrast: theme.contrast,
        sepia: theme.sepia,
        grayscale: theme.grayscale,
    });
}
