// Données des établissements = annuaire officiel (fichier data/annuaire.json)
// + fiches locales (IndexedDB) qui contiennent UNIQUEMENT ce que l'utilisatrice
// a saisi ou modifié. On recombine les deux à l'affichage.

import { lireTout, lire, enregistrer, supprimer } from './db.js';

export const TYPES = ['1er degré', 'Collège', 'Lycée', 'MFR'];

export const STATUTS = [
  'À contacter',
  'Contacté',
  'RDV 1 obtenu',
  'RDV 1 fait',
  'Proposition envoyée',
  'Signé',
  'Perdu',
];

// Champs de l'annuaire officiel que l'on peut corriger à la main.
export const CHAMPS_MODIFIABLES = ['nom', 'sous_type', 'adresse', 'code_postal', 'commune', 'telephone', 'mail', 'web', 'contrat'];

let annuaire = { source: null, etablissements: [] };

export async function chargerAnnuaire() {
  const reponse = await fetch('data/annuaire.json', { cache: 'no-cache' });
  if (!reponse.ok) throw new Error("Impossible de lire l'annuaire (data/annuaire.json).");
  annuaire = await reponse.json();
  return annuaire;
}

export function sourceAnnuaire() {
  return annuaire.source;
}

export function etablissementsOfficiels() {
  return annuaire.etablissements;
}

// Après une mise à jour de l'annuaire : la copie de secours de chaque fiche
// est remplacée par la nouvelle version officielle (vos corrections restent).
export async function actualiserCopiesOfficielles() {
  const parUai = new Map(annuaire.etablissements.map((e) => [e.uai, e]));
  for (const f of await lireTout('fiches')) {
    const officiel = parUai.get(f.uai);
    if (!f.manuel && officiel) {
      f.copie_officielle = { ...officiel };
      await enregistrer('fiches', f);
    }
  }
}

// Abandonne une correction pour reprendre la valeur officielle d'un champ.
export async function adopterValeurOfficielle(uai, champ) {
  const f = await lire('fiches', uai);
  if (!f?.modifs || !(champ in f.modifs)) return;
  delete f.modifs[champ];
  f.maj = maintenant();
  await enregistrer('fiches', f);
}

function maintenant() {
  return new Date().toISOString();
}

// Combine une ligne officielle (peut être absente) et une fiche locale (peut être absente).
function combiner(officiel, fiche) {
  const base = officiel ?? fiche?.copie_officielle ?? fiche?.donnees ?? {};
  const e = { ...base, ...(fiche?.modifs ?? {}) };
  e.uai = officiel?.uai ?? fiche.uai;
  e.manuel = Boolean(fiche?.manuel);
  e.absent_annuaire = !officiel && !e.manuel;
  e.chef_nom = fiche?.chef_nom ?? '';
  e.suivi = Boolean(fiche?.suivi);
  e.statut = e.suivi ? (fiche.statut || STATUTS[0]) : '';
  e.champs_modifies = Object.keys(fiche?.modifs ?? {});
  e.fiche = fiche ?? null;
  return e;
}

export async function listerEtablissements() {
  const fiches = await lireTout('fiches');
  const parUai = new Map(fiches.map((f) => [f.uai, f]));
  const liste = annuaire.etablissements.map((o) => {
    const f = parUai.get(o.uai);
    parUai.delete(o.uai);
    return combiner(o, f);
  });
  // Fiches ajoutées à la main, ou établissements suivis qui ont disparu de l'annuaire officiel.
  for (const f of parUai.values()) {
    if (f.manuel || f.suivi || f.chef_nom || Object.keys(f.modifs ?? {}).length) liste.push(combiner(null, f));
  }
  return liste;
}

function officielParUai(uai) {
  return annuaire.etablissements.find((e) => e.uai === uai) ?? null;
}

async function ficheOuNouvelle(uai) {
  const existante = await lire('fiches', uai);
  if (existante) return existante;
  const officiel = officielParUai(uai);
  return {
    uai,
    manuel: false,
    // Copie de secours : si l'établissement disparaît un jour de l'annuaire, on ne perd rien.
    copie_officielle: officiel ? { ...officiel } : null,
    modifs: {},
    chef_nom: '',
    suivi: false,
    statut: '',
    cree_le: maintenant(),
  };
}

export async function definirSuivi(uai, suivi) {
  const f = await ficheOuNouvelle(uai);
  f.suivi = suivi;
  if (suivi && !f.statut) {
    f.statut = STATUTS[0];
    f.historique_statuts = [...(f.historique_statuts ?? []), { date: maintenant(), de: '', a: STATUTS[0] }];
  }
  if (suivi && !f.suivi_depuis) f.suivi_depuis = maintenant();
  f.maj = maintenant();
  await enregistrer('fiches', f);
}

export async function definirStatut(uai, statut) {
  const f = await ficheOuNouvelle(uai);
  if (f.statut === statut) return;
  // Historique des changements de statut (utile pour les exports par période).
  f.historique_statuts = [...(f.historique_statuts ?? []), { date: maintenant(), de: f.statut || '', a: statut }];
  f.statut = statut;
  f.maj = maintenant();
  await enregistrer('fiches', f);
}

// valeurs = { nom, telephone, ..., chef_nom }
export async function modifierEtablissement(uai, valeurs) {
  const f = await ficheOuNouvelle(uai);
  if ('chef_nom' in valeurs) f.chef_nom = valeurs.chef_nom.trim();
  if (f.manuel) {
    for (const champ of [...CHAMPS_MODIFIABLES, 'type']) {
      if (champ in valeurs) f.donnees[champ] = valeurs[champ].trim();
    }
  } else {
    const officiel = officielParUai(uai) ?? f.copie_officielle ?? {};
    for (const champ of CHAMPS_MODIFIABLES) {
      if (!(champ in valeurs)) continue;
      const v = valeurs[champ].trim();
      if (v === (officiel[champ] ?? '')) delete f.modifs[champ];
      else f.modifs[champ] = v;
    }
  }
  f.maj = maintenant();
  await enregistrer('fiches', f);
}

// Efface les corrections faites sur les données officielles (garde chef, suivi, statut).
export async function retablirOfficiel(uai) {
  const f = await lire('fiches', uai);
  if (!f || f.manuel) return;
  f.modifs = {};
  f.maj = maintenant();
  await enregistrer('fiches', f);
}

export async function ajouterEtablissement(valeurs) {
  const uai = 'MANUEL-' + Date.now().toString(36).toUpperCase();
  const donnees = { uai };
  for (const champ of [...CHAMPS_MODIFIABLES, 'type']) donnees[champ] = (valeurs[champ] ?? '').trim();
  await enregistrer('fiches', {
    uai,
    manuel: true,
    donnees,
    modifs: {},
    chef_nom: (valeurs.chef_nom ?? '').trim(),
    suivi: false,
    statut: '',
    cree_le: maintenant(),
    maj: maintenant(),
  });
  return uai;
}

export async function supprimerEtablissementManuel(uai) {
  const f = await lire('fiches', uai);
  if (f?.manuel) await supprimer('fiches', uai);
}
