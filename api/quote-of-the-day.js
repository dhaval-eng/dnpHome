import { getSql } from '../lib/db.js';

const ZENQUOTES_TODAY_URL = 'https://zenquotes.io/api/today';

async function ensureTable(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS quote_of_the_day (
      day DATE PRIMARY KEY,
      text TEXT NOT NULL,
      author TEXT NOT NULL,
      fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
}

// ZenQuotes' free tier allows 5 requests per 30s, so the day's quote is fetched
// once and cached here; every visitor after that is served from Postgres.
export default async function handler(req, res, sql, fetchImpl = fetch) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).end('Method Not Allowed');
  }

  if (!sql) {
    try {
      sql = getSql();
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }
  await ensureTable(sql);

  // ZenQuotes rolls its daily quote over at midnight UTC.
  const today = new Date().toISOString().slice(0, 10);

  const cached = await sql`SELECT text, author FROM quote_of_the_day WHERE day = ${today}`;
  if (cached.length > 0) {
    return res.status(200).json(cached[0]);
  }

  let quote;
  try {
    const upstream = await fetchImpl(ZENQUOTES_TODAY_URL);
    const [first] = await upstream.json();
    quote = {
      text: (first?.q || '').trim(),
      author: (first?.a || '').trim() || 'Unknown',
    };
  } catch {
    return res.status(502).json({ error: 'Could not reach ZenQuotes' });
  }

  // When rate-limited, ZenQuotes returns a notice in the quote slot, credited
  // to "zenquotes.io" — never cache or show that as the day's quote.
  if (!quote.text || quote.author.toLowerCase() === 'zenquotes.io') {
    return res.status(502).json({ error: 'ZenQuotes did not return a quote' });
  }

  await sql`
    INSERT INTO quote_of_the_day (day, text, author)
    VALUES (${today}, ${quote.text}, ${quote.author})
    ON CONFLICT (day) DO NOTHING
  `;
  return res.status(200).json(quote);
}
