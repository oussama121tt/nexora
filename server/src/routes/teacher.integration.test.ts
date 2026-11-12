// CAT.1 — tableau de bord professeur : un compte administrateur ou professeur n'est jamais listé comme étudiant.
// Ignoré si DATABASE_URL_TEST est absente (base de test uniquement, jamais DATABASE_URL). Ne touche qu'aux lignes préfixées « test-cat1- », supprimées à la fin.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { studentListRows } from './teacher.js';

const URL = process.env.DATABASE_URL_TEST; // base de test uniquement (jamais la base de développement)
const PREFIX = 'test-cat1-';
const describeDb = URL ? describe : describe.skip;

describeDb('tableau professeur : liste des étudiants', () => {
  let sql: Sql;
  beforeAll(async () => {
    sql = openDb(URL!);
    await migrate(sql);
    await sql`insert into "user" (id, name, email, "emailVerified", role)
      values (${PREFIX + 'admin'}, 'Admin Test', ${PREFIX + 'admin@example.test'}, true, 'admin'),
             (${PREFIX + 'eleve'}, 'Élève test', ${PREFIX + 'eleve@example.test'}, true, 'student')
      on conflict (id) do nothing`;
    await sql`insert into students (pseudonym, user_id) values
      (${'acct-' + PREFIX + 'admin'}, ${PREFIX + 'admin'}),
      (${'acct-' + PREFIX + 'eleve'}, ${PREFIX + 'eleve'})
      on conflict (pseudonym) do nothing`;
  });
  afterAll(async () => {
    if (sql) {
      await sql`delete from students where pseudonym like ${'acct-' + PREFIX + '%'}`;
      await sql`delete from "user" where id like ${PREFIX + '%'}`;
      await closeDb(sql);
    }
  });

  it('liste l’étudiant, pas le compte administrateur', async () => {
    const rows = await studentListRows(sql);
    const names = rows.map((r) => r.user_name);
    expect(names).toContain('Élève test');
    expect(names).not.toContain('Admin Test');
  });
});
