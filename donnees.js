// Accès aux données. Chaque brique est facultative : l'application démarre sans rien, puis utilise PostgreSQL,
// Redis et le stockage S3 dès que Skycloud ajoute leurs variables (DATABASE_URL, REDIS_URL, S3_*).
const CHOIX = ['Déployer depuis GitHub', 'Marketplace', 'Créer avec l’IA', 'Facturation en FCFA'];

const e = process.env;
const memoire = new Map();
let pool = null;
let redis = null;
let pret = null;

function base() {
  if (!e.DATABASE_URL) return null;
  if (!pool) {
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: e.DATABASE_URL, max: 4, connectionTimeoutMillis: 3000 });
    pool.on('error', (err) => console.error('PostgreSQL :', err.message));
  }
  // Table créée au premier accès ; un échec est retenté à l'appel suivant.
  pret ??= pool.query('CREATE TABLE IF NOT EXISTS votes (votant text PRIMARY KEY, choix int NOT NULL, vote_le timestamptz NOT NULL DEFAULT now())')
    .catch((err) => { pret = null; throw err; });
  return pret.then(() => pool);
}

async function cache() {
  if (!e.REDIS_URL) return null;
  if (!redis) {
    const { createClient } = require('redis');
    redis = createClient({ url: e.REDIS_URL, socket: { connectTimeout: 3000 } });
    redis.on('error', (err) => console.error('Redis :', err.message));
    redis.connect().catch(() => {});
  }
  return redis.isReady ? redis : null;
}

async function voter(votant, choix) {
  const db = await base();
  if (db) {
    await db.query('INSERT INTO votes (votant, choix) VALUES ($1, $2) ON CONFLICT (votant) DO UPDATE SET choix = $2, vote_le = now()', [votant, choix]);
  } else memoire.set(votant, choix);
}

async function resultats() {
  const total = CHOIX.map(() => 0);
  const db = await base();
  if (db) {
    const r = await db.query('SELECT choix, count(*)::int AS n FROM votes GROUP BY choix');
    for (const { choix, n } of r.rows) if (choix in total) total[choix] = n;
  } else for (const c of memoire.values()) total[c] += 1;
  return total;
}

async function vider() {
  const db = await base();
  if (db) await db.query('DELETE FROM votes');
  else memoire.clear();
}

/** Compteur de pages vues, partagé entre toutes les instances quand Redis est là. */
let vuesLocales = 0;
async function vue() {
  vuesLocales += 1;
  const r = await cache();
  if (r) await r.incr('skyvote:vues').catch((err) => console.error('Redis :', err.message));
}
async function vues() {
  const r = await cache();
  const n = r ? await r.get('skyvote:vues').catch(() => null) : null;
  return n === null ? vuesLocales : Number(n);
}

const s3Pret = () => Boolean(e.S3_ENDPOINT && e.S3_BUCKET && e.S3_ACCESS_KEY_ID && e.S3_SECRET_ACCESS_KEY);
async function deposer(nom, contenu) {
  if (!s3Pret()) return null;
  const { AwsClient } = require('aws4fetch');
  const s3 = new AwsClient({ accessKeyId: e.S3_ACCESS_KEY_ID, secretAccessKey: e.S3_SECRET_ACCESS_KEY, region: e.S3_REGION || 'us-east-1', service: 's3' });
  const url = `${e.S3_ENDPOINT.replace(/\/$/, '')}/${e.S3_BUCKET}/${nom}`;
  const r = await s3.fetch(url, { method: 'PUT', body: contenu, headers: { 'content-type': 'text/csv; charset=utf-8' } });
  if (!r.ok) throw new Error(`stockage : réponse ${r.status}`);
  return nom;
}

const csv = (total) => 'choix;votes\n' + CHOIX.map((c, i) => `${c};${total[i]}`).join('\n') + '\n';

async function fermer() {
  await Promise.allSettled([pool?.end(), redis?.isOpen ? redis.quit() : null]);
}

module.exports = { CHOIX, voter, resultats, vider, vue, vues, deposer, csv, fermer, s3Pret };
