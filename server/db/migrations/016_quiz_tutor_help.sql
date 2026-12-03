-- AGENTS — agent pédagogique : règle de l'enseignant pour la tutrice pendant un quiz (docs/AGENTS.md).
-- Migration ADDITIVE : une colonne avec valeur par défaut.
--   explications (défaut) : la tutrice explique les notions du cours, mais ne répond pas aux questions du quiz ;
--   aucune : la tutrice ne répond à aucune question sur la matière du quiz tant qu'il est en cours ;
--   libre : aucune restriction.
alter table assessments add column tutor_help text not null default 'explications'
  check (tutor_help in ('explications', 'aucune', 'libre'));
