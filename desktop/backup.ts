import { mkdir, open, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { MAX_BACKUP_BYTES, validateWorkspace, type Workspace } from '../src/domain/model.js';

export async function readBackup(path: string): Promise<Workspace> {
  const handle = await open(path, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_BACKUP_BYTES) throw new Error('32 MiB以下のJSONファイルを選んでください。');
    // Bound the read even if a different process grows the input file after stat().
    const buffer = Buffer.alloc(MAX_BACKUP_BYTES + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > MAX_BACKUP_BYTES) throw new Error('32 MiB以下のJSONファイルを選んでください。');
    let data: unknown;
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length));
      data = JSON.parse(text);
    } catch {
      throw new Error('UTF-8のJSONファイルとして読み込めません。');
    }
    return validateWorkspace(data);
  } finally {
    await handle.close();
  }
}

export async function writeBackup(path: string, value: unknown) {
  const workspace = validateWorkspace(value);
  const json = `${JSON.stringify(workspace, null, 2)}\n`;
  if (Buffer.byteLength(json, 'utf8') > MAX_BACKUP_BYTES) throw new Error('退避できるJSONの上限は32 MiBです。');
  await mkdir(dirname(path), { recursive: true });
  const handle = await open(path, 'wx').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'EEXIST') throw new Error('同名のファイルがあります。別の名前を選んでください。');
    throw error;
  });
  try {
    await handle.writeFile(json, 'utf8');
    await handle.sync();
    await handle.close();
  } catch (error) {
    await handle.close().catch(() => {});
    await unlink(path).catch(() => {});
    throw error;
  }
}
