import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { cardNodes, drag, edgePath, launchDesktop, output, saved, testFolder } from './desktop.mjs';

const profile = testFolder('ui-');
const dbPath = join(profile, 'knowledge-canvas.sqlite');
const backupPath = join(profile, '退避.knowledge-canvas.json');
const errorBackupPath = join(profile, '未保存の編集.knowledge-canvas.json');
const firstBody = '観察したことを自分の言葉で記録する。'.repeat(13) +
  '\n\n**太字**とリスト\n\n- 観察\n- 問い\n\n![外部画像](https://example.invalid/image.png)\n\n[安全でないリンク](javascript:alert(1))';
let desktop;

const button = (page, name) => page.getByRole('button', { name, exact: true });
const details = page => page.getByRole('complementary', { name: '詳細パネル' });
const cardEditor = page => button(page, '保存して閉じる');
const center = box => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

function position(locator) {
  return locator.evaluate(element => {
    const matrix = new DOMMatrix(element.style.transform);
    return [matrix.m41, matrix.m42];
  });
}

async function clickCanvas(page, x, y, clicks = 1) {
  const canvas = await page.getByRole('region', { name: 'キャンバス' }).boundingBox();
  await page.mouse.click(canvas.x + x, canvas.y + y, { clickCount: clicks });
}

try {
  desktop = await launchDesktop(profile, { offline: true });
  let { app, page } = desktop;
  const errors = [];
  const outgoing = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (/^https?:/.test(request.url())) outgoing.push(request.url()); });
  await saved(page);
  await page.context().setOffline(true);
  assert.equal(await cardNodes(page).count(), 0);
  await page.screenshot({ path: join(output, 'empty.png') });

  await clickCanvas(page, 100, 105, 2);
  await details(page).getByLabel('本文', { exact: true }).fill(firstBody);
  await cardEditor(page).click();
  await cardNodes(page).nth(0).waitFor();
  await clickCanvas(page, 540, 140, 2);
  await details(page).getByLabel('タイトル', { exact: true }).fill('観察から問いへ');
  await details(page).getByLabel('本文', { exact: true }).fill('# 問い\n手元のノートで確認する。');
  await cardEditor(page).click();
  await cardNodes(page).nth(1).waitFor();
  await saved(page);
  assert.equal(await cardNodes(page).nth(0).locator('strong').innerText(), '太字');
  assert.equal(await cardNodes(page).nth(0).locator('img, a[href^="javascript:"]').count(), 0);

  const a = cardNodes(page).nth(0);
  const b = cardNodes(page).nth(1);
  await a.click({ position: { x: 45, y: 62 } });
  await drag(page, center(await a.locator('.react-flow__handle-right').boundingBox()),
    center(await b.locator('.react-flow__handle-left').boundingBox()));
  await edgePath(page).waitFor();
  await details(page).getByLabel('関係の種類', { exact: true }).selectOption('causal');
  await details(page).getByLabel('ラベル', { exact: true }).fill('問いを作るきっかけ');
  await details(page).getByLabel('詳細説明', { exact: true }).fill('あとで確認する関係。');
  await saved(page);
  const originalPath = await edgePath(page).getAttribute('d');

  await a.click({ position: { x: 45, y: 62 } });
  const originalA = await a.boundingBox();
  const grip = center(await a.locator('.width-grip').boundingBox());
  await drag(page, grip, { x: grip.x - 106, y: grip.y });
  await page.waitForFunction(height => document.querySelector('.react-flow__node-knowledge-card').getBoundingClientRect().height > height, originalA.height);
  assert((await a.boundingBox()).width < originalA.width);
  assert.notEqual(await edgePath(page).getAttribute('d'), originalPath);
  const resizedHeight = (await a.boundingBox()).height;
  await details(page).getByRole('button', { name: 'タイトル', exact: true }).click();
  await a.locator('[data-display-mode="title"]').waitFor();
  assert((await a.boundingBox()).height < resizedHeight);
  await details(page).getByRole('button', { name: '要約', exact: true }).click();
  await a.locator('[data-display-mode="summary"]').waitFor();
  await details(page).getByRole('button', { name: '全文', exact: true }).click();
  await a.locator('[data-display-mode="full"]').waitFor();
  assert.equal(await a.locator('strong').innerText(), '太字');
  await saved(page);

  await b.click({ position: { x: 42, y: 48 }, modifiers: ['Shift'] });
  assert.equal(await page.locator('.react-flow__node.selected').count(), 2);
  const before = [await position(a), await position(b)];
  const offset = await a.boundingBox();
  await drag(page, { x: offset.x + 28, y: offset.y + 38 }, { x: offset.x - 114, y: offset.y - 100 });
  const after = [await position(a), await position(b)];
  assert(after[0][0] < 0 && after[0][1] < 0);
  const deltas = after.map(([x, y], index) => [Math.round(x - before[index][0]), Math.round(y - before[index][1])]);
  assert.deepEqual(deltas[0], deltas[1]);
  assert(deltas[0][0] < -100 && deltas[0][1] < -100);
  await button(page, '元に戻す').click();
  assert.deepEqual([await position(a), await position(b)], before);
  await page.keyboard.press('Control+Shift+z');
  assert.deepEqual([await position(a), await position(b)], before);
  await page.keyboard.press('Control+y');
  assert.deepEqual([await position(a), await position(b)], after);

  const pane = await page.getByRole('region', { name: 'キャンバス' }).boundingBox();
  const viewport = page.locator('.react-flow__viewport');
  const beforePan = await viewport.evaluate(element => element.style.transform);
  await page.keyboard.down('Space');
  await drag(page, {x: pane.x + 420, y: pane.y + pane.height - 110}, {x: pane.x + 475, y: pane.y + pane.height - 65});
  await page.keyboard.up('Space');
  assert.notEqual(await viewport.evaluate(element => element.style.transform), beforePan);
  const zoomBefore = await button(page, '倍率を100%に戻す').innerText();
  await button(page, '拡大').click();
  await page.waitForFunction(value => document.querySelector('.zoom-value')?.textContent !== value, zoomBefore);
  await button(page, '全体表示').click();
  await page.waitForTimeout(270);
  const [boxA, boxB] = await Promise.all([a.boundingBox(), b.boundingBox()]);
  await drag(page, { x: Math.min(boxA.x, boxB.x) - 12, y: Math.min(boxA.y, boxB.y) - 9 },
    { x: Math.max(boxA.x + boxA.width, boxB.x + boxB.width) + 12,
      y: Math.max(boxA.y + boxA.height, boxB.y + boxB.height) + 9 });
  assert.equal(await page.locator('.react-flow__node.selected').count(), 2);
  await saved(page);
  await page.screenshot({ path: join(output, 'canvas.png') });

  await b.dblclick({ position: { x: 35, y: 42 } });
  const editBody = details(page).getByLabel('本文', { exact: true });
  const originalBody = '# 問い\n手元のノートで確認する。';
  assert.equal(await editBody.inputValue(), originalBody);
  await editBody.press('Control+End');
  await page.keyboard.type('abcd');
  const withTyping = await editBody.inputValue();
  assert.equal(withTyping, originalBody + 'abcd');
  await page.keyboard.press('Control+z');
  const undoneText = await editBody.inputValue();
  assert(undoneText.startsWith(originalBody) && undoneText.length < withTyping.length);
  assert.equal(await cardNodes(page).count(), 2);
  await page.keyboard.press('Control+y');
  assert.equal(await editBody.inputValue(), withTyping);
  assert.equal(await cardNodes(page).count(), 2);
  await editBody.fill(originalBody);
  await cardEditor(page).click();

  await app.evaluate(({ dialog }, { backupPath }) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: backupPath });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [backupPath] });
  }, { backupPath });
  await button(page, '保存と復元').click();
  await button(page, 'JSONに退避').click();
  await page.getByText('JSONを保存しました。', { exact: false }).waitFor();
  const backup = JSON.parse(await readFile(backupPath, 'utf8'));
  assert.equal(backup.cards[0].title, '');
  assert.equal(backup.cards[0].body, firstBody);
  assert.equal(backup.connections[0].direction, 'forward');
  assert.equal(backup.connections[0].label, '問いを作るきっかけ');
  assert(backup.placements[0].width < 300 && backup.placements[0].width >= 160);
  await button(page, '閉じる').click();

  const fault = new DatabaseSync(dbPath);
  try {
    fault.exec("CREATE TRIGGER failure BEFORE UPDATE ON workspace BEGIN SELECT RAISE(ABORT, 'injected save error'); END;");
    await b.dblclick({ position: { x: 35, y: 42 } });
    await details(page).getByLabel('タイトル', { exact: true }).fill('書き込み失敗テスト');
    await cardEditor(page).click();
    await page.getByText('変更を保存できませんでした。', { exact: true }).waitFor();
    const oldTitle = fault.prepare("SELECT json_extract(payload, '$.title') AS title FROM cards WHERE rowid = 2").get().title;
    assert.equal(oldTitle, '観察から問いへ');
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, errorBackupPath);
    await button(page, 'JSONに退避').click();
    await page.getByText('JSONを保存しました。', { exact: false }).waitFor();
    const unsaved = JSON.parse(await readFile(errorBackupPath, 'utf8'));
    assert.equal(unsaved.cards[1].title, '書き込み失敗テスト');
    fault.exec('DROP TRIGGER failure');
    await button(page, '再試行').click();
    await saved(page);
  } finally { fault.close(); }
  assert.equal(errors.length, 0, errors.join('\n'));
  assert.deepEqual(outgoing, []);

  await app.close();
  desktop = await launchDesktop(profile);
  ({ app, page } = desktop);
  await saved(page);
  assert.equal(await cardNodes(page).count(), 2);
  assert(await cardNodes(page).nth(1).getByText('書き込み失敗テスト', { exact: true }).count());
  await edgePath(page).waitFor();
  assert.equal(await page.locator('.edge-label').innerText(), '問いを作るきっかけ');
  assert.deepEqual([await position(cardNodes(page).nth(0)), await position(cardNodes(page).nth(1))], after);

  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
  }, backupPath);
  await button(page, '保存と復元').click();
  await button(page, 'JSONから復元').click();
  await button(page, '復元する').click();
  await page.getByText('ワークスペースを復元しました。', { exact: true }).waitFor();
  const recovery = await page.locator('.path-note code').innerText();
  const recoveryData = JSON.parse(await readFile(recovery, 'utf8'));
  assert.equal(recoveryData.cards[1].title, '書き込み失敗テスト');
  await button(page, '閉じる').click();
  assert.equal(await cardNodes(page).nth(1).getByText('観察から問いへ', { exact: true }).count(), 1);
  await button(page, '全体表示').click();
  await page.waitForTimeout(250);
  await cardNodes(page).nth(1).click({ position: { x: 33, y: 37 } });
  await page.keyboard.press('Delete');
  await button(page, '削除する').click();
  assert.equal(await cardNodes(page).count(), 1);
  assert.equal(await edgePath(page).count(), 0);
  await page.keyboard.press('Escape');
  await button(page, '元に戻す').click();
  assert.equal(await cardNodes(page).count(), 2);
  await edgePath(page).waitFor();
  await saved(page);

  const firstCard = cardNodes(page).nth(0);
  const secondCard = cardNodes(page).nth(1);
  const bottom = secondCard.locator('[data-handleid="bottom"]');
  const top = firstCard.locator('[data-handleid="top"]');
  await drag(page, center(await bottom.boundingBox()), center(await top.boundingBox()));
  await edgePath(page).nth(1).waitFor();
  await details(page).getByLabel('関係の種類', { exact: true }).selectOption('contrast');
  const labels = page.locator('.edge-label');
  await labels.filter({ hasText: '対比' }).waitFor();
  const labelToggle = details(page).getByRole('checkbox', { name: 'ラベルを表示' });
  await labelToggle.uncheck();
  assert.deepEqual(await labels.allTextContents(), ['問いを作るきっかけ']);
  assert.equal(await edgePath(page).count(), 2);

  await button(page, 'ラベル').click();
  await button(page, 'すべて非表示').click();
  assert.equal(await labels.count(), 0);
  assert.equal(await edgePath(page).count(), 2);
  await button(page, 'ラベル').click();
  await button(page, 'すべて表示').click();
  assert.equal(await labels.count(), 2);
  await labelToggle.uncheck();

  const legend = page.getByRole('complementary', { name: '関係の凡例' });
  assert.equal(await legend.count(), 0);
  await button(page, '凡例').click();
  assert.equal(await legend.getByRole('listitem').count(), 5);
  await button(page, '関係の凡例を閉じる').click();
  assert.equal(await legend.count(), 0);
  await button(page, '凡例').click();
  await saved(page);
  const positionsInDb = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const newest = JSON.parse(positionsInDb.prepare('SELECT payload FROM connections ORDER BY rowid DESC LIMIT 1').get().payload);
    assert.equal(newest.fromPlacementId, await secondCard.getAttribute('data-id'));
    assert.equal(newest.toPlacementId, await firstCard.getAttribute('data-id'));
    assert.equal(newest.fromSide, 'bottom');
    assert.equal(newest.toSide, 'top');
    assert.equal(newest.labelVisible, false);
  } finally { positionsInDb.close(); }
  await page.screenshot({ path: join(output, 'connection-display.png') });

  await cardNodes(page).nth(1).dblclick({ position: { x: 33, y: 37 } });
  await details(page).getByLabel('タイトル', { exact: true }).fill('終了時に確定したカード');
  await app.close();
  desktop = await launchDesktop(profile);
  ({ app, page } = desktop);
  await saved(page);
  assert.equal(await cardNodes(page).nth(1).getByText('終了時に確定したカード', { exact: true }).count(), 1);
  assert.equal(await edgePath(page).count(), 2);
  assert.deepEqual(await page.locator('.edge-label').allTextContents(), ['問いを作るきっかけ']);
  assert.equal(await page.getByRole('complementary', { name: '関係の凡例' }).getByRole('listitem').count(), 5);
  await app.close();
  desktop = undefined;
  console.log('PASS: desktop UI, Ctrl+Y, four-sided handles, label visibility, legend, restart and backup/restore');
} catch (error) {
  await desktop?.page.screenshot({ path: join(output, 'failure.png'), timeout: 2500 }).catch(() => {});
  throw error;
} finally {
  if (desktop) await desktop.app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}
