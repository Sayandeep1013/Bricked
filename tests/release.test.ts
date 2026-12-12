import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { NATIVE_LEVEL, newer, plainNotes, readRelease } from '../src/core/release';

const SHA = 'a'.repeat(64);
const asset = (o: object = {}) => ({
  name: 'bricked-web2-v0.3.0.zip', size: 4_100_000, digest: `sha256:${SHA}`,
  browser_download_url: 'https://github.com/Sayandeep1013/Bricked/releases/download/v0.3.0/bricked-web2-v0.3.0.zip', ...o,
});
const release = (o: object = {}) => ({ tag_name: 'v0.3.0', body: '## New\n- **One** thing\n- Another [thing](https://x.y)', draft: false, prerelease: false, assets: [asset()], ...o });

describe('newer', () => {
  it.each([
    ['0.3.0', '0.2.9', true], ['0.10.0', '0.9.9', true], ['1.0.0', '0.99.99', true], ['v0.2.1', '0.2.0', true],
    ['0.2.0', '0.2.0', false], ['0.2.0', '0.2.1', false], ['0.2', '0.1.0', false], ['1.0.0-beta', '0.1.0', false], ['', '0.1.0', false],
  ])('%s over %s: %s', (a, b, yes) => expect(newer(a, b)).toBe(yes));
});

describe('readRelease', () => {
  it('reads version, file, checksum, size and notes', () => {
    expect(readRelease(release())).toEqual({
      version: '0.3.0', sha256: SHA, size: 4_100_000, notes: ['One thing', 'Another thing'], url: asset().browser_download_url,
    });
  });
  it('skips anything that could not be checked or is not ours', () => {
    const bad = [
      null, 5, 'x', {}, { message: 'Not Found' }, release({ draft: true }), release({ prerelease: true }), release({ tag_name: 'nightly' }),
      release({ assets: [] }), release({ assets: [null] }), release({ assets: [asset({ digest: null })] }), release({ assets: [asset({ digest: 'md5:123' })] }),
      release({ assets: [asset({ browser_download_url: 'https://github.com/Someone/Else/releases/download/v0.3.0/bricked-web2-v0.3.0.zip' })] }),
      release({ assets: [asset({ browser_download_url: 'http://github.com/Sayandeep1013/Bricked/releases/download/v0.3.0/bricked-web2-v0.3.0.zip' })] }),
    ];
    for (const b of bad) expect(readRelease(b)).toBeNull();
  });
  const apk = asset({ name: 'b.apk', browser_download_url: asset().browser_download_url.replace('web2-', '').replace('.zip', '.apk') });
  it('finds the bundle among other files', () => {
    const sig = asset({ browser_download_url: `${asset().browser_download_url}.sig` });
    expect(readRelease(release({ assets: [apk, sig, asset()] }))?.url).toBe(asset().browser_download_url);
  });
  it('asks for a new app when the bundle is made for other Android code', () => {
    const next = asset({ browser_download_url: asset().browser_download_url.replace('web2', 'web21') });
    expect(readRelease(release({ assets: [next, apk] }))).toMatchObject({ version: '0.3.0', url: '', sha256: '' });
    expect(readRelease(release({ assets: [next] }))).toBeNull();
  });
});

it('plain notes: no headings or markup, at most five lines', () => {
  expect(plainNotes('# T\n\nHello `x`\n**Full Changelog**: https://a')).toEqual(['Hello x']);
  expect(plainNotes(Array.from({ length: 9 }, (_, i) => `- n${i}`).join('\n'))).toHaveLength(5);
  expect(plainNotes('')).toEqual([]);
});

it('agrees with the Android side on the native level, and asks for no install permissions', () => {
  const at = (f: string) => readFileSync(new URL(`../android/app/src/main/${f}`, import.meta.url), 'utf8');
  expect(at('java/com/sayandeep/bricked/UpdaterPlugin.java')).toContain(`NATIVE_LEVEL = ${NATIVE_LEVEL};`);
  expect(at('AndroidManifest.xml')).not.toMatch(/INSTALL_PACKAGES|UPDATE_PACKAGES/);
});
