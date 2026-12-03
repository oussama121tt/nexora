-- AGENTS — agent d'évaluation : exercices proposés par l'IA dans la banque (brouillons à valider par l'enseignant).
-- Migration ADDITIVE : deux colonnes facultatives.
-- Solution de référence d'un exercice « code » proposé par l'IA (montrée à l'enseignant seulement).
alter table exercises add column reference_solution text check (reference_solution is null or length(reference_solution) <= 8000);
-- Provenance : fournisseur, modèle, version du prompt, essais, résultat de la vérification.
alter table exercises add column generation jsonb check (generation is null or jsonb_typeof(generation) = 'object');
