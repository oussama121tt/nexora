-- RAG.1 — cours indexés pour la recherche documentaire du tuteur. Migration ADDITIVE : deux tables nouvelles.
-- Sans pgvector : les vecteurs sont des tableaux real[] comparés par le serveur (voir docs/RAG.md, Performance).
-- Voir docs/RAG.md.

create table rag_documents (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references subjects (id) on delete cascade,
  -- Chemin relatif au dossier de la matière (clé stable d'un fichier pour la reprise et la mise à jour).
  source_path text not null check (length(source_path) between 1 and 1000),
  title text not null,
  kind text not null check (kind in ('pdf', 'docx', 'pptx')),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes bigint not null,
  -- indexed : toutes les unités ont du texte ; partial : certaines sont vides ou mal extraites ; ignored : aucune.
  status text not null check (status in ('indexed', 'partial', 'ignored')),
  ignore_reason text,
  units_total int not null default 0,
  units_empty int not null default 0,
  units_garbled int not null default 0,
  -- Détail des unités à problème : [{ "ref": "p. 4", "quality": "empty" }, ...].
  issues jsonb not null default '[]'::jsonb,
  -- Configuration qui a produit les passages : changer l'une ou l'autre impose de les recalculer.
  chunker_version text not null,
  embed_model text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (subject_id, source_path)
);

create table rag_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references rag_documents (id) on delete cascade,
  -- Recopiée du document : le filtre des matières autorisées se fait sur cette colonne, AVANT tout classement.
  subject_id uuid not null references subjects (id) on delete cascade,
  ordinal int not null,
  ref_kind text not null check (ref_kind in ('page', 'slide', 'section')),
  ref_index int not null,
  ref_label text not null,
  heading text,
  content text not null check (length(content) between 1 and 4000),
  tsv tsvector generated always as (to_tsvector('french', coalesce(heading, '') || ' ' || content)) stored,
  -- Vecteur normalisé (norme 1) : la similarité cosinus est un produit scalaire. Null tant qu'il n'est pas calculé.
  embedding real[],
  embed_model text,
  unique (document_id, ordinal),
  check ((embedding is null) = (embed_model is null))
);

create index rag_chunks_subject_idx on rag_chunks (subject_id);
create index rag_chunks_tsv_idx on rag_chunks using gin (tsv);
create index rag_documents_subject_idx on rag_documents (subject_id);
