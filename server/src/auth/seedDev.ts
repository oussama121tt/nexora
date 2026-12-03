// AUTH.1 (étape 7 bis) — npm run auth:seed-dev : trois comptes de DÉVELOPPEMENT (admin, professeur, étudiant).
// Refusé en production. Le mot de passe vient de DEV_SEED_PASSWORD au lancement, jamais d'un fichier.
// Ne pas lancer sur la branche « production » ; avant une démo publique, créer un vrai admin (auth:create-admin).
import "../net/ipFamily.js"; // NET.1 : réglages réseau avant toute connexion
import 'dotenv/config';
import { buildAuth, createAuthPool } from './config.js';
import { seedDevAccounts } from './accounts.js';
import { openDb, closeDb } from '../db/pool.js';

const ACCOUNTS = [
  { email: 'admin@nexora.test', name: 'Admin Test', role: 'admin' as const },
  { email: 'prof@nexora.test', name: 'Prof Test', role: 'teacher' as const },
  { email: 'etudiant@nexora.test', name: 'Étudiant Test', role: 'student' as const },
];

const DEV_SUBJECT_CODE = 'programmation-python';

async function main(): Promise<number> {
  if (process.env.NODE_ENV === 'production') {
    console.error('auth:seed-dev refusé : NODE_ENV=production. Comptes de développement uniquement.');
    return 1;
  }
  const password = process.env.DEV_SEED_PASSWORD;
  if (!password || password.length < 8) {
    console.error('DEV_SEED_PASSWORD absent ou trop court (8 caractères minimum), fourni au lancement de la commande.');
    return 1;
  }
  const secret = process.env.BETTER_AUTH_SECRET;
  // --test : comptes de développement dans la base de test (DATABASE_URL_TEST).
  const useTest = process.argv.includes('--test');
  const url = useTest ? process.env.DATABASE_URL_TEST : (process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL);
  if (!url || !secret) {
    console.error('Base ou BETTER_AUTH_SECRET absente de server/.env.');
    return 1;
  }

  const pool = createAuthPool(url);
  const sql = openDb(url);
  try {
    const auth = buildAuth(pool, { secret, production: false });
    const results = await seedDevAccounts(auth, sql, ACCOUNTS.map((a) => ({ ...a, password })));
    for (const r of results) console.log(`${r.created ? 'créé   ' : 'à jour '} ${r.role.padEnd(8)} ${r.email}`);
    // PH2.3 — inscriptions de démonstration : le professeur et l'étudiant de développement partagent la matière
    // « Programmation Python » (suivie par le KT), sans quoi le professeur ne verrait aucun étudiant.
    // Sans effet si la matière n'existe pas encore (npm run db:seed-subjects) ; aucun résultat n'est créé.
    const enrolled = await sql`
      insert into enrollments (user_id, subject_id)
      select u.id, s.id from "user" u, subjects s
      where u.email in ('prof@nexora.test', 'etudiant@nexora.test') and s.code = ${DEV_SUBJECT_CODE}
      on conflict (user_id, subject_id) do nothing
      returning user_id`.catch(() => null);
    if (enrolled === null) console.log('Inscriptions de démonstration ignorées : migrations 007 absentes (npm run db:migrate).');
    else console.log(`Inscriptions à « ${DEV_SUBJECT_CODE} » : ${enrolled.length} ajoutée(s) (lancer npm run db:seed-subjects si la matière manque).`);
    console.log('Comptes de développement uniquement : ne pas les utiliser sur la branche « production ».');
    return 0;
  } catch (err) {
    console.error(`Échec du seed (code ${(err as { code?: string }).code ?? 'inconnu'}).`);
    return 1;
  } finally {
    await pool.end().catch(() => undefined);
    await closeDb(sql);
  }
}

main()
  .catch(() => {
    console.error('Échec du seed (erreur inattendue). Aucun compte modifié.');
    return 1;
  })
  .then((code) => { process.exitCode = code; });
