import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'

export function openStore(root) {
  mkdirSync(root, {recursive: true, mode: 0o700})
  const db = new DatabaseSync(join(root, 'atoms.sqlite'))
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL,
      draft TEXT, published TEXT, slug TEXT UNIQUE, created INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS projects_owner ON projects(owner, created);
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id),
      role TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id),
      kind TEXT NOT NULL, prompt TEXT NOT NULL, base TEXT, state TEXT NOT NULL,
      result TEXT, error TEXT, created INTEGER NOT NULL,
      race TEXT, lane TEXT
    );
    CREATE INDEX IF NOT EXISTS runs_project ON runs(project, created);
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY, run TEXT NOT NULL REFERENCES runs(id),
      kind TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS events_run ON events(run, id);
    CREATE TABLE IF NOT EXISTS versions (
      id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id),
      parent TEXT, source TEXT NOT NULL, label TEXT NOT NULL, created INTEGER NOT NULL,
      race TEXT
    );
    CREATE INDEX IF NOT EXISTS versions_project ON versions(project, created);
  `)
  const migrations = [
    `CREATE TABLE accounts (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL,
      recovery TEXT NOT NULL, display TEXT NOT NULL, theme TEXT NOT NULL DEFAULT 'system',
      mode TEXT NOT NULL DEFAULT 'build'
    );
    CREATE TABLE sessions (id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id), expires INTEGER NOT NULL);
    CREATE TABLE workspaces (id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id), name TEXT NOT NULL, personal INTEGER NOT NULL);
    CREATE UNIQUE INDEX personal_workspace ON workspaces(owner) WHERE personal=1;
    ALTER TABLE projects ADD COLUMN workspace TEXT REFERENCES workspaces(id);
    CREATE INDEX projects_workspace ON projects(workspace,created);`,
    `CREATE TABLE members (
      workspace TEXT NOT NULL REFERENCES workspaces(id), account TEXT NOT NULL REFERENCES accounts(id),
      role TEXT NOT NULL CHECK (role IN ('editor','viewer')), PRIMARY KEY(workspace,account)
    );
    CREATE TABLE invites (
      id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id),
      role TEXT NOT NULL CHECK (role IN ('editor','viewer')), expires INTEGER NOT NULL
    );
    ALTER TABLE projects ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;`,
    `CREATE TABLE redemption_codes (
      id TEXT PRIMARY KEY, created INTEGER NOT NULL, account TEXT REFERENCES accounts(id), expires INTEGER
    );
    CREATE INDEX redemption_account ON redemption_codes(account,expires);
    CREATE TABLE credit_uses (
      id TEXT PRIMARY KEY, run TEXT REFERENCES runs(id), wallet TEXT NOT NULL, workspace TEXT REFERENCES workspaces(id),
      project TEXT NOT NULL REFERENCES projects(id), actor TEXT NOT NULL, kind TEXT NOT NULL,
      free INTEGER NOT NULL, pro INTEGER NOT NULL, grant_id TEXT REFERENCES redemption_codes(id),
      state TEXT NOT NULL CHECK(state IN ('reserved','charged','released')), created INTEGER NOT NULL, settled INTEGER
    );
    CREATE INDEX credit_wallet ON credit_uses(wallet,state,created);
    CREATE INDEX credit_actor ON credit_uses(actor,created);
    CREATE TABLE mutation_keys (
      actor TEXT NOT NULL, scope TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL, value TEXT NOT NULL,
      created INTEGER NOT NULL, PRIMARY KEY(actor,scope,id)
    );`,
    `CREATE TABLE visitor_records (id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL REFERENCES projects(id),
      environment TEXT NOT NULL, collection TEXT NOT NULL, visitor TEXT NOT NULL, nonce TEXT NOT NULL, value TEXT NOT NULL,
      UNIQUE(project,environment,collection,visitor,nonce));`,
    `CREATE TABLE favorites (actor TEXT NOT NULL, project TEXT NOT NULL REFERENCES projects(id),
      PRIMARY KEY(actor,project));`,
    `CREATE TABLE folders(id TEXT PRIMARY KEY,scope TEXT NOT NULL,name TEXT NOT NULL);
    CREATE INDEX folder_scope ON folders(scope);
    ALTER TABLE projects ADD COLUMN folder TEXT REFERENCES folders(id);`,
    `ALTER TABLE runs ADD COLUMN after_run TEXT REFERENCES runs(id);`,
    `CREATE TABLE saved_examples(actor TEXT NOT NULL,example TEXT NOT NULL,PRIMARY KEY(actor,example));`,
    `ALTER TABLE runs ADD COLUMN paused INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE runs ADD COLUMN input_message INTEGER REFERENCES messages(id);`,
    `ALTER TABLE accounts ADD COLUMN avatar TEXT;
    ALTER TABLE accounts ADD COLUMN public_profile INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE accounts ADD COLUMN show_balance INTEGER NOT NULL DEFAULT 1;`,
    `ALTER TABLE workspaces ADD COLUMN description TEXT NOT NULL DEFAULT '';
    ALTER TABLE workspaces ADD COLUMN avatar TEXT;
    ALTER TABLE members ADD COLUMN joined INTEGER;
    ALTER TABLE invites ADD COLUMN email TEXT;
    ALTER TABLE accounts ADD COLUMN completion_sound TEXT NOT NULL DEFAULT 'off';`,
    `CREATE TABLE github_connections (account TEXT NOT NULL REFERENCES accounts(id), workspace TEXT NOT NULL REFERENCES workspaces(id),
      metadata TEXT NOT NULL, credential TEXT, updated INTEGER NOT NULL, PRIMARY KEY(account,workspace));`,
    `ALTER TABLE projects ADD COLUMN deck_style TEXT;
    UPDATE projects SET deck_style='folio' WHERE
      (SELECT text FROM messages WHERE project=projects.id AND role='user' ORDER BY id LIMIT 1) LIKE '%'
      || char(10) || '产物类型：幻灯片%';`,
    `CREATE TABLE project_assets(id TEXT PRIMARY KEY,project TEXT NOT NULL REFERENCES projects(id),name TEXT NOT NULL,
      mime TEXT NOT NULL,category TEXT NOT NULL,bytes INTEGER NOT NULL,content BLOB NOT NULL,created INTEGER NOT NULL,UNIQUE(project,name));`,
    `ALTER TABLE runs ADD COLUMN output_style TEXT;
    CREATE TABLE run_questions(run TEXT PRIMARY KEY REFERENCES runs(id), question TEXT NOT NULL, options TEXT NOT NULL,
      answer TEXT, continuation TEXT REFERENCES runs(id));`
  ]
  for (const [index, sql] of migrations.entries()) {
    if (db.prepare('PRAGMA user_version').get().user_version > index) continue
    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec(sql)
      db.exec(`PRAGMA user_version = ${index + 1}; COMMIT`)
    } catch (error) {
      db.exec('ROLLBACK')
      db.close()
      throw error
    }
  }
  return {
    all(sql, ...values) { return db.prepare(sql).all(...values) },
    get(sql, ...values) { return db.prepare(sql).get(...values) },
    run(sql, ...values) { return db.prepare(sql).run(...values) },
    tx(work) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const value = work()
        db.exec('COMMIT')
        return value
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    close() { db.close() }
  }
}
