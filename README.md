# Livrets EMBA

Application de l'École Montessori Bilingue d'Andrésy : les éducateurs valident les activités Montessori, l'application propose le bulletin (livret) aligné sur les attendus de l'Éducation nationale, la direction relit et valide.

## Contenu

- `app/` — l'application publiée (Netlify) : connexion, élèves, activités, bulletins, relecture, paramétrage. `config.js` contient l'adresse du projet Supabase et sa clé publique.
- `supabase/schema.sql` — structure de la base et règles d'accès par rôle et par ambiance (projet Supabase `livrets-emba`, région Paris).
- `tests/regles-acces.mjs` — règles d'accès sur une base PostgreSQL locale (`npm i @electric-sql/pglite`, puis `node tests/regles-acces.mjs`).
- `tests/ecrans.py` — parcours des écrans avec un faux Supabase en mémoire (`python3 tests/ecrans.py`, demande Playwright).
- `prototype/` — ancien prototype à données fictives, conservé pour référence.

## Règles

- Aucune donnée réelle d'élève dans ce dépôt.
- Aucune clé secrète ni mot de passe dans le code : seule la clé publique Supabase peut y figurer.
