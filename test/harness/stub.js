// A stand-in for the extension APIs, for trying the built scripts in an
// ordinary browser tab. Storage is localStorage, shared by every harness page
// on this origin, and changes reach other pages through the storage event.
(() => {
    const PREFIX = 'ext:';
    const changeListeners = new Set();
    const messageListeners = new Set();
    const read = (key) => {
        const json = localStorage.getItem(PREFIX + key);
        return json == null ? undefined : JSON.parse(json);
    };
    // Here the content script shares the page's JavaScript world, where the
    // engine hides its own stylesheets from the page. Its "already dark" check
    // then sees its own dark colours, so that check stays off in the harness.
    // In Safari the content script has its own world and this doesn't happen.
    if (localStorage.getItem(PREFIX + 'detectDarkTheme') == null) {
        localStorage.setItem(PREFIX + 'detectDarkTheme', 'false');
    }
    const fire = (changes) => changeListeners.forEach((cb) => cb(changes, 'local'));

    addEventListener('storage', (e) => {
        if (e.key && e.key.startsWith(PREFIX)) {
            fire({[e.key.slice(PREFIX.length)]: {
                oldValue: e.oldValue == null ? undefined : JSON.parse(e.oldValue),
                newValue: e.newValue == null ? undefined : JSON.parse(e.newValue),
            }});
        }
    });

    const deliver = (message) => new Promise((resolve) => {
        let async = false;
        let done = false;
        const respond = (value) => {
            if (!done) {
                done = true;
                resolve(value);
            }
        };
        for (const cb of messageListeners) {
            if (cb(message, {id: 'harness'}, respond) === true) {
                async = true;
            }
        }
        if (!async) {
            respond(undefined);
        }
    });

    window.chrome = {
        storage: {
            local: {
                async get(keys) {
                    const out = {};
                    for (const key of [].concat(keys)) {
                        const value = read(key);
                        if (value !== undefined) {
                            out[key] = value;
                        }
                    }
                    return out;
                },
                async set(items) {
                    const changes = {};
                    for (const [key, value] of Object.entries(items)) {
                        changes[key] = {oldValue: read(key), newValue: value};
                        localStorage.setItem(PREFIX + key, JSON.stringify(value));
                    }
                    fire(changes);
                },
            },
            onChanged: {addListener: (cb) => changeListeners.add(cb)},
        },
        runtime: {
            id: 'harness',
            getURL: (path) => `/ext/${path}`,
            getManifest: () => ({version: 'harness'}),
            sendMessage: deliver,
            onMessage: {addListener: (cb) => messageListeners.add(cb)},
            onInstalled: {addListener: (cb) => setTimeout(cb, 0)},
            openOptionsPage: () => window.open('/ext/options/index.html'),
        },
        tabs: {
            // The popup harness passes the page it is "attached" to as ?tab=<url>.
            async query() {
                const url = new URLSearchParams(location.search).get('tab');
                return url ? [{id: 1, url}] : [];
            },
            async sendMessage() {
                const state = new URLSearchParams(location.search).get('state');
                return state ? {state} : undefined;
            },
        },
        commands: {onCommand: {addListener() {}}},
    };
})();
