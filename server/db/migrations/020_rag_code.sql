-- RAG.3 — fichiers de code dans le RAG (référence : plage de lignes) et pages lues par OCR.
-- Migration ADDITIVE : contraintes élargies (anciennes valeurs toujours acceptées), une colonne facultative.
alter table rag_documents drop constraint if exists rag_documents_kind_check;
alter table rag_documents add constraint rag_documents_kind_check check (kind in ('pdf', 'docx', 'pptx', 'code'));
alter table rag_chunks drop constraint if exists rag_chunks_ref_kind_check;
alter table rag_chunks add constraint rag_chunks_ref_kind_check check (ref_kind in ('page', 'slide', 'section', 'lines'));
-- Passage dont le texte vient de l'OCR (page scannée) : montré comme tel à l'étudiant et à l'enseignant.
alter table rag_chunks add column if not exists ocr boolean not null default false;
-- Pages d'un document lues par OCR (libellés), pour le rapport et la page « Cours » de l'enseignant.
alter table rag_documents add column if not exists ocr_units jsonb not null default '[]'::jsonb;
