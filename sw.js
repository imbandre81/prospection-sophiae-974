// Service worker : permet à l'application de fonctionner HORS CONNEXION.
// Il garde une copie des fichiers de l'application (code, styles, annuaire
// public, bibliothèques) dans le cache du navigateur.
// Il ne voit et ne stocke AUCUNE donnée saisie : celles-ci restent dans IndexedDB.
//
// VERSION et FICHIERS sont remplis automatiquement par :
//   node scripts/preparer-version.mjs

const VERSION = '3116c3a24650';
const FICHIERS = [
  './',
  'css/styles.css',
  'data/annuaire.json',
  'icones/apple-touch-icon.png',
  'icones/icone-192.png',
  'icones/icone-512.png',
  'icones/icone-masquable-512.png',
  'index.html',
  'js/actions.js',
  'js/app.js',
  'js/contacts.js',
  'js/db.js',
  'js/etablissements.js',
  'js/exports.js',
  'js/onglet-annuaire.js',
  'js/onglet-projets.js',
  'js/onglet-suivi.js',
  'js/projets.js',
  'js/pwa.js',
  'js/reglages.js',
  'js/ui.js',
  'manifest.webmanifest',
  'vendor/jspdf.plugin.autotable.min.js',
  'vendor/jspdf.umd.min.js',
  'vendor/write-excel-file.min.js',
];
const CACHE = `prospection-sophiae-${VERSION}`;

self.addEventListener('install', (ev) => {
  // Tout ou rien : si un fichier manque, l'ancienne version reste en place.
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil((async () => {
    for (const nom of await caches.keys()) {
      if (nom.startsWith('prospection-sophiae-') && nom !== CACHE) await caches.delete(nom);
    }
    await self.clients.claim();
  })());
});

// La page demande d'installer la nouvelle version (bouton « Mettre à jour »).
self.addEventListener('message', (ev) => {
  if (ev.data === 'mettre-a-jour') self.skipWaiting();
  if (ev.data === 'version') ev.source?.postMessage({ version: VERSION });
});

self.addEventListener('fetch', (ev) => {
  const requete = ev.request;
  const url = new URL(requete.url);
  if (requete.method !== 'GET' || url.origin !== self.location.origin) return;
  ev.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Ouverture de l'application (y compris avec #suivi, #projets…) : la page mise en cache.
    if (requete.mode === 'navigate') {
      return (await cache.match('./')) ?? (await cache.match('index.html')) ?? fetch(requete);
    }
    const enCache = await cache.match(requete, { ignoreSearch: true });
    return enCache ?? fetch(requete);
  })());
});
