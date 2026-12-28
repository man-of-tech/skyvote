// Tâche planifiée : écrit le total des votes, et dépose un fichier CSV si le projet a un stockage.
const d = require('../donnees');

(async () => {
  const total = await d.resultats();
  console.log(`Bilan du ${new Date().toISOString()} : ${total.reduce((a, b) => a + b, 0)} vote(s)`);
  d.CHOIX.forEach((c, i) => console.log(`  ${String(total[i]).padStart(4)}  ${c}`));
  const nom = await d.deposer('bilans/dernier-bilan.csv', d.csv(total));
  console.log(nom ? `Fichier déposé : ${nom}` : 'Pas de stockage relié : rien à déposer.');
  await d.fermer();
})().catch((err) => { console.error(`Bilan en échec : ${err.message}`); process.exit(1); });
