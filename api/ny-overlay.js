import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';

export const config = { maxDuration: 60 };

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
      else reject(new Error(err.slice(-500) || `ffmpeg exited ${code}`));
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

  const dir = await mkdtemp(path.join(tmpdir(), 'ny-overlay-'));
  try {
    const input = await fetch(videoUrl);
    if (!input.ok) throw new Error(`video download ${input.status}`);
    const basePath = path.join(dir, 'base.mp4');
    const overlayPath = path.join(dir, 'overlay.webm');
    const outPath = path.join(dir, 'out.mp4');
    await writeFile(basePath, Buffer.from(await input.arrayBuffer()));

    // Preview hosts are SSO-protected, so the function must fetch the overlay from the public site.
    const overlayUrl = 'https://www.zuragchin.mn/assets/ny2027_overlay.webm?v=left';
    const overlayRes = await fetch(overlayUrl);
    if (!overlayRes.ok) throw new Error(`overlay download ${overlayRes.status}`);
    await writeFile(overlayPath, Buffer.from(await overlayRes.arrayBuffer()));

    await run(ffmpegPath, [
      '-y',
      '-i', basePath,
      '-c:v', 'libvpx-vp9',
      '-i', overlayPath,
      '-filter_complex',
      '[0:v]scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1[base];[1:v]format=yuva420p[ov];[base][ov]overlay=0:0:format=auto:eof_action=pass[v]',
      '-map', '[v]',
      '-map', '0:a?',
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-pix_fmt', 'yuv420p',
      '-crf', '22',
      '-maxrate', '3500k',
      '-bufsize', '7000k',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-movflags', '+faststart',
      outPath,
    ]);

    const out = await readFile(outPath);
    // Vercel rejects function responses above about 4.5 MB.
    if (out.length > 4_200_000) throw new Error(`overlay output too large: ${out.length}`);
    res.setHeader('Content-Type', 'video/mp4');
    res.status(200).send(out);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'overlay failed' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
