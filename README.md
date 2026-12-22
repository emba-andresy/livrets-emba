# Livrets EMBA

Application de l'École Montessori Bilingue d'Andrésy : les éducateurs valident les activités Montessori, l'application propose le bulletin (livret) aligné sur les attendus de l'Éducation nationale, la direction relit et valide.

## Contenu

- `supabase/schema.sql` — structure de la base et règles d'accès par rôle et par ambiance. Déjà exécuté dans le projet Supabase `livrets-emba` (région Paris).
- `prototype/` — prototype fonctionnel à données fictives (enregistrement dans le navigateur). Point de départ des écrans ; pas encore relié à la base.
- `tests/regles-acces.mjs` — vérifie les règles d'accès sur une base PostgreSQL locale (`npm i @electric-sql/pglite`, puis `node tests/regles-acces.mjs`).

## Règles

- Aucune donnée réelle d'élève dans ce dépôt.
- Aucune clé secrète ni mot de passe dans le code : seule la clé publique Supabase peut y figurer.
