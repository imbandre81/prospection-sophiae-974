// Historique d'actions du suivi commercial (appels, mails, visites, RDV…)
// et bascule des établissements signés vers la gestion de projet.

import { lireTout, lire, enregistrer, supprimer } from './db.js';

export const TYPES_ACTION = ['Appel', 'Mail', 'Visite', 'RDV 1', 'Relance', 'Autre'];

// Date du jour au format AAAA-MM-JJ, heure de l'appareil.
export function aujourdhui() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// « 2026-12-05 » -> « 05/12/2026 »
export function dateFr(jour) {
  if (!jour) return '';
  const [a, m, j] = String(jour).slice(0, 10).split('-');
  return a && m && j ? `${j}/${m}/${a}` : String(jour);
}

// État d'une prochaine action : 'fait', 'retard', 'aujourdhui', 'bientot' (7 jours), 'plus-tard', 'sans-date'.
export function etatEcheance(action) {
  if (action.fait) return 'fait';
  if (!action.echeance) return 'sans-date';
  const auj = aujourdhui();
  if (action.echeance < auj) return 'retard';
  if (action.echeance === auj) return 'aujourdhui';
  const dans7 = new Date();
  dans7.setDate(dans7.getDate() + 7);
  const limite = `${dans7.getFullYear()}-${String(dans7.getMonth() + 1).padStart(2, '0')}-${String(dans7.getDate()).padStart(2, '0')}`;
  return action.echeance <= limite ? 'bientot' : 'plus-tard';
}

// Une action a-t-elle une « prochaine action » encore à faire ?
export function estAFaire(action) {
  return Boolean(action.prochaine_action?.trim()) && !action.fait;
}

// Tri : la plus récente en premier.
export function trierActionsRecentes(actions) {
  return [...actions].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || (b.cree_le ?? '').localeCompare(a.cree_le ?? ''));
}

// Tri de la vue « À faire » : échéance la plus proche d'abord, sans date à la fin.
export function trierAFaire(actions) {
  return [...actions].sort((a, b) => (a.echeance || '9999').localeCompare(b.echeance || '9999') || (a.date ?? '').localeCompare(b.date ?? ''));
}

export async function listerActions() {
  return lireTout('actions');
}

export async function enregistrerAction(valeurs) {
  const maintenant = new Date().toISOString();
  const precedente = valeurs.id ? await lire('actions', valeurs.id) : null;
  const action = {
    ...(precedente ?? {}),
    id: valeurs.id || 'A-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    uai: valeurs.uai,
    date: valeurs.date || aujourdhui(),
    type: valeurs.type || 'Autre',
    interlocuteur: (valeurs.interlocuteur ?? '').trim(),
    resume: (valeurs.resume ?? '').trim(),
    commentaire: (valeurs.commentaire ?? '').trim(),
    prochaine_action: (valeurs.prochaine_action ?? '').trim(),
    echeance: valeurs.echeance || '',
    fait: Boolean(valeurs.fait),
    cree_le: precedente?.cree_le ?? maintenant,
    maj: maintenant,
  };
  action.fait_le = action.fait ? (precedente?.fait_le || maintenant) : '';
  await enregistrer('actions', action);
  return action;
}

export async function marquerFait(id, fait) {
  const action = await lire('actions', id);
  if (!action) return;
  action.fait = fait;
  action.fait_le = fait ? new Date().toISOString() : '';
  action.maj = new Date().toISOString();
  await enregistrer('actions', action);
}

export async function supprimerAction(id) {
  await supprimer('actions', id);
}

// ---------- Gestion de projet ----------

export async function listerProjets() {
  return lireTout('projets');
}

export async function basculerEnProjet(uai) {
  const existant = await lire('projets', uai);
  if (existant) return existant;
  const projet = { uai, cree_le: new Date().toISOString() };
  await enregistrer('projets', projet);
  return projet;
}
