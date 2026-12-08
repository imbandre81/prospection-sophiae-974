// Réglages : sauvegarde / restauration, rappel de sauvegarde, mise à jour de
// l'annuaire, contacts (RGPD), page « À propos / RGPD », « Tout effacer ».

import { lire, enregistrer, lireTout, toutLire, toutRemplacer, toutEffacer, MAGASINS } from './db.js';
import {
  sourceAnnuaire, etablissementsOfficiels, CHAMPS_MODIFIABLES,
  actualiserCopiesOfficielles, adopterValeurOfficielle,
} from './etablissements.js';
import { aujourdhui } from './actions.js';
import { listerContacts, definirOpposition, supprimerContact, oppositionsSansContact, MENTION_OPPOSITION } from './contacts.js';
import { peutPartager, partager, telecharger } from './exports.js';
import { estInstallee, horsConnexionDisponible, versionApplication, verifierMiseAJour } from './pwa.js';
import { echapper, formaterDate, message, ouvrirFenetre, fermerFenetre, confirmer, signalerChangement, normaliser } from './ui.js';

const APPLICATION = 'prospection-sophiae-reunion';
const FORMAT = 1;
const JOUR = 24 * 60 * 60 * 1000;

// ---------- Sauvegarde ----------

async function creerSauvegarde() {
  // La date est enregistrée avant la lecture, pour qu'elle figure dans la sauvegarde
  // (après une restauration, l'application sait de quand date la dernière sauvegarde).
  const cree_le = new Date().toISOString();
  await enregistrer('reglages', { le: cree_le }, 'derniere_sauvegarde');
  const donnees = await toutLire();
  const contenu = {
    application: APPLICATION,
    format: FORMAT,
    cree_le,
    annuaire_extrait_le: sourceAnnuaire()?.extrait_le ?? null,
    donnees,
  };
  const fichier = new File([JSON.stringify(contenu, null, 1)], `Sauvegarde-CRM-Sophiae-Reunion-${aujourdhui()}.json`, { type: 'application/json' });
  return { fichier, donnees };
}

function resumeDonnees(donnees) {
  const fiches = donnees.fiches ?? [];
  return [
    `${fiches.filter((f) => f.suivi).length} établissement(s) suivi(s)`,
    `${fiches.filter((f) => f.manuel).length} ajouté(s) à la main`,
    `${(donnees.actions ?? []).length} action(s)`,
    `${(donnees.projets ?? []).length} projet(s)`,
    `${(donnees.formateurs ?? []).length} formateur(s)`,
  ].join(', ');
}

export async function ouvrirSauvegarde() {
  const fenetre = ouvrirFenetre('Exporter une sauvegarde', '<p class="aide">Préparation…</p>');
  const { fichier, donnees } = await creerSauvegarde();
  fenetre.querySelector('.fenetre-corps').innerHTML = `
    <p>Votre sauvegarde contient : ${echapper(resumeDonnees(donnees))}.</p>
    <div class="fichier-pret">
      <span class="nom-fichier">💾 ${echapper(fichier.name)} <span class="doux petit">(${Math.max(1, Math.round(fichier.size / 1024))} Ko)</span></span>
      <span class="fichier-boutons">
        ${peutPartager(fichier) ? '<button type="button" class="bouton principal" id="sauvegarde-partager">Partager…</button>' : ''}
        <button type="button" class="bouton secondaire" id="sauvegarde-telecharger">Télécharger</button>
      </span>
    </div>
    <p class="avertissement">Ce fichier contient vos données (noms, commentaires…). Rangez-le dans un endroit sûr et privé, par exemple
      « Enregistrer dans Fichiers » › iCloud Drive ou « Sur mon iPad ». Ne le publiez jamais et ne le mettez pas dans le dossier du code sur GitHub.</p>`;
  fenetre.querySelector('#sauvegarde-partager')?.addEventListener('click', () => partager(fichier));
  fenetre.querySelector('#sauvegarde-telecharger').addEventListener('click', () => telecharger(fichier));
  majBandeaux();
}

// ---------- Restauration ----------

function verifierSauvegarde(contenu) {
  if (contenu?.application !== APPLICATION || !contenu.donnees) throw new Error("Ce fichier n'est pas une sauvegarde de « Prospection Sophiae Réunion ».");
  if (contenu.format > FORMAT) throw new Error('Cette sauvegarde vient d\'une version plus récente de l\'application : mettez d\'abord l\'application à jour.');
  for (const nom of MAGASINS) {
    if (contenu.donnees[nom] !== undefined && !Array.isArray(contenu.donnees[nom])) throw new Error(`Sauvegarde abîmée (partie « ${nom} »).`);
  }
}

export function ouvrirRestauration() {
  const fenetre = ouvrirFenetre('Restaurer une sauvegarde', `
    <p>Choisissez un fichier <strong>Sauvegarde-CRM-Sophiae-Reunion-….json</strong> (dans Fichiers sur l'iPad).</p>
    <label class="bouton principal choisir-fichier">Choisir le fichier…<input type="file" id="fichier-sauvegarde" accept=".json,application/json"></label>
    <div id="restauration-etat"></div>`);
  fenetre.querySelector('#fichier-sauvegarde').addEventListener('change', async (ev) => {
    const zone = fenetre.querySelector('#restauration-etat');
    const fichier = ev.target.files?.[0];
    if (!fichier) return;
    let contenu;
    try {
      contenu = JSON.parse(await fichier.text());
      verifierSauvegarde(contenu);
    } catch (erreur) {
      zone.innerHTML = `<p class="avertissement">${echapper(erreur instanceof SyntaxError ? "Ce fichier n'est pas lisible (format JSON attendu)." : erreur.message)}</p>`;
      return;
    }
    zone.innerHTML = `
      <p>Sauvegarde du <strong>${echapper(formaterDate(contenu.cree_le))}</strong> : ${echapper(resumeDonnees(contenu.donnees))}.</p>
      <p class="avertissement">La restauration <strong>remplace toutes les données actuelles</strong> de cet appareil. Conseil : exportez d'abord une sauvegarde de vos données actuelles.</p>
      <div class="boutons-bas"><button type="button" class="bouton danger" id="restaurer">Remplacer mes données par cette sauvegarde</button></div>`;
    zone.querySelector('#restaurer').addEventListener('click', async () => {
      const ok = await confirmer(`Confirmer : remplacer toutes les données de cet appareil par la sauvegarde du ${formaterDate(contenu.cree_le)} ?`, 'Restaurer', true);
      if (!ok) return;
      try {
        await toutRemplacer(contenu.donnees);
        signalerChangement();
        majBandeaux();
        message('Sauvegarde restaurée.');
      } catch (erreur) {
        ouvrirFenetre('Restauration impossible', `<p class="avertissement">${echapper(erreur.message)}. Vos données n'ont pas été modifiées.</p>`);
      }
    });
  });
}

// ---------- Bandeaux (rappel de sauvegarde, mise à jour de l'annuaire) ----------

async function joursSansSauvegarde() {
  const derniere = await lire('reglages', 'derniere_sauvegarde');
  if (derniere?.le) return { jours: Math.floor((Date.now() - new Date(derniere.le)) / JOUR), jamais: false };
  // Jamais sauvegardé : on compte depuis la première donnée saisie.
  const dates = [...(await lireTout('fiches')), ...(await lireTout('actions')), ...(await lireTout('projets'))].map((x) => x.cree_le).filter(Boolean).sort();
  if (!dates.length) return null; // rien à sauvegarder
  return { jours: Math.floor((Date.now() - new Date(dates[0])) / JOUR), jamais: true };
}

export async function majBandeaux() {
  const zone = document.getElementById('bandeaux');
  if (!zone) return;
  const bandeaux = [];

  const rapport = await lire('reglages', 'rapport_annuaire');
  if (rapport && !rapport.vu) {
    bandeaux.push(`<div class="bandeau"><span>📘 L'annuaire des établissements a été mis à jour (${echapper(rapport.resume)}). Vos données sont conservées.</span>
      <span class="fichier-boutons"><button type="button" class="bouton secondaire petit-bouton" data-bandeau="rapport">Voir les changements</button></span></div>`);
  }

  const sauvegarde = await joursSansSauvegarde();
  const reporte = await lire('reglages', 'rappel_reporte_jusqua');
  if (sauvegarde && sauvegarde.jours >= 7 && !(reporte && Date.now() < reporte)) {
    bandeaux.push(`<div class="bandeau"><span>💾 ${sauvegarde.jamais ? 'Vous n\'avez encore jamais fait de sauvegarde.' : `Dernière sauvegarde il y a ${sauvegarde.jours} jours.`} Pensez à exporter une sauvegarde.</span>
      <span class="fichier-boutons">
        <button type="button" class="bouton principal petit-bouton" data-bandeau="sauvegarder">Sauvegarder</button>
        <button type="button" class="bouton secondaire petit-bouton" data-bandeau="plus-tard">Plus tard</button>
      </span></div>`);
  }
  zone.innerHTML = bandeaux.join('');
}

function brancherBandeaux() {
  document.getElementById('bandeaux').addEventListener('click', async (ev) => {
    const choix = ev.target.closest('[data-bandeau]')?.dataset.bandeau;
    if (choix === 'sauvegarder') ouvrirSauvegarde();
    if (choix === 'plus-tard') { await enregistrer('reglages', Date.now() + JOUR, 'rappel_reporte_jusqua'); majBandeaux(); }
    if (choix === 'rapport') ouvrirRapportAnnuaire();
  });
}

// ---------- Mise à jour de l'annuaire ----------

const LIBELLES_CHAMPS = { nom: 'Nom', sous_type: 'Type précis', adresse: 'Adresse', code_postal: 'Code postal', commune: 'Commune', telephone: 'Téléphone', mail: 'Mail', web: 'Site web', contrat: 'Contrat' };

// Compare l'annuaire livré avec l'application à celui vu la dernière fois.
export async function verifierAnnuaire() {
  const source = sourceAnnuaire();
  const officiels = etablissementsOfficiels();
  const vu = await lire('reglages', 'annuaire_vu');
  const actuel = { extrait_le: source?.extrait_le ?? '', uais: officiels.map((e) => e.uai) };
  if (!vu) { await enregistrer('reglages', actuel, 'annuaire_vu'); return; }
  if (vu.extrait_le === actuel.extrait_le) return;

  const avant = new Set(vu.uais);
  const maintenant = new Set(actuel.uais);
  const fiches = await lireTout('fiches');
  const parUai = new Map(officiels.map((e) => [e.uai, e]));
  const nouveaux = officiels.filter((e) => !avant.has(e.uai)).map((e) => ({ uai: e.uai, nom: e.nom, commune: e.commune }));
  const disparus = fiches.filter((f) => !f.manuel && avant.has(f.uai) && !maintenant.has(f.uai))
    .map((f) => ({ uai: f.uai, nom: f.modifs?.nom ?? f.copie_officielle?.nom ?? f.uai, suivi: Boolean(f.suivi) }));
  const nbDisparusTotal = vu.uais.filter((u) => !maintenant.has(u)).length;
  const conflits = [];
  for (const f of fiches) {
    const nouvel = parUai.get(f.uai);
    if (f.manuel || !nouvel || !f.copie_officielle) continue;
    for (const champ of Object.keys(f.modifs ?? {})) {
      if (!CHAMPS_MODIFIABLES.includes(champ)) continue;
      if ((f.copie_officielle[champ] ?? '') !== (nouvel[champ] ?? '')) {
        conflits.push({ uai: f.uai, nom: nouvel.nom, champ, votre_valeur: f.modifs[champ], ancienne_officielle: f.copie_officielle[champ] ?? '', nouvelle_officielle: nouvel[champ] ?? '' });
      }
    }
  }
  const resume = `${nouveaux.length} nouveau(x), ${nbDisparusTotal} retiré(s)${conflits.length ? `, ${conflits.length} correction(s) à revoir` : ''}`;
  await enregistrer('reglages', { date: new Date().toISOString(), ancien: vu.extrait_le, nouveau: actuel.extrait_le, nouveaux, disparus, nbDisparusTotal, conflits, resume, vu: false }, 'rapport_annuaire');
  await actualiserCopiesOfficielles();
  await enregistrer('reglages', actuel, 'annuaire_vu');
}

async function ouvrirRapportAnnuaire() {
  const r = await lire('reglages', 'rapport_annuaire');
  if (!r) {
    ouvrirFenetre("Mise à jour de l'annuaire", '<p>Aucune mise à jour de l\'annuaire depuis que vous utilisez l\'application.</p>');
    return;
  }
  const fenetre = ouvrirFenetre("Mise à jour de l'annuaire", `
    <p>Annuaire du ${echapper(formaterDate(r.ancien))} remplacé par celui du ${echapper(formaterDate(r.nouveau))}.
      <strong>Vos saisies (chef d'établissement, suivi, actions, projets, corrections) sont toutes conservées.</strong></p>
    <h3 class="titre-section">Nouveaux établissements (${r.nouveaux.length})</h3>
    ${r.nouveaux.length ? `<ul>${r.nouveaux.map((e) => `<li>${echapper(e.nom)} — ${echapper(e.commune)}</li>`).join('')}</ul>` : '<p class="doux">Aucun.</p>'}
    <h3 class="titre-section">Établissements retirés de l'annuaire officiel (${r.nbDisparusTotal})</h3>
    ${r.disparus.length ? `<p>Parmi eux, ceux pour lesquels vous aviez des informations (gardés avec la mention « plus dans l'annuaire ») :</p>
      <ul>${r.disparus.map((e) => `<li>${echapper(e.nom)}${e.suivi ? ' — <strong>suivi</strong>' : ''}</li>`).join('')}</ul>` : '<p class="doux">Aucun établissement que vous aviez renseigné.</p>'}
    <h3 class="titre-section">Vos corrections à revoir (${r.conflits.length})</h3>
    ${r.conflits.length ? `<p class="aide">L'Éducation nationale a modifié une information que vous aviez corrigée. Votre valeur est gardée ; vous pouvez adopter la nouvelle valeur officielle.</p>
      ${r.conflits.map((c, i) => `<div class="action">
        <div class="action-entete"><strong>${echapper(c.nom)}</strong><span class="doux">${echapper(LIBELLES_CHAMPS[c.champ] ?? c.champ)}</span></div>
        <p>Votre valeur : <strong>${echapper(c.votre_valeur || '(vide)')}</strong><br>Nouvelle valeur officielle : ${echapper(c.nouvelle_officielle || '(vide)')} <span class="doux">(avant : ${echapper(c.ancienne_officielle || '(vide)')})</span></p>
        <div class="action-boutons">${c.regle ? `<span class="pastille ok">${echapper(c.regle)}</span>` : `
          <button type="button" class="bouton secondaire petit-bouton" data-garder="${i}">Garder ma valeur</button>
          <button type="button" class="bouton principal petit-bouton" data-adopter="${i}">Adopter la valeur officielle</button>`}</div>
      </div>`).join('')}` : '<p class="doux">Aucune.</p>'}
    <div class="boutons-bas"><button type="button" class="bouton principal" id="rapport-vu">J'ai pris connaissance</button></div>`);
  const regler = async (i, texte) => {
    r.conflits[i].regle = texte;
    await enregistrer('reglages', r, 'rapport_annuaire');
    ouvrirRapportAnnuaire();
  };
  fenetre.querySelectorAll('[data-adopter]').forEach((b) => b.addEventListener('click', async () => {
    const c = r.conflits[b.dataset.adopter];
    await adopterValeurOfficielle(c.uai, c.champ);
    signalerChangement();
    await regler(b.dataset.adopter, 'valeur officielle adoptée');
  }));
  fenetre.querySelectorAll('[data-garder]').forEach((b) => b.addEventListener('click', () => regler(b.dataset.garder, 'votre valeur est gardée')));
  fenetre.querySelector('#rapport-vu').addEventListener('click', async () => {
    r.vu = true;
    await enregistrer('reglages', r, 'rapport_annuaire');
    fermerFenetre();
    majBandeaux();
  });
}

// ---------- Contacts (RGPD) ----------

function nomEtablissement(uai) {
  return etablissementsOfficiels().find((e) => e.uai === uai)?.nom ?? uai;
}

export async function ouvrirContacts(filtre = '') {
  const contacts = await listerContacts();
  const repoussoir = await oppositionsSansContact(contacts);
  const mots = normaliser(filtre).split(/\s+/).filter(Boolean);
  const visibles = contacts.filter((c) => !mots.length || mots.every((m) => normaliser(`${c.nom} ${c.etablissement} ${c.commune}`).includes(m)));
  const fenetre = ouvrirFenetre('Contacts (données personnelles)', `
    <p class="aide">Toutes les personnes nommées dans l'application : chefs d'établissement, interlocuteurs des actions et des projets.
      Cochez « ${MENTION_OPPOSITION} » si la personne refuse la prospection : la mention apparaîtra partout, y compris dans les exports.</p>
    <input type="search" class="champ-recherche" id="contacts-recherche" placeholder="Rechercher un contact" value="${echapper(filtre)}">
    <p class="compteur">${visibles.length} contact(s)</p>
    <div class="historique">${visibles.map((c) => `
      <article class="action${c.oppose ? ' contact-oppose' : ''}">
        <div class="action-entete"><strong>${echapper(c.nom)}</strong><span class="doux">${echapper(c.etablissement)} · ${echapper(c.commune)}</span></div>
        <p class="doux petit">${echapper(c.sources.join(' · '))}${c.fonction ? ` · ${echapper(c.fonction)}` : ''}</p>
        <div class="action-boutons contact-boutons">
          <label class="interrupteur"><input type="checkbox" data-oppose="${echapper(c.cle)}"${c.oppose ? ' checked' : ''}> ${MENTION_OPPOSITION}</label>
          <button type="button" class="bouton secondaire petit-bouton" data-effacer="${echapper(c.cle)}">Supprimer définitivement</button>
        </div>
      </article>`).join('') || '<p class="doux">Aucun contact.</p>'}</div>
    ${repoussoir.length ? `<h3 class="titre-section">Liste d'opposition (${repoussoir.length})</h3>
      <p class="aide">Personnes supprimées de la base qui avaient refusé d'être contactées. Seuls l'établissement et le nom simplifié sont gardés, pour ne pas les recontacter par erreur
      (la CNIL recommande de garder cette information au moins 3 ans).</p>
      <ul>${repoussoir.map((o) => `<li>${echapper(o.cle.split('|')[1])} — ${echapper(nomEtablissement(o.cle.split('|')[0]))}${o.depuis ? ` (depuis le ${echapper(formaterDate(o.depuis))})` : ''}
        <button type="button" class="bouton secondaire petit-bouton" data-retirer-opposition="${echapper(o.cle)}">Retirer</button></li>`).join('')}</ul>` : ''}`);

  const recherche = fenetre.querySelector('#contacts-recherche');
  recherche.addEventListener('change', () => ouvrirContacts(recherche.value));
  recherche.addEventListener('search', () => ouvrirContacts(recherche.value));
  fenetre.querySelectorAll('[data-oppose]').forEach((c) => c.addEventListener('change', async () => {
    await definirOpposition(c.dataset.oppose, c.checked);
    signalerChangement();
    message(c.checked ? 'Opposition enregistrée.' : 'Opposition retirée.');
    ouvrirContacts(filtre);
  }));
  fenetre.querySelectorAll('[data-effacer]').forEach((b) => b.addEventListener('click', async () => {
    const c = contacts.find((x) => x.cle === b.dataset.effacer);
    const ok = await confirmer(`Supprimer définitivement « ${c.nom} » (${c.etablissement}) ? Son nom sera effacé partout : chef d'établissement, actions, interlocuteurs du projet. Les actions elles-mêmes sont gardées, sans le nom.`, 'Supprimer définitivement', true);
    if (!ok) return ouvrirContacts(filtre);
    let garder = false;
    if (c.oppose) garder = await confirmer(`« ${c.nom} » s'oppose à être contacté. Garder cette opposition dans la liste d'opposition (seulement l'établissement et le nom simplifié), pour ne pas le recontacter par erreur ? Recommandé par la CNIL.`, 'Oui, garder l\'opposition');
    await supprimerContact(c.cle, garder);
    signalerChangement();
    message('Contact supprimé.');
    ouvrirContacts(filtre);
  }));
  fenetre.querySelectorAll('[data-retirer-opposition]').forEach((b) => b.addEventListener('click', async () => {
    const ok = await confirmer('Retirer cette personne de la liste d\'opposition ?', 'Retirer', true);
    if (ok) { await definirOpposition(b.dataset.retirerOpposition, false); signalerChangement(); }
    ouvrirContacts(filtre);
  }));
}

// ---------- À propos / RGPD ----------

export function ouvrirAPropos() {
  const source = sourceAnnuaire();
  ouvrirFenetre('À propos / RGPD', `
    <section class="bloc">
      <h3>L'application</h3>
      <p>« Prospection Sophiae Réunion » est un outil de suivi de la prospection des établissements scolaires privés de La Réunion, utilisé pour Sophiae.
      Il fonctionne entièrement dans le navigateur, sans compte, sans serveur, sans statistiques ni cookies, et sans aucun appel à un service extérieur.</p>
    </section>
    <section class="bloc">
      <h3>Où sont stockées vos données ?</h3>
      <p>Tout ce que vous saisissez (chefs d'établissement, interlocuteurs, actions, commentaires, projets, formateurs) est enregistré
      <strong>uniquement sur cet appareil</strong>, dans la mémoire de ce navigateur (technologie IndexedDB). Rien n'est envoyé sur Internet.
      Seuls le code de l'application et l'annuaire public sont hébergés en ligne.</p>
      <p>Attention : les données ne passent pas d'un appareil à l'autre. Si vous effacez les données de navigation de Safari pour ce site, ou si vous supprimez l'application de l'écran d'accueil, elles sont perdues : faites des sauvegardes.</p>
    </section>
    <section class="bloc">
      <h3>L'annuaire public</h3>
      <p>Les établissements viennent de l'« ${echapper(source?.jeu_de_donnees ?? 'Annuaire de l\'éducation')} » du ministère de l'Éducation nationale,
      publié sous Licence Ouverte v2.0 (Etalab), données extraites le ${echapper(formaterDate(source?.extrait_le))} :
      <a href="https://data.education.gouv.fr/explore/dataset/fr-en-annuaire-education/" target="_blank" rel="noopener">data.education.gouv.fr</a>.</p>
    </section>
    <section class="bloc">
      <h3>Données personnelles et prospection entre professionnels</h3>
      <p>Les noms et coordonnées des chefs d'établissement et interlocuteurs sont des données personnelles, utilisées ici pour de la prospection entre professionnels (« B to B »). Selon la CNIL :</p>
      <ul>
        <li>par courrier électronique, la prospection d'un professionnel est possible sans son accord préalable si l'objet du message est
          « en rapport avec la profession de la personne démarchée », à condition qu'elle ait été informée et qu'elle soit « en mesure de s'y opposer »
          (<a href="https://www.cnil.fr/fr/la-prospection-commerciale-par-courrier-electronique-sms-mms-et-automate-dappel" target="_blank" rel="noopener">CNIL, prospection par courrier électronique</a>) ;</li>
        <li>par téléphone, depuis le 11 août 2026 : « Les professionnels disposent quant à eux de la possibilité de s'y opposer. Dans les deux cas, une information doit leur être délivrée. »
          (<a href="https://www.cnil.fr/fr/prospection-commerciale-par-telephone-hors-automate-dappel-quelles-sont-les-regles" target="_blank" rel="noopener">CNIL, prospection par téléphone</a>) ;</li>
        <li>chaque sollicitation doit permettre de connaître l'organisme qui l'émet et d'exprimer simplement son refus d'en recevoir d'autres (même page CNIL) ;</li>
        <li>« Les personnes ont un droit absolu de s'opposer, simplement et gratuitement, à la prospection » ; la CNIL recommande de conserver les informations permettant de respecter une opposition
          « au minimum 3 ans » (<a href="https://www.cnil.fr/fr/comment-utiliser-une-liste-repoussoir-pour-respecter-lopposition-la-prospection" target="_blank" rel="noopener">CNIL, liste repoussoir</a>) ;</li>
        <li>durée de conservation : les données des prospects peuvent être conservées « 3 ans à compter du dernier contact émanant du prospect »
          (<a href="https://www.cnil.fr/sites/default/files/atoms/files/guide_durees_de_conservation.pdf" target="_blank" rel="noopener">CNIL, guide des durées de conservation</a>).</li>
      </ul>
      <p class="aide">Ces règles sont résumées ici pour mémoire (pages consultées en décembre 2026). Le cadre exact (mentions d'information, registre des traitements) est à valider avec le référent RGPD de Sophiae.</p>
    </section>
    <section class="bloc">
      <h3>Exercer les droits des personnes</h3>
      <p>Dans <strong>Réglages › Contacts</strong>, pour chaque personne : case « ${MENTION_OPPOSITION} » (droit d'opposition, mention reprise dans les exports)
      et bouton « Supprimer définitivement » (droit à l'effacement). Pour l'accès ou la rectification : fiche de l'établissement, action ou projet concerné.</p>
    </section>
    <section class="bloc">
      <h3>Exporter et effacer vos données</h3>
      <p><strong>Exporter</strong> : Réglages › « Exporter une sauvegarde » (fichier JSON complet). Les exports Excel et PDF du Suivi commercial sont destinés uniquement au service commercial de Sophiae.<br>
      <strong>Effacer</strong> : supprimer un contact (Réglages › Contacts), une action, un projet, ou tout effacer (Réglages › « Tout effacer », avec double confirmation).</p>
    </section>`);
}

// ---------- Tout effacer ----------

async function toutEffacerAvecConfirmation() {
  const ok = await confirmer('Tout effacer ? Toutes vos données de cet appareil (suivi, actions, projets, formateurs, contacts, corrections de l\'annuaire) seront supprimées définitivement. Pensez à exporter une sauvegarde avant.', 'Continuer', true);
  if (!ok) return ouvrirReglages();
  const fenetre = ouvrirFenetre('Dernière confirmation', `
    <form class="formulaire" id="formulaire-effacer">
      <p class="question">Pour confirmer, tapez le mot <strong>EFFACER</strong> en majuscules :</p>
      <label class="champ">Confirmation<input type="text" name="mot" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
      <div class="boutons-bas">
        <button type="button" class="bouton secondaire" id="effacer-annuler">Annuler</button>
        <button type="submit" class="bouton danger" disabled>Tout effacer définitivement</button>
      </div>
    </form>`);
  const formulaire = fenetre.querySelector('form');
  const bouton = formulaire.querySelector('button[type="submit"]');
  formulaire.mot.addEventListener('input', () => { bouton.disabled = formulaire.mot.value.trim() !== 'EFFACER'; });
  fenetre.querySelector('#effacer-annuler').addEventListener('click', ouvrirReglages);
  formulaire.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (formulaire.mot.value.trim() !== 'EFFACER') return;
    await toutEffacer();
    fermerFenetre();
    location.reload();
  });
}

// ---------- Fenêtre Réglages ----------

export async function ouvrirReglages() {
  const source = sourceAnnuaire();
  const derniere = await lire('reglages', 'derniere_sauvegarde');
  const persistant = navigator.storage?.persisted ? await navigator.storage.persisted() : null;
  const rapport = await lire('reglages', 'rapport_annuaire');
  const installee = estInstallee();
  const horsLigne = horsConnexionDisponible();
  const version = await versionApplication();
  const fenetre = ouvrirFenetre('Réglages', `
    <section class="bloc">
      <h3>Sauvegarde</h3>
      <p>${derniere?.le ? `Dernière sauvegarde : ${echapper(formaterDate(derniere.le))} (il y a ${Math.floor((Date.now() - new Date(derniere.le)) / JOUR)} jour(s)).` : 'Aucune sauvegarde pour l\'instant.'}
        Un rappel s'affiche si vous n'avez pas sauvegardé depuis 7 jours.</p>
      <div class="boutons-gauche">
        <button type="button" class="bouton principal" id="r-sauvegarder">Exporter une sauvegarde</button>
        <button type="button" class="bouton secondaire" id="r-restaurer">Restaurer une sauvegarde</button>
      </div>
    </section>
    <section class="bloc">
      <h3>Contacts et RGPD</h3>
      <div class="boutons-gauche">
        <button type="button" class="bouton secondaire" id="r-contacts">Contacts (opposition, suppression)</button>
        <button type="button" class="bouton secondaire" id="r-apropos">À propos / RGPD</button>
      </div>
    </section>
    <section class="bloc">
      <h3>Annuaire des établissements</h3>
      <p>« ${echapper(source?.jeu_de_donnees ?? '')} », ${echapper(source?.producteur ?? '')}, ${echapper(source?.licence ?? '')}.
        Données extraites le ${echapper(formaterDate(source?.extrait_le))} ; ${etablissementsOfficiels().length} établissements.</p>
      <p class="aide">L'annuaire est mis à jour avec chaque nouvelle version de l'application (script <code>scripts/maj-annuaire.mjs</code>).
        Vos saisies et corrections ne sont jamais écrasées : l'application les garde à part et vous signale les changements.</p>
      <div class="boutons-gauche"><button type="button" class="bouton secondaire" id="r-rapport">${rapport ? 'Voir la dernière mise à jour' : 'Aucune mise à jour pour l\'instant'}</button></div>
    </section>
    <section class="bloc">
      <h3>Application et stockage</h3>
      <ul>
        <li>${installee ? '✅ Application ouverte depuis l\'écran d\'accueil.' : 'ℹ️ Application ouverte dans le navigateur. Sur l\'iPad : bouton Partager › « Sur l\'écran d\'accueil ».'}</li>
        <li>${horsLigne ? '✅ Fonctionne sans connexion Internet.' : '⏳ Le fonctionnement hors connexion sera prêt au prochain lancement (une connexion est nécessaire la première fois).'}</li>
        <li>${persistant === true ? '✅ Conservation durable des données accordée par le navigateur.'
          : '⚠️ Conservation durable non garantie par le navigateur' + (installee ? '' : ' (Safari l\'accorde plus facilement à l\'application installée sur l\'écran d\'accueil)') + ' : faites des sauvegardes régulières.'}</li>
      </ul>
      <p class="aide">Vos données sont enregistrées uniquement sur cet appareil.${version ? ` Version de l'application : ${echapper(version)}.` : ''}</p>
      <div class="boutons-gauche"><button type="button" class="bouton secondaire" id="r-maj">Rechercher une mise à jour</button></div>
    </section>
    <section class="bloc zone-danger">
      <h3>Zone de danger</h3>
      <button type="button" class="bouton danger" id="r-effacer">Tout effacer…</button>
    </section>`);
  fenetre.querySelector('#r-sauvegarder').addEventListener('click', ouvrirSauvegarde);
  fenetre.querySelector('#r-restaurer').addEventListener('click', ouvrirRestauration);
  fenetre.querySelector('#r-contacts').addEventListener('click', () => ouvrirContacts());
  fenetre.querySelector('#r-apropos').addEventListener('click', ouvrirAPropos);
  fenetre.querySelector('#r-rapport').addEventListener('click', ouvrirRapportAnnuaire);
  fenetre.querySelector('#r-maj').addEventListener('click', async () => {
    if (!navigator.onLine) return message('Pas de connexion Internet : réessayez plus tard.');
    const trouvee = await verifierMiseAJour();
    message(trouvee ? 'Nouvelle version prête : touchez « Mettre à jour » en haut de l\'écran.' : "L'application est à jour.");
  });
  fenetre.querySelector('#r-effacer').addEventListener('click', toutEffacerAvecConfirmation);
}

export async function initialiserReglages() {
  document.getElementById('bouton-reglages').addEventListener('click', ouvrirReglages);
  brancherBandeaux();
  await verifierAnnuaire();
  await majBandeaux();
}
