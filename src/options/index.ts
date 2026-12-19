// Site lists, behaviour switches, import and export. Reads and writes
// storage.local directly, like the popup.
import {SETTINGS_KEYS, fromDarkReaderExport, loadSettings, normalise, saveSettings} from '../shared/settings';
import type {Settings} from '../shared/settings';
import {CHECK_UPDATES_KEY, availableUpdate, updatesEnabled} from '../shared/update';

type ListKey = 'disabledFor' | 'enabledFor';
type FlagKey = 'detectDarkTheme' | 'followSystem';

const LISTS: ListKey[] = ['disabledFor', 'enabledFor'];
const FLAGS: FlagKey[] = ['detectDarkTheme', 'followSystem'];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $('status');

let settings: Settings;

/** "https://WWW.Example.com/page/" → "www.example.com/page"; plain hosts pass through. */
function toPattern(input: string): string {
    const bare = input.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\/+$/, '');
    const slash = bare.indexOf('/');
    return slash < 0 ? bare.toLowerCase() : bare.slice(0, slash).toLowerCase() + bare.slice(slash);
}

function render(): void {
    for (const key of LISTS) {
        const list = $(key);
        list.textContent = '';
        for (const pattern of settings[key]) {
            const item = document.createElement('li');
            const label = document.createElement('span');
            label.textContent = pattern;
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'link';
            remove.textContent = 'Remove';
            remove.setAttribute('aria-label', `Remove ${pattern}`);
            remove.addEventListener('click', () => update({[key]: settings[key].filter((p) => p !== pattern)}));
            item.append(label, remove);
            list.append(item);
        }
    }
    for (const key of FLAGS) {
        $<HTMLInputElement>(key).checked = settings[key];
    }
}

function update(patch: Partial<Settings>): void {
    settings = normalise({...settings, ...patch});
    render();
    const cleaned: Partial<Settings> = {};
    for (const key of Object.keys(patch) as Array<keyof Settings>) {
        (cleaned as Record<string, unknown>)[key] = settings[key];
    }
    saveSettings(cleaned);
}

document.querySelectorAll<HTMLFormElement>('form.add').forEach((form) => {
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const key = form.dataset.list as ListKey;
        const input = form.elements.namedItem('pattern') as HTMLInputElement;
        const pattern = toPattern(input.value);
        if (!pattern) {
            return;
        }
        const other: ListKey = key === 'disabledFor' ? 'enabledFor' : 'disabledFor';
        update({
            [key]: [...settings[key], pattern],
            [other]: settings[other].filter((p) => p !== pattern),
        });
        input.value = '';
    });
});

for (const key of FLAGS) {
    $<HTMLInputElement>(key).addEventListener('change', (e) => update({[key]: (e.target as HTMLInputElement).checked}));
}

$('export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], {type: 'application/json'});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'ocaso-settings.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

const fileInput = $<HTMLInputElement>('import-file');
$('import').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) {
        return;
    }
    try {
        const imported = fromDarkReaderExport(JSON.parse(await file.text()));
        settings = imported;
        render();
        await saveSettings(imported);
        status.textContent = `Imported ${imported.disabledFor.length} light and ${imported.enabledFor.length} always-dark sites from ${file.name}.`;
    } catch (err) {
        status.textContent = `Couldn't import ${file.name}: ${(err as Error).message}`;
    }
});

chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && SETTINGS_KEYS.some((key) => key in changes)) {
        loadSettings().then((next) => {
            settings = next;
            render();
        });
    }
});

loadSettings().then((loaded) => {
    settings = loaded;
    render();
});

// A newer release, for people who installed from the zip.
const updateNote = $('update');
const checkUpdates = $<HTMLInputElement>('checkUpdates');

async function showUpdate(): Promise<void> {
    const version = await availableUpdate();
    updateNote.hidden = !version;
    if (version) {
        $('update-text').textContent = `Ocaso ${version} is available.`;
    }
}

updatesEnabled().then((on) => {
    checkUpdates.checked = on;
});
checkUpdates.addEventListener('change', async () => {
    await chrome.storage.local.set({[CHECK_UPDATES_KEY]: checkUpdates.checked});
    showUpdate();
});
showUpdate();
