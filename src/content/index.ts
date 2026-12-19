// Runs in every frame at document_start. Reads the settings straight from
// storage.local, decides whether this page gets darkened and drives Dark
// Reader's dynamic theme engine. The background script only supplies
// site-specific fixes, which arrive after the page is already dark.
import {DEFAULT_THEME} from '../../upstream/src/defaults';
import type {DetectorHint, DynamicThemeFix, Theme} from '../../upstream/src/definitions';
import {wasEnabledForHost, writeEnabledForHost} from '../../upstream/src/inject/cache';
import {runDarkThemeDetector, stopDarkThemeDetector} from '../../upstream/src/inject/detector';
import {cleanDynamicThemeCache, createOrUpdateDynamicTheme, removeDynamicTheme} from '../../upstream/src/inject/dynamic-theme';
import {combineFixes, findRelevantFix} from '../../upstream/src/inject/dynamic-theme/fixes';
import {readResponseAsDataURL} from '../../upstream/src/utils/network';
import {GENERIC_FIX_KEY} from '../shared/messages';
import type {FetchRequest, FetchResponse, SiteInfo, SiteInfoRequest, StateRequest, StateResponse} from '../shared/messages';
import {SETTINGS_KEYS, isListed, loadSettings, normalise, pageState, saveSettings, withSite, withoutSite} from '../shared/settings';
import type {PageState, Settings} from '../shared/settings';

const SITE_INFO_CACHE_KEY = '__ocaso__siteInfo';
const PROXY_EVENT = '__ocaso__proxy';

const isTopFrame = (() => {
    try {
        return window.self === window.top;
    } catch {
        return false;
    }
})();

/** The address the on/off decision is made for: the tab's page, also inside frames. */
function getTopURL(): string {
    if (isTopFrame) {
        return location.href;
    }
    try {
        return window.top!.location.href;
    } catch {
        // Cross-origin frame.
    }
    const ancestors = location.ancestorOrigins;
    if (ancestors && ancestors.length > 0) {
        return ancestors[ancestors.length - 1];
    }
    return document.referrer || location.href;
}

const darkQuery = matchMedia('(prefers-color-scheme: dark)');

let settings: Settings | null = null;
let genericFix: DynamicThemeFix | null = null;
let siteInfo: SiteInfo | null = null;
let darkDetected = false;
let appliedKey = '';
let currentState: PageState = 'off';
let unloaded = false;

// --- Fallback: a plain dark background until the real theme is ready -------

function addFallback(): void {
    if (!(document.documentElement instanceof HTMLHtmlElement) || document.querySelector('.darkreader')) {
        return;
    }
    const style = document.createElement('style');
    style.classList.add('darkreader', 'darkreader--fallback');
    style.media = 'screen';
    style.textContent = [
        'html, body, body :not(iframe) {',
        '    background-color: #181a1b !important;',
        '    border-color: #776e62 !important;',
        '    color: #e8e6e3 !important;',
        '}',
        'html, body { opacity: 1 !important; transition: none !important; }',
    ].join('\n');
    (document.head ?? document.documentElement).append(style);
}

function removeFallback(): void {
    document.querySelectorAll('.darkreader--fallback').forEach((node) => node.remove());
}

// --- Cross-origin fetches the engine asks for ------------------------------

async function engineFetch(request: {url: string; responseType: 'data-url' | 'text'; mimeType?: string}): Promise<string> {
    try {
        const response = await fetch(request.url, {cache: 'force-cache', credentials: 'omit'});
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        return request.responseType === 'data-url' ? await readResponseAsDataURL(response) : await response.text();
    } catch {
        // The page's origin may not read it (CORS). The background script may.
    }
    const message: FetchRequest = {type: 'ng-fetch', url: request.url, responseType: request.responseType, mimeType: request.mimeType};
    const reply: FetchResponse | undefined = await chrome.runtime.sendMessage(message);
    if (!reply || typeof reply.data !== 'string') {
        throw new Error(reply?.error || `Could not load ${request.url}`);
    }
    return reply.data;
}

// The engine looks here before it tries its own background messaging.
(window as any).DarkReader = {Plugins: {fetch: engineFetch}};

// --- Page-side proxy -------------------------------------------------------
// The engine injects an inline script into the page so it sees styles that
// page JavaScript adds. Where the page's security policy blocks inline
// scripts, the same code is started through proxy.js, which Safari runs in
// the page's own world when it honours "world": "MAIN".

let inlineScriptsAllowed = false;
document.addEventListener('__darkreader__inlineScriptsAllowed', () => inlineScriptsAllowed = true);
document.addEventListener('__darkreader__cleanUp', () => {
    // Fired by the engine right before it injects the inline script.
    inlineScriptsAllowed = false;
    queueMicrotask(() => {
        if (inlineScriptsAllowed || unloaded || currentState !== 'on') {
            return;
        }
        const fix = relevantFix();
        document.dispatchEvent(new CustomEvent(PROXY_EVENT, {
            detail: JSON.stringify({
                enableStyleSheetsProxy: !fix?.disableStyleSheetsProxy,
                enableCustomElementRegistryProxy: !fix?.disableCustomElementRegistryProxy,
            }),
        }));
    });
});

// --- Fixes -----------------------------------------------------------------

/** Site fixes remembered from the previous page load in this tab. */
let cachedExtraFixes: DynamicThemeFix[] = [];

function currentFixes(): DynamicThemeFix[] | null {
    if (siteInfo?.fixes && siteInfo.fixes.length > 0) {
        return siteInfo.fixes;
    }
    return genericFix ? [genericFix, ...cachedExtraFixes] : null;
}

function relevantFix(): DynamicThemeFix | null {
    const fixes = currentFixes();
    if (!fixes) {
        return null;
    }
    const index = findRelevantFix(location.href, fixes);
    return index ? combineFixes([fixes[0], fixes[index]]) : fixes[0];
}

interface SiteInfoCache {
    page: string;
    /** The fixes after the generic one, which is kept in storage.local. */
    extra: DynamicThemeFix[];
    darkListed: boolean;
    hints: DetectorHint[] | null;
}

const pageKey = () => location.origin + location.pathname;

function readSiteInfoCache(): SiteInfoCache | null {
    try {
        const json = sessionStorage.getItem(SITE_INFO_CACHE_KEY);
        const cached: SiteInfoCache | null = json ? JSON.parse(json) : null;
        if (cached && cached.page === pageKey() && Array.isArray(cached.extra)) {
            return cached;
        }
    } catch {
        // No access to sessionStorage (sandboxed frame), or not ours.
    }
    return null;
}

function writeSiteInfoCache(info: SiteInfo): void {
    try {
        const cache: SiteInfoCache = {
            page: pageKey(),
            extra: info.fixes ? info.fixes.slice(1) : [],
            darkListed: info.darkListed,
            hints: info.hints,
        };
        sessionStorage.setItem(SITE_INFO_CACHE_KEY, JSON.stringify(cache));
    } catch {
        // Full or unavailable.
    }
}

async function requestSiteInfo(): Promise<void> {
    const message: SiteInfoRequest = {type: 'ng-site', url: location.href, topURL: getTopURL()};
    try {
        const info: SiteInfo | undefined = await chrome.runtime.sendMessage(message);
        if (info && !unloaded) {
            siteInfo = info;
            if (info.fixes?.[0]) {
                genericFix = info.fixes[0];
            }
            writeSiteInfoCache(info);
            apply();
        }
    } catch {
        // Background script unavailable: the page stays dark with the generic fix.
    }
}

// --- Applying --------------------------------------------------------------

function buildTheme(s: Settings): Theme {
    return {
        ...DEFAULT_THEME,
        brightness: s.brightness,
        contrast: s.contrast,
        sepia: s.sepia,
        grayscale: s.grayscale,
    };
}

function apply(): void {
    if (!settings || unloaded) {
        return;
    }
    const state = pageState(settings, getTopURL(), {
        systemDark: darkQuery.matches,
        darkListed: Boolean(siteInfo?.darkListed),
        darkDetected,
    });
    currentState = state;

    if (state !== 'on') {
        if (appliedKey !== 'off') {
            appliedKey = 'off';
            stopDarkThemeDetector();
            removeDynamicTheme();
            removeFallback();
            writeEnabledForHost(false);
        }
        return;
    }

    const theme = buildTheme(settings);
    const fixes = currentFixes();
    const key = JSON.stringify([theme.brightness, theme.contrast, theme.sepia, theme.grayscale, fixes?.map((f) => f.url)]);
    if (key === appliedKey) {
        return;
    }
    appliedKey = key;
    createOrUpdateDynamicTheme(theme, fixes, !isTopFrame);
    writeEnabledForHost(true);

    if (settings.detectDarkTheme && isTopFrame && !darkDetected) {
        const hints: DetectorHint[] = siteInfo?.hints ?? [];
        runDarkThemeDetector((hasDarkTheme) => {
            if (hasDarkTheme) {
                darkDetected = true;
                apply();
            }
        }, hints);
    } else {
        stopDarkThemeDetector();
    }
}

// --- Start -----------------------------------------------------------------

// The two shortcuts. Safari does not run the manifest's "commands" for these keys, so the page listens
// for them itself: Option-Shift-D turns Ocaso on or off, Option-Shift-A does it for this site.
function listenForShortcuts(): void {
    window.addEventListener('keydown', async (e) => {
        if (!e.altKey || !e.shiftKey || e.metaKey || e.ctrlKey || e.repeat || (e.code !== 'KeyD' && e.code !== 'KeyA')) {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        try {
            const settings = await loadSettings();
            if (e.code === 'KeyD') {
                await saveSettings({enabled: !settings.enabled});
                return;
            }
            const url = getTopURL();
            if (isListed(url, settings.disabledFor)) {
                await saveSettings({disabledFor: withoutSite(url, settings.disabledFor)});
            } else {
                await saveSettings({
                    disabledFor: withSite(url, settings.disabledFor),
                    enabledFor: withoutSite(url, settings.enabledFor),
                });
            }
        } catch {
            // The extension was reloaded under this page; the next page load picks it up.
        }
    }, true);
}

async function start(): Promise<void> {
    listenForShortcuts();
    if (!(document.documentElement instanceof HTMLHtmlElement)) {
        return; // XML, SVG and similar documents.
    }

    // Synchronous: if this tab's last page on this site was dark, cover the
    // white flash before storage answers.
    if (wasEnabledForHost() === true) {
        addFallback();
    }

    const cached = readSiteInfoCache();
    if (cached) {
        cachedExtraFixes = cached.extra;
        siteInfo = {fixes: null, darkListed: cached.darkListed, hints: cached.hints};
    }

    const stored = await chrome.storage.local.get([...SETTINGS_KEYS, GENERIC_FIX_KEY]);
    settings = normalise(stored);
    genericFix = (stored[GENERIC_FIX_KEY] as DynamicThemeFix | undefined) ?? null;
    apply();
    requestSiteInfo();

    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || unloaded) {
            return;
        }
        let changed = false;
        const next: Record<string, unknown> = {...settings};
        for (const key of SETTINGS_KEYS) {
            if (key in changes) {
                next[key] = changes[key].newValue;
                changed = true;
            }
        }
        if (GENERIC_FIX_KEY in changes && changes[GENERIC_FIX_KEY].newValue && !genericFix) {
            genericFix = changes[GENERIC_FIX_KEY].newValue as DynamicThemeFix;
            changed = true;
        }
        if (changed) {
            settings = normalise(next);
            apply();
        }
    });

    darkQuery.addEventListener('change', apply);

    if (isTopFrame) {
        chrome.runtime.onMessage.addListener((message: StateRequest, _sender, sendResponse) => {
            if (message?.type === 'ng-state') {
                const response: StateResponse = {state: currentState};
                sendResponse(response);
            }
            return undefined;
        });
    }

    addEventListener('pagehide', (e) => {
        if (!e.persisted) {
            unloaded = true;
            stopDarkThemeDetector();
            cleanDynamicThemeCache();
        }
    });
}

start();
