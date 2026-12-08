// Onglet 3 — Gestion de projet : une fiche par établissement signé.

import { listerEtablissements } from './etablissements.js';
import { aujourdhui, dateFr } from './actions.js';
import {
  STATUTS_FORMATION, SOURCES_FINANCEMENT, ETATS_FINANCEMENT, STATUTS_MATERIEL, TYPES_MATERIEL,
  listerProjetsComplets, lireProjet, enregistrerProjet, enregistrerElement, supprimerElement, supprimerProjet,
  listerFormateurs, enregistrerFormateur, supprimerFormateur,
  totalParticipants, totalHeures, totalFinancement, prochaineFormation, euros,
} from './projets.js';
import { chargerPdf, pdfTexte, peutPartager, partager, telecharger } from './exports.js';
import { lireOppositions, cleContact, avecMention } from './contacts.js';
import { echapper, comparerFr, message, ouvrirFenetre, fermerFenetre, confirmer, signalerChangement } from './ui.js';

let racine = null;
let uaiOuvert = null; // fiche projet affichée (null = liste)
let etablissements = new Map();
let formateurs = [];
let oppositions = new Set();

// ---------- Description des listes d'une fiche projet ----------

const nomFormateur = (id) => formateurs.find((f) => f.id === id)?.nom ?? '';
const listeDates = (dates) => [...(dates ?? [])].filter(Boolean).sort().map(dateFr).join(', ');

const SECTIONS = {
  besoins: {
    titre: 'Liste des besoins',
    element: 'un besoin',
    champs: [{ nom: 'texte', libelle: 'Besoin', type: 'text', requis: true, aide: 'Ex. : prise en main des iPad en maternelle' }],
    colonnes: [{ titre: 'Besoin', valeur: (b) => echapper(b.texte) }],
  },
  formations: {
    titre: 'Formations programmées',
    element: 'une formation',
    champs: [
      { nom: 'intitule', libelle: 'Intitulé', type: 'text', requis: true },
      { nom: 'dates', libelle: 'Date(s)', type: 'dates' },
      { nom: 'duree', libelle: 'Durée totale (heures)', type: 'number', pas: '0.5' },
      { nom: 'lieu', libelle: 'Lieu', type: 'text' },
      { nom: 'formateur_id', libelle: 'Formateur', type: 'formateur' },
      { nom: 'participants', libelle: 'Nombre de participants', type: 'number', pas: '1' },
      { nom: 'statut', libelle: 'Statut', type: 'select', options: STATUTS_FORMATION, defaut: 'Prévue' },
    ],
    trier: (a, b) => ([...(a.dates ?? [])].sort()[0] ?? '9999').localeCompare([...(b.dates ?? [])].sort()[0] ?? '9999'),
    colonnes: [
      { titre: 'Intitulé', valeur: (f) => `<strong>${echapper(f.intitule)}</strong>` },
      { titre: 'Date(s)', valeur: (f) => echapper(listeDates(f.dates)) },
      { titre: 'Durée', valeur: (f) => (f.duree ? `${echapper(f.duree)} h` : '') },
      { titre: 'Lieu', valeur: (f) => echapper(f.lieu) },
      { titre: 'Formateur', valeur: (f) => echapper(nomFormateur(f.formateur_id)) },
      { titre: 'Participants', valeur: (f) => echapper(f.participants ?? '') },
      { titre: 'Statut', valeur: (f) => `<span class="badge etat-${echapper((f.statut ?? '').toLowerCase())}">${echapper(f.statut)}</span>` },
    ],
  },
  financements: {
    titre: 'Financement',
    element: 'un financement',
    champs: [
      { nom: 'source', libelle: 'Source', type: 'select', options: SOURCES_FINANCEMENT, defaut: 'Formiris' },
      { nom: 'montant', libelle: 'Montant (€)', type: 'number', pas: '0.01' },
      { nom: 'reference', libelle: 'Numéro ou référence de dossier', type: 'text' },
      { nom: 'etat', libelle: 'État', type: 'select', options: ETATS_FINANCEMENT, defaut: 'Demandé' },
    ],
    colonnes: [
      { titre: 'Source', valeur: (f) => echapper(f.source) },
      { titre: 'Montant', valeur: (f) => (f.montant !== '' && f.montant != null ? echapper(euros(f.montant)) : '') },
      { titre: 'Référence', valeur: (f) => echapper(f.reference) },
      { titre: 'État', valeur: (f) => `<span class="badge etat-${echapper((f.etat ?? '').toLowerCase())}">${echapper(f.etat)}</span>` },
    ],
  },
  materiel: {
    titre: 'Matériel',
    element: 'du matériel',
    champs: [
      { nom: 'type', libelle: 'Type de matériel', type: 'text', requis: true, suggestions: TYPES_MATERIEL },
      { nom: 'quantite', libelle: 'Quantité', type: 'number', pas: '1' },
      { nom: 'statut', libelle: 'Statut', type: 'select', options: STATUTS_MATERIEL, defaut: 'À commander' },
    ],
    colonnes: [
      { titre: 'Type', valeur: (m) => echapper(m.type) },
      { titre: 'Quantité', valeur: (m) => echapper(m.quantite ?? '') },
      { titre: 'Statut', valeur: (m) => `<span class="badge etat-${echapper((m.statut ?? '').toLowerCase().replace(/\s+/g, '-'))}">${echapper(m.statut)}</span>` },
    ],
  },
  interlocuteurs: {
    titre: 'Interlocuteurs',
    element: 'un interlocuteur',
    champs: [
      { nom: 'nom', libelle: 'Nom', type: 'text', requis: true },
      { nom: 'fonction', libelle: 'Fonction', type: 'text', aide: 'Ex. : cheffe d\'établissement, référent numérique' },
      { nom: 'mail', libelle: 'Mail', type: 'email' },
      { nom: 'telephone', libelle: 'Téléphone', type: 'tel' },
      { nom: 'role', libelle: 'Rôle dans le projet', type: 'text', aide: 'Ex. : valide les commandes, organise les formations' },
    ],
    colonnes: [
      { titre: 'Nom', valeur: (i) => `<strong>${echapper(i.nom)}</strong>${oppositions.has(cleContact(uaiOuvert, i.nom)) ? ' <span class="pastille alerte">s\'oppose à être contacté</span>' : ''}` },
      { titre: 'Fonction', valeur: (i) => echapper(i.fonction) },
      { titre: 'Contact', valeur: (i) => [i.mail && `<a href="mailto:${echapper(i.mail)}">${echapper(i.mail)}</a>`, i.telephone && `<a href="tel:${echapper(i.telephone.replace(/\s/g, ''))}">${echapper(i.telephone)}</a>`].filter(Boolean).join('<br>') },
      { titre: 'Rôle', valeur: (i) => echapper(i.role) },
    ],
  },
  journal: {
    titre: 'Journal du projet',
    element: 'un commentaire',
    champs: [
      { nom: 'date', libelle: 'Date', type: 'date', requis: true, defaut: () => aujourdhui() },
      { nom: 'texte', libelle: 'Commentaire', type: 'textarea', requis: true },
    ],
    trier: (a, b) => (b.date ?? '').localeCompare(a.date ?? ''),
    colonnes: [
      { titre: 'Date', valeur: (j) => echapper(dateFr(j.date)) },
      { titre: 'Commentaire', valeur: (j) => echapper(j.texte).replace(/\n/g, '<br>') },
    ],
  },
};

// ---------- Liste des projets ----------

async function charger() {
  const [liste, projets, listeFormateurs] = await Promise.all([listerEtablissements(), listerProjetsComplets(), listerFormateurs()]);
  etablissements = new Map(liste.map((e) => [e.uai, e]));
  formateurs = listeFormateurs.sort((a, b) => comparerFr(a.nom, b.nom));
  oppositions = await lireOppositions();
  return projets;
}

export async function rafraichirProjets() {
  if (!racine) return;
  const projets = await charger();
  if (uaiOuvert && projets.some((p) => p.uai === uaiOuvert)) return afficherProjet(uaiOuvert);
  uaiOuvert = null;
  afficherListe(projets);
}

function afficherListe(projets) {
  const auj = aujourdhui();
  const tries = [...projets].sort((a, b) => comparerFr(etablissements.get(a.uai)?.nom ?? '', etablissements.get(b.uai)?.nom ?? ''));
  racine.innerHTML = `
    <div class="barre-suivi">
      <h2 class="titre-onglet">Projets en cours (${projets.length})</h2>
      <button type="button" class="bouton secondaire" id="bouton-formateurs">Formateurs (${formateurs.length})</button>
    </div>
    ${projets.length ? `<div class="cartes">${tries.map((p) => {
      const e = etablissements.get(p.uai);
      const prochaine = prochaineFormation(p, auj);
      const installe = p.materiel.filter((m) => m.statut === 'Installé').reduce((s, m) => s + (Number(m.quantite) || 0), 0);
      const totalMateriel = p.materiel.reduce((s, m) => s + (Number(m.quantite) || 0), 0);
      return `<article class="carte-suivi" data-ouvrir="${echapper(p.uai)}" tabindex="0">
        <div class="carte-haut"><div>
          <h3>${echapper(e?.nom ?? p.uai)}</h3>
          <p class="doux">${echapper(e?.commune ?? '')} · ${echapper(e?.sous_type || e?.type || '')}</p>
        </div></div>
        <p class="ligne-suivi"><strong>Prochaine formation :</strong> ${prochaine ? `${echapper(dateFr(prochaine.prochaine_date))} — ${echapper(prochaine.intitule)}` : '<span class="doux">aucune prévue</span>'}</p>
        <p class="ligne-suivi">${p.formations.length} formation(s) · ${totalParticipants(p)} participant(s) · financement accordé : ${echapper(euros(totalFinancement(p, 'Accordé')))}${totalMateriel ? ` · matériel installé : ${installe}/${totalMateriel}` : ''}</p>
      </article>`;
    }).join('')}</div>`
    : `<div class="a-venir"><h2>Aucun projet pour l'instant</h2>
       <p>Quand un établissement passe au statut « Signé » dans le <a href="#suivi">Suivi commercial</a>, touchez « Basculer en gestion de projet » : sa fiche projet apparaîtra ici.</p></div>`}`;
  racine.querySelector('#bouton-formateurs').addEventListener('click', ouvrirFormateurs);
}

// ---------- Fiche projet ----------

function tuile(libelle, valeur) {
  return `<div class="tuile"><span class="tuile-valeur">${valeur}</span><span class="tuile-libelle">${echapper(libelle)}</span></div>`;
}

function sectionHtml(cle, projet) {
  const s = SECTIONS[cle];
  const elements = s.trier ? [...projet[cle]].sort(s.trier) : projet[cle];
  return `<section class="section-projet" id="section-${cle}">
    <div class="section-entete">
      <h3>${echapper(s.titre)} <span class="doux">(${projet[cle].length})</span></h3>
      <button type="button" class="bouton secondaire petit-bouton" data-ajouter="${cle}">＋ Ajouter ${echapper(s.element)}</button>
    </div>
    ${elements.length ? `<div class="tableau-conteneur"><table class="tableau tableau-projet">
      <thead><tr>${s.colonnes.map((c) => `<th>${echapper(c.titre)}</th>`).join('')}<th class="col-boutons"><span class="visuellement-cache">Actions</span></th></tr></thead>
      <tbody>${elements.map((el) => `<tr>${s.colonnes.map((c) => `<td>${c.valeur(el) ?? ''}</td>`).join('')}
        <td class="col-boutons"><button type="button" class="bouton secondaire petit-bouton" data-modifier="${cle}" data-id="${echapper(el.id)}">Modifier</button>
        <button type="button" class="bouton secondaire petit-bouton" data-supprimer="${cle}" data-id="${echapper(el.id)}" aria-label="Supprimer">✕</button></td></tr>`).join('')}</tbody>
    </table></div>` : '<p class="doux">Rien pour l\'instant.</p>'}
  </section>`;
}

async function afficherProjet(uai) {
  uaiOuvert = uai;
  const p = await lireProjet(uai);
  if (!p) { uaiOuvert = null; return rafraichirProjets(); }
  const e = etablissements.get(uai);
  const prochaine = prochaineFormation(p, aujourdhui());
  const installe = p.materiel.filter((m) => m.statut === 'Installé').reduce((s, m) => s + (Number(m.quantite) || 0), 0);
  const totalMateriel = p.materiel.reduce((s, m) => s + (Number(m.quantite) || 0), 0);

  racine.innerHTML = `
    <div class="barre-suivi">
      <button type="button" class="bouton secondaire" id="projet-retour">← Tous les projets</button>
      <span class="fichier-boutons">
        <button type="button" class="bouton secondaire" id="bouton-formateurs">Formateurs (${formateurs.length})</button>
        <button type="button" class="bouton principal" id="projet-pdf">⇩ Fiche projet (PDF)</button>
      </span>
    </div>
    <div class="projet-titre">
      <h2>${echapper(e?.nom ?? uai)}</h2>
      <p class="doux">${echapper(e?.commune ?? '')} · ${echapper(e?.sous_type || e?.type || '')}${e?.chef_nom ? ` · Chef d'établissement : ${echapper(e.chef_nom)}` : ''} · projet ouvert le ${echapper(new Date(p.cree_le).toLocaleDateString('fr-FR'))}</p>
    </div>
    <div class="tuiles">
      ${tuile('participants (formations non annulées)', totalParticipants(p))}
      ${tuile('heures de formation', totalHeures(p))}
      ${tuile('financement accordé', echapper(euros(totalFinancement(p, 'Accordé'))))}
      ${tuile('financement demandé (en attente)', echapper(euros(totalFinancement(p, 'Demandé'))))}
      ${tuile('matériel installé', totalMateriel ? `${installe} / ${totalMateriel}` : '—')}
      ${tuile('prochaine formation', prochaine ? echapper(dateFr(prochaine.prochaine_date)) : '—')}
    </div>
    <section class="section-projet">
      <div class="section-entete"><h3>Besoins pédagogiques</h3></div>
      <label class="champ">Description libre
        <textarea id="besoins-texte" rows="4" placeholder="Contexte, attentes de l'équipe, priorités…">${echapper(p.besoins_texte)}</textarea>
      </label>
      <p class="aide" id="besoins-etat">Enregistré automatiquement quand vous quittez le champ.</p>
    </section>
    ${['besoins', 'formations', 'financements', 'materiel', 'interlocuteurs', 'journal'].map((cle) => sectionHtml(cle, p)).join('')}
    <div class="boutons-bas">
      <button type="button" class="bouton danger" id="projet-supprimer">Supprimer cette fiche projet</button>
    </div>`;

  racine.querySelector('#projet-retour').addEventListener('click', () => { uaiOuvert = null; rafraichirProjets(); window.scrollTo(0, 0); });
  racine.querySelector('#bouton-formateurs').addEventListener('click', ouvrirFormateurs);
  racine.querySelector('#projet-pdf').addEventListener('click', () => exporterFicheProjet(uai));
  const zoneTexte = racine.querySelector('#besoins-texte');
  zoneTexte.addEventListener('change', async () => {
    const projet = await lireProjet(uai);
    projet.besoins_texte = zoneTexte.value;
    await enregistrerProjet(projet);
    racine.querySelector('#besoins-etat').textContent = `Enregistré à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}.`;
  });
  racine.querySelector('#projet-supprimer').addEventListener('click', async () => {
    const ok = await confirmer(`Supprimer définitivement la fiche projet de « ${e?.nom ?? uai} » (formations, financement, matériel, interlocuteurs, journal) ? Le suivi commercial n'est pas touché.`, 'Supprimer', true);
    if (!ok) return;
    await supprimerProjet(uai);
    uaiOuvert = null;
    signalerChangement();
    message('Fiche projet supprimée.');
  });
}

// ---------- Formulaires génériques ----------

function champHtml(champ, valeur) {
  const v = valeur ?? (typeof champ.defaut === 'function' ? champ.defaut() : champ.defaut) ?? '';
  const requis = champ.requis ? ' required' : '';
  const libelle = `${echapper(champ.libelle)}${champ.requis ? ' *' : ''}`;
  const aide = champ.aide ? ` placeholder="${echapper(champ.aide)}"` : '';
  switch (champ.type) {
    case 'textarea':
      return `<label class="champ">${libelle}<textarea name="${champ.nom}" rows="4"${requis}${aide}>${echapper(v)}</textarea></label>`;
    case 'select':
      return `<label class="champ">${libelle}<select name="${champ.nom}">${champ.options.map((o) => `<option${o === v ? ' selected' : ''}>${echapper(o)}</option>`).join('')}</select></label>`;
    case 'formateur':
      return `<label class="champ">${libelle}<select name="${champ.nom}"><option value="">— non défini —</option>${formateurs.map((f) => `<option value="${echapper(f.id)}"${f.id === v ? ' selected' : ''}>${echapper(f.nom)}${f.specialites ? ` (${echapper(f.specialites)})` : ''}</option>`).join('')}</select>
        ${formateurs.length ? '' : '<span class="aide">Aucun formateur enregistré : ajoutez-les avec le bouton « Formateurs » en haut de la fiche.</span>'}</label>`;
    case 'dates': {
      const dates = Array.isArray(v) && v.length ? v : [''];
      return `<fieldset class="cadre"><legend>${libelle}</legend>
        <div class="liste-dates">${dates.map((d) => `<span class="une-date"><input type="date" name="${champ.nom}" value="${echapper(d)}"><button type="button" class="bouton secondaire petit-bouton" data-retirer-date aria-label="Retirer cette date">✕</button></span>`).join('')}</div>
        <button type="button" class="bouton secondaire petit-bouton" data-ajouter-date="${champ.nom}">＋ Ajouter une date</button></fieldset>`;
    }
    default: {
      const type = champ.type === 'number' ? 'number' : champ.type;
      const extra = champ.type === 'number' ? ` inputmode="decimal" min="0" step="${champ.pas ?? 'any'}"` : '';
      const liste = champ.suggestions ? ` list="suggestions-${champ.nom}"` : '';
      return `<label class="champ">${libelle}<input type="${type}" name="${champ.nom}" value="${echapper(v)}"${requis}${extra}${liste}${aide} autocomplete="off">
        ${champ.suggestions ? `<datalist id="suggestions-${champ.nom}">${champ.suggestions.map((s) => `<option value="${echapper(s)}">`).join('')}</datalist>` : ''}</label>`;
    }
  }
}

function lireFormulaire(formulaire, champs) {
  const donnees = new FormData(formulaire);
  const valeurs = {};
  for (const c of champs) {
    if (c.type === 'dates') valeurs[c.nom] = donnees.getAll(c.nom).filter(Boolean).sort();
    else valeurs[c.nom] = String(donnees.get(c.nom) ?? '').trim();
  }
  return valeurs;
}

function brancherDates(fenetre) {
  fenetre.addEventListener('click', (ev) => {
    const ajouter = ev.target.closest('[data-ajouter-date]');
    if (ajouter) {
      const liste = ajouter.previousElementSibling;
      liste.insertAdjacentHTML('beforeend', `<span class="une-date"><input type="date" name="${echapper(ajouter.dataset.ajouterDate)}"><button type="button" class="bouton secondaire petit-bouton" data-retirer-date aria-label="Retirer cette date">✕</button></span>`);
      liste.lastElementChild.querySelector('input').focus();
    }
    const retirer = ev.target.closest('[data-retirer-date]');
    if (retirer) {
      const liste = retirer.closest('.liste-dates');
      if (liste.children.length > 1) retirer.parentElement.remove();
      else retirer.previousElementSibling.value = '';
    }
  });
}

async function ouvrirFormulaireElement(cle, id = null) {
  const s = SECTIONS[cle];
  const p = await lireProjet(uaiOuvert);
  const element = id ? p[cle].find((x) => x.id === id) : null;
  const fenetre = ouvrirFenetre(`${element ? 'Modifier' : 'Ajouter'} ${s.element}`, `
    <form class="formulaire">
      ${s.champs.map((c) => champHtml(c, element?.[c.nom])).join('')}
      <div class="boutons-bas">
        <button type="button" class="bouton secondaire" data-fermer>Annuler</button>
        <button type="submit" class="bouton principal">Enregistrer</button>
      </div>
    </form>`);
  brancherDates(fenetre);
  const formulaire = fenetre.querySelector('form');
  formulaire.querySelector('[data-fermer]').addEventListener('click', fermerFenetre);
  formulaire.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    await enregistrerElement(uaiOuvert, cle, { ...(element ?? {}), ...lireFormulaire(formulaire, s.champs) });
    fermerFenetre();
    signalerChangement();
    message('Enregistré.');
  });
}

// ---------- Formateurs ----------

const CHAMPS_FORMATEUR = [
  { nom: 'nom', libelle: 'Nom', type: 'text', requis: true },
  { nom: 'mail', libelle: 'Mail', type: 'email' },
  { nom: 'telephone', libelle: 'Téléphone', type: 'tel' },
  { nom: 'specialites', libelle: 'Spécialités', type: 'text', aide: 'Ex. : iPad, IA, Microsoft 365' },
];

async function ouvrirFormateurs() {
  formateurs = (await listerFormateurs()).sort((a, b) => comparerFr(a.nom, b.nom));
  const fenetre = ouvrirFenetre('Formateurs', `
    <p class="aide">Liste commune à tous les projets : un formateur enregistré ici peut être choisi dans n'importe quelle formation.</p>
    <div class="historique">${formateurs.map((f) => `
      <article class="action">
        <div class="action-entete"><strong>${echapper(f.nom)}</strong>${f.specialites ? `<span class="doux">${echapper(f.specialites)}</span>` : ''}</div>
        <p>${[f.mail && `<a href="mailto:${echapper(f.mail)}">${echapper(f.mail)}</a>`, f.telephone && `<a href="tel:${echapper(f.telephone.replace(/\s/g, ''))}">${echapper(f.telephone)}</a>`].filter(Boolean).join(' · ') || '<span class="doux">pas de coordonnées</span>'}</p>
        <div class="action-boutons">
          <button type="button" class="bouton secondaire petit-bouton" data-modifier-formateur="${echapper(f.id)}">Modifier</button>
          <button type="button" class="bouton secondaire petit-bouton" data-supprimer-formateur="${echapper(f.id)}">Supprimer</button>
        </div>
      </article>`).join('') || '<p class="doux">Aucun formateur pour l\'instant.</p>'}</div>
    <div class="boutons-bas"><button type="button" class="bouton principal" id="formateur-ajouter">＋ Ajouter un formateur</button></div>`);
  fenetre.querySelector('#formateur-ajouter').addEventListener('click', () => ouvrirFormulaireFormateur(null));
  fenetre.querySelectorAll('[data-modifier-formateur]').forEach((b) => b.addEventListener('click', () => ouvrirFormulaireFormateur(b.dataset.modifierFormateur)));
  fenetre.querySelectorAll('[data-supprimer-formateur]').forEach((b) => b.addEventListener('click', async () => {
    const f = formateurs.find((x) => x.id === b.dataset.supprimerFormateur);
    const projets = await listerProjetsComplets();
    const utilise = projets.reduce((n, p) => n + p.formations.filter((fo) => fo.formateur_id === f.id).length, 0);
    const ok = await confirmer(`Supprimer « ${f.nom} » de la liste des formateurs ?${utilise ? ` Il est indiqué sur ${utilise} formation(s) : elles afficheront « formateur non défini ».` : ''}`, 'Supprimer', true);
    if (ok) {
      await supprimerFormateur(f.id);
      signalerChangement();
      message('Formateur supprimé.');
    }
    ouvrirFormateurs();
  }));
}

function ouvrirFormulaireFormateur(id) {
  const f = id ? formateurs.find((x) => x.id === id) : null;
  const fenetre = ouvrirFenetre(f ? 'Modifier le formateur' : 'Ajouter un formateur', `
    <form class="formulaire">
      ${CHAMPS_FORMATEUR.map((c) => champHtml(c, f?.[c.nom])).join('')}
      <div class="boutons-bas">
        <button type="button" class="bouton secondaire" id="formateur-annuler">Annuler</button>
        <button type="submit" class="bouton principal">Enregistrer</button>
      </div>
    </form>`);
  const formulaire = fenetre.querySelector('form');
  fenetre.querySelector('#formateur-annuler').addEventListener('click', ouvrirFormateurs);
  formulaire.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    await enregistrerFormateur({ ...(f ?? {}), ...lireFormulaire(formulaire, CHAMPS_FORMATEUR) });
    signalerChangement();
    message('Formateur enregistré.');
    ouvrirFormateurs();
  });
}

// ---------- Export PDF de la fiche projet ----------

function nomFichier(texte) {
  return String(texte).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

export async function genererPdfProjet(uai) {
  const JsPDF = await chargerPdf();
  const p = await lireProjet(uai);
  const e = etablissements.get(uai);
  const t = pdfTexte;
  const doc = new JsPDF({ unit: 'mm', format: 'a4' });
  const marge = 14;
  const largeur = doc.internal.pageSize.getWidth();
  const hauteur = doc.internal.pageSize.getHeight();
  const BLEU = [31, 78, 121];
  let y = 18;
  const place = (besoin) => { if (y + besoin > hauteur - 16) { doc.addPage(); y = 18; } };
  const titreSection = (texte) => {
    y += 2;
    place(18);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12.5); doc.setTextColor(...BLEU);
    doc.text(t(texte), marge, y); y += 3;
  };
  const paragraphe = (texte, style = 'normal') => {
    doc.setFont('helvetica', style); doc.setFontSize(9.5); doc.setTextColor(40);
    const lignes = doc.splitTextToSize(t(texte), largeur - 2 * marge);
    place(4.4 * lignes.length + 2);
    doc.text(lignes, marge, y + 3); y += 4.4 * lignes.length + 4;
  };
  const tableau = (head, body, options = {}) => {
    if (!body.length) { paragraphe('Rien de renseigné.', 'italic'); return; }
    doc.autoTable({
      startY: y, head: [head.map(t)], body: body.map((l) => l.map((c) => t(c ?? ''))),
      margin: { left: marge, right: marge, bottom: 16 }, theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 1.6, overflow: 'linebreak', valign: 'top' },
      headStyles: { fillColor: [220, 231, 242], textColor: 30, fontStyle: 'bold' },
      ...options,
    });
    y = doc.lastAutoTable.finalY + 7;
  };

  doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(...BLEU);
  const titre = doc.splitTextToSize(t(`Fiche projet - ${e?.nom ?? uai}`), largeur - 2 * marge);
  doc.text(titre, marge, y); y += 7 * titre.length;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(70);
  doc.text(t([e?.commune, e?.sous_type || e?.type, e?.chef_nom && `Chef d'établissement : ${avecMention(uai, e.chef_nom, oppositions)}`].filter(Boolean).join(' | ')), marge, y); y += 5;
  doc.text(t(`Projet ouvert le ${new Date(p.cree_le).toLocaleDateString('fr-FR')} - fiche établie le ${new Date().toLocaleDateString('fr-FR')}`), marge, y); y += 8;

  titreSection('Synthèse');
  tableau(['Indicateur', 'Valeur'], [
    ['Formations (non annulées)', String(p.formations.filter((f) => f.statut !== 'Annulée').length)],
    ['Participants (total)', String(totalParticipants(p))],
    ['Heures de formation', String(totalHeures(p))],
    ['Financement accordé', euros(totalFinancement(p, 'Accordé'))],
    ['Financement demandé (en attente)', euros(totalFinancement(p, 'Demandé'))],
  ], { tableWidth: 120, columnStyles: { 1: { halign: 'right', cellWidth: 40 } } });

  titreSection('Besoins pédagogiques');
  if (p.besoins_texte.trim()) paragraphe(p.besoins_texte);
  if (p.besoins.length) paragraphe(p.besoins.map((b) => `- ${b.texte}`).join('\n'));
  if (!p.besoins_texte.trim() && !p.besoins.length) paragraphe('Rien de renseigné.', 'italic');

  titreSection('Formations programmées');
  tableau(['Intitulé', 'Date(s)', 'Durée', 'Lieu', 'Formateur', 'Part.', 'Statut'],
    [...p.formations].sort(SECTIONS.formations.trier).map((f) => [f.intitule, listeDates(f.dates), f.duree ? `${f.duree} h` : '', f.lieu, nomFormateur(f.formateur_id), String(f.participants ?? ''), f.statut]),
    { columnStyles: { 1: { cellWidth: 26 }, 2: { cellWidth: 13 }, 5: { cellWidth: 11, halign: 'right' }, 6: { cellWidth: 18 } } });

  titreSection('Financement');
  tableau(['Source', 'Montant', 'Référence du dossier', 'État'],
    p.financements.map((f) => [f.source, f.montant !== '' && f.montant != null ? euros(f.montant) : '', f.reference, f.etat]),
    { columnStyles: { 1: { halign: 'right' } } });

  titreSection('Matériel');
  tableau(['Type', 'Quantité', 'Statut'], p.materiel.map((m) => [m.type, String(m.quantite ?? ''), m.statut]), { columnStyles: { 1: { halign: 'right', cellWidth: 22 } } });

  const utilises = formateurs.filter((f) => p.formations.some((fo) => fo.formateur_id === f.id));
  if (utilises.length) {
    titreSection('Formateurs');
    tableau(['Nom', 'Spécialités', 'Mail', 'Téléphone'], utilises.map((f) => [f.nom, f.specialites, f.mail, f.telephone]));
  }

  titreSection('Interlocuteurs');
  tableau(['Nom', 'Fonction', 'Mail', 'Téléphone', 'Rôle dans le projet'], p.interlocuteurs.map((i) => [avecMention(uai, i.nom, oppositions), i.fonction, i.mail, i.telephone, i.role]));

  titreSection('Journal du projet');
  tableau(['Date', 'Commentaire'], [...p.journal].sort(SECTIONS.journal.trier).map((j) => [dateFr(j.date), j.texte]), { columnStyles: { 0: { cellWidth: 22 } } });

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(120);
    doc.text(t(`Prospection Sophiae Réunion - fiche projet ${e?.nom ?? ''}`).slice(0, 110), marge, hauteur - 8);
    doc.text(`Page ${i} / ${pages}`, largeur - marge, hauteur - 8, { align: 'right' });
  }
  doc.setProperties({ title: t(`Fiche projet - ${e?.nom ?? uai}`), creator: 'Prospection Sophiae Réunion' });
  return new File([doc.output('blob')], `Projet-${nomFichier(e?.nom ?? uai)}-${aujourdhui()}.pdf`, { type: 'application/pdf' });
}

async function exporterFicheProjet(uai) {
  const fenetre = ouvrirFenetre('Fiche projet (PDF)', '<p class="aide">Préparation en cours…</p>');
  try {
    const fichier = await genererPdfProjet(uai);
    fenetre.querySelector('.fenetre-corps').innerHTML = `
      <div class="fichier-pret">
        <span class="nom-fichier">📄 ${echapper(fichier.name)} <span class="doux petit">(${Math.max(1, Math.round(fichier.size / 1024))} Ko)</span></span>
        <span class="fichier-boutons">
          ${peutPartager(fichier) ? '<button type="button" class="bouton principal" id="pdf-partager">Partager…</button>' : ''}
          <button type="button" class="bouton secondaire" id="pdf-telecharger">Télécharger</button>
        </span>
      </div>`;
    fenetre.querySelector('#pdf-partager')?.addEventListener('click', () => partager(fichier));
    fenetre.querySelector('#pdf-telecharger').addEventListener('click', () => telecharger(fichier));
  } catch (erreur) {
    console.error(erreur);
    fenetre.querySelector('.fenetre-corps').innerHTML = `<p class="avertissement">L'export a échoué : ${echapper(erreur.message)}</p>`;
  }
}

// ---------- Démarrage ----------

export async function initialiserProjets(element) {
  racine = element;
  racine.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (b?.dataset.ajouter) return ouvrirFormulaireElement(b.dataset.ajouter);
    if (b?.dataset.modifier) return ouvrirFormulaireElement(b.dataset.modifier, b.dataset.id);
    if (b?.dataset.supprimer) {
      const s = SECTIONS[b.dataset.supprimer];
      const ok = await confirmer(`Supprimer cet élément (${s.titre.toLowerCase()}) ?`, 'Supprimer', true);
      if (ok) {
        await supprimerElement(uaiOuvert, b.dataset.supprimer, b.dataset.id);
        signalerChangement();
        message('Supprimé.');
      }
      return;
    }
    if (b || ev.target.closest('a')) return;
    const carte = ev.target.closest('[data-ouvrir]');
    if (carte) { await afficherProjet(carte.dataset.ouvrir); window.scrollTo(0, 0); }
  });
  racine.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target.dataset?.ouvrir) afficherProjet(ev.target.dataset.ouvrir);
  });
  await rafraichirProjets();
}

// Ouvre directement la fiche d'un projet (utilisé après « Basculer en gestion de projet »).
export async function ouvrirProjet(uai) {
  await charger();
  await afficherProjet(uai);
}
