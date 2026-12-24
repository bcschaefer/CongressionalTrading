import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { REPO_ROOT } from '@ct/database';

/**
 * Keeps an untouched copy of every downloaded filing. The Senate removes a
 * senator's reports six years after they leave, and re-running a parser should
 * not mean downloading thousands of documents again.
 */
const root = () => path.resolve(REPO_ROOT, process.env.RAW_ARCHIVE_DIR || '.data/raw');

export async function archived(name: string, download: () => Promise<Uint8Array>): Promise<Uint8Array> {
  const file = path.join(root(), name);
  try {
    return new Uint8Array(await readFile(file));
  } catch {
    const data = await download();
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(`${file}.partial`, data);
    await rename(`${file}.partial`, file); // never leave a half-written file behind
    return data;
  }
}
