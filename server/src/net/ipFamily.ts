// NET.1 — ordre des familles d'adresses pour les connexions à la base (Neon).
// Importé EN PREMIER par les points d'entrée (serveur, commandes db:* et auth:*, vitest, serveur e2e) :
// les réglages doivent exister avant la première connexion.
// Mesure (server/scripts/netMeasure.ts) : sans réglage, la tentative IPv4 est abandonnée à 250 ms, et la
// connexion échoue (AggregateError : ETIMEDOUT IPv4 + ENETUNREACH IPv6). Avec IPv4 en premier et 2 s par tentative : 40/40.
// Désactivation : NET_IPV4_FIRST=0 (dans server/.env ou l'environnement).
import 'dotenv/config';
import dns from 'node:dns';
import net from 'node:net';

/** Délai d'une tentative avant de passer à l'autre famille (défaut Node : 250 ms). */
export const IPV4_FIRST_ATTEMPT_TIMEOUT_MS = 2000;

/** Actif par défaut ; seule la valeur « 0 » le désactive. */
export function ipv4FirstEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NET_IPV4_FIRST !== '0';
}

/** Applique IPv4 en premier et le délai de 2 s, si activé. Retourne true si les réglages sont appliqués. */
export function applyIpFamilyPolicy(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!ipv4FirstEnabled(env)) return false;
  dns.setDefaultResultOrder('ipv4first');
  net.setDefaultAutoSelectFamilyAttemptTimeout(IPV4_FIRST_ATTEMPT_TIMEOUT_MS);
  return true;
}

applyIpFamilyPolicy();
