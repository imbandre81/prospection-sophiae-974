// Application installable et hors connexion (service worker sw.js).
// - enregistre le service worker (qui garde une copie de l'application) ;
// - affiche « Nouvelle version disponible » quand une mise à jour est en ligne ;
// - signale quand l'iPad n'a pas de connexion (l'application marche quand même).

let enregistrement = null;
let rechargementDemande = false;

export function estInstallee() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

export function horsConnexionDisponible() {
  return Boolean(navigator.serviceWorker?.controller);
}

// Version de l'application en cache (affichée dans Réglages).
export function versionApplication() {
  return new Promise((resoudre) => {
    const sw = navigator.serviceWorker?.controller;
    if (!sw) return resoudre(null);
    const canal = (ev) => { navigator.serviceWorker.removeEventListener('message', canal); resoudre(ev.data?.version ?? null); };
    navigator.serviceWorker.addEventListener('message', canal);
    sw.postMessage('version');
    setTimeout(() => resoudre(null), 1500);
  });
}

function afficherMiseAJour(nouveau) {
  const zone = document.getElementById('bandeau-maj');
  zone.innerHTML = `<div class="bandeau bandeau-info"><span>✨ Une nouvelle version de l'application est disponible. Vos données sont conservées.</span>
    <span class="fichier-boutons"><button type="button" class="bouton principal petit-bouton" id="bouton-maj">Mettre à jour</button></span></div>`;
  zone.hidden = false;
  zone.querySelector('#bouton-maj').addEventListener('click', () => {
    rechargementDemande = true;
    nouveau.postMessage('mettre-a-jour');
  });
}

function surveiller(reg) {
  if (reg.waiting && navigator.serviceWorker.controller) afficherMiseAJour(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const nouveau = reg.installing;
    nouveau?.addEventListener('statechange', () => {
      // Une version était déjà là : c'est une mise à jour (pas la première installation).
      if (nouveau.state === 'installed' && navigator.serviceWorker.controller) afficherMiseAJour(nouveau);
    });
  });
}

// Renvoie true si une nouvelle version a été trouvée (et téléchargée).
export async function verifierMiseAJour() {
  if (!enregistrement) return false;
  try { await enregistrement.update(); } catch { return false; }
  const nouveau = enregistrement.installing ?? enregistrement.waiting;
  if (!nouveau) return false;
  if (nouveau.state === 'installing') {
    await new Promise((resoudre) => nouveau.addEventListener('statechange', () => { if (nouveau.state !== 'installing') resoudre(); }));
  }
  return nouveau.state === 'installed' || nouveau.state === 'activating' || nouveau.state === 'activated';
}

function majConnexion() {
  const pastille = document.getElementById('hors-connexion');
  if (pastille) pastille.hidden = navigator.onLine;
}

export async function initialiserPwa() {
  window.addEventListener('online', majConnexion);
  window.addEventListener('offline', majConnexion);
  majConnexion();
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (rechargementDemande) location.reload();
  });
  try {
    enregistrement = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    surveiller(enregistrement);
    // Sur l'iPad, l'application installée est souvent reprise sans être rechargée :
    // on regarde s'il y a une nouvelle version à chaque retour sur l'application.
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') verifierMiseAJour(); });
  } catch (erreur) {
    console.warn('Mode hors connexion indisponible :', erreur.message);
  }
}
