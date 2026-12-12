/* =========================================================
   Database connection
   - DATABASE_URL set  -> real PostgreSQL server via `pg`
                          (Neon, Supabase, Render, Railway, local install…)
   - DATABASE_URL unset -> embedded PostgreSQL (PGlite) stored in ./data/pgdata,
                          so local development works with no install.
   Both run the same SQL, so nothing changes when you move to production.
========================================================= */
const fs = require("fs");
const path = require("path");
const seedProducts = require("./seed");

let driver = null;      // "postgres" | "pglite"
let pool = null;        // pg.Pool
let lite = null;        // PGlite instance
let connecting = null;  // shared promise so parallel requests connect once

function connect() {
  if (!connecting) connecting = open().catch(error => { connecting = null; throw error; });
  return connecting;
}

async function open() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require("pg");
    const url = process.env.DATABASE_URL;
    const isLocal = /localhost|127\.0\.0\.1/.test(url);
    pool = new Pool({
      connectionString: url,
      ssl: isLocal || process.env.PGSSL === "disable" ? false : { rejectUnauthorized: false },
      max: process.env.VERCEL ? 3 : 10
    });
    await pool.query("SELECT 1");
    driver = "postgres";
  } else {
    // On Vercel only /tmp is writable and it is wiped regularly — fine for a
    // preview, but set DATABASE_URL before taking real orders.
    if (process.env.VERCEL) console.warn("DATABASE_URL is not set: using a temporary database. Orders will NOT be kept.");
    const { PGlite } = require("@electric-sql/pglite");
    const dir = process.env.VERCEL ? "/tmp/pgdata" : path.join(__dirname, "..", "data", "pgdata");
    fs.mkdirSync(dir, { recursive: true });
    lite = new PGlite(dir);
    await lite.waitReady;
    driver = "pglite";
  }

  await migrate();
  await seed();
  return driver;
}

async function query(sql, params = []) {
  if (pool) return pool.query(sql, params);
  return lite.query(sql, params);
}

// Run fn inside a transaction. fn receives a { query } object.
async function transaction(fn) {
  if (pool) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn({ query: (sql, params = []) => client.query(sql, params) });
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  return lite.transaction(tx => fn({ query: (sql, params = []) => tx.query(sql, params) }));
}

async function migrate() {
  const schema = require("./schema");
  if (pool) await pool.query(schema);
  else await lite.exec(schema);
}

async function seed() {
  for (const p of seedProducts) {
    await query(
      `INSERT INTO products (slug, name, category, label, price, image, gallery, description, sizes, stock, featured_rank)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (slug) DO NOTHING`,
      [p.slug, p.name, p.category, p.label, p.price, p.image, p.gallery || [], p.description, p.sizes, p.stock, p.featured_rank]
    );
  }
}

async function ping() {
  const started = Date.now();
  await query("SELECT 1");
  return Date.now() - started;
}

async function close() {
  if (pool) await pool.end();
  if (lite) await lite.close();
}

module.exports = { connect, query, transaction, ping, close, get driver() { return driver; } };
