import assert from 'node:assert/strict';
import { applyPurpose, emptyWizard, wizardCreationCost, wizardFeatures } from '../src/lib/albumWizard.ts';

const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  },
});
const { loadWizard, saveWizard, clearWizard } = await import('../src/lib/albumWizard.ts');

assert.equal(wizardCreationCost(), 0);
const sell = applyPurpose(emptyWizard(), 'sell', 1500);
assert.equal(sell.isFree, false);
assert.equal(sell.downloadPrice, 1500);
assert.equal(sell.print, true);
assert.equal(sell.faceSearch, true);
const community = applyPurpose(emptyWizard(), 'community');
assert.equal(community.isFree, true);
assert.equal(community.print, false);
const titles = wizardFeatures(sell).map(f => f.title);
assert.ok(titles.some(t => t.includes('LED')));
assert.ok(titles.some(t => t.includes('QR')));
assert.ok(titles.some(t => t.includes('Царай')));
assert.ok(!wizardFeatures(community).some(f => f.title.includes('Царай')));

const draft = { ...sell, pendingCreate: true, step: 4 as const, name: 'Тест' };
saveWizard(draft);
assert.equal(loadWizard().name, 'Тест');
assert.equal(loadWizard().pendingCreate, true);
clearWizard();
assert.equal(loadWizard().step, 1);

console.log('album wizard ok');
