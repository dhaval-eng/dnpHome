import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/quote-of-the-day.js';
import { createFakeSql, createMockRes } from './helpers.js';

function fakeSqlWithCache(cache) {
  return createFakeSql([
    { match: (t) => t.includes('CREATE TABLE'), result: [] },
    { match: (t) => t.includes('SELECT text, author FROM quote_of_the_day'), result: () => cache.slice() },
    {
      match: (t) => t.includes('INSERT INTO quote_of_the_day'),
      result: (values) => {
        cache.push({ text: values[1], author: values[2] });
        return [];
      },
    },
  ]);
}

function fakeFetch(payload) {
  const calls = [];
  const impl = async (url) => {
    calls.push(url);
    return { json: async () => payload };
  };
  impl.calls = calls;
  return impl;
}

const req = { method: 'GET', headers: {} };

test('fetches from ZenQuotes and caches when nothing is cached for today', async () => {
  const cache = [];
  const fetchImpl = fakeFetch([{ q: 'Stay hungry.', a: 'Steve Jobs' }]);
  const res = createMockRes();

  await handler(req, res, fakeSqlWithCache(cache), fetchImpl);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { text: 'Stay hungry.', author: 'Steve Jobs' });
  assert.equal(fetchImpl.calls.length, 1);
  assert.equal(cache.length, 1);
});

test('serves the cached quote without calling ZenQuotes again', async () => {
  const cache = [{ text: 'Cached quote.', author: 'Someone' }];
  const fetchImpl = fakeFetch([{ q: 'Fresh quote.', a: 'Other' }]);
  const res = createMockRes();

  await handler(req, res, fakeSqlWithCache(cache), fetchImpl);

  assert.equal(res.body.text, 'Cached quote.');
  assert.equal(fetchImpl.calls.length, 0);
});

test('falls back to "Unknown" when ZenQuotes gives no author', async () => {
  const res = createMockRes();
  await handler(req, res, fakeSqlWithCache([]), fakeFetch([{ q: 'Anonymous wisdom.', a: '' }]));
  assert.equal(res.body.author, 'Unknown');
});

test('does not cache or show ZenQuotes rate-limit notices', async () => {
  const cache = [];
  const res = createMockRes();
  await handler(
    req,
    res,
    fakeSqlWithCache(cache),
    fakeFetch([{ q: 'Too many requests. Obtain an auth key for unlimited access.', a: 'zenquotes.io' }])
  );
  assert.equal(res.statusCode, 502);
  assert.equal(cache.length, 0);
});

test('returns 502 when ZenQuotes is unreachable', async () => {
  const res = createMockRes();
  const failingFetch = async () => {
    throw new Error('network down');
  };
  await handler(req, res, fakeSqlWithCache([]), failingFetch);
  assert.equal(res.statusCode, 502);
});

test('a non-GET method returns 405', async () => {
  const res = createMockRes();
  await handler({ method: 'POST', headers: {} }, res, fakeSqlWithCache([]), fakeFetch([]));
  assert.equal(res.statusCode, 405);
});
