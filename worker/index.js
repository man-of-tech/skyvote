// Tâche de fond, sans port ni adresse publique. Le compteur est gardé sur le disque /data : il continue après un
// redéploiement, ce qui montre que le disque est persistant.
const { mkdirSync, readFileSync, renameSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const dossier = process.env.DOSSIER || '/data';
const fichier = join(dossier, 'passages.txt');
mkdirSync(dossier, { recursive: true });

const lire = () => { try { return Number(readFileSync(fichier, 'utf8')) || 0; } catch { return 0; } };
console.log(`veilleur démarré, ${lire()} passage(s) déjà sur le disque`);

function passage() {
  const n = lire() + 1;
  writeFileSync(`${fichier}.tmp`, String(n));
  renameSync(`${fichier}.tmp`, fichier);
  console.log(`passage ${n} enregistré sur ${fichier}`);
}
passage();
const minuteur = setInterval(passage, 15_000);
process.on('SIGTERM', () => { clearInterval(minuteur); console.log('veilleur arrêté'); process.exit(0); });
