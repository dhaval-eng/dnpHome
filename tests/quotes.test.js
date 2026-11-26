import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/quotes.js';
import { createFakeSql, createMockRes } from './helpers.js';

const normalize = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// Mirrors the SQL-side normalization so the duplicate check can be exercised
// against an in-memory list.
function fakeSqlWithRows(rows) {
  return createFakeSql([
    { match: (t) => t.includes('CREATE TABLE'), result: [] },
    {
      match: (t) => t.includes('SELECT id FROM quotes'),
      result: (values) => rows.filter((r) => normalize(r.text) === values[0]).map((r) => ({ id: r.id })),
    },
    {
      match: (t) => t.includes('INSERT INTO quotes'),
      result: (values) => {
        const row = { id: rows.length + 1, text: values[0], author: values[1], created_at: 'now' };
        rows.push(row);
        return [row];
      },
    },
  ]);
}

function post(body) {
  return { method: 'POST', body, headers: {}, query: {} };
}

test('POST adds a new quote with its author', async () => {
  const rows = [];
  const res = createMockRes();
  await handler(post({ text: 'Stay hungry.', author: 'Steve Jobs' }), res, fakeSqlWithRows(rows));
  assert.equal(res.statusCode, 201);
  assert.equal(rows[0].author, 'Steve Jobs');
});

test('POST rejects a duplicate, ignoring case, punctuation, and spacing', async () => {
  const rows = [{ id: 1, text: 'Stay hungry, stay foolish.', author: 'Steve Jobs' }];
  const res = createMockRes();
  await handler(post({ text: '"stay  hungry stay foolish"', author: 'Steve Jobs' }), res, fakeSqlWithRows(rows));
  assert.equal(res.statusCode, 409);
  assert.equal(rows.length, 1);
});

test('POST requires text', async () => {
  const res = createMockRes();
  await handler(post({ text: '   ' }), res, fakeSqlWithRows([]));
  assert.equal(res.statusCode, 400);
});
