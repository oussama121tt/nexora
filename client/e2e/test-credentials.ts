// ANIM/SAVE.2b — mots de passe de test, en un seul endroit (jamais écrits dans un fichier de configuration).
// Valeurs de développement documentées : comptes « @nexora.test » (auth:seed-dev) et comptes « test-auth1- ».
export const DEV_PASSWORD = process.env.E2E_DEV_PASSWORD ?? 'test1234';
export const TEST_ACCOUNT_PASSWORD = 'test-auth1-motdepasse';
export const WRONG_PASSWORD = 'mauvais-mot-de-passe';
export const CHANGE_OLD_PASSWORD = 'test-auth1-ancien-mdp';
export const CHANGE_NEW_PASSWORD = 'test-auth1-nouveau-mdp';
