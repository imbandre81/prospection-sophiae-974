// Exports du suivi commercial pour le service commercial de Sophiae :
// fichier Excel (3 feuilles) et PDF récapitulatif, sur une période choisie.
// Les bibliothèques sont dans le dossier vendor/ (aucun CDN) et ne sont
// chargées qu'au moment de l'export.

import { STATUTS, listerEtablissements } from './etablissements.js';
import { aujourdhui, dateFr, etatEcheance, estAFaire, trierActionsRecentes, trierAFaire, listerActions } from './actions.js';
import { lire, enregistrer } from './db.js';
import { echapper, comparerFr, ouvrirFenetre, message } from './ui.js';
import { lireOppositions, avecMention } from './contacts.js';

// ---------- Chargement des bibliothèques ----------

const scriptsCharges = new Map();
function chargerScript(src) {
  if (!scriptsCharges.has(src)) {
    scriptsCharges.set(src, new Promise((resoudre, rejeter) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resoudre;
      s.onerror = () => { scriptsCharges.delete(src); rejeter(new Error(`Impossible de charger ${src}`)); };
      document.head.append(s);
    }));
  }
  return scriptsCharges.get(src);
}

async function chargerExcel() {
  await chargerScript('vendor/write-excel-file.min.js');
  return window.writeXlsxFile;
}

export async function chargerPdf() {
  await chargerScript('vendor/jspdf.umd.min.js');
  await chargerScript('vendor/jspdf.plugin.autotable.min.js');
  return window.jspdf.jsPDF;
}

// ---------- Périodes ----------

function jourISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function lireDernierEnvoi() {
  return (await lire('reglages', 'dernier_envoi')) ?? null;
}

async function noterEnvoi() {
  await enregistrer('reglages', { jour: aujourdhui(), le: new Date().toISOString() }, 'dernier_envoi');
}

// choix = 'dernier-envoi' | '7j' | 'mois' | 'mois-precedent' | 'tout' | 'perso'
export function calculerPeriode(choix, { dernierEnvoi, debut, fin } = {}) {
  const auj = new Date();
  const finJour = aujourdhui();
  switch (choix) {
    case 'dernier-envoi':
      return { debut: dernierEnvoi?.jour ?? '', fin: finJour, libelle: dernierEnvoi ? `Depuis le dernier envoi (du ${dateFr(dernierEnvoi.jour)} au ${dateFr(finJour)})` : 'Depuis le début' };
    case '7j': {
      const d = new Date(auj); d.setDate(d.getDate() - 6);
      return { debut: jourISO(d), fin: finJour, libelle: `7 derniers jours (du ${dateFr(jourISO(d))} au ${dateFr(finJour)})` };
    }
    case 'mois': {
      const d = new Date(auj.getFullYear(), auj.getMonth(), 1);
      return { debut: jourISO(d), fin: finJour, libelle: `Mois en cours (du ${dateFr(jourISO(d))} au ${dateFr(finJour)})` };
    }
    case 'mois-precedent': {
      const d = new Date(auj.getFullYear(), auj.getMonth() - 1, 1);
      const f = new Date(auj.getFullYear(), auj.getMonth(), 0);
      return { debut: jourISO(d), fin: jourISO(f), libelle: `Mois précédent (du ${dateFr(jourISO(d))} au ${dateFr(jourISO(f))})` };
    }
    case 'perso':
      return { debut: debut || '', fin: fin || finJour, libelle: `Du ${debut ? dateFr(debut) : 'début'} au ${dateFr(fin || finJour)}` };
    default:
      return { debut: '', fin: finJour, libelle: `Depuis le début (jusqu'au ${dateFr(finJour)})` };
  }
}

function dansPeriode(jour, periode) {
  if (!jour) return false;
  const j = String(jour).slice(0, 10);
  return (!periode.debut || j >= periode.debut) && (!periode.fin || j <= periode.fin);
}

// ---------- Collecte des données ----------

export async function collecterDonnees(periode) {
  const [etablissements, actions, oppositions] = await Promise.all([listerEtablissements(), listerActions(), lireOppositions()]);
  const parUai = new Map(etablissements.map((e) => [e.uai, e]));
  const suivis = etablissements.filter((e) => e.suivi);
  const uaiSuivis = new Set(suivis.map((e) => e.uai));
  const actionsSuivies = actions.filter((a) => uaiSuivis.has(a.uai));

  const fiches = suivis.map((e) => {
    const historique = trierActionsRecentes(actionsSuivies.filter((a) => a.uai === e.uai));
    const dansLaPeriode = historique.filter((a) => dansPeriode(a.date, periode)).reverse(); // ordre chronologique
    const aFaire = trierAFaire(historique.filter(estAFaire));
    const changements = (e.fiche?.historique_statuts ?? []).filter((h) => dansPeriode(h.date, periode));
    const dernierChangement = (e.fiche?.historique_statuts ?? []).at(-1)?.date ?? '';
    return { ...e, historique, dansLaPeriode, aFaire, prochaine: aFaire[0] ?? null, derniere: historique[0] ?? null, changements, dernierChangement };
  }).sort((a, b) => STATUTS.indexOf(a.statut) - STATUTS.indexOf(b.statut) || comparerFr(a.nom, b.nom));

  const realisees = actionsSuivies.filter((a) => dansPeriode(a.date, periode))
    .sort((a, b) => a.date.localeCompare(b.date) || comparerFr(parUai.get(a.uai)?.nom ?? '', parUai.get(b.uai)?.nom ?? ''));
  const aFaire = trierAFaire(actionsSuivies.filter(estAFaire));
  const parStatut = Object.fromEntries(STATUTS.map((s) => [s, suivis.filter((e) => e.statut === s).length]));
  const passages = (...statuts) => fiches.filter((f) => f.changements.some((c) => statuts.includes(c.a))).length;

  // Mention « s'oppose à être contacté » sur les noms concernés.
  const nomContact = (uai, nom) => avecMention(uai, nom, oppositions);
  return {
    periode,
    nomContact,
    genere_le: new Date(),
    fiches,
    parUai,
    realisees,
    aFaire,
    parStatut,
    chiffres: {
      suivis: suivis.length,
      realisees: realisees.length,
      aFaire: aFaire.length,
      retard: aFaire.filter((a) => etatEcheance(a) === 'retard').length,
      rdv1: passages('RDV 1 obtenu', 'RDV 1 fait'),
      signes: passages('Signé'),
      actifs: fiches.filter((f) => f.dansLaPeriode.length).length,
    },
  };
}

// ---------- Excel ----------

function dateExcel(jour) {
  if (!jour) return null;
  const [a, m, j] = String(jour).slice(0, 10).split('-').map(Number);
  return a ? new Date(Date.UTC(a, m - 1, j)) : null;
}

function texteCellule(v) {
  return { value: v == null || v === '' ? null : String(v), wrap: true };
}

function dateCellule(jour) {
  const d = dateExcel(jour);
  return d ? { value: d, type: Date, format: 'dd/mm/yyyy' } : { value: null };
}

function feuille(nom, colonnes, lignes) {
  const entete = colonnes.map((c) => ({ value: c.titre, fontWeight: 'bold', backgroundColor: '#DCE7F2', wrap: true }));
  return {
    sheet: nom,
    data: [entete, ...lignes.map((l) => colonnes.map((c) => {
      if (c.date) return dateCellule(c.valeur(l));
      if (c.nombre) return { value: Number(c.valeur(l)) || 0, type: Number };
      return texteCellule(c.valeur(l));
    }))],
    columns: colonnes.map((c) => ({ width: c.largeur ?? 16 })),
    stickyRowsCount: 1,
  };
}

export async function genererExcel(d) {
  const writeXlsxFile = await chargerExcel();
  const nomDe = (a) => d.parUai.get(a.uai)?.nom ?? a.uai;
  const communeDe = (a) => d.parUai.get(a.uai)?.commune ?? '';
  const statutDe = (a) => d.parUai.get(a.uai)?.statut ?? '';

  const pipeline = feuille('Pipeline', [
    { titre: 'Établissement', valeur: (f) => f.nom, largeur: 40 },
    { titre: 'Type', valeur: (f) => f.sous_type || f.type, largeur: 20 },
    { titre: 'Commune', valeur: (f) => f.commune, largeur: 18 },
    { titre: 'Code UAI', valeur: (f) => (f.manuel ? '' : f.uai), largeur: 11 },
    { titre: "Chef d'établissement", valeur: (f) => d.nomContact(f.uai, f.chef_nom), largeur: 26 },
    { titre: 'Téléphone', valeur: (f) => f.telephone, largeur: 15 },
    { titre: 'Mail', valeur: (f) => f.mail, largeur: 28 },
    { titre: 'Type de contrat', valeur: (f) => f.contrat, largeur: 22 },
    { titre: 'Statut', valeur: (f) => f.statut, largeur: 18 },
    { titre: 'Statut depuis le', valeur: (f) => f.dernierChangement, date: true, largeur: 13 },
    { titre: 'Dernière action : date', valeur: (f) => f.derniere?.date, date: true, largeur: 13 },
    { titre: 'Dernière action : type', valeur: (f) => f.derniere?.type, largeur: 12 },
    { titre: 'Dernière action : résumé', valeur: (f) => f.derniere?.resume, largeur: 36 },
    { titre: "Dernier retour de l'établissement", valeur: (f) => f.historique.find((a) => a.commentaire)?.commentaire, largeur: 40 },
    { titre: 'Prochaine action', valeur: (f) => f.prochaine?.prochaine_action, largeur: 32 },
    { titre: 'Échéance', valeur: (f) => f.prochaine?.echeance, date: true, largeur: 12 },
    { titre: 'En retard', valeur: (f) => (f.prochaine && etatEcheance(f.prochaine) === 'retard' ? 'Oui' : ''), largeur: 10 },
    { titre: 'Actions sur la période', valeur: (f) => f.dansLaPeriode.length, nombre: true, largeur: 11 },
  ], d.fiches);

  const realisees = feuille('Actions réalisées', [
    { titre: 'Date', valeur: (a) => a.date, date: true, largeur: 12 },
    { titre: 'Établissement', valeur: nomDe, largeur: 40 },
    { titre: 'Commune', valeur: communeDe, largeur: 18 },
    { titre: 'Type', valeur: (a) => a.type, largeur: 11 },
    { titre: 'Interlocuteur', valeur: (a) => d.nomContact(a.uai, a.interlocuteur), largeur: 26 },
    { titre: 'Résumé', valeur: (a) => a.resume, largeur: 40 },
    { titre: "Retour de l'établissement", valeur: (a) => a.commentaire, largeur: 48 },
    { titre: 'Prochaine action prévue', valeur: (a) => a.prochaine_action, largeur: 32 },
    { titre: 'Statut actuel', valeur: statutDe, largeur: 18 },
  ], d.realisees);

  const aFaire = feuille('Actions à faire', [
    { titre: 'Échéance', valeur: (a) => a.echeance, date: true, largeur: 12 },
    { titre: 'En retard', valeur: (a) => (etatEcheance(a) === 'retard' ? 'Oui' : ''), largeur: 10 },
    { titre: 'Établissement', valeur: nomDe, largeur: 40 },
    { titre: 'Commune', valeur: communeDe, largeur: 18 },
    { titre: 'Action à faire', valeur: (a) => a.prochaine_action, largeur: 40 },
    { titre: 'Suite à', valeur: (a) => `${a.type} du ${dateFr(a.date)}`, largeur: 22 },
    { titre: 'Interlocuteur', valeur: (a) => d.nomContact(a.uai, a.interlocuteur), largeur: 26 },
    { titre: 'Statut actuel', valeur: statutDe, largeur: 18 },
  ], d.aFaire);

  return writeXlsxFile([pipeline, realisees, aFaire], { fontFamily: 'Calibri', fontSize: 11 }).toBlob();
}

// ---------- PDF ----------

// Les polices intégrées au PDF ne connaissent que les caractères « occidentaux » :
// on remplace les autres (flèches, coches, espaces spéciaux, émojis…).
export function pdfTexte(v) {
  return String(v ?? '')
    .replace(/[   ]/g, ' ')
    .replace(/[→⟶]/g, '->')
    .replace(/[✓✔]/g, 'OK')
    .replace(/＋/g, '+')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[^\u0009\u000a\u000d -~ -ÿŒœ€]/g, '');
}

const BLEU = [31, 78, 121];

export async function genererPdf(d) {
  const JsPDF = await chargerPdf();
  const doc = new JsPDF({ unit: 'mm', format: 'a4' });
  const marge = 14;
  const largeur = doc.internal.pageSize.getWidth();
  const hauteur = doc.internal.pageSize.getHeight();
  const t = pdfTexte;
  let y = 18;

  const place = (besoin) => {
    if (y + besoin > hauteur - 16) { doc.addPage(); y = 18; }
  };
  const tableau = (options) => {
    doc.autoTable({
      startY: y,
      margin: { left: marge, right: marge, bottom: 16 },
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 1.6, overflow: 'linebreak', valign: 'top' },
      headStyles: { fillColor: [220, 231, 242], textColor: 30, fontStyle: 'bold' },
      theme: 'grid',
      ...options,
    });
    y = doc.lastAutoTable.finalY + 5;
  };

  // En-tête
  doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.setTextColor(...BLEU);
  doc.text(t('Suivi commercial - Prospection Sophiae Réunion'), marge, y);
  y += 7;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(60);
  doc.text(t(`Période : ${d.periode.libelle}`), marge, y); y += 5;
  doc.text(t(`Document établi le ${d.genere_le.toLocaleDateString('fr-FR')} à ${d.genere_le.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`), marge, y); y += 8;

  // Synthèse
  doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...BLEU);
  doc.text('Synthèse', marge, y); y += 3;
  const c = d.chiffres;
  tableau({
    head: [['Indicateur', 'Nombre']],
    body: [
      ['Établissements suivis', c.suivis],
      ['Établissements avec au moins une action sur la période', c.actifs],
      ['Actions réalisées sur la période', c.realisees],
      ['Établissements passés en RDV 1 sur la période', c.rdv1],
      ['Signatures sur la période', c.signes],
      ['Actions à faire', c.aFaire],
      ['dont en retard', c.retard],
    ].map(([a, b]) => [t(a), String(b)]),
    columnStyles: { 1: { halign: 'right', cellWidth: 25 } },
    tableWidth: 120,
  });
  tableau({
    head: [['Statut', "Nombre d'établissements"]],
    body: STATUTS.map((s) => [t(s), String(d.parStatut[s])]),
    columnStyles: { 1: { halign: 'right', cellWidth: 45 } },
    tableWidth: 120,
  });

  // Actions à faire (liste courte)
  if (d.aFaire.length) {
    place(20);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...BLEU);
    doc.text('Prochaines actions', marge, y); y += 3;
    tableau({
      head: [['Échéance', 'Établissement', 'Action à faire']].map((l) => l.map(t)),
      body: d.aFaire.map((a) => [
        t(a.echeance ? dateFr(a.echeance) + (etatEcheance(a) === 'retard' ? ' (retard)' : '') : '-'),
        t(d.parUai.get(a.uai)?.nom ?? a.uai),
        t(a.prochaine_action),
      ]),
      columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 70 } },
      didParseCell: (h) => { if (h.section === 'body' && h.column.index === 0 && String(h.cell.raw).includes('retard')) h.cell.styles.textColor = [179, 38, 30]; },
    });
  }

  // Détail par établissement
  place(20);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...BLEU);
  doc.text('Détail par établissement', marge, y); y += 7;
  if (!d.fiches.length) {
    doc.setFont('helvetica', 'italic'); doc.setFontSize(10); doc.setTextColor(90);
    doc.text('Aucun établissement suivi.', marge, y); y += 6;
  }
  for (const f of d.fiches) {
    place(30);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(20);
    const titre = doc.splitTextToSize(t(`${f.nom} - ${f.commune}`), largeur - 2 * marge - 45);
    doc.text(titre, marge, y);
    doc.setFontSize(9.5); doc.setTextColor(...BLEU);
    doc.text(t(f.statut), largeur - marge, y, { align: 'right' });
    y += 4.6 * titre.length;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(80);
    const infos = [f.sous_type || f.type, f.chef_nom && `Chef d'établissement : ${d.nomContact(f.uai, f.chef_nom)}`, f.telephone, f.mail].filter(Boolean).join(' | ');
    const lignesInfos = doc.splitTextToSize(t(infos), largeur - 2 * marge);
    doc.text(lignesInfos, marge, y); y += 4.2 * lignesInfos.length + 1;

    if (f.dansLaPeriode.length) {
      tableau({
        head: [['Date', 'Type', 'Interlocuteur', 'Action', "Retour de l'établissement"]].map((l) => l.map(t)),
        body: f.dansLaPeriode.map((a) => [dateFr(a.date), t(a.type), t(d.nomContact(a.uai, a.interlocuteur)), t(a.resume), t(a.commentaire)]),
        columnStyles: { 0: { cellWidth: 19 }, 1: { cellWidth: 16 }, 2: { cellWidth: 30 } },
      });
      y -= 2;
    } else {
      doc.setFont('helvetica', 'italic'); doc.setTextColor(110);
      doc.text('Aucune action sur la période.', marge, y + 1); y += 5;
    }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(20);
    const suite = f.aFaire.length
      ? 'Prochaines étapes : ' + f.aFaire.map((a) => `${a.prochaine_action}${a.echeance ? ` (échéance ${dateFr(a.echeance)}${etatEcheance(a) === 'retard' ? ', en retard' : ''})` : ''}`).join(' ; ')
      : 'Prochaines étapes : aucune prévue.';
    const lignesSuite = doc.splitTextToSize(t(suite), largeur - 2 * marge);
    place(4.2 * lignesSuite.length + 4);
    doc.text(lignesSuite, marge, y + 2); y += 4.2 * lignesSuite.length + 4;
    doc.setDrawColor(215); doc.line(marge, y - 1, largeur - marge, y - 1); y += 4;
  }

  // Pied de page sur chaque page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(120);
    doc.text(t(`Prospection Sophiae Réunion - ${d.periode.libelle}`), marge, hauteur - 8);
    doc.text(`Page ${i} / ${pages}`, largeur - marge, hauteur - 8, { align: 'right' });
  }
  doc.setProperties({ title: 'Suivi commercial - Prospection Sophiae Réunion', creator: 'Prospection Sophiae Réunion' });
  return doc.output('blob');
}

// ---------- Partage / téléchargement ----------

export function peutPartager(fichier) {
  try { return Boolean(navigator.canShare?.({ files: [fichier] })); } catch { return false; }
}

export async function partager(fichier) {
  try {
    await navigator.share({ files: [fichier], title: fichier.name });
  } catch (erreur) {
    if (erreur.name !== 'AbortError') telecharger(fichier);
  }
}

export function telecharger(fichier) {
  const url = URL.createObjectURL(fichier);
  const lien = document.createElement('a');
  lien.href = url;
  lien.download = fichier.name;
  document.body.append(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ---------- Fenêtre d'export ----------

export async function ouvrirExport() {
  const dernierEnvoi = await lireDernierEnvoi();
  const fenetre = ouvrirFenetre('Exporter pour le service commercial', `
    <form class="formulaire" id="formulaire-export">
      <label class="champ">Période
        <select name="choix">
          <option value="dernier-envoi"${dernierEnvoi ? ' selected' : ''}${dernierEnvoi ? '' : ' disabled'}>Depuis le dernier envoi${dernierEnvoi ? ` (${dateFr(dernierEnvoi.jour)})` : ' (aucun envoi noté)'}</option>
          <option value="7j">7 derniers jours</option>
          <option value="mois"${dernierEnvoi ? '' : ' selected'}>Mois en cours</option>
          <option value="mois-precedent">Mois précédent</option>
          <option value="tout">Depuis le début</option>
          <option value="perso">Autre période…</option>
        </select>
      </label>
      <div class="champs-cote" id="export-dates" hidden>
        <label class="champ">Du<input type="date" name="debut"></label>
        <label class="champ">Au<input type="date" name="fin" value="${aujourdhui()}"></label>
      </div>
      <p class="aide" id="export-resume"></p>
      <label class="interrupteur"><input type="checkbox" name="noter" checked> Noter aujourd'hui comme date du « dernier envoi »</label>
      <div class="boutons-bas">
        <button type="submit" class="bouton principal">Préparer les fichiers</button>
      </div>
      <div id="export-fichiers"></div>
    </form>`);
  const formulaire = fenetre.querySelector('form');
  const periodeChoisie = () => {
    const v = Object.fromEntries(new FormData(formulaire).entries());
    return calculerPeriode(v.choix, { dernierEnvoi, debut: v.debut, fin: v.fin });
  };
  const majResume = async () => {
    fenetre.querySelector('#export-dates').hidden = formulaire.choix.value !== 'perso';
    const p = periodeChoisie();
    const d = await collecterDonnees(p);
    fenetre.querySelector('#export-resume').textContent =
      `${p.libelle} : ${d.chiffres.suivis} établissement(s) suivi(s), ${d.chiffres.realisees} action(s) réalisée(s) sur la période, ${d.chiffres.aFaire} action(s) à faire.`;
    fenetre.querySelector('#export-fichiers').innerHTML = '';
  };
  formulaire.addEventListener('change', majResume);
  await majResume();

  formulaire.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const zone = fenetre.querySelector('#export-fichiers');
    zone.innerHTML = '<p class="aide">Préparation en cours…</p>';
    try {
      const d = await collecterDonnees(periodeChoisie());
      const jour = aujourdhui();
      const fichiers = [
        new File([await genererExcel(d)], `Suivi-commercial-Reunion-${jour}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        new File([await genererPdf(d)], `Suivi-commercial-Reunion-${jour}.pdf`, { type: 'application/pdf' }),
      ];
      if (formulaire.noter.checked) await noterEnvoi();
      zone.innerHTML = `
        <h3 class="titre-section">Fichiers prêts</h3>
        ${fichiers.map((f, i) => `
          <div class="fichier-pret">
            <span class="nom-fichier">${f.name.endsWith('.pdf') ? '📄' : '📊'} ${echapper(f.name)} <span class="doux petit">(${Math.max(1, Math.round(f.size / 1024))} Ko)</span></span>
            <span class="fichier-boutons">
              ${peutPartager(f) ? `<button type="button" class="bouton principal" data-partager="${i}">Partager…</button>` : ''}
              <button type="button" class="bouton secondaire" data-telecharger="${i}">Télécharger</button>
            </span>
          </div>`).join('')}
        <p class="aide">${peutPartager(fichiers[0])
          ? '« Partager… » ouvre la feuille de partage de l\'iPad : Mail, AirDrop, « Enregistrer dans Fichiers »… « Télécharger » range le fichier dans Fichiers › Téléchargements.'
          : 'Le fichier est enregistré dans le dossier Téléchargements.'}</p>`;
      zone.querySelectorAll('[data-partager]').forEach((b) => b.addEventListener('click', () => partager(fichiers[b.dataset.partager])));
      zone.querySelectorAll('[data-telecharger]').forEach((b) => b.addEventListener('click', () => telecharger(fichiers[b.dataset.telecharger])));
      if (formulaire.noter.checked) message('Date du dernier envoi enregistrée.');
    } catch (erreur) {
      console.error(erreur);
      zone.innerHTML = `<p class="avertissement">L'export a échoué : ${echapper(erreur.message)}</p>`;
    }
  });
}
