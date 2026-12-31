import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';

export const output = resolve('.test-output');
mkdirSync(output, { recursive: true });

export function testFolder(prefix) {
  return mkdtempSync(join(output, prefix));
}

export async function launchDesktop(profile, { offline = false } = {}) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const args = ['.', `--user-data-dir=${profile}`];
  if (offline) args.push('--host-resolver-rules=MAP * ~NOTFOUND');
  const app = await _electron.launch({ args, env, timeout: 20000 });
  const page = await app.firstWindow({ timeout: 12000 });
  page.setDefaultTimeout(8000);
  return { app, page };
}

export async function drag(page, from, to, steps = 12) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

export const cardNodes = page => page.locator('.react-flow__node-knowledge-card');
export const edgePath = page => page.locator('.react-flow__edge .react-flow__edge-path');

export async function saved(page) {
  await page.waitForFunction(() => document.querySelector('.save-state')?.textContent === '保存済み');
}
