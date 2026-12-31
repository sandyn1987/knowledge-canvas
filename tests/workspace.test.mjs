import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WorkspaceDb } from '../desktop-dist/desktop/workspace-db.js';
import { readBackup, writeBackup } from '../desktop-dist/desktop/backup.js';
import { createWorkspace, validateWorkspace } from '../desktop-dist/src/domain/model.js';
import {
  addCard, addConnection, changePlacements, deleteSelection, editCard, editConnection, emptyCard, setDisplayMode,
  setConnectionLabelsVisible, setRelationLegendVisible,
  placeCard, setCardTrashed,
} from '../desktop-dist/src/domain/operations.js';
import {
  defaultFilters, findCards, removeCanvas, removeCatalogItem, saveCanvas, saveCatalogItem, saveFolder, updateCardMetadata,
} from '../desktop-dist/src/domain/library.js';

const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const tempRoot = resolve('.test-output');

function example(initial = createWorkspace()) {
  const canvas = initial.canvases[0].id;
  const first = uid();
  const second = uid();
  const edge = uid();
  let workspace = addCard(initial, uid(), first, canvas, { x: -400, y: -10 },
    { ...emptyCard, body: '本文だけのカードです。\n\n- Markdownの箇条書き' });
  workspace = addCard(workspace, uid(), second, canvas, { x: 60, y: 200 }, { ...emptyCard, title: '二枚目' });
  workspace = addConnection(workspace, edge, first, second);
  return { workspace, first, second, edge };
}

async function temp(t) {
  const { mkdir } = await import('node:fs/promises');
  await mkdir(tempRoot, { recursive: true });
  const folder = await mkdtemp(join(tempRoot, 'unit-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

test('content, placement and relation are separate, with canvas-scoped connection endpoints', () => {
  const initial = createWorkspace();
  const { workspace, first, second, edge } = example(initial);
  assert.equal(addCard(initial, uid(), uid(), initial.canvases[0].id, { x: 0, y: 0 }, { ...emptyCard, body: '　 ' }), initial);
  assert.equal(addConnection(workspace, uid(), first, first), workspace);
  const cardId = workspace.placements[0].cardId;
  const another = { ...workspace.canvases[0], id: uid(), name: '別キャンバス' };
  const shared = { ...workspace.placements[0], id: uid(), canvasId: another.id, x: 570, width: 270 };
  const repeated = { ...workspace, canvases: [...workspace.canvases, another], placements: [...workspace.placements, shared] };
  assert.equal(addConnection(repeated, uid(), first, shared.id), repeated);
  const edited = editCard(repeated, cardId, { ...emptyCard, body: '二つのキャンバスで共有される知識' });
  const moved = changePlacements(edited, new Map([[first, { x: -600, width: 150 }], [second, { y: -85 }]]));
  const collapsed = setDisplayMode(moved, [first, second], 'summary');
  assert.deepEqual(collapsed.placements.map(item => [item.x, item.width, item.displayMode]),
    [[-600, 160, 'summary'], [60, 320, 'summary'], [570, 270, 'full']]);
  const reversed = editConnection(collapsed, edge, {
    relationTypeId: 'causal', direction: 'forward', label: '原因', description: '説明',
  }, true);
  assert.equal(reversed.connections[0].fromPlacementId, second);
  const deleted = deleteSelection(reversed, [first], []);
  assert.equal(deleted.connections.length, 0);
  assert.equal(deleted.cards.find(card => card.id === cardId).body, '二つのキャンバスで共有される知識');
  assert.deepEqual(validateWorkspace(deleted), deleted);
});

test('SQLite reopens with Japanese data, independent references and unchanged revision after rollback', async t => {
  const folder = await temp(t);
  const path = join(folder, 'ワークスペース.sqlite');
  const db = new WorkspaceDb(path);
  const baseline = db.load();
  const { workspace } = example(baseline.workspace);
  const failure = new DatabaseSync(path);
  failure.exec("CREATE TRIGGER reject_edge BEFORE INSERT ON connections BEGIN SELECT RAISE(ABORT, 'test failure'); END;");
  assert.throws(() => db.save(workspace, baseline.revision), /test failure/);
  assert.deepEqual(db.load(), baseline);
  assert.equal(failure.prepare('SELECT COUNT(*) AS count FROM cards').get().count, 0);
  failure.exec('DROP TRIGGER reject_edge');
  failure.close();
  const revision = db.save(workspace, baseline.revision);
  assert.throws(() => db.save(workspace, baseline.revision), /保存内容が更新/);
  db.close();
  const restarted = new WorkspaceDb(path);
  try {
    assert.deepEqual(restarted.load(), { workspace, revision, location: path });
  } finally {
    restarted.close();
  }
});

test('connection sides reverse with their endpoints and individual and batch label visibility preserve labels', () => {
  const { workspace, first, second, edge } = example();
  const canvas = workspace.canvases[0].id;
  const vertical = uid();
  const connected = addConnection(workspace, vertical, first, second, { fromSide: 'bottom', toSide: 'top' });
  const fields = { relationTypeId: 'causal', direction: 'forward', label: '検証用', description: '' };
  const reversed = editConnection(connected, vertical, fields, true);
  assert.deepEqual(reversed.connections[1], {
    id: vertical, canvasId: canvas, fromPlacementId: second, toPlacementId: first, fromSide: 'top', toSide: 'bottom', ...fields,
  });
  assert.equal(setConnectionLabelsVisible(reversed, canvas, true), reversed);
  const oneHidden = setConnectionLabelsVisible(reversed, canvas, false, vertical);
  assert.equal(oneHidden.connections[0], workspace.connections[0]);
  assert.equal(oneHidden.connections[1].labelVisible, false);
  const hidden = setConnectionLabelsVisible(oneHidden, canvas, false);
  assert.deepEqual(hidden.connections.map(item => [item.id, item.labelVisible]), [[edge, false], [vertical, false]]);
  const shown = setConnectionLabelsVisible(hidden, canvas, true);
  assert.deepEqual(shown.connections.map(item => [item.label, item.labelVisible]), [['', true], ['検証用', true]]);
});

test('backup round-trips IDs, relations and Markdown without replacing an existing file or importing invalid data', async t => {
  const folder = await temp(t);
  const file = join(folder, '日本語の退避.knowledge-canvas.json');
  const { workspace: legacy, first, second } = example();
  const canvas = legacy.canvases[0].id;
  const top = uid();
  let workspace = addConnection(legacy, top, first, second, { fromSide: 'bottom', toSide: 'top' });
  workspace = setRelationLegendVisible(setConnectionLabelsVisible(workspace, canvas, false, top), canvas, true);
  await writeBackup(file, workspace);
  assert.deepEqual(await readBackup(file), workspace);
  await assert.rejects(() => writeBackup(file, createWorkspace()), /同名のファイル/);
  assert.deepEqual(await readBackup(file), workspace);
  const invalid = join(folder, 'invalid.json');
  await writeFile(invalid, JSON.stringify({ ...workspace, schemaVersion: 99 }));
  await assert.rejects(() => readBackup(invalid), /バージョン/);
  await writeFile(invalid, JSON.stringify({ ...workspace, placements: workspace.placements.filter(item => item.id !== first) }));
  await assert.rejects(() => readBackup(invalid), /接続線の参照/);
  await writeFile(invalid, Buffer.from([0xff, 0xfe]));
  await assert.rejects(() => readBackup(invalid), /UTF-8/);

  const path = join(folder, 'restore.sqlite');
  const db = new WorkspaceDb(path);
  const revision = db.save(await readBackup(file), db.load().revision);
  db.close();
  const reopened = new WorkspaceDb(path);
  try {
    assert.deepEqual(reopened.load().workspace, workspace);
    assert.equal(reopened.load().revision, revision);
  } finally {
    reopened.close();
  }
});

test('databases with unknown versions are left intact', async t => {
  const path = join(await temp(t), 'future.sqlite');
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE future (timestamp TEXT); PRAGMA user_version=55;");
  db.prepare('INSERT INTO future VALUES (?)').run(now());
  db.close();
  assert.throws(() => new WorkspaceDb(path), /形式を認識できません/);
  const reopened = new DatabaseSync(path);
  try {
    assert.equal(reopened.prepare('PRAGMA user_version').get().user_version, 55);
    assert.equal(reopened.prepare('SELECT COUNT(*) AS count FROM future').get().count, 1);
  } finally {
    reopened.close();
  }
});

test('v1 upgrades only after a recoverable snapshot and loads v1 JSON', async t => {
  const folder = await temp(t);
  const path = join(folder, 'legacy.sqlite');
  const db = new WorkspaceDb(path);
  const { workspace } = example(db.load().workspace);
  const revision = db.save(workspace, db.load().revision);
  db.close();

  const prior = new DatabaseSync(path);
  const metadata = JSON.parse(prior.prepare('SELECT metadata FROM workspace').get().metadata);
  prior.prepare('UPDATE workspace SET metadata = ?').run(JSON.stringify({ ...metadata, schemaVersion: 1 }));
  prior.exec('DROP TABLE canvasFolders; DROP TABLE tags; DROP TABLE sources; DROP TABLE cardTypes; PRAGMA user_version=1;');
  prior.close();
  await writeFile(join(folder, 'backups'), 'block snapshot');
  assert.throws(() => new WorkspaceDb(path), /EEXIST/);
  const unchanged = new DatabaseSync(path, { readOnly: true });
  assert.equal(unchanged.prepare('PRAGMA user_version').get().user_version, 1);
  assert.equal(unchanged.prepare('SELECT COUNT(*) AS count FROM cards').get().count, 2);
  unchanged.close();
  await rm(join(folder, 'backups'));

  const migrated = new WorkspaceDb(path);
  try {
    assert.deepEqual(migrated.load(), { workspace, revision, location: path });
  } finally { migrated.close(); }
  const backups = await readdir(join(folder, 'backups'));
  assert.equal(backups.length, 1);
  const backup = new DatabaseSync(join(folder, 'backups', backups[0]), { readOnly: true });
  try {
    assert.equal(backup.prepare('PRAGMA user_version').get().user_version, 1);
    assert.equal(JSON.parse(backup.prepare('SELECT payload FROM connections').get().payload).id, workspace.connections[0].id);
  } finally { backup.close(); }

  const { canvasFolders: _folders, tags: _tags, sources: _sources, cardTypes: _kinds, ...legacy } = workspace;
  const exported = join(folder, 'legacy.json');
  await writeFile(exported, JSON.stringify({ ...legacy, schemaVersion: 1 }));
  assert.deepEqual(await readBackup(exported), workspace);
});

test('shared placements, library filters, and the trash maintain independent references', () => {
  const { workspace: initial, first, second } = example();
  const originalCanvas = initial.canvases[0].id;
  const firstCard = initial.placements[0].cardId;
  const secondCard = initial.placements[1].cardId;
  const canvas = uid();
  const duplicate = uid();
  const folder = uid();
  const nested = uid();
  const tag = uid();
  const one = uid();
  const two = uid();
  let workspace = saveFolder(initial, { id: folder, name: '読書' });
  workspace = saveFolder(workspace, { id: nested, parentId: folder, name: '整理' });
  assert.throws(() => saveFolder(workspace, { id: folder, parentId: nested, name: '読書' }), /移動できません/);
  workspace = saveCanvas(workspace, canvas, { name: '別キャンバス', purpose: '', description: '', folderId: nested });
  workspace = saveCatalogItem(workspace, 'tags', { id: tag, name: '実験' });
  assert.throws(() => saveCatalogItem(workspace, 'tags', { id: uid(), name: ' 実験 ' }), /同じ名前/);
  const source = { type: 'book', title: '参考資料', author: '架空の著者', url: '', state: 'unread', note: '' };
  workspace = saveCatalogItem(workspace, 'sources', { ...source, id: one });
  workspace = saveCatalogItem(workspace, 'sources', { ...source, id: two, title: '別の資料' });
  workspace = updateCardMetadata(workspace, firstCard, { tagIds: [tag], sourceLinks: [
    { sourceId: one, locator: '第3章' }, { sourceId: two, locator: 'p. 42' },
  ] });
  workspace = placeCard(workspace, duplicate, canvas, firstCard, { x: 180, y: 240 });
  assert.equal(placeCard(workspace, uid(), canvas, firstCard, { x: 1, y: 2 }), workspace);
  assert.equal(findCards(workspace, 'library', {
    ...defaultFilters, canvas, tag, kind: 'note', source: two, query: '本文だけ 第3章',
  })[0].id, firstCard);
  assert.equal(findCards(workspace, 'inbox', defaultFilters).length, 0);
  workspace = deleteSelection(workspace, [first], []);
  assert.equal(workspace.cards.length, 2);
  assert.equal(workspace.placements.find(item => item.id === duplicate).cardId, firstCard);
  workspace = setCardTrashed(workspace, firstCard, true);
  assert.deepEqual(findCards(workspace, 'trash', defaultFilters).map(card => card.id), [firstCard]);
  assert.deepEqual(findCards(workspace, 'library', defaultFilters).map(card => card.id), [secondCard]);
  workspace = setCardTrashed(workspace, firstCard, false);
  assert.equal(workspace.placements.find(item => item.id === duplicate).cardId, firstCard);
  workspace = removeCatalogItem(workspace, 'sources', one);
  assert.deepEqual(workspace.cards[0].sourceLinks, [{ sourceId: two, locator: 'p. 42' }]);
  workspace = removeCanvas(workspace, originalCanvas);
  assert.equal(workspace.placements.some(item => item.id === second), false);
  assert.equal(findCards(workspace, 'inbox', defaultFilters)[0].id, secondCard);
  assert.deepEqual(validateWorkspace(workspace), workspace);
});
