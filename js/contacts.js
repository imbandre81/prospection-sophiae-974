// Contacts = personnes nommées dans l'application (données personnelles) :
// chefs d'établissement (Annuaire), interlocuteurs des actions (Suivi commercial)
// et interlocuteurs des projets (Gestion de projet).
// Pour chaque contact : case « s'oppose à être contacté » et suppression définitive.

import { lire, enregistrer, lireTout } from './db.js';
import { listerEtablissements, modifierEtablissement } from './etablissements.js';
import { normaliser, comparerFr } from './ui.js';

export function cleContact(uai, nom) {
  return `${uai}|${normaliser(nom).replace(/\s+/g, ' ').trim()}`;
}

// Liste d'opposition : [{ cle, depuis }]. La clé ne contient que l'établissement
// et le nom simplifié (minimisation des données).
async function lireListeOppositions() {
  const brut = (await lire('reglages', 'oppositions')) ?? [];
  return brut.map((o) => (typeof o === 'string' ? { cle: o, depuis: '' } : o));
}

export async function lireOppositions() {
  return new Set((await lireListeOppositions()).map((o) => o.cle));
}

export async function definirOpposition(cle, oppose) {
  const liste = (await lireListeOppositions()).filter((o) => o.cle !== cle);
  if (oppose) liste.push({ cle, depuis: new Date().toISOString() });
  await enregistrer('reglages', liste, 'oppositions');
}

// Oppositions dont la personne a été supprimée de la base (liste « repoussoir »).
export async function oppositionsSansContact(contacts) {
  const presents = new Set(contacts.map((c) => c.cle));
  return (await lireListeOppositions()).filter((o) => !presents.has(o.cle));
}

export const MENTION_OPPOSITION = "s'oppose à être contacté";

// Nom suivi de la mention d'opposition si besoin (pour l'affichage et les exports).
export function avecMention(uai, nom, oppositions) {
  if (!nom) return '';
  return oppositions.has(cleContact(uai, nom)) ? `${nom} (${MENTION_OPPOSITION})` : nom;
}

export async function listerContacts() {
  const [etablissements, actions, projets, oppositions] = await Promise.all([
    listerEtablissements(), lireTout('actions'), lireTout('projets'), lireOppositions(),
  ]);
  const parUai = new Map(etablissements.map((e) => [e.uai, e]));
  const contacts = new Map();
  const ajouter = (uai, nom, source, details = {}) => {
    if (!nom?.trim()) return;
    const cle = cleContact(uai, nom);
    if (!contacts.has(cle)) {
      contacts.set(cle, { cle, uai, nom: nom.trim(), etablissement: parUai.get(uai)?.nom ?? uai, commune: parUai.get(uai)?.commune ?? '', sources: [], oppose: oppositions.has(cle) });
    }
    const c = contacts.get(cle);
    c.sources.push(source);
    for (const [k, v] of Object.entries(details)) if (v && !c[k]) c[k] = v;
  };
  for (const e of etablissements) ajouter(e.uai, e.chef_nom, "Chef d'établissement");
  for (const p of projets) for (const i of p.interlocuteurs ?? []) ajouter(p.uai, i.nom, 'Interlocuteur du projet', { fonction: i.fonction, mail: i.mail, telephone: i.telephone });
  const nbActions = new Map();
  for (const a of actions) {
    if (!a.interlocuteur?.trim()) continue;
    const cle = cleContact(a.uai, a.interlocuteur);
    nbActions.set(cle, (nbActions.get(cle) ?? 0) + 1);
    if (nbActions.get(cle) === 1) ajouter(a.uai, a.interlocuteur, 'Interlocuteur des actions');
  }
  for (const c of contacts.values()) {
    const n = nbActions.get(c.cle);
    if (n) c.sources = c.sources.map((s) => (s === 'Interlocuteur des actions' ? `Cité dans ${n} action${n > 1 ? 's' : ''}` : s));
  }
  return [...contacts.values()].sort((a, b) => comparerFr(a.etablissement, b.etablissement) || comparerFr(a.nom, b.nom));
}

// Supprime le nom de la personne partout où il apparaît pour cet établissement.
// garderOpposition : conserve la trace de son opposition (recommandation CNIL : 3 ans minimum).
export async function supprimerContact(cle, garderOpposition = false) {
  const [uai] = cle.split('|');
  const memeNom = (nom) => nom && cleContact(uai, nom) === cle;

  const fiche = await lire('fiches', uai);
  if (fiche && memeNom(fiche.chef_nom)) await modifierEtablissement(uai, { chef_nom: '' });

  for (const a of await lireTout('actions')) {
    if (a.uai === uai && memeNom(a.interlocuteur)) {
      a.interlocuteur = '';
      a.maj = new Date().toISOString();
      await enregistrer('actions', a);
    }
  }
  const projet = await lire('projets', uai);
  if (projet?.interlocuteurs?.some((i) => memeNom(i.nom))) {
    projet.interlocuteurs = projet.interlocuteurs.filter((i) => !memeNom(i.nom));
    projet.maj = new Date().toISOString();
    await enregistrer('projets', projet);
  }
  if (!garderOpposition) await definirOpposition(cle, false);
}
