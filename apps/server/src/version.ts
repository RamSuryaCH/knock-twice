/**
 * Server version. The production bundle replaces __KT_VERSION__ with the
 * version from apps/server/package.json (see build.mjs); tests and `tsx`
 * runs report a dev version.
 */
declare const __KT_VERSION__: string | undefined;

export const SERVER_VERSION: string = typeof __KT_VERSION__ === 'string' ? __KT_VERSION__ : '0.0.0-dev';
