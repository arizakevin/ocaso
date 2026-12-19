import type {DetectorHint, DynamicThemeFix} from '../../upstream/src/definitions';

import type {PageState} from './settings';

/** Content script → background: per-site data from Dark Reader's config files. */
export interface SiteInfoRequest {
    type: 'ng-site';
    url: string;
    topURL: string;
}

export interface SiteInfo {
    /** The generic fix first, then the fixes whose patterns match the page. */
    fixes: DynamicThemeFix[] | null;
    darkListed: boolean;
    hints: DetectorHint[] | null;
}

/** Content script → background: fetch a stylesheet or image the page can't read itself. */
export interface FetchRequest {
    type: 'ng-fetch';
    url: string;
    responseType: 'data-url' | 'text';
    mimeType?: string;
}

export interface FetchResponse {
    data?: string;
    error?: string;
}

/** Popup → the tab's top frame: what happened on this page. */
export interface StateRequest {
    type: 'ng-state';
}

export interface StateResponse {
    state: PageState;
}

/** storage.local key holding the generic fix, written by the background script. */
export const GENERIC_FIX_KEY = 'genericFix';
