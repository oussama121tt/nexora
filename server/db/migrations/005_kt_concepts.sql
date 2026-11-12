-- KT.4c — noms des compétences parentes (ancêtres absents du catalogue du moteur). Migration additive :
-- nouvelle table seulement ; rien n'est modifié ni supprimé. Source : knowledge_point_all.csv de PTADisc
-- (ml/nexora-kt-simplekt/model-gi-v1/concepts.fr.json). Ces identifiants ne sont jamais envoyés au moteur.

create table kt_concepts (
  catalog_version text not null,
  concept_id text not null,
  name text not null,
  parent_id text,
  primary key (catalog_version, concept_id)
);
