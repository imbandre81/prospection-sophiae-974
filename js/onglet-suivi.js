// Onglet 2 — Suivi commercial : établissements suivis, historique d'actions, vue « À faire ».

import { STATUTS, listerEtablissements, definirStatut } from './etablissements.js';
import {
  TYPES_ACTION, aujourdhui, dateFr, etatEcheance, estAFaire, trierActionsRecentes, trierAFaire,
  listerActions, enregistrerAction, marquerFait, supprimerAction, listerProjets, basculerEnProjet,
} from './actions.js';
import { echapper, normaliser, comparerFr, message, ouvrirFenetre, fermerFenetre, confirmer, signalerChangement } from './ui.js';
import { classeStatut } from './onglet-annuaire.js';
import { ouvrirExport } from './exports.js';
import { lireOppositions, cleContact } from './contacts.js';

let oppositions = new Set();
const badgeOpposition = (uai, nom) => (nom && oppositions.has(cleContact(uai, nom)) ? ' <span class="pastille alerte">s\'oppose à être contacté</span>' : '');
import { ouvrirProjet } from './onglet-projets.js';

const etat = {
  vue: 'suivis', // 'suivis' ou 'a-faire'
  recherche: '',
  statut: '', // filtre par statut ('' = tous)
  tri: 'echeance', // 'echeance', 'statut', 'nom', 'commune'
};

let racine = null;
let suivis = []; // établissements suivis, enrichis de leurs actions
let toutesActions = [];
let projets = new Set();

const LIBELLES_ECHEANCE = {
  retard: 'En retard',
  aujourdhui: "Aujourd'hui",
  bientot: 'Dans les 7 jours',
  'plus-tard': 'Plus tard',
  'sans-date': 'Sans échéance',
};

// ---------- Chargement ----------

async function charger() {
  const [etablissements, actions, listeProjets] = await Promise.all([listerEtablissements(), listerActions(), listerProjets()]);
  toutesActions = actions;
  oppositions = await lireOppositions();
  projets = new Set(listeProjets.map((p) => p.uai));
  const parUai = new Map();
  for (const a of actions) {
    if (!parUai.has(a.uai)) parUai.set(a.uai, []);
    parUai.get(a.uai).push(a);
  }
  const tous = new Map(etablissements.map((e) => [e.uai, e]));
  suivis = etablissements.filter((e) => e.suivi).map((e) => {
    const historique = trierActionsRecentes(parUai.get(e.uai) ?? []);
    const aFaire = trierAFaire(historique.filter(estAFaire));
    return { ...e, historique, derniere: historique[0] ?? null, prochaine: aFaire[0] ?? null, en_projet: projets.has(e.uai) };
  });
  // Pour la vue « À faire » : on rattache chaque action à son établissement (même s'il n'est plus suivi).
  for (const a of toutesActions) a.etablissement = tous.get(a.uai) ?? null;
}

// Nombre d'actions en retard (affiché sur l'onglet).
export function nombreEnRetard() {
  return toutesActions.filter((a) => a.etablissement?.suivi && estAFaire(a) && etatEcheance(a) === 'retard').length;
}

// ---------- Affichage général ----------

function construireSquelette() {
  racine.innerHTML = `
    <div class="barre-suivi">
      <div class="sous-onglets" role="group" aria-label="Affichage">
        <button type="button" class="sous-onglet" data-vue="suivis">Établissements suivis <span id="nb-suivis"></span></button>
        <button type="button" class="sous-onglet" data-vue="a-faire">À faire <span id="nb-a-faire"></span></button>
      </div>
      <button type="button" class="bouton secondaire" id="bouton-export">⇩ Exporter (Excel / PDF)</button>
    </div>
    <div id="suivi-contenu"></div>`;
  racine.querySelectorAll('[data-vue]').forEach((b) => b.addEventListener('click', () => { etat.vue = b.dataset.vue; afficher(); }));
  racine.querySelector('#bouton-export').addEventListener('click', () => ouvrirExport());
}

function afficher() {
  racine.querySelectorAll('[data-vue]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vue === etat.vue)));
  const aFaire = toutesActions.filter((a) => a.etablissement?.suivi && estAFaire(a));
  const retard = aFaire.filter((a) => etatEcheance(a) === 'retard').length;
  racine.querySelector('#nb-suivis').textContent = `(${suivis.length})`;
  racine.querySelector('#nb-a-faire').innerHTML = `(${aFaire.length})${retard ? ` <span class="pastille alerte">${retard} en retard</span>` : ''}`;
  if (etat.vue === 'a-faire') afficherAFaire(aFaire);
  else afficherSuivis();
}

export async function rafraichirSuivi() {
  if (!racine) return;
  await charger();
  afficher();
}

// ---------- Vue « Établissements suivis » ----------

function trier(liste) {
  const parNom = (a, b) => comparerFr(a.nom ?? '', b.nom ?? '');
  const cles = {
    echeance: (a, b) => (a.prochaine?.echeance || '9999').localeCompare(b.prochaine?.echeance || '9999') || parNom(a, b),
    statut: (a, b) => STATUTS.indexOf(a.statut) - STATUTS.indexOf(b.statut) || parNom(a, b),
    nom: parNom,
    commune: (a, b) => comparerFr(a.commune ?? '', b.commune ?? '') || parNom(a, b),
  };
  return [...liste].sort(cles[etat.tri] ?? parNom);
}

function ligneEcheance(action) {
  if (!action) return '<p class="ligne-suivi doux">Aucune prochaine action prévue.</p>';
  const e = etatEcheance(action);
  return `<p class="ligne-suivi echeance-${e}"><strong>À faire :</strong> ${echapper(action.prochaine_action)}
    ${action.echeance ? `<span class="date-echeance">— ${e === 'retard' ? 'en retard, ' : ''}échéance ${echapper(dateFr(action.echeance))}</span>` : ''}</p>`;
}

function carteHtml(e) {
  const d = e.derniere;
  return `<article class="carte-suivi" data-uai="${echapper(e.uai)}" tabindex="0">
    <div class="carte-haut">
      <div>
        <h3>${echapper(e.nom)}</h3>
        <p class="doux">${echapper(e.commune)} · ${echapper(e.sous_type || e.type)}${e.chef_nom ? ' · ' + echapper(e.chef_nom) : ''}</p>
      </div>
      <label class="choix-statut">
        <span class="visuellement-cache">Statut de ${echapper(e.nom)}</span>
        <select data-statut="${echapper(e.uai)}" class="badge ${classeStatut(e.statut)}">
          ${STATUTS.map((s) => `<option${s === e.statut ? ' selected' : ''}>${echapper(s)}</option>`).join('')}
        </select>
      </label>
    </div>
    <p class="ligne-suivi">${d
      ? `<strong>Dernière action :</strong> ${echapper(dateFr(d.date))} — ${echapper(d.type)}${d.resume ? ' — ' + echapper(d.resume) : ''}`
      : '<span class="doux">Aucune action enregistrée.</span>'}</p>
    ${ligneEcheance(e.prochaine)}
    <div class="carte-bas">
      ${e.statut === 'Signé' ? (e.en_projet
        ? '<span class="pastille ok">En gestion de projet</span>'
        : `<button type="button" class="bouton secondaire" data-projet="${echapper(e.uai)}">Basculer en gestion de projet</button>`) : ''}
      <button type="button" class="bouton principal" data-nouvelle-action="${echapper(e.uai)}">＋ Action</button>
    </div>
  </article>`;
}

function afficherSuivis() {
  const zone = racine.querySelector('#suivi-contenu');
  if (!suivis.length) {
    zone.innerHTML = `<div class="a-venir"><h2>Aucun établissement suivi</h2>
      <p>Dans l'onglet <a href="#annuaire">Annuaire</a>, cochez « Suivre » sur les établissements que vous prospectez : ils apparaîtront ici.</p></div>`;
    return;
  }
  const compte = Object.fromEntries(STATUTS.map((s) => [s, suivis.filter((e) => e.statut === s).length]));
  const mots = normaliser(etat.recherche).split(/\s+/).filter(Boolean);
  const visibles = trier(suivis.filter((e) => {
    if (etat.statut && e.statut !== etat.statut) return false;
    if (!mots.length) return true;
    const texte = normaliser([e.nom, e.commune, e.chef_nom, e.type, e.sous_type, ...e.historique.map((a) => `${a.interlocuteur} ${a.resume} ${a.commentaire} ${a.prochaine_action}`)].join(' '));
    return mots.every((m) => texte.includes(m));
  }));

  zone.innerHTML = `
    <div class="pipeline" role="group" aria-label="Filtrer par statut">
      ${STATUTS.map((s) => `<button type="button" class="etape-pipeline badge ${classeStatut(s)}" data-filtre-statut="${echapper(s)}" aria-pressed="${etat.statut === s}">
        ${echapper(s)} <strong>${compte[s]}</strong></button>`).join('')}
    </div>
    <div class="barre-outils">
      <input type="search" id="suivi-recherche" class="champ-recherche" placeholder="Rechercher (établissement, interlocuteur, commentaire…)" value="${echapper(etat.recherche)}" autocomplete="off">
      <label class="tri-choix">Trier par
        <select id="suivi-tri">
          <option value="echeance"${etat.tri === 'echeance' ? ' selected' : ''}>Prochaine échéance</option>
          <option value="statut"${etat.tri === 'statut' ? ' selected' : ''}>Statut</option>
          <option value="nom"${etat.tri === 'nom' ? ' selected' : ''}>Nom</option>
          <option value="commune"${etat.tri === 'commune' ? ' selected' : ''}>Commune</option>
        </select>
      </label>
    </div>
    <p class="compteur">${visibles.length} établissement${visibles.length > 1 ? 's' : ''} affiché${visibles.length > 1 ? 's' : ''}${etat.statut ? ` — statut « ${echapper(etat.statut)} » (touchez-le à nouveau pour tout voir)` : ''}</p>
    <div class="cartes">${visibles.map(carteHtml).join('') || '<p class="vide">Aucun établissement ne correspond.</p>'}</div>`;

  const recherche = zone.querySelector('#suivi-recherche');
  recherche.addEventListener('input', () => {
    etat.recherche = recherche.value;
    const position = recherche.selectionStart;
    afficherSuivis();
    const nouveau = racine.querySelector('#suivi-recherche');
    nouveau.focus();
    nouveau.setSelectionRange(position, position);
  });
  zone.querySelector('#suivi-tri').addEventListener('change', (ev) => { etat.tri = ev.target.value; afficherSuivis(); });
  zone.querySelectorAll('[data-filtre-statut]').forEach((b) => b.addEventListener('click', () => {
    etat.statut = etat.statut === b.dataset.filtreStatut ? '' : b.dataset.filtreStatut;
    afficherSuivis();
  }));
}

// ---------- Vue « À faire » ----------

function afficherAFaire(aFaire) {
  const zone = racine.querySelector('#suivi-contenu');
  if (!aFaire.length) {
    zone.innerHTML = `<div class="a-venir"><h2>Rien à faire pour l'instant</h2>
      <p>Les prochaines actions que vous notez dans l'historique d'un établissement apparaîtront ici, triées par date d'échéance.</p></div>`;
    return;
  }
  const groupes = {};
  for (const a of trierAFaire(aFaire)) (groupes[etatEcheance(a)] ??= []).push(a);
  zone.innerHTML = Object.keys(LIBELLES_ECHEANCE).filter((g) => groupes[g]).map((g) => `
    <section class="groupe-a-faire groupe-${g}">
      <h3>${LIBELLES_ECHEANCE[g]} <span class="doux">(${groupes[g].length})</span></h3>
      ${groupes[g].map((a) => `
        <article class="tache echeance-${g}" data-uai="${echapper(a.uai)}">
          <div class="tache-date">${a.echeance ? echapper(dateFr(a.echeance)) : '—'}</div>
          <div class="tache-texte">
            <strong>${echapper(a.prochaine_action)}</strong>
            <span class="doux">${echapper(a.etablissement?.nom ?? a.uai)} · ${echapper(a.etablissement?.commune ?? '')}</span>
            <span class="doux petit">Suite à : ${echapper(a.type)} du ${echapper(dateFr(a.date))}${a.interlocuteur ? ' avec ' + echapper(a.interlocuteur) : ''}</span>
          </div>
          <div class="tache-boutons">
            <button type="button" class="bouton secondaire" data-fait="${echapper(a.id)}">✓ Fait</button>
            <button type="button" class="bouton principal" data-compte-rendu="${echapper(a.id)}">Compte rendu</button>
          </div>
        </article>`).join('')}
    </section>`).join('') +
    '<p class="aide">« ✓ Fait » coche simplement la tâche. « Compte rendu » ouvre une nouvelle action pré-remplie pour noter ce qui s\'est passé ; la tâche est cochée quand vous enregistrez.</p>';
}

// ---------- Événements (délégués) ----------

function brancherEvenements() {
  racine.addEventListener('change', async (ev) => {
    const choix = ev.target.closest('select[data-statut]');
    if (!choix) return;
    await changerStatut(choix.dataset.statut, choix.value);
  });
  racine.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button, a, select, label');
    if (b?.dataset.nouvelleAction) return ouvrirFormulaireAction({ uai: b.dataset.nouvelleAction });
    if (b?.dataset.projet) return basculer(b.dataset.projet);
    if (b?.dataset.fait) {
      await marquerFait(b.dataset.fait, true);
      message('Tâche cochée comme faite.');
      return signalerChangement();
    }
    if (b?.dataset.compteRendu) {
      const source = toutesActions.find((a) => a.id === b.dataset.compteRendu);
      if (source) ouvrirFormulaireAction({ uai: source.uai, depuis: source });
      return;
    }
    if (b) return;
    const carte = ev.target.closest('[data-uai]');
    if (carte) ouvrirFicheSuivi(carte.dataset.uai);
  });
  racine.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target.matches('.carte-suivi')) ouvrirFicheSuivi(ev.target.dataset.uai);
  });
}

async function changerStatut(uai, statut) {
  await definirStatut(uai, statut);
  await rafraichirSuivi();
  signalerChangement();
  message(statut === 'Signé'
    ? 'Statut « Signé » : vous pouvez maintenant basculer l\'établissement en gestion de projet.'
    : `Statut changé : ${statut}.`);
}

async function basculer(uai) {
  const e = suivis.find((x) => x.uai === uai);
  const ok = await confirmer(`Créer la fiche de gestion de projet de « ${e?.nom ?? uai} » ? L'établissement reste aussi dans le suivi commercial.`, 'Basculer en gestion de projet');
  if (!ok) return false;
  await basculerEnProjet(uai);
  await rafraichirSuivi();
  signalerChangement();
  message('Fiche projet créée.');
  location.hash = 'projets';
  await ouvrirProjet(uai);
  return true;
}

// ---------- Fiche de suivi d'un établissement ----------

function actionHtml(a) {
  const e = etatEcheance(a);
  return `<article class="action" data-action="${echapper(a.id)}">
    <div class="action-entete">
      <strong>${echapper(dateFr(a.date))} · ${echapper(a.type)}</strong>
      ${a.interlocuteur ? `<span class="doux">avec ${echapper(a.interlocuteur)}</span>${badgeOpposition(a.uai, a.interlocuteur)}` : ''}
    </div>
    ${a.resume ? `<p>${echapper(a.resume)}</p>` : ''}
    ${a.commentaire ? `<p class="retour"><span class="etiquette">Retour de l'établissement</span>${echapper(a.commentaire)}</p>` : ''}
    ${a.prochaine_action ? `
      <label class="prochaine echeance-${e}">
        <input type="checkbox" data-coche="${echapper(a.id)}"${a.fait ? ' checked' : ''}>
        <span><strong>Prochaine action :</strong> ${echapper(a.prochaine_action)}
        ${a.echeance ? `<span class="date-echeance">— échéance ${echapper(dateFr(a.echeance))}${e === 'retard' ? ' (en retard)' : ''}</span>` : ''}
        ${a.fait ? '<span class="pastille ok">fait</span>' : ''}</span>
      </label>` : ''}
    <div class="action-boutons">
      <button type="button" class="bouton secondaire petit-bouton" data-modifier="${echapper(a.id)}">Modifier</button>
      <button type="button" class="bouton secondaire petit-bouton" data-supprimer="${echapper(a.id)}">Supprimer</button>
    </div>
  </article>`;
}

async function ouvrirFicheSuivi(uai) {
  await rafraichirSuivi();
  const e = suivis.find((x) => x.uai === uai) ?? toutesActions.find((a) => a.uai === uai)?.etablissement;
  if (!e) return;
  const historique = e.historique ?? trierActionsRecentes(toutesActions.filter((a) => a.uai === uai));
  const statuts = e.fiche?.historique_statuts ?? [];
  const fenetre = ouvrirFenetre(e.nom, `
    <div class="fiche-entete">
      <label class="champ-statut">Statut
        <select id="fiche-statut" class="badge ${classeStatut(e.statut)}">
          ${STATUTS.map((s) => `<option${s === e.statut ? ' selected' : ''}>${echapper(s)}</option>`).join('')}
        </select>
      </label>
      <button type="button" class="bouton principal" id="fiche-nouvelle-action">＋ Nouvelle action</button>
    </div>
    ${e.statut === 'Signé' ? (projets.has(uai)
      ? '<p class="avertissement ok">Cet établissement est en gestion de projet. <a href="#projets" data-fermer>Ouvrir l\'onglet Gestion de projet</a></p>'
      : '<p class="avertissement ok">Signé ! <button type="button" class="bouton principal" id="fiche-basculer">Basculer en gestion de projet</button></p>') : ''}
    <p class="doux">${echapper(e.commune)} · ${echapper(e.sous_type || e.type)}
      ${e.chef_nom ? ` · Chef d'établissement : ${echapper(e.chef_nom)}${badgeOpposition(e.uai, e.chef_nom)}` : ''}
      ${e.telephone ? ` · <a href="tel:${echapper(e.telephone.replace(/\s/g, ''))}">${echapper(e.telephone)}</a>` : ''}
      ${e.mail ? ` · <a href="mailto:${echapper(e.mail)}">${echapper(e.mail)}</a>` : ''}</p>
    <h3 class="titre-section">Historique des actions (${historique.length})</h3>
    <div class="historique">${historique.map(actionHtml).join('') || '<p class="doux">Aucune action pour l\'instant. Touchez « ＋ Nouvelle action » pour noter un appel, un mail, une visite…</p>'}</div>
    ${statuts.length ? `<details class="historique-statuts"><summary>Historique des statuts</summary>
      <ul>${[...statuts].reverse().map((h) => `<li>${echapper(new Date(h.date).toLocaleDateString('fr-FR'))} : ${echapper(h.de || '—')} → ${echapper(h.a)}</li>`).join('')}</ul></details>` : ''}`);

  fenetre.querySelector('#fiche-statut').addEventListener('change', async (ev) => {
    await changerStatut(uai, ev.target.value);
    ouvrirFicheSuivi(uai);
  });
  fenetre.querySelector('#fiche-nouvelle-action').addEventListener('click', () => ouvrirFormulaireAction({ uai }));
  fenetre.querySelector('#fiche-basculer')?.addEventListener('click', async () => {
    if (await basculer(uai)) fermerFenetre();
    else ouvrirFicheSuivi(uai);
  });
  const corps = fenetre.querySelector('.historique');
  corps.addEventListener('change', async (ev) => {
    const coche = ev.target.closest('[data-coche]');
    if (!coche) return;
    await marquerFait(coche.dataset.coche, coche.checked);
    signalerChangement();
    ouvrirFicheSuivi(uai);
  });
  corps.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    const action = historique.find((a) => a.id === (b.dataset.modifier || b.dataset.supprimer));
    if (b.dataset.modifier && action) ouvrirFormulaireAction({ uai, action });
    if (b.dataset.supprimer && action) {
      const ok = await confirmer(`Supprimer l'action « ${action.type} du ${dateFr(action.date)} » ?`, 'Supprimer', true);
      if (ok) {
        await supprimerAction(action.id);
        signalerChangement();
        message('Action supprimée.');
      }
      ouvrirFicheSuivi(uai);
    }
  });
}

// ---------- Formulaire d'action ----------

function deviner(texte) {
  const t = normaliser(texte);
  if (/rdv|rendez/.test(t)) return 'RDV 1';
  if (/relanc/.test(t)) return 'Relance';
  if (/appel|telephon/.test(t)) return 'Appel';
  if (/mail|courriel/.test(t)) return 'Mail';
  if (/visite|passer/.test(t)) return 'Visite';
  return 'Autre';
}

// options : { uai, action (pour modifier), depuis (action « à faire » dont on fait le compte rendu) }
function ouvrirFormulaireAction({ uai, action = null, depuis = null }) {
  const e = suivis.find((x) => x.uai === uai) ?? toutesActions.find((a) => a.uai === uai)?.etablissement;
  const v = action ?? {
    date: aujourdhui(),
    type: depuis ? deviner(depuis.prochaine_action) : 'Appel',
    interlocuteur: depuis?.interlocuteur ?? '',
    resume: depuis?.prochaine_action ?? '',
  };
  const interlocuteurs = [...new Set([e?.chef_nom, ...toutesActions.filter((a) => a.uai === uai).map((a) => a.interlocuteur)].filter(Boolean))];
  const fenetre = ouvrirFenetre(action ? 'Modifier l\'action' : `Nouvelle action — ${e?.nom ?? ''}`, `
    <form class="formulaire" id="formulaire-action">
      ${depuis ? `<p class="aide">Compte rendu de : « ${echapper(depuis.prochaine_action)} ». Cette tâche sera cochée comme faite.</p>` : ''}
      <div class="champs-cote">
        <label class="champ">Date *<input type="date" name="date" value="${echapper(v.date)}" required></label>
        <label class="champ">Type *<select name="type" required>${TYPES_ACTION.map((t) => `<option${t === v.type ? ' selected' : ''}>${echapper(t)}</option>`).join('')}</select></label>
      </div>
      <label class="champ">Interlocuteur
        <input type="text" name="interlocuteur" value="${echapper(v.interlocuteur ?? '')}" list="liste-interlocuteurs" autocomplete="off" placeholder="Nom et fonction">
        <datalist id="liste-interlocuteurs">${interlocuteurs.map((i) => `<option value="${echapper(i)}">`).join('')}</datalist>
      </label>
      <label class="champ">Résumé de l'action
        <textarea name="resume" rows="2" placeholder="Ex. : appel au secrétariat, présentation de Sophiae">${echapper(v.resume ?? '')}</textarea>
      </label>
      <label class="champ">Commentaire sur le retour de l'établissement
        <textarea name="commentaire" rows="3" placeholder="Ex. : intéressé par la formation IA, rappeler après les vacances">${echapper(v.commentaire ?? '')}</textarea>
      </label>
      <fieldset class="cadre">
        <legend>Et ensuite ?</legend>
        <label class="champ">Prochaine action à faire
          <input type="text" name="prochaine_action" value="${echapper(v.prochaine_action ?? '')}" autocomplete="off" placeholder="Ex. : relancer par mail">
        </label>
        <div class="champs-cote">
          <label class="champ">Échéance<input type="date" name="echeance" value="${echapper(v.echeance ?? '')}"></label>
          ${action ? `<label class="interrupteur"><input type="checkbox" name="fait"${v.fait ? ' checked' : ''}> Fait</label>` : '<span></span>'}
        </div>
      </fieldset>
      <label class="champ">Statut de l'établissement
        <select name="statut">${STATUTS.map((s) => `<option${s === e?.statut ? ' selected' : ''}>${echapper(s)}</option>`).join('')}</select>
      </label>
      <div class="boutons-bas">
        <button type="button" class="bouton secondaire" id="action-annuler">Annuler</button>
        <button type="submit" class="bouton principal">Enregistrer</button>
      </div>
    </form>`);
  const formulaire = fenetre.querySelector('form');
  fenetre.querySelector('#action-annuler').addEventListener('click', () => (e?.suivi ? ouvrirFicheSuivi(uai) : fermerFenetre()));
  formulaire.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const valeurs = Object.fromEntries(new FormData(formulaire).entries());
    await enregistrerAction({ ...valeurs, id: action?.id, uai, fait: action ? valeurs.fait === 'on' : false });
    if (depuis) await marquerFait(depuis.id, true);
    if (valeurs.statut && valeurs.statut !== e?.statut) await definirStatut(uai, valeurs.statut);
    signalerChangement();
    message('Action enregistrée.');
    ouvrirFicheSuivi(uai);
  });
}

export async function initialiserSuivi(element) {
  racine = element;
  construireSquelette();
  brancherEvenements();
  await rafraichirSuivi();
}
