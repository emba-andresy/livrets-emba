-- Livrets EMBA — structure de la base (bêta)
-- À exécuter une fois dans un projet Supabase vide. Toutes les tables sont protégées par RLS.

create type role_utilisateur as enum ('educateur', 'direction');
create type ambiance as enum ('3-6', '6-12');
create type etat_bulletin as enum ('brouillon', 'relecture', 'valide');

-- Comptes : une ligne par utilisateur de auth.users
create table profils (
  id uuid primary key references auth.users (id) on delete cascade,
  nom text not null,
  role role_utilisateur not null default 'educateur',
  ambiance ambiance not null,
  actif boolean not null default true
);

create table eleves (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  prenom text not null,
  ambiance ambiance not null,
  photo text,
  actif boolean not null default true,
  cree_le timestamptz not null default now()
);

create table annees (
  id uuid primary key default gen_random_uuid(),
  libelle text not null unique,           -- ex. 2026-2027
  courante boolean not null default false
);
create unique index une_seule_annee_courante on annees (courante) where courante;

create table semestres (
  id uuid primary key default gen_random_uuid(),
  annee_id uuid not null references annees (id) on delete cascade,
  numero smallint not null check (numero in (1, 2)),
  debut date,
  fin date,
  remise date,
  cloture boolean not null default false,
  unique (annee_id, numero)
);

-- Niveau de l'élève pour une année (TPS, PS, MS, GS, CP, CE1, CE2, CM1, CM2)
create table inscriptions (
  eleve_id uuid not null references eleves (id) on delete cascade,
  annee_id uuid not null references annees (id) on delete cascade,
  niveau text not null check (niveau in ('TPS','PS','MS','GS','CP','CE1','CE2','CM1','CM2')),
  primary key (eleve_id, annee_id)
);

-- Référentiels (chargés depuis le classeur)
create table lignes (
  code text primary key,                  -- ex. C2-FR-LEC-1
  cycle text not null check (cycle in ('C1','C2','C3')),
  discipline text not null,
  domaine text not null,
  libelle text not null,
  auto boolean not null default false,    -- position proposée à partir des activités
  ordre integer not null
);

create table activites (
  id text primary key,                    -- ex. A0001, M0001
  cycle text not null check (cycle in ('C1','C2','C3')),
  domaine text not null,
  rubrique text not null,
  ordre integer not null,
  nom text not null,
  type text not null default 'A' check (type in ('A','E','P')),  -- activité, entraînement, palier
  repere text,
  photo text,
  archivee boolean not null default false
);

create table activite_lignes (
  activite_id text not null references activites (id) on delete cascade,
  ligne_code text not null references lignes (code) on delete cascade,
  primary key (activite_id, ligne_code)
);

create table seuils (
  niveau text not null,
  semestre smallint not null check (semestre in (1, 2)),
  partiel smallint not null check (partiel between 0 and 100),
  atteint smallint not null check (atteint between 0 and 100),
  depasse smallint not null check (depasse between 0 and 100),
  primary key (niveau, semestre)
);

-- Suivi : statut d'une activité pour un élève, remis à zéro à chaque année
create table statuts (
  eleve_id uuid not null references eleves (id) on delete cascade,
  activite_id text not null references activites (id),
  annee_id uuid not null references annees (id) on delete cascade,
  statut smallint not null check (statut in (0, 1, 2)),  -- pas présenté, en cours, acquis
  modifie_le timestamptz not null default now(),
  modifie_par uuid references profils (id),
  primary key (eleve_id, activite_id, annee_id)
);

create table bulletins (
  id uuid primary key default gen_random_uuid(),
  eleve_id uuid not null references eleves (id) on delete cascade,
  semestre_id uuid not null references semestres (id) on delete cascade,
  etat etat_bulletin not null default 'brouillon',
  commentaire_direction text,
  valide_par uuid references profils (id),
  valide_le timestamptz,
  unique (eleve_id, semestre_id)
);

create table positions (
  bulletin_id uuid not null references bulletins (id) on delete cascade,
  ligne_code text not null references lignes (code),
  valeur text not null check (valeur in ('1','2','3','4','L','N')),
  proposee text check (proposee in ('1','2','3','4')),   -- trace de la proposition, jamais sur le PDF
  primary key (bulletin_id, ligne_code)
);

create table appreciations (
  bulletin_id uuid not null references bulletins (id) on delete cascade,
  cle text not null,                      -- discipline, ou __gen / __gen_en
  texte text not null default '',
  primary key (bulletin_id, cle)
);

-- Fonctions d'aide pour les règles d'accès
create function est_direction() returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from profils where id = auth.uid() and actif and role = 'direction') $$;

create function mon_ambiance() returns ambiance
  language sql stable security definer set search_path = public as
$$ select p.ambiance from profils p where p.id = auth.uid() and p.actif $$;

create function eleve_visible(e uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select est_direction() or exists (select 1 from eleves where id = e and ambiance = mon_ambiance()) $$;

create function bulletin_visible(b uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from bulletins where id = b and eleve_visible(eleve_id)) $$;

create function bulletin_modifiable(b uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from bulletins where id = b and eleve_visible(eleve_id) and (etat = 'brouillon' or est_direction())) $$;

-- Règles d'accès (RLS)
alter table profils enable row level security;
alter table eleves enable row level security;
alter table annees enable row level security;
alter table semestres enable row level security;
alter table inscriptions enable row level security;
alter table lignes enable row level security;
alter table activites enable row level security;
alter table activite_lignes enable row level security;
alter table seuils enable row level security;
alter table statuts enable row level security;
alter table bulletins enable row level security;
alter table positions enable row level security;
alter table appreciations enable row level security;

-- Profils : chacun lit le sien, la direction gère tout
create policy profils_lecture on profils for select to authenticated using (id = auth.uid() or est_direction());
create policy profils_gestion on profils for all to authenticated using (est_direction()) with check (est_direction());

-- Référentiels : lecture pour tout utilisateur actif, écriture par la direction
create policy annees_lecture on annees for select to authenticated using (mon_ambiance() is not null);
create policy annees_gestion on annees for all to authenticated using (est_direction()) with check (est_direction());
create policy semestres_lecture on semestres for select to authenticated using (mon_ambiance() is not null);
create policy semestres_gestion on semestres for all to authenticated using (est_direction()) with check (est_direction());
create policy lignes_lecture on lignes for select to authenticated using (mon_ambiance() is not null);
create policy lignes_gestion on lignes for all to authenticated using (est_direction()) with check (est_direction());
create policy activites_lecture on activites for select to authenticated using (mon_ambiance() is not null);
create policy activites_gestion on activites for all to authenticated using (est_direction()) with check (est_direction());
create policy activite_lignes_lecture on activite_lignes for select to authenticated using (mon_ambiance() is not null);
create policy activite_lignes_gestion on activite_lignes for all to authenticated using (est_direction()) with check (est_direction());
create policy seuils_lecture on seuils for select to authenticated using (mon_ambiance() is not null);
create policy seuils_gestion on seuils for all to authenticated using (est_direction()) with check (est_direction());

-- Élèves : l'éducateur lit ceux de son ambiance ; seule la direction ajoute, modifie, retire et change le niveau
create policy eleves_lecture on eleves for select to authenticated using (est_direction() or ambiance = mon_ambiance());
create policy eleves_gestion on eleves for all to authenticated using (est_direction()) with check (est_direction());
create policy inscriptions_lecture on inscriptions for select to authenticated using (eleve_visible(eleve_id));
create policy inscriptions_gestion on inscriptions for all to authenticated using (est_direction()) with check (est_direction());

-- Suivi des activités
create policy statuts_acces on statuts for all to authenticated
  using (eleve_visible(eleve_id)) with check (eleve_visible(eleve_id));

-- Bulletins : l'éducateur ne modifie qu'un brouillon et ne peut pas le valider lui-même
create policy bulletins_lecture on bulletins for select to authenticated using (eleve_visible(eleve_id));
create policy bulletins_creation on bulletins for insert to authenticated
  with check (eleve_visible(eleve_id) and (etat = 'brouillon' or est_direction()));
create policy bulletins_modification on bulletins for update to authenticated
  using (eleve_visible(eleve_id) and (etat = 'brouillon' or est_direction()))
  with check (eleve_visible(eleve_id) and (etat in ('brouillon', 'relecture') or est_direction()));
create policy bulletins_suppression on bulletins for delete to authenticated using (est_direction());

create policy positions_lecture on positions for select to authenticated using (bulletin_visible(bulletin_id));
create policy positions_ecriture on positions for all to authenticated
  using (bulletin_modifiable(bulletin_id)) with check (bulletin_modifiable(bulletin_id));
create policy appreciations_lecture on appreciations for select to authenticated using (bulletin_visible(bulletin_id));
create policy appreciations_ecriture on appreciations for all to authenticated
  using (bulletin_modifiable(bulletin_id)) with check (bulletin_modifiable(bulletin_id));

-- L'accès direct par l'API est limité aux utilisateurs connectés
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;

-- Un compte créé dans Supabase reçoit un profil désactivé, que la direction complète et active dans l'appli
create function nouveau_compte() returns trigger
  language plpgsql security definer set search_path = public as
$$ begin
  insert into public.profils (id, nom, role, ambiance, actif)
  values (new.id, coalesce(new.email, 'Nouveau compte'), 'educateur', '6-12', false)
  on conflict (id) do nothing;
  return new;
end $$;
revoke execute on function nouveau_compte() from public, anon, authenticated;
create trigger apres_creation_compte after insert on auth.users
  for each row execute function nouveau_compte();

-- Photos : deux espaces de stockage privés (JPEG, 1 Mo au plus)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('photos-eleves', 'photos-eleves', false, 1048576, array['image/jpeg']),
  ('photos-activites', 'photos-activites', false, 1048576, array['image/jpeg'])
on conflict (id) do nothing;

-- Photo d'élève : fichier nommé <identifiant de l'élève>.jpg, lisible par qui voit l'élève
create policy photos_eleves_lecture on storage.objects for select to authenticated using (
  bucket_id = 'photos-eleves' and case when name ~ '^[0-9a-f-]{36}[.]jpg$' then public.eleve_visible(left(name, 36)::uuid) else false end);
create policy photos_activites_lecture on storage.objects for select to authenticated using (
  bucket_id = 'photos-activites' and public.mon_ambiance() is not null);
-- Dépôt, remplacement et retrait : direction seulement
create policy photos_ajout on storage.objects for insert to authenticated with check (
  bucket_id in ('photos-eleves', 'photos-activites') and public.est_direction());
create policy photos_remplacement on storage.objects for update to authenticated
  using (bucket_id in ('photos-eleves', 'photos-activites') and public.est_direction())
  with check (bucket_id in ('photos-eleves', 'photos-activites') and public.est_direction());
create policy photos_retrait on storage.objects for delete to authenticated using (
  bucket_id in ('photos-eleves', 'photos-activites') and public.est_direction());

-- Plans de travail : une période, un élève, une liste d'activités
create table plans (
  id uuid primary key default gen_random_uuid(),
  eleve_id uuid not null references eleves (id) on delete cascade,
  debut date not null,
  fin date not null,
  cree_par uuid references profils (id),
  cree_le timestamptz not null default now(),
  check (fin >= debut)
);
create table plan_activites (
  plan_id uuid not null references plans (id) on delete cascade,
  activite_id text not null references activites (id),
  ordre integer not null default 0,
  primary key (plan_id, activite_id)
);
create function plan_visible(p uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from plans where id = p and eleve_visible(eleve_id)) $$;
alter table plans enable row level security;
alter table plan_activites enable row level security;
create policy plans_acces on plans for all to authenticated
  using (eleve_visible(eleve_id)) with check (eleve_visible(eleve_id));
create policy plan_activites_acces on plan_activites for all to authenticated
  using (plan_visible(plan_id)) with check (plan_visible(plan_id));
grant select, insert, update, delete on plans, plan_activites to authenticated;
revoke all on plans, plan_activites from anon;
revoke truncate, references, trigger on plans, plan_activites from authenticated;
