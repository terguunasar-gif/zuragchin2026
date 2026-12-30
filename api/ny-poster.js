import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';

export const config = { maxDuration: 30 };

function allowedVideoUrl(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return false;
    return url.hostname.endsWith('.fal.media')
      || url.hostname.endsWith('.fal.ai')
      || url.hostname === 'www.zuragchin.mn'
      || url.hostname.endsWith('.supabase.co');
  } catch {
    return false;
  }
}

function run(bin, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (chunk) => { err += chunk.toString(); });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(err.slice(-400) || `ffmpeg exited ${code}`));
    });
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST only' });
    return;
  }
  const videoUrl = typeof req.body?.videoUrl === 'string' ? req.body.videoUrl : '';
  if (!allowedVideoUrl(videoUrl)) {
    res.status(400).json({ error: 'videoUrl буруу' });
    return;
  }
  if (!ffmpegPath) {
    res.status(500).json({ error: 'ffmpeg missing' });
    return;
  }

  const dir = await mkdtemp(path.join(tmpdir(), 'ny-poster-'));
  try {
    const input = await fetch(videoUrl);
    if (!input.ok) throw new Error(`video download ${input.status}`);
    const basePath = path.join(dir, 'base.mp4');
    const outPath = path.join(dir, 'poster.jpg');
    await writeFile(basePath, Buffer.from(await input.arrayBuffer()));
    let best = Buffer.alloc(0);
    for (const at of ['1.2', '2.5', '4.5', '6.5']) {
      const candidate = path.join(dir, `poster-${at}.jpg`);
      await run(ffmpegPath, ['-y', '-ss', at, '-i', basePath, '-frames:v', '1', '-q:v', '3', candidate]);
      const bytes = await readFile(candidate);
      if (bytes.length > best.length) best = bytes;
    }
    await writeFile(outPath, best);
    const out = best;
    if (out.length < 1000) throw new Error('poster too small');
    res.setHeader('Content-Type', 'image/jpeg');
    res.status(200).send(out);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'poster failed' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
