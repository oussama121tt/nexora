-- RAG.2 — cours déposés par un enseignant depuis le site (en plus des dossiers indexés par npm run rag:ingest).
-- Migration ADDITIVE : trois colonnes avec valeur par défaut ; les documents existants restent « folder ».
-- origin = folder : géré par rag:ingest (supprimé si le fichier disparaît du dossier) ;
-- origin = upload : déposé sur le site, jamais supprimé par rag:ingest, supprimable par un enseignant de la matière.
alter table rag_documents add column origin text not null default 'folder' check (origin in ('folder', 'upload'));
alter table rag_documents add column uploaded_by text references "user" (id) on delete set null;
-- Copie du fichier déposé (pour réindexer après un changement du découpage) : chemin sous RAG_UPLOAD_DIR.
alter table rag_documents add column stored_path text;
