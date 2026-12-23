const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/db');
const { createFeed } = require('../src/feed');
const now = Date.parse('2026-12-10T00:00:00Z');
const HOUR = 36e5;
function setup(t, collectedAgoMs) {
  const db = openDb(':memory:'); t.after(() => db.close());
  const add = (id, ageMs) => db.prepare('INSERT INTO videos(id,channel_id,channel_name,title,duration_sec,published_at,made_for_kids,embeddable,fetched_at,fixture,tags) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, 'default', 'default', '흉가 체험', 600, new Date(now).toISOString(), 0, 1, new Date(now - ageMs).toISOString(), 0, '["흉가체험"]');
  add('fresh01', HOUR); add('old0001', 20 * 24 * HOUR); // pushed out of the latest uploads, kept in DB for 30 days
  if (collectedAgoMs !== null) db.prepare("INSERT INTO app_state(key,value) VALUES('full_collection_at',?)").run(new Date(now - collectedAgoMs).toISOString());
  return createFeed({ db, defaultChannels: ['default'], fixture: false, now: () => now });
}
test('recent successful collection is not stale even when old videos remain cached', t => {
  const r = setup(t, 2 * HOUR).feedFor({});
  assert.equal(r.videos.length, 2);
  assert.equal(r.stale, false);
  assert.equal(r.fetchedAt, new Date(now - 2 * HOUR).toISOString());
});
test('a 26 hour old collection is not stale (daily schedule gap)', t => {
  assert.equal(setup(t, 26 * HOUR).feedFor({}).stale, false);
});
test('collection older than 30 hours is stale', t => {
  const r = setup(t, 31 * HOUR).feedFor({});
  assert.equal(r.stale, true);
  assert.equal(r.fetchedAt, new Date(now - 31 * HOUR).toISOString());
});
test('no collection record is stale with null fetchedAt', t => {
  const r = setup(t, null).feedFor({});
  assert.equal(r.stale, true);
  assert.equal(r.fetchedAt, null);
});

test('exactly 30 hours is stale even on an empty page', t => {
  const r = setup(t, 30 * HOUR).feedFor({offset: 100});
  assert.equal(r.stale, true);
  assert.equal(r.fetchedAt, new Date(now - 30 * HOUR).toISOString());
});
