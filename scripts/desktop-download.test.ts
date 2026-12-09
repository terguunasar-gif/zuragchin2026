import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
import { desktopZipName, wantsDirectDownload, zipFiles } from '../src/lib/browserEnv.ts';

assert.equal(wantsDirectDownload({ ios: false, android: false, touch: false }), true);
assert.equal(wantsDirectDownload({ ios: false, android: false, touch: true }), true);
assert.equal(wantsDirectDownload({ ios: true, android: false, touch: true }), false);
assert.equal(wantsDirectDownload({ ios: false, android: true, touch: true }), false);
assert.equal(wantsDirectDownload({ ios: true, android: false, touch: false }), true);

assert.equal(desktopZipName('Гэр бүлийн баяр'), 'Zuragchin-Гэр бүлийн баяр.zip');
assert.equal(desktopZipName('a/b:c*?'), 'Zuragchin-a b c.zip');
assert.equal(desktopZipName('   '), 'Zuragchin-album.zip');

const zip = await zipFiles([
  new File([Uint8Array.from([1, 2, 3])], 'DSC05046.JPG', { type: 'image/jpeg' }),
  new File([Uint8Array.from([4, 5])], 'DSC05047.JPG', { type: 'image/jpeg' }),
]);
const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
assert.deepEqual(Object.keys(entries).sort(), ['DSC05046.JPG', 'DSC05047.JPG']);
assert.deepEqual([...entries['DSC05046.JPG']], [1, 2, 3]);
assert.deepEqual([...entries['DSC05047.JPG']], [4, 5]);

const dup = await zipFiles([
  new File([Uint8Array.from([9])], 'a.jpg'),
  new File([Uint8Array.from([8])], 'a.jpg'),
]);
assert.deepEqual(Object.keys(unzipSync(new Uint8Array(await dup.arrayBuffer()))).sort(), ['a-2.jpg', 'a.jpg']);

console.log('desktop download ok');
