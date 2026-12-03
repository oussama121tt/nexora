// UI.1 — petits outils DOM partagés par les pages de compte. Le contenu venant du serveur est toujours
// inséré en texte (textContent), jamais en HTML.
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: Array<Node | string | null | undefined | false>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

export function $(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error(`élément absent : ${id}`);
  return node;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

/**
 * SYNC.4 — option de QCM : bouton radio dont le nom accessible est le texte de l'option (label associé par for/id
 * ET aria-labelledby vers le texte), jamais l'identifiant du choix porté par value.
 */
export function choiceRadio(name: string, index: number, choice: { id: string; label: string }, attrs: Record<string, string> = {}, labelClass = 'nx-choice'): { input: HTMLInputElement; row: HTMLLabelElement } {
  const id = `${name}-${index}`;
  const textId = `${id}-texte`;
  const input = el('input', { ...attrs, type: 'radio', name, id, value: choice.id, 'aria-labelledby': textId }) as HTMLInputElement;
  const row = el('label', { class: labelClass, for: id }, input, el('span', { id: textId }, choice.label));
  return { input, row };
}

/** Lien de navigation vers une page du site (même onglet, Précédent et rafraîchissement fonctionnent). */
export function link(href: string, label: string, cls = 'btn btn-ghost'): HTMLAnchorElement {
  return el('a', { href, class: cls }, label);
}
