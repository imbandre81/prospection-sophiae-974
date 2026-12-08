// Données de la gestion de projet (établissements signés) et liste des formateurs.

import { lireTout, lire, enregistrer, supprimer } from './db.js';

export const STATUTS_FORMATION = ['Prévue', 'Réalisée', 'Annulée'];
export const SOURCES_FINANCEMENT = ['Formiris', 'Fonds propres', 'Mixte', 'Autre'];
export const ETATS_FINANCEMENT = ['Demandé', 'Accordé', 'Refusé'];
export const STATUTS_MATERIEL = ['À commander', 'Commandé', 'Livré', 'Installé'];
export const TYPES_MATERIEL = ['iPad', 'Tablette', 'Ordinateur portable', 'Mac', 'Écran interactif', 'Apple TV', 'Borne Wi-Fi', 'Chariot de rechargement', 'Clavier / coque', 'Apple Pencil / stylet'];

// Listes d'éléments d'une fiche projet.
export const LISTES = ['besoins', 'formations', 'financements', 'materiel', 'interlocuteurs', 'journal'];

export function nouvelId(prefixe) {
  return `${prefixe}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function completer(projet) {
  const p = { besoins_texte: '', ...projet };
  for (const l of LISTES) p[l] = Array.isArray(p[l]) ? p[l] : [];
  return p;
}

export async function listerProjetsComplets() {
  return (await lireTout('projets')).map(completer);
}

export async function lireProjet(uai) {
  const p = await lire('projets', uai);
  return p ? completer(p) : null;
}

export async function enregistrerProjet(projet) {
  projet.maj = new Date().toISOString();
  await enregistrer('projets', projet);
}

// Ajoute ou remplace un élément (repéré par son id) dans une liste du projet.
export async function enregistrerElement(uai, liste, element) {
  const p = await lireProjet(uai);
  if (!p) return;
  const el = { ...element, id: element.id || nouvelId(liste.slice(0, 3)) };
  const i = p[liste].findIndex((x) => x.id === el.id);
  if (i === -1) p[liste].push(el); else p[liste][i] = el;
  await enregistrerProjet(p);
}

export async function supprimerElement(uai, liste, id) {
  const p = await lireProjet(uai);
  if (!p) return;
  p[liste] = p[liste].filter((x) => x.id !== id);
  await enregistrerProjet(p);
}

export async function supprimerProjet(uai) {
  await supprimer('projets', uai);
}

// ---------- Formateurs (liste réutilisable entre projets) ----------

export async function listerFormateurs() {
  return lireTout('formateurs');
}

export async function enregistrerFormateur(f) {
  const formateur = { ...f, id: f.id || nouvelId('FOR') };
  await enregistrer('formateurs', formateur);
  return formateur;
}

export async function supprimerFormateur(id) {
  await supprimer('formateurs', id);
}

// ---------- Calculs ----------

export function totalParticipants(projet) {
  return projet.formations.filter((f) => f.statut !== 'Annulée').reduce((s, f) => s + (Number(f.participants) || 0), 0);
}

export function totalHeures(projet) {
  return projet.formations.filter((f) => f.statut !== 'Annulée').reduce((s, f) => s + (Number(f.duree) || 0), 0);
}

export function totalFinancement(projet, etat) {
  return projet.financements.filter((f) => !etat || f.etat === etat).reduce((s, f) => s + (Number(f.montant) || 0), 0);
}

export function prochaineFormation(projet, aujourdhui) {
  return projet.formations
    .filter((f) => f.statut === 'Prévue')
    .map((f) => ({ ...f, prochaine_date: [...(f.dates ?? [])].sort().find((d) => d >= aujourdhui) }))
    .filter((f) => f.prochaine_date)
    .sort((a, b) => a.prochaine_date.localeCompare(b.prochaine_date))[0] ?? null;
}

export function euros(n) {
  return (Number(n) || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
}
