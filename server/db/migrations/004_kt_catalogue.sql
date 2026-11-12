-- KT.4b — versions de catalogue de compétences (migration additive uniquement).
-- assist09 : catalogue historique (modèle ASSISTments, dossier model/) ; gi-v1 : Génie Informatique (dossier model-gi-v1/).
-- Les lignes existantes reçoivent la valeur par défaut 'assist09' : aucune ligne ni colonne supprimée.
-- gi-v1 : la clé primaire de skills reste l'identifiant texte ; les compétences gi-v1 y sont stockées sous « gi-v1:<id modèle> »
-- et model_id garde l'identifiant tel que le moteur KT le connaît (c'est lui qui est envoyé au service).

alter table skills add column catalog_version text not null default 'assist09';
alter table skills add column model_id text;
alter table skills add column course_slug text;
alter table skills add column parent_model_id text;

alter table questions add column catalog_version text not null default 'assist09';

alter table interactions add column catalog_version text not null default 'assist09';

create index skills_catalog_course_idx on skills (catalog_version, course_slug);
create index interactions_student_catalog_idx on interactions (student_id, catalog_version, created_at, id);
