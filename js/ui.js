// Petits outils d'interface partagés par tous les onglets.

// Protège le texte avant de l'insérer dans la page.
export function echapper(texte) {
  return String(texte ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// « Saint-Pierre » -> « saint-pierre », « École » -> « ecole » (recherche sans accents).
export function normaliser(texte) {
  return String(texte ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export const comparerFr = new Intl.Collator('fr', { sensitivity: 'base', numeric: true }).compare;

// Petit message temporaire en bas de l'écran.
export function message(texte) {
  const zone = document.getElementById('message');
  zone.textContent = texte;
  zone.classList.add('visible');
  clearTimeout(message.minuteur);
  message.minuteur = setTimeout(() => zone.classList.remove('visible'), 2600);
}

// Fenêtre par-dessus la page. contenu = HTML ; retourne l'élément <dialog>.
export function ouvrirFenetre(titre, contenu) {
  const fenetre = document.getElementById('fenetre');
  fenetre.innerHTML = `
    <div class="fenetre-entete">
      <h2>${echapper(titre)}</h2>
      <button type="button" class="bouton-fermer" data-fermer aria-label="Fermer">✕</button>
    </div>
    <div class="fenetre-corps">${contenu}</div>`;
  fenetre.querySelectorAll('[data-fermer]').forEach((b) => b.addEventListener('click', () => fenetre.close()));
  if (!fenetre.open) fenetre.showModal();
  fenetre.scrollTop = 0;
  return fenetre;
}

export function fermerFenetre() {
  const fenetre = document.getElementById('fenetre');
  if (fenetre.open) fenetre.close();
}

// Demande de confirmation dans une fenêtre (plus lisible que confirm() sur iPad).
export function confirmer(question, libelleOui = 'Confirmer', danger = false) {
  return new Promise((resoudre) => {
    const fenetre = ouvrirFenetre('Confirmation', `
      <p class="question">${echapper(question)}</p>
      <div class="boutons-bas">
        <button type="button" class="bouton secondaire" data-non>Annuler</button>
        <button type="button" class="bouton ${danger ? 'danger' : 'principal'}" data-oui>${echapper(libelleOui)}</button>
      </div>`);
    let reponse = false;
    fenetre.querySelector('[data-oui]').addEventListener('click', () => { reponse = true; fenetre.close(); });
    fenetre.querySelector('[data-non]').addEventListener('click', () => fenetre.close());
    fenetre.addEventListener('close', () => resoudre(reponse), { once: true });
  });
}

export function formaterDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR');
}

// Prévient tous les onglets que des données ont changé (ils se remettent à jour).
export function signalerChangement() {
  document.dispatchEvent(new CustomEvent('donnees-modifiees'));
}
