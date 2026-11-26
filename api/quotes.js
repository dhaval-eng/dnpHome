import { getSql } from '../lib/db.js';

async function ensureTable(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS quotes (
      id SERIAL PRIMARY KEY,
      text TEXT NOT NULL,
      author TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
}

export default async function handler(req, res, sql) {
  if (!sql) {
    try {
      sql = getSql();
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }
  await ensureTable(sql);

  if (req.method === 'GET') {
    const rows = await sql`
      SELECT id, text, author, created_at
      FROM quotes
      ORDER BY created_at DESC, id DESC
    `;
    return res.status(200).json(rows);
  }

  if (req.method === 'POST') {
    const { text, author } = req.body || {};
    const trimmedText = (text || '').trim();
    const trimmedAuthor = (author || '').trim();

    if (!trimmedText) {
      return res.status(400).json({ error: 'text is required' });
    }

    // Duplicate check ignores case, punctuation, and spacing, so the same
    // quote with different quote marks or a trailing period still matches.
    const normalized = trimmedText.toLowerCase().replace(/[^a-z0-9]/g, '');
    const existing = await sql`
      SELECT id FROM quotes
      WHERE regexp_replace(lower(text), '[^a-z0-9]', '', 'g') = ${normalized}
      LIMIT 1
    `;
    if (existing.length > 0) {
      return res.status(409).json({ error: 'That quote is already in your list.' });
    }

    const rows = await sql`
      INSERT INTO quotes (text, author)
      VALUES (${trimmedText}, ${trimmedAuthor || null})
      RETURNING id, text, author, created_at
    `;
    return res.status(201).json(rows[0]);
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).end('Method Not Allowed');
}
