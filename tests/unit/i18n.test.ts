// NFR-14: every user-facing string comes from the catalog with both Bangla and English, and every key the code
// references exists. Scans the source for k="…", label="…", title="…", s('…'), p('…'), both('…'), toast.*('…') usages.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { messages } from '@/i18n/messages';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|ts)$/.test(f) ? [p] : [];
  });
}

const BN = /[ঀ-৿]/;

describe('message catalog', () => {
  it('has a non-empty Bangla and English text for every key', () => {
    for (const [key, [bn, en]] of Object.entries(messages)) {
      expect(bn.trim(), key).not.toBe('');
      expect(en.trim(), key).not.toBe('');
    }
  });

  it('uses Bangla script for Bangla texts (except brand/numeric tokens)', () => {
    const allowed = new Set(['lang_en', 'numerals_latin', 'trx_id', 'pm_bkash', 'qr_title', 'nav_qr', 'by_x']);
    const offenders = Object.entries(messages).filter(([k, [bn]]) => !allowed.has(k) && !BN.test(bn) && !/^[\d\s.{}#৳:+\-/()A-Z]+$/.test(bn)).map(([k]) => k);
    expect(offenders.filter((k) => !['lang_en', 'numerals_latin'].includes(k))).toEqual([]);
  });

  it('every referenced key exists', () => {
    const src = files(join(__dirname, '../../src/experiences')).concat(files(join(__dirname, '../../src/components')), files(join(__dirname, '../../src/app')));
    const patterns = [
      /\b(?:k|label|title|explain|confirmLabel|hint|disabledReason|error)=["']([a-z][a-z0-9_]+)["']/g,
      /\b(?:s|p|both|pair)\(\s*'([a-z][a-z0-9_]+)'/g,
      /toast\.(?:success|info|show)\(\s*'([a-z][a-z0-9_]+)'/g,
      /label:\s*'([a-z][a-z0-9_]+)'/g,
    ];
    const missing = new Set<string>();
    for (const f of src) {
      const text = readFileSync(f, 'utf8');
      for (const re of patterns) {
        for (const m of text.matchAll(re)) if (!(m[1] in messages)) missing.add(`${m[1]} (${f.split(/[\\/]/).slice(-2).join('/')})`);
      }
    }
    expect([...missing]).toEqual([]);
  });
});
