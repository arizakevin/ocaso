// Kept out of the way on purpose: the popup, the settings page and the
// on/off decision on every page work without it. It answers three things:
// site-specific fixes from Dark Reader's config files, fetches a page may not
// make itself, and the keyboard shortcuts.
import type {DynamicThemeFix} from '../../upstream/src/definitions';
import {getDetectorHintsFor} from '../../upstream/src/generators/detector-hints';
import {getDynamicThemeFixesFor} from '../../upstream/src/generators/dynamic-theme';
import {indexSitesFixesConfig} from '../../upstream/src/generators/utils/parse';
import type {SiteFixesIndex} from '../../upstream/src/generators/utils/parse';
import {readResponseAsDataURL} from '../../upstream/src/utils/network';
import {parseArray} from '../../upstream/src/utils/text';
import {indexURLTemplateList, isURLInIndexedList} from '../../upstream/src/utils/url';
import type {URLTemplateIndex} from '../../upstream/src/utils/url';
import {GENERIC_FIX_KEY} from '../shared/messages';
import type {FetchRequest, FetchResponse, SiteInfo, SiteInfoRequest} from '../shared/messages';
import {isListed, loadSettings, saveSettings, sitePattern, withSite, withoutSite} from '../shared/settings';

interface Config {
    fixesText: string;
    fixesIndex: SiteFixesIndex;
    hintsText: string;
    hintsIndex: SiteFixesIndex;
    darkSites: URLTemplateIndex;
}

let configPromise: Promise<Config> | null = null;

async function readConfigFile(name: string): Promise<string> {
    const response = await fetch(chrome.runtime.getURL(`config/${name}`));
    return (await response.text()).replace(/\r\n/g, '\n');
}

function loadConfig(): Promise<Config> {
    configPromise ??= (async () => {
        const [fixesText, hintsText, darkSitesText] = await Promise.all([
            readConfigFile('dynamic-theme-fixes.config'),
            readConfigFile('detector-hints.config'),
            readConfigFile('dark-sites.config'),
        ]);
        return {
            fixesText,
            fixesIndex: indexSitesFixesConfig(fixesText),
            hintsText,
            hintsIndex: indexSitesFixesConfig(hintsText),
            darkSites: indexURLTemplateList(parseArray(darkSitesText)),
        };
    })();
    configPromise.catch(() => configPromise = null);
    return configPromise;
}

async function getSiteInfo(url: string, topURL: string): Promise<SiteInfo> {
    const config = await loadConfig();
    let fixes: DynamicThemeFix[] | null = null;
    try {
        fixes = getDynamicThemeFixesFor(url, config.fixesText, config.fixesIndex, false);
    } catch {
        // A pattern the parser can't handle: go without site fixes.
    }
    let darkListed = false;
    let hints: SiteInfo['hints'] = null;
    try {
        darkListed = isURLInIndexedList(topURL, config.darkSites);
        hints = getDetectorHintsFor(topURL, config.hintsText, config.hintsIndex);
    } catch {
        // Same as above.
    }
    return {fixes, darkListed, hints};
}

/** Content scripts read the generic fix from storage, so pages darken correctly without asking here first. */
async function publishGenericFix(): Promise<void> {
    const config = await loadConfig();
    const fixes = getDynamicThemeFixesFor('https://example.invalid/', config.fixesText, config.fixesIndex, false);
    if (fixes?.[0]) {
        await chrome.storage.local.set({[GENERIC_FIX_KEY]: fixes[0]});
    }
}

async function fetchForPage(request: FetchRequest): Promise<FetchResponse> {
    try {
        const url = new URL(request.url);
        if (url.protocol !== 'https:' && url.protocol !== 'http:') {
            return {error: 'Unsupported address'};
        }
        const response = await fetch(url.href, {cache: 'force-cache', credentials: 'omit'});
        if (!response.ok) {
            return {error: `HTTP ${response.status}`};
        }
        if (request.responseType === 'data-url') {
            return {data: await readResponseAsDataURL(response)};
        }
        return {data: await response.text()};
    } catch (err) {
        return {error: String((err as Error)?.message ?? err)};
    }
}

chrome.runtime.onMessage.addListener((message: SiteInfoRequest | FetchRequest, sender, sendResponse) => {
    // Only this extension's own content scripts.
    if (sender.id !== chrome.runtime.id) {
        return undefined;
    }
    if (message?.type === 'ng-site') {
        getSiteInfo(message.url, message.topURL).then(sendResponse, () => sendResponse(null));
        return true;
    }
    if (message?.type === 'ng-fetch') {
        fetchForPage(message).then(sendResponse);
        return true;
    }
    return undefined;
});

async function toggleCurrentSite(): Promise<void> {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    const url = tab?.url;
    if (!url || !sitePattern(url)) {
        return;
    }
    const settings = await loadSettings();
    if (isListed(url, settings.disabledFor)) {
        await saveSettings({disabledFor: withoutSite(url, settings.disabledFor)});
    } else {
        await saveSettings({
            disabledFor: withSite(url, settings.disabledFor),
            enabledFor: withoutSite(url, settings.enabledFor),
        });
    }
}

chrome.commands?.onCommand.addListener(async (command) => {
    if (command === 'toggle') {
        const settings = await loadSettings();
        await saveSettings({enabled: !settings.enabled});
    } else if (command === 'toggle-site') {
        await toggleCurrentSite();
    }
});

chrome.runtime.onInstalled.addListener(() => publishGenericFix());

// Also on a plain start, if this version hasn't published it yet.
(async () => {
    const VERSION_KEY = 'genericFixVersion';
    const version = chrome.runtime.getManifest().version;
    const stored = await chrome.storage.local.get([VERSION_KEY, GENERIC_FIX_KEY]);
    if (stored[VERSION_KEY] !== version || !stored[GENERIC_FIX_KEY]) {
        await publishGenericFix();
        await chrome.storage.local.set({[VERSION_KEY]: version});
    }
})();
