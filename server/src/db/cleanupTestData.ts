// UI.1b — nettoyage des données de test. Ne touche qu'aux comptes « test-auth1- » (@example.test) et
// aux étudiants pseudonymes « test-db1- ». Usage : npm run db:cleanup-test
// Option : --interactions-of <e-mail> supprime seulement les réponses (interactions) de ce compte, sans supprimer le compte.
// Sans argument, aucune valeur de connexion n'est affichée ; seuls des compteurs par table sont journalisés.
import "../net/ipFamily.js"; // NET.1 : réglages réseau avant toute connexion
import { pathToFileURL } from 'node:url';
import { config } from '../config.js';
import { openDb, closeDb, type Sql } from './pool.js';

export const TEST_EMAIL_LIKE = 'test-auth1-%@example.test';
export const TEST_PSEUDO_LIKE = 'test-db1-%';

export interface CleanupReport {
  users: number;
  sessions: number;
  accounts: number;
  students: number;
  interactions: number;
}

/** Supprime les comptes, sessions, liens et réponses créés par les tests (préfixes ci-dessus). */
export async function cleanupTestData(sql: Sql): Promise<CleanupReport> {
  return sql.begin(async (tx) => {
    const users = await tx<{ id: string }[]>`select id from "user" where email like ${TEST_EMAIL_LIKE}`;
    const userIds = users.map((u) => u.id);
    const students = await tx<{ id: string }[]>`
      select id from students
      where user_id = any(${tx.array(userIds, 25)}) or pseudonym like ${TEST_PSEUDO_LIKE}`;
    const studentIds = students.map((s) => s.id);
    const [{ n: interactions }] = await tx<{ n: number }[]>`
      select count(*)::int as n from interactions where student_id = any(${tx.array(studentIds, 2950)})`;
    // Les réponses partent avec leur étudiant (on delete cascade) ; le décompte est pris avant.
    const deletedStudents = await tx`delete from students where id = any(${tx.array(studentIds, 2950)})`;
    const deletedSessions = await tx`delete from session where "userId" = any(${tx.array(userIds, 25)})`;
    const deletedAccounts = await tx`delete from account where "userId" = any(${tx.array(userIds, 25)})`;
    const deletedUsers = await tx`delete from "user" where id = any(${tx.array(userIds, 25)})`;
    return {
      users: deletedUsers.count,
      sessions: deletedSessions.count,
      accounts: deletedAccounts.count,
      students: deletedStudents.count,
      interactions,
    };
  });
}

/** Supprime les réponses (interactions) d'un seul compte étudiant ; le compte et son profil restent. */
export async function clearInteractionsOf(sql: Sql, email: string): Promise<number> {
  const deleted = await sql`
    delete from interactions
    where student_id in (
      select s.id from students s join "user" u on u.id = s.user_id where u.email = ${email})`;
  return deleted.count;
}

async function main(): Promise<void> {
  const url = config.DATABASE_URL;
  if (!url) {
    console.error('Aucune base configurée : définir DATABASE_URL (ou DATABASE_URL_TEST avec NEXORA_TEST_SERVER=1).');
    process.exitCode = 1;
    return;
  }
  const sql = openDb(url);
  try {
    const i = process.argv.indexOf('--interactions-of');
    if (i >= 0) {
      const email = (process.argv[i + 1] ?? '').trim().toLowerCase();
      if (!email) throw new Error('adresse manquante');
      const n = await clearInteractionsOf(sql, email);
      console.log(`Réponses supprimées pour le compte demandé : ${n} (compte conservé).`);
    } else {
      const r = await cleanupTestData(sql);
      console.log(`Nettoyage des données de test : comptes ${r.users}, sessions ${r.sessions}, liens de compte ${r.accounts}, profils étudiants ${r.students}, réponses ${r.interactions}.`);
    }
  } catch (err) {
    // Pas de message brut : il peut contenir l'adresse de connexion.
    console.error(`Échec du nettoyage (code ${(err as { code?: string }).code ?? 'inconnu'}).`);
    process.exitCode = 1;
  } finally {
    await closeDb(sql);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
