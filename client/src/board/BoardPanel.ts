// VOIX.1 (B3) — « Voir le tableau » : le contenu du tableau en grand, texte sélectionnable, code copiable,
// historique des tableaux de la conversation (précédent / suivant), fermeture par Échap.
import type { BoardBlock } from './boardBlock.js';

const INK = '#0A1D47';
const RED = '#E31B23';

type ElProps<K extends keyof HTMLElementTagNameMap> = Omit<Partial<HTMLElementTagNameMap[K]>, 'style'> & { style?: Partial<CSSStyleDeclaration>; attrs?: Record<string, string> };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: ElProps<K> = {} as ElProps<K>, ...children: Array<Node | string>): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  const { style, attrs, ...rest } = props;
  Object.assign(node, rest);
  if (style) Object.assign(node.style, style);
  if (attrs) for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const c of children) node.append(c);
  return node;
}

export class BoardPanel {
  private boards: BoardBlock[] = [];
  private index = -1;
  private open = false;
  private button!: HTMLButtonElement;
  private panel!: HTMLElement;
  private heading!: HTMLHeadingElement;
  private content!: HTMLElement;
  private nav!: HTMLElement;
  private counter!: HTMLElement;
  private prevBtn!: HTMLButtonElement;
  private nextBtn!: HTMLButtonElement;
  private closeBtn!: HTMLButtonElement;
  private badge!: HTMLElement;

  /** Crée le bouton (près du bouton de plan) et le panneau, cachés. */
  mount(): void {
    this.badge = el('span', {
      textContent: 'Nouveau',
      style: { marginLeft: '8px', padding: '1px 8px', borderRadius: '999px', background: '#fff', color: RED, fontSize: '0.72rem', fontWeight: '700', display: 'none' },
      attrs: { 'data-testid': 'board-new-badge' },
    });
    // FIX.2 (B4) — en haut de la zone 3D ; bien visible tant qu'un tableau existe, pastille « Nouveau » à chaque nouveau tableau.
    this.button = el('button', {
      id: 'board-view-btn',
      type: 'button',
      disabled: true,
      style: {
        position: 'fixed', left: '50%', top: '12px', transform: 'translateX(-50%)', zIndex: '11',
        padding: '8px 16px', borderRadius: '999px', cursor: 'pointer',
        background: 'rgba(255,255,255,0.7)', color: INK,
        border: '1px solid rgba(10,29,71,0.25)', fontSize: '0.9rem', fontWeight: '700',
        fontFamily: 'inherit', opacity: '0.45',
      },
      attrs: { 'aria-label': 'Voir le tableau en grand', 'aria-haspopup': 'dialog', 'data-testid': 'board-view-btn' },
    }, document.createTextNode('Voir le tableau'), this.badge);
    this.button.addEventListener('click', () => this.show());

    this.heading = el('h2', { id: 'board-panel-title', style: { margin: '0 0 8px', fontSize: '1.4rem', color: RED } });
    this.content = el('div', { style: { userSelect: 'text' } });
    this.counter = el('span', { style: { fontSize: '0.85rem', color: INK, opacity: '0.8' }, attrs: { 'aria-live': 'polite' } });
    this.prevBtn = this.navButton('Précédent', () => this.step(-1));
    this.nextBtn = this.navButton('Suivant', () => this.step(1));
    this.nav = el('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' } }, this.prevBtn, this.counter, this.nextBtn);
    this.closeBtn = el('button', {
      type: 'button', textContent: '×', style: { marginLeft: 'auto', background: 'none', border: 'none', fontSize: '1.6rem', cursor: 'pointer', color: INK, lineHeight: '1' },
      attrs: { 'aria-label': 'Fermer le tableau' },
    });
    this.closeBtn.addEventListener('click', () => this.hide());

    this.panel = el('section', {
      id: 'board-panel',
      style: {
        position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', zIndex: '60',
        width: 'min(760px, calc(100vw - 32px))', maxHeight: '80vh', overflow: 'auto',
        background: '#fff', color: INK, borderRadius: '14px', padding: '18px 22px',
        boxShadow: '0 18px 50px rgba(10,29,71,0.25)', display: 'none', fontFamily: 'inherit',
      },
      attrs: { role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'board-panel-title', 'data-testid': 'board-panel' },
    },
      el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, this.heading, this.closeBtn),
      this.nav,
      this.content,
    );
    document.body.append(this.button, this.panel);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.open) this.hide();
    });
  }

  /** Nouveau tableau de la conversation : il devient le tableau courant. */
  addBoard(block: BoardBlock): void {
    this.boards.push(block);
    this.index = this.boards.length - 1;
    this.button.disabled = false;
    this.button.style.opacity = '1';
    this.button.style.background = RED;
    this.button.style.color = '#fff';
    this.button.style.borderColor = RED;
    this.badge.style.display = 'inline';
    if (this.open) this.render();
  }

  getBoardCount(): number {
    return this.boards.length;
  }

  isOpen(): boolean {
    return this.open;
  }

  show(): void {
    if (this.boards.length === 0) return;
    this.open = true;
    this.badge.style.display = 'none';
    this.panel.style.display = 'block';
    this.button.setAttribute('aria-expanded', 'true');
    this.render();
    this.heading.tabIndex = -1;
    this.heading.focus();
  }

  hide(): void {
    if (!this.open) return;
    this.open = false;
    this.panel.style.display = 'none';
    this.button.setAttribute('aria-expanded', 'false');
    this.button.focus();
  }

  private step(delta: number): void {
    const next = this.index + delta;
    if (next < 0 || next >= this.boards.length) return;
    this.index = next;
    this.render();
  }

  private navButton(label: string, onClick: () => void): HTMLButtonElement {
    const b = el('button', {
      type: 'button', textContent: label,
      style: { padding: '4px 12px', borderRadius: '999px', border: '1px solid rgba(10,29,71,0.25)', background: '#fff', color: INK, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.85rem' },
    });
    b.addEventListener('click', onClick);
    return b;
  }

  /** Rendu en DOM (textContent uniquement : le texte du modèle n'est jamais interprété comme HTML). */
  private render(): void {
    const block = this.boards[this.index];
    if (!block) return;
    this.heading.textContent = block.title || 'Tableau';
    this.counter.textContent = `Tableau ${this.index + 1} sur ${this.boards.length}`;
    this.prevBtn.disabled = this.index === 0;
    this.nextBtn.disabled = this.index >= this.boards.length - 1;
    this.prevBtn.style.opacity = this.prevBtn.disabled ? '0.4' : '1';
    this.nextBtn.style.opacity = this.nextBtn.disabled ? '0.4' : '1';

    const children: Node[] = [];
    if (block.points.length > 0) {
      children.push(el('ul', { style: { margin: '0 0 12px', paddingLeft: '0', listStyle: 'none', fontSize: '1.05rem', lineHeight: '1.5' } },
        ...block.points.map((p) => el('li', { style: { position: 'relative', paddingLeft: '20px', marginBottom: '6px' } },
          el('span', { textContent: '•', style: { position: 'absolute', left: '0', color: INK } }),
          document.createTextNode(p)))));
    }
    if (block.code.length > 0) {
      const copy = el('button', {
        type: 'button', textContent: 'Copier le code',
        style: { padding: '4px 12px', borderRadius: '999px', border: '1px solid rgba(10,29,71,0.25)', background: '#fff', color: INK, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.8rem' },
      });
      const code = block.code.join('\n');
      copy.addEventListener('click', () => {
        void navigator.clipboard?.writeText(code).then(
          () => { copy.textContent = 'Copié ✓'; window.setTimeout(() => { copy.textContent = 'Copier le code'; }, 2000); },
          () => { copy.textContent = 'Copie impossible : sélectionnez le code'; },
        );
      });
      children.push(el('div', { style: { display: 'flex', justifyContent: 'flex-end', marginBottom: '6px' } }, copy));
      children.push(el('pre', { style: { margin: '0', padding: '12px 14px', borderRadius: '10px', background: 'rgba(10,29,71,0.06)', fontFamily: 'Consolas, "Courier New", monospace', fontSize: '0.95rem', whiteSpace: 'pre', overflowX: 'auto', userSelect: 'text' } },
        el('code', { textContent: code })));
    }
    this.content.replaceChildren(...children);
  }
}
