// Run with: node tools/test.mjs
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {DEFAULTS, fromDarkReaderExport, isListed, normalise, pageState, sitePattern, withSite, withoutSite} from '../src/shared/settings';

const facts = {systemDark: true, darkListed: false, darkDetected: false};

test('normalise fills defaults and clamps', () => {
    assert.deepEqual(normalise({}), DEFAULTS);
    const s = normalise({brightness: 999, sepia: -5, contrast: 'x', disabledFor: ['b.com', ' a.com ', 'b.com', 7, '']});
    assert.equal(s.brightness, 150);
    assert.equal(s.sepia, 0);
    assert.equal(s.contrast, 100);
    assert.deepEqual(s.disabledFor, ['a.com', 'b.com']);
});

test('site patterns and lists', () => {
    assert.equal(sitePattern('https://www.example.com/a?b'), 'www.example.com');
    assert.equal(sitePattern('about:blank'), null);
    assert.equal(sitePattern('safari-web-extension://abc/popup.html'), null);
    const list = withSite('https://www.example.com/a', []);
    assert.deepEqual(list, ['www.example.com']);
    assert.equal(isListed('https://www.example.com/other', list), true);
    assert.equal(isListed('https://example.org/', list), false);
    assert.deepEqual(withSite('https://www.example.com/b', list), list);
    // Removing also drops a wildcard pattern that covers the site.
    assert.deepEqual(withoutSite('https://mail.example.com/', ['*.example.com', 'other.net']), ['other.net']);
});

test('page state order', () => {
    const url = 'https://news.example.com/story';
    assert.equal(pageState(normalise({}), url, facts), 'on');
    assert.equal(pageState(normalise({enabled: false}), url, facts), 'off');
    assert.equal(pageState(normalise({followSystem: true}), url, {...facts, systemDark: false}), 'system-light');
    assert.equal(pageState(normalise({disabledFor: ['news.example.com']}), url, facts), 'excluded');
    assert.equal(pageState(normalise({}), url, {...facts, darkListed: true}), 'dark-listed');
    assert.equal(pageState(normalise({}), url, {...facts, darkDetected: true}), 'dark-detected');
    assert.equal(pageState(normalise({detectDarkTheme: false}), url, {...facts, darkDetected: true}), 'on');
    // "Darken anyway" beats both dark checks, but not the stay-light list.
    assert.equal(pageState(normalise({enabledFor: ['news.example.com']}), url, {...facts, darkListed: true, darkDetected: true}), 'on');
    assert.equal(pageState(normalise({enabledFor: ['news.example.com'], disabledFor: ['news.example.com']}), url, facts), 'excluded');
});

test('Dark Reader export import', () => {
    const s = fromDarkReaderExport({
        schemeVersion: 2,
        enabled: true,
        theme: {mode: 1, brightness: 110, contrast: 90, sepia: 10, grayscale: 0, engine: 'dynamicTheme'},
        disabledFor: ['docs.example.com', 'mail.example.com'],
        enabledFor: ['dark.example.com'],
        automation: {enabled: true, mode: 'system', behavior: 'OnOff'},
        detectDarkTheme: false,
    });
    assert.deepEqual(s.disabledFor, ['docs.example.com', 'mail.example.com']);
    assert.deepEqual(s.enabledFor, ['dark.example.com']);
    assert.equal(s.brightness, 110);
    assert.equal(s.contrast, 90);
    assert.equal(s.followSystem, true);
    assert.equal(s.detectDarkTheme, false);

    // Old format: one list.
    assert.deepEqual(fromDarkReaderExport({enabled: true, siteList: ['old.example.com'], applyToListedOnly: false}).disabledFor, ['old.example.com']);
    // A Ocaso export round-trips.
    const own = normalise({brightness: 120, followSystem: true, disabledFor: ['x.com']});
    assert.deepEqual(fromDarkReaderExport(JSON.parse(JSON.stringify(own))), own);
    assert.throws(() => fromDarkReaderExport({hello: 1}));
    assert.throws(() => fromDarkReaderExport(null));
});

import {isNewer} from '../src/shared/update';

test('isNewer compares dotted versions as numbers', () => {
    assert.equal(isNewer('1.0.1', '1.0.0'), true);
    assert.equal(isNewer('1.10.0', '1.9.3'), true);
    assert.equal(isNewer('v2.0', '1.9.9'), true);
    assert.equal(isNewer('1.0.0', '1.0.0'), false);
    assert.equal(isNewer('1.0', '1.0.0'), false);
    assert.equal(isNewer('0.9.9', '1.0.0'), false);
});
