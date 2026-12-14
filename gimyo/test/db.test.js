const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { openDb, kstDate } = require('../src/db');

test('memory database creates all tables and enables foreign keys', t => {
  const db = openDb(':memory:'); t.after(() => db.close());
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
  for (const name of ['users','sessions','user_channels','bookmarks','picks','daily_pair_sets','gimyo_comments','comment_recs','reports','videos','yt_comments','channels','audit_log']) assert.ok(names.includes(name), name);
  assert.equal(names.includes('daily_pairs'),false);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
});
test('duplicate recommendations and reports are constrained; account deletion cascades', t => {
  const db = openDb(':memory:'); t.after(() => db.close());
  db.exec("INSERT INTO users(id,email) VALUES(1,'test@example.test'); INSERT INTO gimyo_comments(id,user_id,video_id,text) VALUES(1,1,'video01','text');");
  for (const table of ['comment_recs', 'reports']) {
    db.prepare(`INSERT INTO ${table}(comment_id,user_id) VALUES(1,1)`).run();
    assert.throws(() => db.prepare(`INSERT INTO ${table}(comment_id,user_id) VALUES(1,1)`).run(), /UNIQUE/);
  }
  assert.throws(() => db.prepare('INSERT INTO comment_recs(comment_id,user_id) VALUES(1,999)').run(), /FOREIGN KEY/);
  db.exec('DELETE FROM users WHERE id=1');
  for (const table of ['gimyo_comments', 'comment_recs', 'reports']) assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, 0);
});
test('file database creates parents, uses WAL and can reopen', t => {
  const dir = mkdtempSync(join(tmpdir(), 'gimyo-db-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'nested', 'test.db');
  let db = openDb(file);
  try { assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal'); db.exec("INSERT INTO users(email) VALUES('persist@example.test')"); } finally { db.close(); }
  db = openDb(file);
  try { assert.equal(db.prepare('SELECT count(*) AS n FROM users').get().n, 1); } finally { db.close(); }
});
test('KST date crosses midnight at 15:00 UTC', () => {
  assert.equal(kstDate(new Date('2026-11-30T15:30:00Z')), '2026-12-01');
  assert.equal(kstDate(new Date('2026-11-30T14:59:59Z')), '2026-11-30');
});

test('S2 new user and comment IDs are never reused after deleting the highest row',t=>{
  const db=openDb(':memory:');t.after(()=>db.close());
  const first=db.prepare("INSERT INTO users(email) VALUES('first@test.test') RETURNING id").get().id;
  const comment=db.prepare("INSERT INTO gimyo_comments(user_id,video_id,text) VALUES(?,'video00','first') RETURNING id").get(first).id;
  db.prepare('DELETE FROM users WHERE id=?').run(first);
  const next=db.prepare("INSERT INTO users(email) VALUES('next@test.test') RETURNING id").get().id;
  const nextComment=db.prepare("INSERT INTO gimyo_comments(user_id,video_id,text) VALUES(?,'video00','next') RETURNING id").get(next).id;
  assert.ok(next>first);assert.ok(nextComment>comment);
});
test('legacy comments table gains hidden_by without losing rows and reopening is idempotent',t=>{
  const {DatabaseSync}=require('node:sqlite');
  const dir=mkdtempSync(join(tmpdir(),'gimyo-migration-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'legacy.db');const old=new DatabaseSync(file);
  old.exec("CREATE TABLE gimyo_comments(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL,video_id TEXT NOT NULL,text TEXT NOT NULL,hidden INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT '2026-12-01T00:00:00Z'); INSERT INTO gimyo_comments(id,user_id,video_id,text) VALUES(1,1,'video00','preserve')");old.close();
  for(let i=0;i<2;i++) {
    const db=openDb(file);
    try {
      assert.deepEqual(db.prepare('SELECT * FROM app_state').all(),[]);
      assert.ok(db.prepare('PRAGMA table_info(gimyo_comments)').all().some(c=>c.name==='hidden_by'));
      assert.equal(db.prepare('SELECT text,hidden_by FROM gimyo_comments WHERE id=1').get().text,'preserve');
      assert.equal(db.prepare('SELECT hidden_by FROM gimyo_comments WHERE id=1').get().hidden_by,null);
      assert.throws(()=>db.exec("UPDATE gimyo_comments SET hidden_by='invalid'"),/CHECK/);
    } finally {db.close();}
  }
});
