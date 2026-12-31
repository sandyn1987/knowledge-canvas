import assert from 'node:assert/strict';
import { join } from 'node:path';
import { cardNodes, edgePath, launchDesktop, output, saved, testFolder } from './desktop.mjs';

const profile = testFolder('library-');
const title = '再利用できるカード';
const first = '読書ノート A';
const second = '検討用 B';
let run;
const pageErrors = [];

const button = (parent, name) => parent.getByRole('button', { name, exact: true });
const sidebar = page => page.getByRole('navigation', { name: 'ワークスペース' });
const details = page => page.getByRole('complementary', { name: '詳細パネル' });
const dialog = page => page.getByRole('dialog');
const configured = page => button(dialog(page), '保存する');
const openNav = (page, name) => button(sidebar(page), name).click();

async function addSource(page, label, type) {
  await button(page, '出典を追加').click();
  await dialog(page).getByLabel('出典名', { exact: true }).fill(label);
  await dialog(page).getByLabel('出典の種類', { exact: true }).selectOption(type);
  await dialog(page).getByLabel('著者', { exact: true }).fill('架空の著者');
  await configured(page).click();
  await dialog(page).waitFor({ state: 'hidden' });
}

try {
  run = await launchDesktop(profile, { offline: true });
  let { app, page } = run;
  page.on('pageerror', error => pageErrors.push(error.message));
  await saved(page);
  await button(page, 'キャンバスの設定').click();
  await dialog(page).getByLabel('キャンバス名').fill(first);
  await configured(page).click();

  await button(sidebar(page), 'フォルダーを作成').click();
  await dialog(page).getByLabel('フォルダー名').fill('研究');
  await configured(page).click();
  await button(sidebar(page), 'キャンバスを作成').click();
  await dialog(page).getByLabel('キャンバス名').fill(second);
  await dialog(page).getByLabel('フォルダー', { exact: true }).selectOption({ label: '研究' });
  await dialog(page).getByLabel('目的', { exact: true }).fill('検討のため');
  await configured(page).click();
  await button(sidebar(page).locator('.workspace-folder'), second).waitFor();

  await openNav(page, 'タグ');
  await button(page, 'タグを追加').click();
  await dialog(page).getByLabel('タグ名').fill('認知');
  await configured(page).click();
  await openNav(page, '出典');
  await addSource(page, '参考書籍', 'book');
  await addSource(page, '参考論文', 'paper');
  await openNav(page, 'カード種別');
  await button(page, 'カード種別を追加').click();
  await dialog(page).getByLabel('カード種別名').fill('観察メモ');
  await configured(page).click();

  await openNav(page, '未整理ボックス');
  await button(page, 'カードを追加').click();
  await details(page).getByLabel('タイトル', { exact: true }).fill(title);
  await details(page).getByLabel('本文', { exact: true }).fill('日本語の部分一致で見つける。観察した現象を記録する。');
  await details(page).getByLabel('種別', { exact: true }).selectOption({ label: '観察メモ' });
  await button(details(page), '保存して閉じる').click();
  await page.locator('.library-card').filter({ hasText: title }).waitFor();
  await details(page).getByLabel('カードにタグを追加').selectOption({ label: '認知' });
  await details(page).getByLabel('カードに出典を追加').selectOption({ label: '参考書籍' });
  await details(page).getByLabel('「参考書籍」の掲載箇所').fill('第3章');
  await details(page).getByLabel('「参考書籍」の掲載箇所').press('Tab');
  await details(page).getByLabel('カードに出典を追加').selectOption({ label: '参考論文' });
  await details(page).getByLabel('「参考論文」の掲載箇所').fill('p. 42');
  await details(page).getByLabel('「参考論文」の掲載箇所').press('Tab');

  await openNav(page, 'カードライブラリ');
  await page.getByRole('searchbox', { name: 'カードを検索' }).fill('部分一致');
  await page.getByLabel('種別で絞り込み').selectOption({ label: '観察メモ' });
  await page.getByLabel('タグで絞り込み').selectOption({ label: '認知' });
  await page.getByLabel('出典で絞り込み').selectOption({ label: '参考論文' });
  assert.equal(await page.locator('.library-card').count(), 1);
  await page.locator('.library-card').click();
  await details(page).getByLabel('配置先キャンバス').selectOption({ label: first });
  await button(details(page), 'カードを配置').click();
  await cardNodes(page).first().waitFor();
  await details(page).getByLabel('横幅（px）').fill('200');
  await details(page).getByLabel('横幅（px）').press('Enter');
  await button(details(page), 'タイトル').click();
  await cardNodes(page).first().locator('[data-display-mode="title"]').waitFor();

  await details(page).getByLabel('配置先キャンバス').selectOption({ label: second });
  await button(details(page), 'カードを配置').click();
  await cardNodes(page).first().locator('[data-display-mode="full"]').waitFor();
  assert.equal(await details(page).getByLabel('横幅（px）').inputValue(), '320');
  await button(details(page), '配置へ移動').click();
  assert.equal(await cardNodes(page).count(), 1);

  await openNav(page, '未整理ボックス');
  await page.getByText('未配置のカードはありません', { exact: true }).waitFor();
  await openNav(page, first);
  await cardNodes(page).first().click();
  assert.equal(await details(page).getByLabel('横幅（px）').inputValue(), '200');
  await button(details(page), 'カードを編集').click();
  await details(page).getByLabel('本文', { exact: true }).fill('共有された本文です。');
  await button(details(page), '保存して閉じる').click();
  await button(details(page).getByRole('list', { name: '利用先' }), second).click();
  await cardNodes(page).first().getByText('共有された本文です。', { exact: true }).waitFor();

  await openNav(page, first);
  await cardNodes(page).first().click();
  await page.keyboard.press('Delete');
  await button(dialog(page), '削除する').click();
  assert.equal(await cardNodes(page).count(), 0);
  await openNav(page, second);
  await cardNodes(page).first().click();
  await button(details(page), 'もう一度配置').click();
  await cardNodes(page).nth(1).waitFor();
  await button(page, '全体表示').click();
  await page.waitForTimeout(260);
  await cardNodes(page).first().click({ position: { x: 40, y: 36 }, modifiers: ['Shift'] });
  await button(page, '接続').click();
  await edgePath(page).waitFor({ state: 'attached' });
  await cardNodes(page).first().click({ position: { x: 40, y: 36 } });
  await button(details(page), 'カードをゴミ箱へ').click();
  await dialog(page).getByText(/配置 2 件と接続 1 本/).waitFor();
  await button(dialog(page), 'ゴミ箱へ移動').click();
  assert.equal(await cardNodes(page).count(), 0);
  assert.equal(await edgePath(page).count(), 0);
  await openNav(page, 'ゴミ箱');
  await page.locator('.library-card').filter({ hasText: title }).waitFor();
  await button(page, `「${title}」を復元`).click();
  await page.getByText('ゴミ箱は空です', { exact: true }).waitFor();
  await openNav(page, second);
  await cardNodes(page).nth(1).waitFor();
  await edgePath(page).waitFor({ state: 'attached' });
  await saved(page);
  assert.deepEqual(pageErrors, []);
  await app.close();

  run = await launchDesktop(profile);
  ({ app, page } = run);
  await saved(page);
  await openNav(page, second);
  await cardNodes(page).nth(1).waitFor();
  await edgePath(page).waitFor({ state: 'attached' });
  await cardNodes(page).first().click();
  assert.equal(await details(page).getByLabel('「参考書籍」の掲載箇所').inputValue(), '第3章');
  assert.equal(await details(page).getByLabel('「参考論文」の掲載箇所').inputValue(), 'p. 42');
  await page.screenshot({ path: join(output, 'v02-canvas.png') });

  await openNav(page, 'カードライブラリ');
  await page.getByLabel('キャンバスで絞り込み').selectOption({ label: second });
  await page.locator('.library-card').click();
  await page.screenshot({ path: join(output, 'v02-library.png') });
  await openNav(page, second);
  await button(page, 'キャンバスの設定').click();
  await button(dialog(page), 'キャンバスを削除').click();
  await button(dialog(page), '削除する').click();
  await openNav(page, '未整理ボックス');
  await page.locator('.library-card').filter({ hasText: title }).waitFor();

  await saved(page);
  await app.close();
  run = undefined;
  console.log('PASS: AC-07/08/09 workspace navigation, shared cards, independent placements, trash, metadata and search');
} catch (error) {
  await run?.page.screenshot({ path: join(output, 'v02-failure.png'), timeout: 3000 }).catch(() => {});
  if (pageErrors.length) console.error(pageErrors.join('\n'));
  throw error;
} finally {
  if (run) await run.app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}
