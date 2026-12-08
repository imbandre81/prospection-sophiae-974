// Stockage local (IndexedDB) : toutes les données saisies restent sur l'appareil.
//
// Magasins (« stores ») :
//  - fiches    : ce que l'utilisatrice ajoute ou modifie sur un établissement
//                (clé = uai). L'annuaire officiel n'est JAMAIS recopié ici :
//                on ne garde que les différences, pour qu'une mise à jour de
//                l'annuaire n'écrase rien.
//  - actions, projets, formateurs : utilisés aux étapes suivantes.
//  - reglages  : petites valeurs diverses (clé = nom du réglage).

const NOM_BASE = 'prospection-sophiae-reunion';
const VERSION = 1;

let promesseBase = null;

export function ouvrirBase() {
  if (promesseBase) return promesseBase;
  promesseBase = new Promise((resoudre, rejeter) => {
    const requete = indexedDB.open(NOM_BASE, VERSION);
    requete.onupgradeneeded = () => {
      const db = requete.result;
      if (!db.objectStoreNames.contains('fiches')) db.createObjectStore('fiches', { keyPath: 'uai' });
      if (!db.objectStoreNames.contains('actions')) {
        const s = db.createObjectStore('actions', { keyPath: 'id' });
        s.createIndex('uai', 'uai');
      }
      if (!db.objectStoreNames.contains('projets')) db.createObjectStore('projets', { keyPath: 'uai' });
      if (!db.objectStoreNames.contains('formateurs')) db.createObjectStore('formateurs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('reglages')) db.createObjectStore('reglages');
    };
    requete.onsuccess = () => resoudre(requete.result);
    requete.onerror = () => rejeter(requete.error);
    requete.onblocked = () => rejeter(new Error("La base est ouverte dans un autre onglet : fermez-le puis rechargez la page."));
  });
  return promesseBase;
}

function enPromesse(requete) {
  return new Promise((resoudre, rejeter) => {
    requete.onsuccess = () => resoudre(requete.result);
    requete.onerror = () => rejeter(requete.error);
  });
}

async function magasin(nom, mode = 'readonly') {
  const db = await ouvrirBase();
  return db.transaction(nom, mode).objectStore(nom);
}

export async function lireTout(nom) {
  return enPromesse((await magasin(nom)).getAll());
}

export async function lire(nom, cle) {
  return enPromesse((await magasin(nom)).get(cle));
}

export async function enregistrer(nom, valeur, cle) {
  const s = await magasin(nom, 'readwrite');
  return enPromesse(cle === undefined ? s.put(valeur) : s.put(valeur, cle));
}

export async function supprimer(nom, cle) {
  return enPromesse((await magasin(nom, 'readwrite')).delete(cle));
}

// Demande au navigateur de ne pas effacer les données en cas de manque de place.
export async function demanderStockagePersistant() {
  try {
    if (!navigator.storage?.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}

export const MAGASINS = ['fiches', 'actions', 'projets', 'formateurs', 'reglages'];

// Copie complète de toutes les données (pour la sauvegarde).
export async function toutLire() {
  const db = await ouvrirBase();
  const tx = db.transaction(MAGASINS, 'readonly');
  const resultat = {};
  await Promise.all(MAGASINS.map(async (nom) => {
    const s = tx.objectStore(nom);
    if (nom === 'reglages') {
      const [cles, valeurs] = await Promise.all([enPromesse(s.getAllKeys()), enPromesse(s.getAll())]);
      resultat[nom] = cles.map((cle, i) => ({ cle, valeur: valeurs[i] }));
    } else {
      resultat[nom] = await enPromesse(s.getAll());
    }
  }));
  return resultat;
}

// Remplace TOUTES les données par celles d'une sauvegarde, en une seule opération
// (si quelque chose échoue, rien n'est modifié).
export async function toutRemplacer(donnees) {
  const db = await ouvrirBase();
  await new Promise((resoudre, rejeter) => {
    const tx = db.transaction(MAGASINS, 'readwrite');
    tx.oncomplete = resoudre;
    tx.onerror = () => rejeter(tx.error);
    tx.onabort = () => rejeter(tx.error ?? new Error('Restauration annulée'));
    for (const nom of MAGASINS) {
      const s = tx.objectStore(nom);
      s.clear();
      for (const element of donnees[nom] ?? []) {
        if (nom === 'reglages') s.put(element.valeur, element.cle);
        else s.put(element);
      }
    }
  });
}

// Efface toutes les données saisies sur cet appareil.
export async function toutEffacer() {
  await toutRemplacer({});
}
