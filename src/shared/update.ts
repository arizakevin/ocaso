// Tells people who installed from the zip that a newer release exists. About once a day it asks GitHub
// for the latest release's version number. The request carries nothing about the user, and nothing is
// installed: the settings page shows a download link.

const LATEST_URL = 'https://api.github.com/repos/arizakevin/ocaso/releases/latest';
export const DOWNLOAD_URL = 'https://github.com/arizakevin/ocaso/releases/latest';
export const CHECK_UPDATES_KEY = 'checkUpdates';
const INFO_KEY = 'updateInfo';
const DAY = 24 * 60 * 60 * 1000;

interface UpdateInfo {
    checkedAt: number;
    latest: string;
}

/** True when version a is newer than b. Both are dotted numbers; a leading "v" is ignored. */
export function isNewer(a: string, b: string): boolean {
    const parts = (v: string) => v.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const [x, y] = [parts(a), parts(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const d = (x[i] ?? 0) - (y[i] ?? 0);
        if (d !== 0) {
            return d > 0;
        }
    }
    return false;
}

export async function updatesEnabled(): Promise<boolean> {
    const stored = await chrome.storage.local.get(CHECK_UPDATES_KEY);
    return stored[CHECK_UPDATES_KEY] !== false;
}

/** The newer version's number, or null when there is none, checking is off, or GitHub can't be reached. */
export async function availableUpdate(): Promise<string | null> {
    try {
        if (!(await updatesEnabled())) {
            return null;
        }
        const stored = await chrome.storage.local.get(INFO_KEY);
        let info = stored[INFO_KEY] as UpdateInfo | undefined;
        if (!info || typeof info.latest !== 'string' || Date.now() - info.checkedAt > DAY) {
            const response = await fetch(LATEST_URL, {headers: {Accept: 'application/vnd.github+json'}, credentials: 'omit'});
            if (!response.ok) {
                return null;
            }
            const latest = String((await response.json()).tag_name ?? '').replace(/^v/i, '');
            if (!/^\d+(\.\d+)*$/.test(latest)) {
                return null;
            }
            info = {checkedAt: Date.now(), latest};
            await chrome.storage.local.set({[INFO_KEY]: info});
        }
        return isNewer(info.latest, chrome.runtime.getManifest().version) ? info.latest : null;
    } catch {
        return null;
    }
}
