import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  createWorkspace, SCHEMA_VERSION, validateWorkspace, type Workspace,
} from '../src/domain/model.js';
import type { StoredWorkspace } from '../src/persistence/contract.js';

const schema = `
  CREATE TABLE workspace (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), metadata TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 0)) STRICT;
  CREATE TABLE canvases (id TEXT PRIMARY KEY, payload TEXT NOT NULL) STRICT;
  CREATE TABLE cards (id TEXT PRIMARY KEY, payload TEXT NOT NULL) STRICT;
  CREATE TABLE placements (id TEXT PRIMARY KEY, canvas_id TEXT NOT NULL REFERENCES canvases(id),
    card_id TEXT NOT NULL REFERENCES cards(id), payload TEXT NOT NULL, UNIQUE (canvas_id, id)) STRICT;
  CREATE TABLE connections (id TEXT PRIMARY KEY, canvas_id TEXT NOT NULL REFERENCES canvases(id),
    from_id TEXT NOT NULL, to_id TEXT NOT NULL CHECK (from_id != to_id), payload TEXT NOT NULL,
    FOREIGN KEY (canvas_id, from_id) REFERENCES placements(canvas_id, id) DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (canvas_id, to_id) REFERENCES placements(canvas_id, id) DEFERRABLE INITIALLY DEFERRED) STRICT;
  CREATE INDEX placements_by_card ON placements(card_id);
  CREATE INDEX connections_by_source ON connections(canvas_id, from_id);
  CREATE INDEX connections_by_target ON connections(canvas_id, to_id);
`;

const coreTables = ['canvases', 'cards', 'placements', 'connections'] as const;
const libraryTables = ['canvasFolders', 'tags', 'sources', 'cardTypes'] as const;
const tables = [...libraryTables, ...coreTables] as const;
const librarySchema = libraryTables.map(table => `CREATE TABLE ${table} (id TEXT PRIMARY KEY, payload TEXT NOT NULL) STRICT;`).join('\n');
type Table = typeof tables[number];

function metadataOf({ canvases: _canvases, cards: _cards, placements: _placements,
  connections: _connections, canvasFolders: _folders, tags: _tags, sources: _sources, cardTypes: _types, ...metadata }: Workspace) {
  return metadata;
}

export class WorkspaceDb {
  private readonly db: DatabaseSync;
  private current: StoredWorkspace;

  constructor(private readonly path: string) {
    this.db = new DatabaseSync(path, { enableForeignKeyConstraints: true });
    try {
      this.db.exec('PRAGMA busy_timeout=2500; PRAGMA synchronous=FULL;');
      this.prepareSchema();
      this.current = this.read();
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  private transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch { /* SQLite may already have rolled back. */ }
      throw error;
    }
  }

  private prepareSchema() {
    const { user_version: version } = this.db.prepare('PRAGMA user_version').get()!;
    if (version === SCHEMA_VERSION) return;
    if (version === 1) {
      this.transaction(() => {
        const migrated = this.read(coreTables);
        const folder = join(dirname(this.path), 'backups');
        mkdirSync(folder, { recursive: true });
        const snapshot = join(folder, `before-v2-${crypto.randomUUID()}.sqlite`);
        const reader = new DatabaseSync(this.path, { readOnly: true });
        try { reader.prepare('VACUUM INTO ?').run(snapshot); } finally { reader.close(); }
        this.db.exec(librarySchema);
        this.db.prepare('UPDATE workspace SET metadata = ? WHERE singleton = 1')
          .run(JSON.stringify(metadataOf(migrated.workspace)));
        this.db.exec(`PRAGMA user_version=${SCHEMA_VERSION}`);
      });
      return;
    }
    if (version !== 0 || this.db.prepare("SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get()) {
      throw new Error('SQLiteの形式を認識できません。既存のファイルを確認してください。');
    }
    // The first migration initializes a brand-new database. There is no prior data to back up.
    this.transaction(() => {
      this.db.exec(schema + librarySchema);
      const initial = createWorkspace();
      this.db.prepare('INSERT INTO workspace VALUES (1, ?, 0)').run(JSON.stringify(metadataOf(initial)));
      this.upsert('canvases', initial.canvases[0]);
      this.db.exec(`PRAGMA user_version=${SCHEMA_VERSION}`);
    });
  }

  private read(activeTables: readonly Table[] = tables): StoredWorkspace {
    const metadata = this.db.prepare('SELECT metadata, revision FROM workspace WHERE singleton = 1').get();
    if (!metadata || typeof metadata.metadata !== 'string' || typeof metadata.revision !== 'number') {
      throw new Error('ワークスペース情報を読み込めません。');
    }
    const records = (table: Table) => this.db.prepare(`SELECT payload FROM ${table} ORDER BY rowid`).all()
      .map(row => JSON.parse(String(row.payload)) as unknown);
    const workspace = validateWorkspace({
      ...JSON.parse(metadata.metadata), ...Object.fromEntries(activeTables.map(table => [table, records(table)])),
    });
    return { workspace, revision: metadata.revision, location: this.path };
  }

  load(): StoredWorkspace {
    return this.current;
  }

  assertRevision(expectedRevision: number) {
    if (this.current.revision !== expectedRevision) throw new Error('保存内容が更新されました。');
  }

  save(value: unknown, expectedRevision: number): number {
    this.assertRevision(expectedRevision);
    const incoming = validateWorkspace(value);
    const revision = expectedRevision + 1;
    this.transaction(() => {
      // Also checks for a writer using a different connection.
      const updated = this.db.prepare('UPDATE workspace SET metadata = ?, revision = ? WHERE singleton = 1 AND revision = ?')
        .run(JSON.stringify(metadataOf(incoming)), revision, expectedRevision);
      if (updated.changes !== 1) throw new Error('別の処理がデータを更新しました。');
      const before = this.current.workspace;
      for (const table of tables) this.writeChanges(table, before[table], incoming[table]);
      for (const table of [...tables].reverse()) this.deleteRemoved(table, before[table], incoming[table]);
    });
    this.current = { ...this.current, workspace: incoming, revision };
    return revision;
  }

  private writeChanges(table: Table, before: readonly {id: string}[], after: readonly {id: string}[]) {
    const old = new Map(before.map(item => [item.id, JSON.stringify(item)]));
    for (const item of after) {
      const payload = JSON.stringify(item);
      if (old.get(item.id) !== payload) this.upsert(table, item, payload);
    }
  }

  private deleteRemoved(table: Table, before: readonly {id: string}[], after: readonly {id: string}[]) {
    const keep = new Set(after.map(item => item.id));
    const statement = this.db.prepare(`DELETE FROM ${table} WHERE id = ?`);
    for (const item of before) if (!keep.has(item.id)) statement.run(item.id);
  }

  private upsert(table: Table, item: {id: string}, payload = JSON.stringify(item)) {
    if (table === 'placements') {
      const placement = item as Workspace['placements'][number];
      this.db.prepare(`INSERT INTO placements (id, canvas_id, card_id, payload) VALUES (?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET canvas_id=excluded.canvas_id, card_id=excluded.card_id, payload=excluded.payload`)
        .run(placement.id, placement.canvasId, placement.cardId, payload);
    } else if (table === 'connections') {
      const edge = item as Workspace['connections'][number];
      this.db.prepare(`INSERT INTO connections (id, canvas_id, from_id, to_id, payload) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET canvas_id=excluded.canvas_id, from_id=excluded.from_id,
        to_id=excluded.to_id, payload=excluded.payload`).run(edge.id, edge.canvasId, edge.fromPlacementId, edge.toPlacementId, payload);
    } else {
      this.db.prepare(`INSERT INTO ${table} (id, payload) VALUES (?, ?)
        ON CONFLICT(id) DO UPDATE SET payload=excluded.payload`).run(item.id, payload);
    }
  }

  close() {
    this.db.close();
  }
}
