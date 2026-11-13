// FIX.3 — démarrage indépendant de l'API : les appels non indispensables (statut LLM, compte) ne retardent
// jamais la scène. Ils sont lancés après un premier délai ; si l'API ne répond pas, un message discret
// l'indique et la sonde est relancée à intervalle régulier, jusqu'au retour de l'API (sans rechargement).

export interface SurveillanceOptions {
  /** Sonde : résout quand l'API a répondu (et a été traitée), rejette sinon. */
  sonde(): Promise<void>;
  /** Affiche le message « serveur indisponible » (une seule fois par panne). */
  afficher(): void;
  /** Retire le message au retour de l'API. */
  masquer(): void;
  /** Premier essai, après le démarrage de la scène. Défaut 3 s. */
  premierDelaiMs?: number;
  /** Délai entre deux essais tant que l'API est injoignable. Défaut 5 s. */
  intervalleMs?: number;
}

/** Lance la sonde en arrière-plan. Ne retourne rien à attendre : jamais de blocage de l'appelant. */
export function surveillerApi(options: SurveillanceOptions): void {
  const premier = options.premierDelaiMs ?? 3000;
  const intervalle = options.intervalleMs ?? 5000;
  let enPanne = false;

  const essayer = (): void => {
    options.sonde().then(
      () => {
        if (enPanne) options.masquer();
        enPanne = false;
      },
      () => {
        if (!enPanne) options.afficher();
        enPanne = true;
        window.setTimeout(essayer, intervalle);
      },
    );
  };
  window.setTimeout(essayer, premier);
}

export const MESSAGE_API_INDISPONIBLE = 'Serveur indisponible : la discussion reviendra dès qu\'il répond';
const ID_BANNIERE = 'api-offline';

/** Message discret en bas de l'écran (role=status : annoncé sans interrompre). */
export function afficherBanniereApi(): void {
  if (document.getElementById(ID_BANNIERE)) return;
  const div = document.createElement('div');
  div.id = ID_BANNIERE;
  div.setAttribute('role', 'status');
  div.textContent = MESSAGE_API_INDISPONIBLE;
  div.style.cssText = 'position:fixed;left:50%;bottom:12px;transform:translateX(-50%);max-width:92vw;padding:6px 12px;border-radius:8px;background:rgba(30,30,40,.85);color:#fff;font:13px system-ui,sans-serif;z-index:9999;';
  document.body.appendChild(div);
}

export function masquerBanniereApi(): void {
  document.getElementById(ID_BANNIERE)?.remove();
}
