// Declared with "world": "MAIN": where Safari honours that, this file runs in
// the page's own JavaScript world and can start Dark Reader's stylesheet
// proxy on pages whose security policy blocks inline scripts. The content
// script asks for it with an event only when the inline route failed.
import {injectProxy} from '../../upstream/src/inject/dynamic-theme/stylesheet-proxy';

// If the manifest's "world" was ignored, this runs in the extension's isolated
// world, where patching prototypes would do nothing useful. Extension APIs
// exist only there, so their presence tells the two apart.
const inIsolatedWorld = (() => {
    try {
        return Boolean((globalThis as any).browser?.runtime?.id || (globalThis as any).chrome?.runtime?.id);
    } catch {
        return false;
    }
})();

if (!inIsolatedWorld) {
    let injected = false;
    document.addEventListener('__nightglade__proxy', (e) => {
        if (injected) {
            return;
        }
        try {
            const args = JSON.parse((e as CustomEvent<string>).detail);
            injected = true;
            injectProxy(Boolean(args.enableStyleSheetsProxy), Boolean(args.enableCustomElementRegistryProxy));
        } catch {
            // Malformed event from the page itself: ignore.
        }
    });
    // The proxy removes its own patches on this event; allow a later re-inject.
    document.addEventListener('__darkreader__cleanUp', () => injected = false);
}
