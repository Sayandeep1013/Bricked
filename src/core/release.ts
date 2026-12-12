// Reading GitHub's "latest release" answer (GAME_PLAN §30). Pure: src/app/updates.ts does the asking.

export interface Update {
  version: string; url: string; sha256: string;
  /** Bytes. */
  size: number;
  /** What's new, one plain line each. */
  notes: string[];
}

const parts = (v: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim())?.slice(1).map(Number) ?? null;

/** Is version `a` newer than `b`? False if either isn't a plain x.y.z. */
export function newer(a: string, b: string): boolean {
  const x = parts(a), y = parts(b);
  if (!x || !y) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

/** Up to five readable lines out of release notes written in Markdown. */
export function plainNotes(md: string): string[] {
  const lines = md.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^(#|```|\||<|!\[|-{3,}|\*\*Full Changelog)/.test(l));
  const bullets = lines.filter((l) => /^[-*] /.test(l));
  return (bullets.length ? bullets : lines).slice(0, 5)
    .map((l) => l.replace(/^[-*] /, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`]/g, '').replace(/\b__?|__?\b/g, '').trim())
    .filter(Boolean);
}

/** The update in a release, or null if it has no APK this app could check and install. */
export function readRelease(raw: unknown): Update | null {
  const r = raw as { tag_name?: unknown; body?: unknown; draft?: unknown; prerelease?: unknown; assets?: unknown } | null;
  if (!r || typeof r !== 'object' || r.draft === true || r.prerelease === true) return null;
  const v = typeof r.tag_name === 'string' ? parts(r.tag_name) : null;
  if (!v || !Array.isArray(r.assets)) return null;
  for (const a of r.assets as Record<string, unknown>[]) {
    const sha = /^sha256:([0-9a-f]{64})$/i.exec(String(a?.digest ?? ''))?.[1].toLowerCase();
    const url = String(a?.browser_download_url ?? '');
    if (!sha || !url.endsWith('.apk') || !url.startsWith('https://github.com/Sayandeep1013/Bricked/releases/download/')) continue;
    return { version: v.join('.'), url, sha256: sha, size: Number(a.size) || 0, notes: plainNotes(String(r.body ?? '')) };
  }
  return null;
}
