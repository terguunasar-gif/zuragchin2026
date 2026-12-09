import assert from 'node:assert/strict';
import {
  folderFileDecision, isPhotoLimitError, projectedAlbumPhotos, smallestFittingPlan,
} from '../src/lib/packageFit.ts';

// platform_settings.free_packages — 2026-12-09 production values. Prices are not invented here.
const FREE = [
  { code: 'trial', name: 'Туршилт', photos: 20, days: 7, price: 0 },
  { code: 'small', name: 'Жижиг', photos: 100, days: 30, price: 15000 },
  { code: 'medium', name: 'Дунд', photos: 500, days: 30, price: 39000 },
  { code: 'large', name: 'Том', photos: 2000, days: 30, price: 79000 },
];

const QUOTA = [
  { code: 'p500', name: '+500 зураг', photos: 500, price: 5000 },
  { code: 'p2000', name: '+2,000 зураг', photos: 2000, price: 15000 },
];

assert.equal(smallestFittingPlan(FREE, 20)?.code, 'trial');
assert.equal(smallestFittingPlan(FREE, 21)?.code, 'small');
assert.equal(smallestFittingPlan(FREE, 100)?.code, 'small');
const for101 = smallestFittingPlan(FREE, 101);
assert.equal(for101?.code, 'medium');
assert.equal(for101?.name, 'Дунд');
assert.equal(for101?.photos, 500);
assert.equal(for101?.price, 39000);
assert.equal(smallestFittingPlan(FREE, 500)?.code, 'medium');
assert.equal(smallestFittingPlan(FREE, 501)?.code, 'large');
assert.equal(smallestFittingPlan(FREE, 2000)?.code, 'large');
assert.equal(smallestFittingPlan(FREE, 2001), null);
assert.equal(smallestFittingPlan(FREE, 0), null);

// 20 аль хэдийн цомогт (хавтасных нь) байхад 101 зурагтай хавтас Дунд багцад багтана.
assert.equal(projectedAlbumPhotos(20, 101, 20), 101);
assert.equal(smallestFittingPlan(FREE, projectedAlbumPhotos(20, 101, 20))?.code, 'medium');
// Хавтаснаас өөр 20 зураг байвал нийт 121 — мөн Дунд.
assert.equal(projectedAlbumPhotos(20, 101, 0), 121);
assert.equal(smallestFittingPlan(FREE, projectedAlbumPhotos(20, 101, 0))?.code, 'medium');
assert.equal(projectedAlbumPhotos(90, 20, 15), 95);

assert.equal(smallestFittingPlan([{ photos: 100, price: 20, code: 'a' }, { photos: 100, price: 10, code: 'b' }], 50)?.code, 'b');
assert.equal(smallestFittingPlan([{ photos: 0, price: 1 }, { photos: Number.NaN, price: 1 }, { photos: 10, price: -1 }, { photos: 10, price: 5 }], 5)?.price, 5);

assert.equal(smallestFittingPlan(QUOTA, 101, 'additive', 1000), null);
assert.equal(smallestFittingPlan(QUOTA, 1400, 'additive', 1000)?.code, 'p500');
assert.equal(smallestFittingPlan(QUOTA, 1500, 'additive', 1000)?.code, 'p500');
assert.equal(smallestFittingPlan(QUOTA, 1600, 'additive', 1000)?.code, 'p2000');
assert.equal(smallestFittingPlan(QUOTA, 4000, 'additive', 1000), null);

assert.equal(isPhotoLimitError('Багцын хязгаар (20 зураг) хүрсэн. Илүү том багц сонгоно уу.'), true);
assert.equal(isPhotoLimitError('QUOTA_EXCEEDED: Энэ цомогт таны зургийн хязгаар (1000 зураг) дүүрсэн.'), true);
assert.equal(isPhotoLimitError('Сүлжээ тасарлаа'), false);

const done = new Set(['a.jpg|10|1']);
const names = new Set(['dsc1.jpg']);
assert.equal(folderFileDecision('a.jpg', 'a.jpg|10|1', done, names), 'done');
assert.equal(folderFileDecision('DSC1.JPG', 'b.jpg|10|1', done, names), 'album');
assert.equal(folderFileDecision('DSC2.JPG', 'c.jpg|10|1', done, names), 'upload');

console.log('package fit ok');
