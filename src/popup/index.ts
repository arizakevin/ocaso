// The popup reads and writes storage.local itself. It never asks the
// background script for anything, so it shows at once and a change applies to
// open pages through their own storage listeners.
import type {StateRequest, StateResponse} from '../shared/messages';
import {LOOK_DEFAULTS, isListed, loadSettings, saveSettings, sitePattern, withSite, withoutSite} from '../shared/settings';
import type {PageState, Settings} from '../shared/settings';
import {availableUpdate} from '../shared/update';

type LookKey = keyof typeof LOOK_DEFAULTS;
const LOOK_KEYS = Object.keys(LOOK_DEFAULTS) as LookKey[];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const enabledInput = $<HTMLInputElement>('enabled');
const siteInput = $<HTMLInputElement>('site-on');
const siteHost = $('site-host');
const siteNote = $('site-note');
const siteNoteText = $('site-note-text');
const siteForce = $<HTMLButtonElement>('site-force');
const followInput = $<HTMLInputElement>('follow-system');
const resetButton = $<HTMLButtonElement>('reset');
const look = $('look');

let settings: Settings;
let tabURL: string | null = null;
let tabState: PageState | null = null;

function render(): void {
    enabledInput.checked = settings.enabled;
    followInput.checked = settings.followSystem;

    const hasSite = Boolean(tabURL && sitePattern(tabURL));
    siteInput.disabled = !hasSite || !settings.enabled;
    siteInput.checked = hasSite ? !isListed(tabURL!, settings.disabledFor) : false;
    siteHost.textContent = hasSite ? sitePattern(tabURL!) : 'Not available on this page';

    let note = '';
    let canForce = false;
    if (hasSite && settings.enabled && siteInput.checked && !isListed(tabURL!, settings.enabledFor)) {
        if (tabState === 'dark-listed' || tabState === 'dark-detected') {
            note = 'Already dark, so it was left as it is.';
            canForce = true;
        } else if (tabState === 'system-light') {
            note = 'Waiting for macOS Dark Mode.';
        }
    }
    siteNote.hidden = !note;
    siteNoteText.textContent = note;
    siteForce.hidden = !canForce;

    for (const key of LOOK_KEYS) {
        const input = $<HTMLInputElement>(key);
        input.value = String(settings[key]);
        (input.previousElementSibling as HTMLOutputElement).textContent = `${settings[key]}%`;
    }
    resetButton.hidden = LOOK_KEYS.every((key) => settings[key] === LOOK_DEFAULTS[key]);
    look.classList.toggle('disabled', !settings.enabled);
}

// Writes are grouped, so dragging a slider doesn't write on every pixel.
let pending: Partial<Settings> = {};
let flushTimer = 0;

function flush(): void {
    clearTimeout(flushTimer);
    flushTimer = 0;
    if (Object.keys(pending).length > 0) {
        saveSettings(pending);
        pending = {};
    }
}

function update(patch: Partial<Settings>): void {
    settings = {...settings, ...patch};
    render();
    Object.assign(pending, patch);
    if (!flushTimer) {
        flushTimer = window.setTimeout(flush, 40);
    }
}

addEventListener('pagehide', flush);

enabledInput.addEventListener('change', () => update({enabled: enabledInput.checked}));
followInput.addEventListener('change', () => update({followSystem: followInput.checked}));

siteInput.addEventListener('change', () => {
    if (!tabURL) {
        return;
    }
    if (siteInput.checked) {
        update({disabledFor: withoutSite(tabURL, settings.disabledFor)});
    } else {
        update({
            disabledFor: withSite(tabURL, settings.disabledFor),
            enabledFor: withoutSite(tabURL, settings.enabledFor),
        });
    }
});

siteForce.addEventListener('click', () => {
    if (tabURL) {
        update({enabledFor: withSite(tabURL, settings.enabledFor)});
    }
});

for (const key of LOOK_KEYS) {
    $<HTMLInputElement>(key).addEventListener('input', (e) => {
        update({[key]: Number((e.target as HTMLInputElement).value)});
    });
}

resetButton.addEventListener('click', () => update({...LOOK_DEFAULTS}));

$('open-settings').addEventListener('click', () => {
    flush();
    chrome.runtime.openOptionsPage();
    window.close();
});

// A dot on the link when a newer release exists. It never delays the popup.
availableUpdate().then((version) => {
    if (version) {
        $('open-about').classList.add('has-update');
        $('open-about').title = `Ocaso ${version} is available`;
    }
});

$('open-about').addEventListener('click', () => {
    flush();
    chrome.tabs.create({url: chrome.runtime.getURL('options/index.html#about')});
    window.close();
});

async function readTab(): Promise<void> {
    try {
        const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
        tabURL = tab?.url ?? null;
        render();
        if (tab?.id != null && tabURL) {
            const request: StateRequest = {type: 'ng-state'};
            const reply: StateResponse | undefined = await chrome.tabs.sendMessage(tab.id, request, {frameId: 0});
            if (reply?.state) {
                tabState = reply.state;
                render();
            }
        }
    } catch {
        // No access to this tab, or no content script in it (Safari's own pages).
    }
}

async function start(): Promise<void> {
    settings = await loadSettings();
    render();
    document.documentElement.dataset.ready = 'true';
    readTab();
}

start();
