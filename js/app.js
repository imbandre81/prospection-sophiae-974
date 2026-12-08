// Point d'entrée de l'application : onglets, réglages, démarrage.

import { demanderStockagePersistant } from './db.js';
import { chargerAnnuaire, listerEtablissements } from './etablissements.js';
import { initialiserAnnuaire, rafraichirAnnuaire } from './onglet-annuaire.js';
import { initialiserSuivi, rafraichirSuivi, nombreEnRetard } from './onglet-suivi.js';
import { listerProjets } from './actions.js';
import { initialiserProjets, rafraichirProjets } from './onglet-projets.js';
import { initialiserReglages, majBandeaux } from './reglages.js';
import { echapper, signalerChangement } from './ui.js';
import { initialiserPwa } from './pwa.js';

const ONGLETS = ['annuaire', 'suivi', 'projets'];

function afficherOnglet(nom) {
  if (!ONGLETS.includes(nom)) nom = 'annuaire';
  document.querySelectorAll('[role="tab"]').forEach((b) => {
    const actif = b.dataset.onglet === nom;
    b.setAttribute('aria-selected', String(actif));
    b.tabIndex = actif ? 0 : -1;
  });
  document.querySelectorAll('[role="tabpanel"]').forEach((p) => { p.hidden = p.id !== `panneau-${nom}`; });
  if (location.hash !== `#${nom}`) history.replaceState(null, '', `#${nom}`);
}

// Compteurs sur les onglets.
async function majCompteurs() {
  const liste = await listerEtablissements();
  const suivis = liste.filter((e) => e.suivi);
  const retard = nombreEnRetard();
  document.getElementById('compteur-suivi').textContent = suivis.length || '';
  const alerte = document.getElementById('alerte-retard');
  alerte.textContent = retard ? `${retard} en retard` : '';
  alerte.hidden = !retard;

  const projets = await listerProjets();
  document.getElementById('compteur-projets').textContent = projets.length || '';
}

// Quand un onglet modifie des données, les autres se mettent à jour.
let majEnCours = Promise.resolve();
function toutRafraichir() {
  majEnCours = majEnCours.then(async () => {
    await rafraichirAnnuaire();
    await rafraichirSuivi();
    await rafraichirProjets();
    await majCompteurs();
    await majBandeaux();
  }).catch(console.error);
  return majEnCours;
}

async function demarrer() {
  document.querySelectorAll('[role="tab"]').forEach((b) => b.addEventListener('click', () => afficherOnglet(b.dataset.onglet)));
  window.addEventListener('hashchange', () => afficherOnglet(location.hash.slice(1)));
  afficherOnglet(location.hash.slice(1));

  try {
    await chargerAnnuaire();
    await initialiserReglages();
    await initialiserAnnuaire(document.getElementById('panneau-annuaire'), signalerChangement);
    await initialiserSuivi(document.getElementById('panneau-suivi'));
    await initialiserProjets(document.getElementById('panneau-projets'));
    await majCompteurs();
    document.addEventListener('donnees-modifiees', toutRafraichir);
  } catch (erreur) {
    document.getElementById('panneau-annuaire').innerHTML =
      `<p class="avertissement">Un problème empêche le chargement : ${echapper(erreur.message)}</p>`;
    console.error(erreur);
  }
  demanderStockagePersistant();
  initialiserPwa();
}

demarrer();
