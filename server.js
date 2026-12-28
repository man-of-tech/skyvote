// SkyVote : la salle vote depuis son téléphone, les résultats bougent en direct sur l'écran.
const http = require('node:http');
const os = require('node:os');
const { randomUUID, timingSafeEqual, createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const QRCode = require('qrcode');
const theme = require('./theme');
const d = require('./donnees');

const port = Number(process.env.PORT || 3000);
const demarre = Date.now();
const page = (nom) => readFileSync(join(__dirname, 'public', nom), 'utf8');
const PAGES = { '/': page('vote.html'), '/ecran': page('ecran.html'), '/regie': page('regie.html') };

const json = (res, code, corps, entetes = {}) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...entetes });
  res.end(JSON.stringify(corps));
};
const log = (msg) => console.log(`[${theme.version}] [${os.hostname().slice(0, 12)}] ${msg}`);
const sha = (s) => createHash('sha256').update(String(s)).digest();
/** La régie n'existe que si la variable secrète CODE_REGIE est réglée dans la console. */
function regie(req) {
  if (!process.env.CODE_REGIE) return false;
  let code = '';
  try { code = decodeURIComponent(req.headers['x-code-regie'] ?? ''); } catch { return false; }
  return timingSafeEqual(sha(code), sha(process.env.CODE_REGIE));
}

async function lire(req) {
  let brut = '';
  for await (const bout of req) {
    brut += bout;
    if (brut.length > 2000) throw Object.assign(new Error('requête trop longue'), { code: 413 });
  }
  try { return JSON.parse(brut || '{}'); } catch { throw Object.assign(new Error('JSON invalide'), { code: 400 }); }
}

let chargeEnCours = false;
/** Occupe le processeur par petites tranches, pour que l'application réponde encore. */
function charger(secondes) {
  if (chargeEnCours) return;
  chargeEnCours = true;
  const fin = Date.now() + secondes * 1000;
  const tour = () => {
    const pause = Date.now() + 80;
    while (Date.now() < pause) Math.sqrt(Math.random());
    if (Date.now() < fin) setTimeout(tour, 15);
    else { chargeEnCours = false; log('charge terminée'); }
  };
  tour();
}

const serveur = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/sante') return json(res, 500, { etat: 'panne volontaire', version: theme.version });
    if (req.method === 'GET' && PAGES[url.pathname]) {
      if (url.pathname !== '/regie') await d.vue();
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin',
        'content-security-policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      });
      return res.end(PAGES[url.pathname]);
    }
    if (req.method === 'GET' && url.pathname === '/qr.svg') {
      const adresse = `https://${String(req.headers['x-forwarded-host'] ?? req.headers.host).replace(/[^\w.:-]/g, '')}/`;
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'x-content-type-options': 'nosniff' });
      return res.end(await QRCode.toString(adresse, { type: 'svg', margin: 1 }));
    }
    if (req.method === 'GET' && url.pathname === '/api/etat') {
      return json(res, 200, {
        titre: process.env.TITRE || 'Quelle fonction de Skycloud vous servirait en premier ?',
        choix: d.CHOIX, votes: await d.resultats(), vues: await d.vues(), version: theme.version, couleur: theme.couleur,
        instance: os.hostname().slice(0, 12), depuis: Math.round((Date.now() - demarre) / 1000),
        briques: { postgresql: Boolean(process.env.DATABASE_URL), redis: Boolean(process.env.REDIS_URL), stockage: d.s3Pret(), regie: Boolean(process.env.CODE_REGIE) },
      });
    }
    if (req.method === 'POST' && url.pathname === '/api/vote') {
      const { choix } = await lire(req);
      if (!Number.isInteger(choix) || choix < 0 || choix >= d.CHOIX.length) return json(res, 422, { erreur: 'choix inconnu' });
      const connu = /(?:^|; )votant=([0-9a-f-]{36})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
      const votant = connu ?? randomUUID();
      await d.voter(votant, choix);
      log(`vote reçu : ${d.CHOIX[choix]}`);
      return json(res, 200, { ok: true }, connu ? {} : { 'set-cookie': `votant=${votant}; Path=/; Max-Age=86400; HttpOnly; SameSite=Lax${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}` });
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/regie/')) {
      if (!regie(req)) return json(res, 403, { erreur: process.env.CODE_REGIE ? 'code refusé' : 'ajoutez la variable CODE_REGIE' });
      const action = url.pathname.slice('/api/regie/'.length);
      if (action === 'charge') { log('charge processeur pendant 60 s'); charger(60); return json(res, 200, { message: 'Processeur occupé pendant 60 secondes' }); }
      if (action === 'erreur') throw new Error('erreur volontaire demandée par la régie');
      if (action === 'export') {
        const nom = await d.deposer(`exports/votes-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`, d.csv(await d.resultats()));
        if (nom) log(`fichier déposé : ${nom}`);
        return nom ? json(res, 200, { message: `Fichier déposé : ${nom}` }) : json(res, 409, { erreur: 'créez d’abord un stockage dans le projet, puis redéployez' });
      }
      if (action === 'vider') { await d.vider(); log('votes remis à zéro'); return json(res, 200, { message: 'Votes remis à zéro' }); }
    }
    json(res, 404, { erreur: 'introuvable' });
  } catch (err) {
    if (err.code === 413 || err.code === 400) return json(res, err.code, { erreur: err.message });
    console.error(`ERREUR [${theme.version}] ${req.method} ${url.pathname} : ${err.message}`);
    json(res, 500, { erreur: 'erreur interne' });
  }
});
serveur.listen(port, '0.0.0.0', () => log(`SkyVote écoute sur le port ${port}`));

// Arrêt propre : l'ancienne version finit ses réponses pendant que la nouvelle prend le trafic.
process.on('SIGTERM', () => {
  log('arrêt demandé');
  serveur.close(() => d.fermer().finally(() => process.exit(0)));
  serveur.closeIdleConnections();
  setTimeout(() => process.exit(0), 8000).unref();
});
