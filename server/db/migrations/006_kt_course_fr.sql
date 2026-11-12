-- CAT.1 — nom français du cours sur chaque compétence du catalogue (migration additive : colonne ajoutée).
-- Rempli par le seed gi-v1 (course_fr de skills.fr.json). Les lignes existantes gardent NULL.
alter table skills add column course_fr text;
