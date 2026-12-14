/** Хуудас дахин ачаалагдсаны дараа аль хэдийн орсон файлыг таних, болон хязгаартай дараалал. */

export const UPLOAD_CONCURRENCY = 3;
const MAX_RESUME = 20000;

export interface ResumeFile {
  /** Бага үсгээрх файлын нэр */
  n: string;
  s: number;
  m: number;
}

export function parseResume(raw: string | null): ResumeFile[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    const out: ResumeFile[] = [];
    for (const item of v) {
      if (!item || typeof item !== 'object') continue;
      const row = item as { n?: unknown; s?: unknown; m?: unknown };
      if (typeof row.n !== 'string' || typeof row.s !== 'number' || typeof row.m !== 'number') continue;
      if (!Number.isFinite(row.s) || !Number.isFinite(row.m)) continue;
      out.push({ n: row.n, s: row.s, m: row.m });
    }
    return out;
  } catch {
    return [];
  }
}

export function matchResume(
  list: readonly ResumeFile[],
  file: { name: string; size: number; lastModified: number },
): boolean {
  const n = file.name.toLowerCase();
  return list.some(r => r.n === n && r.s === file.size && r.m === file.lastModified);
}

export function rememberResume(
  list: readonly ResumeFile[],
  file: { name: string; size: number; lastModified: number },
): ResumeFile[] {
  if (matchResume(list, file)) return list.slice();
  const next = [...list, { n: file.name.toLowerCase(), s: file.size, m: file.lastModified }];
  return next.length > MAX_RESUME ? next.slice(next.length - MAX_RESUME) : next;
}

/** Нэг үед `limit`-ээс олон ажил зэрэгцэхгүй. */
export async function runPool<T>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  const workers = Math.max(1, Math.min(limit, items.length));
  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      await fn(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: workers }, () => worker()));
}
