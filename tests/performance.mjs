import assert from 'node:assert/strict';
import { cpus, totalmem } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { WorkspaceDb } from '../desktop-dist/desktop/workspace-db.js';
import { makeSample } from '../desktop-dist/src/domain/sample.js';
import { cardNodes, drag, launchDesktop, output, saved, testFolder } from './desktop.mjs';

const counts = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [100, 500, 1_000];
if (counts.some(count => ![100, 500, 1_000].includes(count))) {
  throw new Error('カード数には100、500、1000を指定してください。');
}

function quantile(values, q) {
  const sorted = values.toSorted((a, b) => a - b);
  return Number(sorted[Math.max(0, Math.ceil(values.length * q) - 1)].toFixed(1));
}

async function startFrames(page) {
  await page.evaluate(() => {
    const frames = [];
    const sample = (time) => {
      frames.push(time);
      window.frameRequest = requestAnimationFrame(sample);
    };
    window.measuredFrames = frames;
    window.frameRequest = requestAnimationFrame(sample);
  });
}

async function stopFrames(page) {
  const times = await page.evaluate(() => {
    cancelAnimationFrame(window.frameRequest);
    return window.measuredFrames;
  });
  const differences = times.slice(1).map((time, index) => time - times[index]);
  return { frames: differences.length, p50: quantile(differences, 0.50), p95: quantile(differences, 0.95), max: quantile(differences, 1) };
}

const results = [];
for (const count of counts) {
  const profile = testFolder(`perf-${count}-`);
  const sample = makeSample(count);
  const db = new WorkspaceDb(join(profile, 'knowledge-canvas.sqlite'));
  try { db.save(sample, db.load().revision); } finally { db.close(); }
  const start = performance.now();
  const { app, page } = await launchDesktop(profile);
  try {
    await page.waitForFunction(expected => document.querySelector('.status-bar')?.textContent.includes(`${expected} 枚のカード`), count);
    await page.locator('.react-flow__edge-path').first().waitFor({ state: 'attached' });
    const ready = performance.now() - start;
    await saved(page);
    const visible = await cardNodes(page).evaluateAll((nodes, resize) => {
      const area = document.querySelector('.canvas-area').getBoundingClientRect();
      return nodes.find(node => {
        const box = node.getBoundingClientRect();
        const body = node.querySelector('[data-display-mode="full"] .markdown')?.textContent ?? '';
        return box.left >= area.left - 1 && box.right < area.right - 86 &&
          box.top >= area.top - 1 && box.top + 60 < area.bottom - 42 &&
          (!resize || (body.length >= 80 && box.bottom < area.bottom - 58));
      })?.getAttribute('data-id');
    }, count === 100);
    if (!visible) throw new Error('ドラッグ用のカードが見つかりません。');
    const node = page.locator(`.react-flow__node[data-id="${visible}"]`);
    const box = await node.boundingBox();
    await startFrames(page);
    await drag(page, { x: box.x + 45, y: box.y + 30 }, { x: box.x + 110, y: box.y + 65 }, 32);
    const dragFrames = await stopFrames(page);
    await saved(page);
    let resized;
    if (count === 100) {
      const before = await node.boundingBox();
      const grip = await node.locator('.width-grip').boundingBox();
      const link = sample.connections.find(edge => edge.fromPlacementId === visible || edge.toPlacementId === visible);
      const edge = page.locator(`.react-flow__edge[data-testid="rf__edge-${link.id}"] .react-flow__edge-path`);
      const previousPath = await edge.getAttribute('d');
      const corner = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
      await drag(page, corner, { x: corner.x - 95, y: corner.y });
      await page.waitForFunction(({ visible, before }) => {
        const box = document.querySelector(`.react-flow__node[data-id="${visible}"]`)?.getBoundingClientRect();
        return box && box.width < before.width && box.height > before.height;
      }, { visible, before });
      await saved(page);
      const after = await node.boundingBox();
      assert(after.width < before.width && after.height > before.height);
      assert.notEqual(await edge.getAttribute('d'), previousPath);
      resized = { width: [before.width, after.width], height: [before.height, after.height] };
    }
    await startFrames(page);
    await page.getByRole('button', { name: '拡大', exact: true }).click();
    await page.waitForTimeout(180);
    await page.getByRole('button', { name: '全体表示', exact: true }).click();
    await page.waitForTimeout(270);
    const zoomFrames = await stopFrames(page);
    const shownAfterFit = await cardNodes(page).evaluateAll(nodes => {
      const area = document.querySelector('.canvas-area').getBoundingClientRect();
      return nodes.filter(node => {
        const box = node.getBoundingClientRect();
        return box.left >= area.left - 1 && box.right <= area.right + 1 &&
          box.top >= area.top - 1 && box.bottom <= area.bottom + 1;
      }).length;
    });
    assert.equal(shownAfterFit, count, '全体表示後にすべてのカードがキャンバスに収まる');
    if (count === 100) await page.screenshot({ path: join(output, 'sample-100.png') });
    const versions = await app.evaluate(() => ({
      electron: process.versions.electron, chrome: process.versions.chrome, sqlite: process.versions.sqlite,
    }));
    results.push({ count, edges: sample.connections.length, startupMs: Math.round(ready), dragFrames, zoomFrames, shownAfterFit,
      ...(resized && { resized }), ...versions });
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  }
}
console.log(JSON.stringify({
  platform: process.platform, arch: process.arch, cpu: cpus()[0]?.model, memoryGiB: Math.round(totalmem() / 1024 ** 3),
  results,
}, null, 2));
