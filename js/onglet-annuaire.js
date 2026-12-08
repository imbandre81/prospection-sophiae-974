// Onglet 1 — Annuaire des établissements.

import {
  TYPES, STATUTS, CHAMPS_MODIFIABLES,
  listerEtablissements, definirSuivi, modifierEtablissement,
  ajouterEtablissement, retablirOfficiel, supprimerEtablissementManuel,
} from './etablissements.js';
import { echapper, normaliser, comparerFr, message, ouvrirFenetre, fermerFenetre, confirmer } from './ui.js';
import { lireOppositions, cleContact } from './contacts.js';

let oppositions = new Set();
const chefOppose = (e) => Boolean(e.chef_nom) && oppositions.has(cleContact(e.uai, e.chef_nom));
const BADGE_OPPOSITION = '<span class="pastille alerte">s\'oppose à être contacté</span>';

const etat = {
  recherche: '',
  type: '',
  commune: '',
  statut: '', // '' = tous, 'non-suivi', 'suivi', ou un statut précis
  tri: null, // null = tri par défaut ; sinon { cle, sens: 1 | -1 }
};

let liste = [];
let racine = null;
let auChangement = () => {};

const LIBELLES = {
  nom: 'Nom',
  type: 'Type',
  sous_type: 'Type précis',
  commune: 'Commune',
  adresse: 'Adresse',
  code_postal: 'Code postal',
  telephone: 'Téléphone',
  mail: 'Mail',
  web: 'Site web',
  chef_nom: "Chef d'établissement",
  contrat: 'Type de contrat',
  statut: 'Statut commercial',
};

const CONTRATS_COURTS = {
  "CONTRAT D'ASSOCIATION TOUTES CLASSES": 'Association',
  'CONTRAT ASSOCIATION PARTIE DES CLASSES': 'Association (partielle)',
  'SOUS CONTRAT ETABLISSEMENT AGRICOLE': 'Agricole',
  'CONTRAT SIMPLE TOUTES CLASSES': 'Contrat simple',
  'HORS CONTRAT': 'Hors contrat',
  'SANS OBJET': 'Sans objet',
};

function contratCourt(c) {
  return CONTRATS_COURTS[c] ?? c ?? '';
}

export function classeStatut(statut) {
  return 'statut-' + normaliser(statut || 'non-suivi').replace(/[^a-z0-9]+/g, '-');
}

// ---------- Tri et filtres ----------

function triParDefaut(a, b) {
  const ia = TYPES.indexOf(a.type), ib = TYPES.indexOf(b.type);
  return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    || comparerFr(a.commune ?? '', b.commune ?? '')
    || comparerFr(a.nom ?? '', b.nom ?? '');
}

function valeurTri(e, cle) {
  if (cle === 'type') return String(TYPES.indexOf(e.type)).padStart(2, '0');
  if (cle === 'statut') return e.suivi ? String(STATUTS.indexOf(e.statut)).padStart(2, '0') : '99';
  return e[cle] ?? '';
}

function filtrer() {
  const mots = normaliser(etat.recherche).split(/\s+/).filter(Boolean);
  const resultat = liste.filter((e) => {
    if (etat.type && e.type !== etat.type) return false;
    if (etat.commune && e.commune !== etat.commune) return false;
    if (etat.statut === 'non-suivi' && e.suivi) return false;
    if (etat.statut === 'suivi' && !e.suivi) return false;
    if (etat.statut && !['suivi', 'non-suivi'].includes(etat.statut) && e.statut !== etat.statut) return false;
    if (mots.length) {
      const texte = normaliser([e.nom, e.sous_type, e.commune, e.adresse, e.code_postal, e.telephone, e.mail, e.chef_nom, e.uai, e.contrat].join(' '));
      if (!mots.every((m) => texte.includes(m))) return false;
    }
    return true;
  });
  if (etat.tri) {
    const { cle, sens } = etat.tri;
    resultat.sort((a, b) => sens * comparerFr(String(valeurTri(a, cle)), String(valeurTri(b, cle))) || triParDefaut(a, b));
  } else {
    resultat.sort(triParDefaut);
  }
  return resultat;
}

// ---------- Affichage ----------

const COLONNES = [
  { cle: 'suivi', titre: 'Suivre', triable: false, classe: 'col-suivre' },
  { cle: 'nom', titre: 'Nom', classe: 'col-nom' },
  { cle: 'type', titre: 'Type', classe: 'col-type' },
  { cle: 'commune', titre: 'Commune', classe: 'col-commune' },
  { cle: 'adresse', titre: 'Adresse', classe: 'col-adresse' },
  { cle: 'code_postal', titre: 'CP', classe: 'col-cp' },
  { cle: 'telephone', titre: 'Téléphone', classe: 'col-tel' },
  { cle: 'mail', titre: 'Mail', classe: 'col-mail' },
  { cle: 'chef_nom', titre: "Chef d'établ.", classe: 'col-chef' },
  { cle: 'contrat', titre: 'Contrat', classe: 'col-contrat' },
  { cle: 'statut', titre: 'Statut', classe: 'col-statut' },
];

function optionsHtml(valeurs, choisie, libelleTous) {
  return `<option value="">${echapper(libelleTous)}</option>` +
    valeurs.map((v) => `<option value="${echapper(v)}"${v === choisie ? ' selected' : ''}>${echapper(v)}</option>`).join('');
}

function construireSquelette() {
  racine.innerHTML = `
    <div class="barre-outils">
      <input type="search" id="annuaire-recherche" class="champ-recherche" placeholder="Rechercher (nom, commune, chef, téléphone…)" autocomplete="off">
      <button type="button" class="bouton principal" id="annuaire-ajouter">＋ Ajouter un établissement</button>
    </div>
    <div class="barre-filtres">
      <label>Type <select id="filtre-type"></select></label>
      <label>Commune <select id="filtre-commune"></select></label>
      <label>Statut <select id="filtre-statut"></select></label>
      <button type="button" class="bouton secondaire" id="filtres-effacer">Tout afficher</button>
    </div>
    <p class="compteur" id="annuaire-compteur" aria-live="polite"></p>
    <div class="tableau-conteneur">
      <table class="tableau" id="annuaire-tableau">
        <thead><tr></tr></thead>
        <tbody></tbody>
      </table>
    </div>
    <p class="vide" id="annuaire-vide" hidden>Aucun établissement ne correspond à la recherche.</p>`;

  const recherche = racine.querySelector('#annuaire-recherche');
  recherche.addEventListener('input', () => { etat.recherche = recherche.value; afficherLignes(); });
  racine.querySelector('#filtre-type').addEventListener('change', (ev) => { etat.type = ev.target.value; afficherLignes(); });
  racine.querySelector('#filtre-commune').addEventListener('change', (ev) => { etat.commune = ev.target.value; afficherLignes(); });
  racine.querySelector('#filtre-statut').addEventListener('change', (ev) => { etat.statut = ev.target.value; afficherLignes(); });
  racine.querySelector('#filtres-effacer').addEventListener('click', () => {
    Object.assign(etat, { recherche: '', type: '', commune: '', statut: '', tri: null });
    recherche.value = '';
    afficherFiltres();
    afficherLignes();
  });
  racine.querySelector('#annuaire-ajouter').addEventListener('click', () => ouvrirFormulaire(null));

  const tbody = racine.querySelector('tbody');
  tbody.addEventListener('change', async (ev) => {
    const caseSuivre = ev.target.closest('input[data-suivre]');
    if (!caseSuivre) return;
    await basculerSuivi(caseSuivre.dataset.suivre, caseSuivre.checked, caseSuivre);
  });
  tbody.addEventListener('click', (ev) => {
    if (ev.target.closest('input, a, label')) return;
    const ligne = ev.target.closest('tr[data-uai]');
    if (ligne) ouvrirFiche(ligne.dataset.uai);
  });
  tbody.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.target.tagName !== 'TR') return;
    ouvrirFiche(ev.target.dataset.uai);
  });
}

function afficherFiltres() {
  const communes = [...new Set(liste.map((e) => e.commune).filter(Boolean))].sort(comparerFr);
  const types = [...TYPES, ...new Set(liste.map((e) => e.type).filter((t) => t && !TYPES.includes(t)))];
  racine.querySelector('#filtre-type').innerHTML = optionsHtml(types, etat.type, 'Tous');
  racine.querySelector('#filtre-commune').innerHTML = optionsHtml(communes, etat.commune, 'Toutes');
  racine.querySelector('#filtre-statut').innerHTML =
    `<option value="">Tous</option>
     <option value="non-suivi"${etat.statut === 'non-suivi' ? ' selected' : ''}>Non suivis</option>
     <option value="suivi"${etat.statut === 'suivi' ? ' selected' : ''}>Suivis (tous statuts)</option>` +
    STATUTS.map((s) => `<option value="${echapper(s)}"${s === etat.statut ? ' selected' : ''}>${echapper(s)}</option>`).join('');
}

function afficherEntete() {
  racine.querySelector('thead tr').innerHTML = COLONNES.map((c) => {
    if (c.triable === false) return `<th class="${c.classe}">${echapper(c.titre)}</th>`;
    const actif = etat.tri?.cle === c.cle;
    const fleche = actif ? (etat.tri.sens === 1 ? ' ▲' : ' ▼') : '';
    return `<th class="${c.classe}" aria-sort="${actif ? (etat.tri.sens === 1 ? 'ascending' : 'descending') : 'none'}">
      <button type="button" class="tri" data-tri="${c.cle}">${echapper(c.titre)}${fleche}</button></th>`;
  }).join('');
  racine.querySelectorAll('button[data-tri]').forEach((b) => b.addEventListener('click', () => {
    const cle = b.dataset.tri;
    if (etat.tri?.cle !== cle) etat.tri = { cle, sens: 1 };
    else if (etat.tri.sens === 1) etat.tri = { cle, sens: -1 };
    else etat.tri = null; // 3e appui : retour au tri par défaut
    afficherLignes();
  }));
}

function ligneHtml(e) {
  const tel = e.telephone ? `<a href="tel:${echapper(e.telephone.replace(/\s/g, ''))}">${echapper(e.telephone)}</a>` : '';
  const mail = e.mail ? `<a class="lien-mail" href="mailto:${echapper(e.mail)}" title="${echapper(e.mail)}">✉︎ Écrire</a>` : '';
  const badges = [
    e.manuel ? '<span class="pastille">ajouté</span>' : '',
    e.champs_modifies.length ? '<span class="pastille">modifié</span>' : '',
    e.absent_annuaire ? '<span class="pastille alerte">plus dans l\'annuaire</span>' : '',
  ].join('');
  return `<tr data-uai="${echapper(e.uai)}" class="${e.suivi ? 'suivi' : ''}" tabindex="0">
    <td class="col-suivre"><label class="case-suivre"><input type="checkbox" data-suivre="${echapper(e.uai)}"${e.suivi ? ' checked' : ''} aria-label="Suivre ${echapper(e.nom)}"></label></td>
    <td class="col-nom"><span class="nom">${echapper(e.nom)}</span><span class="detail">${echapper(e.sous_type)}</span>${badges}</td>
    <td class="col-type">${echapper(e.type)}</td>
    <td class="col-commune">${echapper(e.commune)}</td>
    <td class="col-adresse">${echapper(e.adresse)}</td>
    <td class="col-cp">${echapper(e.code_postal)}</td>
    <td class="col-tel">${tel}</td>
    <td class="col-mail">${mail}</td>
    <td class="col-chef">${echapper(e.chef_nom)}${chefOppose(e) ? ' ' + BADGE_OPPOSITION : ''}</td>
    <td class="col-contrat" title="${echapper(e.contrat)}">${echapper(contratCourt(e.contrat))}</td>
    <td class="col-statut"><span class="badge ${classeStatut(e.statut)}">${echapper(e.suivi ? e.statut : 'Non suivi')}</span></td>
  </tr>`;
}

function afficherLignes() {
  afficherEntete();
  const visibles = filtrer();
  racine.querySelector('tbody').innerHTML = visibles.map(ligneHtml).join('');
  const nbSuivis = liste.filter((e) => e.suivi).length;
  racine.querySelector('#annuaire-compteur').textContent =
    `${visibles.length} établissement${visibles.length > 1 ? 's' : ''} affiché${visibles.length > 1 ? 's' : ''} sur ${liste.length} — ${nbSuivis} suivi${nbSuivis > 1 ? 's' : ''}` +
    (etat.tri ? '' : ' — tri : type, puis commune, puis nom');
  racine.querySelector('#annuaire-vide').hidden = visibles.length > 0;
}

export async function rafraichirAnnuaire() {
  liste = await listerEtablissements();
  oppositions = await lireOppositions();
  afficherFiltres();
  afficherLignes();
}

// ---------- Actions ----------

async function basculerSuivi(uai, suivre, caseACocher) {
  const e = liste.find((x) => x.uai === uai);
  if (!suivre) {
    const ok = await confirmer(`Ne plus suivre « ${e?.nom ?? uai} » ? Il quittera l'onglet Suivi commercial. Son statut et ses informations sont conservés si vous le suivez à nouveau.`, 'Ne plus suivre');
    if (!ok) { if (caseACocher) caseACocher.checked = true; return false; }
  }
  await definirSuivi(uai, suivre);
  await rafraichirAnnuaire();
  auChangement();
  message(suivre ? `« ${e?.nom ?? uai} » est maintenant suivi.` : `« ${e?.nom ?? uai} » n'est plus suivi.`);
  return true;
}

function ligneInfo(libelle, valeur) {
  if (!valeur) return '';
  return `<div class="info"><dt>${echapper(libelle)}</dt><dd>${valeur}</dd></div>`;
}

function ouvrirFiche(uai) {
  const e = liste.find((x) => x.uai === uai);
  if (!e) return;
  const modif = (champ) => (e.champs_modifies.includes(champ) ? ' <span class="pastille">modifié</span>' : '');
  const fenetre = ouvrirFenetre(e.nom, `
    <div class="fiche-entete">
      <span class="badge ${classeStatut(e.statut)}">${echapper(e.suivi ? e.statut : 'Non suivi')}</span>
      <label class="interrupteur"><input type="checkbox" id="fiche-suivre"${e.suivi ? ' checked' : ''}> Suivre cet établissement</label>
    </div>
    ${e.absent_annuaire ? '<p class="avertissement">Cet établissement n\'apparaît plus dans l\'annuaire officiel. Vos informations sont conservées.</p>' : ''}
    <dl class="infos">
      ${ligneInfo('Type', echapper(`${e.type ?? ''}${e.sous_type ? ' — ' + e.sous_type : ''}`) + modif('sous_type'))}
      ${ligneInfo("Chef d'établissement", (echapper(e.chef_nom) || '<em>à compléter</em>') + (chefOppose(e) ? ' ' + BADGE_OPPOSITION : ''))}
      ${ligneInfo('Adresse', echapper([e.adresse, [e.code_postal, e.commune].filter(Boolean).join(' ')].filter(Boolean).join(', ')) + modif('adresse') + modif('code_postal') + modif('commune'))}
      ${ligneInfo('Téléphone', e.telephone ? `<a href="tel:${echapper(e.telephone.replace(/\s/g, ''))}">${echapper(e.telephone)}</a>${modif('telephone')}` : '')}
      ${ligneInfo('Mail', e.mail ? `<a href="mailto:${echapper(e.mail)}">${echapper(e.mail)}</a>${modif('mail')}` : '')}
      ${ligneInfo('Site web', e.web ? `<a href="${echapper(/^https?:\/\//.test(e.web) ? e.web : 'https://' + e.web)}" target="_blank" rel="noopener">${echapper(e.web)}</a>${modif('web')}` : '')}
      ${ligneInfo('Type de contrat', echapper(e.contrat) + modif('contrat'))}
      ${ligneInfo('Tutelle', echapper(e.tutelle))}
      ${ligneInfo(e.manuel ? 'Identifiant' : 'Code UAI', echapper(e.manuel ? 'ajouté à la main' : e.uai))}
    </dl>
    <div class="boutons-bas">
      ${e.manuel ? '<button type="button" class="bouton danger" id="fiche-supprimer">Supprimer</button>' : ''}
      ${e.champs_modifies.length ? '<button type="button" class="bouton secondaire" id="fiche-retablir">Rétablir les données officielles</button>' : ''}
      <button type="button" class="bouton principal" id="fiche-modifier">Modifier</button>
    </div>`);

  fenetre.querySelector('#fiche-suivre').addEventListener('change', async (ev) => {
    await basculerSuivi(uai, ev.target.checked, null);
    ouvrirFiche(uai); // réaffiche la fiche à jour (ou telle quelle si on a annulé)
  });
  fenetre.querySelector('#fiche-modifier').addEventListener('click', () => ouvrirFormulaire(e));
  fenetre.querySelector('#fiche-retablir')?.addEventListener('click', async () => {
    const ok = await confirmer(`Annuler vos corrections (${e.champs_modifies.map((c) => LIBELLES[c] ?? c).join(', ')}) et revenir aux données officielles ? Le chef d'établissement et le suivi sont conservés.`, 'Rétablir');
    if (ok) {
      await retablirOfficiel(uai);
      await rafraichirAnnuaire();
      message('Données officielles rétablies.');
    }
    ouvrirFiche(uai);
  });
  fenetre.querySelector('#fiche-supprimer')?.addEventListener('click', async () => {
    const ok = await confirmer(`Supprimer définitivement « ${e.nom} » ?`, 'Supprimer', true);
    if (!ok) return ouvrirFiche(uai);
    await supprimerEtablissementManuel(uai);
    await rafraichirAnnuaire();
    auChangement();
    message('Établissement supprimé.');
  });
}

function champHtml(champ, valeur, options = {}) {
  const type = { telephone: 'tel', mail: 'email', web: 'url' }[champ] ?? 'text';
  const extra = champ === 'code_postal' ? ' inputmode="numeric" maxlength="5"' : '';
  return `<label class="champ">${echapper(LIBELLES[champ])}${options.requis ? ' *' : ''}
    <input type="${type}" name="${champ}" value="${echapper(valeur ?? '')}"${options.requis ? ' required' : ''}${extra} autocomplete="off">
  </label>`;
}

// e = établissement existant, ou null pour un ajout.
function ouvrirFormulaire(e) {
  const ajout = !e;
  const typeChoisi = e?.type ?? '';
  const champTypes = (ajout || e.manuel)
    ? `<label class="champ">Type *<select name="type" required>${optionsHtml(TYPES, typeChoisi, '— choisir —')}</select></label>`
    : '';
  const fenetre = ouvrirFenetre(ajout ? 'Ajouter un établissement' : `Modifier — ${e.nom}`, `
    <form class="formulaire" id="formulaire-etablissement">
      ${!ajout && !e.manuel ? '<p class="aide">Vos corrections sont enregistrées sur cet appareil et ne seront jamais écrasées par une mise à jour de l\'annuaire.</p>' : ''}
      ${champHtml('nom', e?.nom, { requis: true })}
      ${champTypes}
      ${champHtml('sous_type', e?.sous_type)}
      ${champHtml('chef_nom', e?.chef_nom)}
      ${champHtml('telephone', e?.telephone)}
      ${champHtml('mail', e?.mail)}
      ${champHtml('adresse', e?.adresse)}
      <div class="champs-cote">
        ${champHtml('code_postal', e?.code_postal)}
        ${champHtml('commune', e?.commune, { requis: true })}
      </div>
      ${champHtml('web', e?.web)}
      ${champHtml('contrat', e?.contrat)}
      <div class="boutons-bas">
        <button type="button" class="bouton secondaire" data-fermer>Annuler</button>
        <button type="submit" class="bouton principal">Enregistrer</button>
      </div>
    </form>`);
  const formulaire = fenetre.querySelector('form');
  formulaire.querySelector('[data-fermer]').addEventListener('click', () => fermerFenetre());
  formulaire.querySelector('input[name="nom"]').focus();
  formulaire.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const valeurs = Object.fromEntries(new FormData(formulaire).entries());
    for (const champ of CHAMPS_MODIFIABLES) valeurs[champ] ??= '';
    if (ajout) {
      const uai = await ajouterEtablissement(valeurs);
      await rafraichirAnnuaire();
      auChangement();
      message('Établissement ajouté.');
      ouvrirFiche(uai);
    } else {
      await modifierEtablissement(e.uai, valeurs);
      await rafraichirAnnuaire();
      auChangement();
      message('Modifications enregistrées.');
      ouvrirFiche(e.uai);
    }
  });
}

export async function initialiserAnnuaire(element, quandCaChange) {
  racine = element;
  auChangement = quandCaChange ?? (() => {});
  construireSquelette();
  await rafraichirAnnuaire();
}
