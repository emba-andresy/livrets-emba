import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
const db = new PGlite();
// Substitut minimal de l'environnement Supabase
await db.exec(`
create schema auth;
create table auth.users (id uuid primary key, email text);
create role authenticated nologin; create role anon nologin;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth to authenticated;
`);
await db.exec(fs.readFileSync(new URL('../supabase/schema.sql', import.meta.url),'utf8'));
console.log('schéma appliqué');
const U={dir:'00000000-0000-0000-0000-000000000001', e612:'00000000-0000-0000-0000-000000000002', e36:'00000000-0000-0000-0000-000000000003', inconnu:'00000000-0000-0000-0000-000000000009'};
await db.exec(`
insert into auth.users values ('${U.dir}','dir@x.fr'),('${U.e612}','a@x.fr'),('${U.e36}','b@x.fr'),('${U.inconnu}','c@x.fr');
update profils set nom='Direction', role='direction', actif=true where id='${U.dir}';
update profils set actif=true where id='${U.e612}';
update profils set ambiance='3-6', actif=true where id='${U.e36}';
insert into eleves (id,nom,prenom,ambiance) values ('10000000-0000-0000-0000-000000000001','EXEMPLE','Camille','6-12'),('10000000-0000-0000-0000-000000000002','EXEMPLE','Léa','3-6');
insert into annees (id,libelle,courante) values ('20000000-0000-0000-0000-000000000001','2026-2027',true);
insert into semestres (id,annee_id,numero) values ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',1);
insert into lignes values ('C2-FR-LEC-1','C2','Français','Lecture','Lire',true,1);
insert into bulletins (id,eleve_id,semestre_id) values ('40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001');
`);
let ok=0, ko=0;
async function as(uid, sql){ await db.exec(`set role authenticated; set test.uid='${uid}';`); try { const r=await db.query(sql); return {rows:r.rows, n:r.affectedRows}; } catch(e){ return {err:e.message}; } finally { await db.exec(`reset role;`); } }
function check(label, cond, got){ if(cond){ok++; console.log('OK  ',label);} else {ko++; console.log('ÉCHEC',label, JSON.stringify(got));} }
let r;
r=await as(U.e612,`select prenom from eleves`); check('éduc 6-12 ne voit que son ambiance', r.rows?.length===1 && r.rows[0].prenom==='Camille', r);
r=await as(U.e36,`select prenom from eleves`); check('éduc 3-6 ne voit que son ambiance', r.rows?.length===1 && r.rows[0].prenom==='Léa', r);
r=await as(U.dir,`select prenom from eleves`); check('direction voit tout', r.rows?.length===2, r);
r=await as(U.inconnu,`select * from eleves`); check('compte sans profil ne voit aucun élève', r.rows?.length===0, r);
r=await as(U.inconnu,`select * from lignes`); check('compte sans profil ne voit pas les référentiels', r.rows?.length===0, r);
r=await as(U.e36,`select * from bulletins`); check('éduc 3-6 ne voit pas le bulletin 6-12', r.rows?.length===0, r);
r=await as(U.e612,`insert into positions values ('40000000-0000-0000-0000-000000000001','C2-FR-LEC-1','3','2')`); check('éduc 6-12 saisit une position sur brouillon', !r.err, r);
r=await as(U.e36,`insert into positions values ('40000000-0000-0000-0000-000000000001','C2-FR-LEC-1','4',null) on conflict (bulletin_id,ligne_code) do update set valeur='4'`); check('éduc 3-6 ne peut pas écrire sur ce bulletin', !!r.err || r.n===0, r);
r=await as(U.e612,`update bulletins set etat='valide' where id='40000000-0000-0000-0000-000000000001'`); check("éduc ne peut pas valider lui-même", !!r.err, r);
r=await as(U.e612,`update bulletins set etat='relecture' where id='40000000-0000-0000-0000-000000000001'`); check('éduc envoie en relecture', !r.err && r.n===1, r);
r=await as(U.e612,`update positions set valeur='4' where bulletin_id='40000000-0000-0000-0000-000000000001'`); check('positions figées pour l’éduc après envoi', r.n===0, r);
r=await as(U.e612,`update bulletins set etat='brouillon' where id='40000000-0000-0000-0000-000000000001'`); check('éduc ne peut pas reprendre un bulletin envoyé', r.n===0, r);
r=await as(U.dir,`update bulletins set etat='valide', valide_par='${U.dir}', valide_le=now() where id='40000000-0000-0000-0000-000000000001'`); check('direction valide', !r.err && r.n===1, r);
r=await as(U.e612,`update seuils set partiel=1`); r=await as(U.e612,`insert into seuils values ('CP',1,10,30,55)`); check('éduc ne peut pas modifier les seuils', !!r.err, r);
r=await as(U.dir,`insert into seuils values ('CP',1,10,30,55)`); check('direction modifie les seuils', !r.err, r);
r=await as(U.e612,`update profils set role='direction' where id='${U.e612}'`); check('éduc ne peut pas se promouvoir direction', r.n===0 || !!r.err, r);
r=await as(U.e612,`insert into eleves (nom,prenom,ambiance) values ('X','Y','3-6')`); check('éduc ne crée pas un élève hors de son ambiance', !!r.err, r);
r=await as(U.e612,`insert into statuts (eleve_id,activite_id,annee_id,statut) values ('10000000-0000-0000-0000-000000000002','A1','20000000-0000-0000-0000-000000000001',2)`); check('éduc 6-12 ne note pas un élève 3-6', !!r.err, r);
await db.exec(`set role anon;`); try{ await db.query('select * from eleves'); check('visiteur anonyme bloqué', false); }catch(e){ check('visiteur anonyme bloqué', true);} await db.exec('reset role');

// parcours réels de l'appli
r=await as(U.inconnu,`select nom, actif from profils`); check('nouveau compte : profil créé désactivé, visible de lui seul', r.rows?.length===1 && r.rows[0].actif===false && r.rows[0].nom==='c@x.fr', r);
r=await as(U.e36,`insert into eleves (nom,prenom,ambiance) values ('TEST','Nina','3-6') returning id`); check('éduc ne peut pas ajouter un élève, même de son ambiance', !!r.err, r);
r=await as(U.dir,`insert into eleves (nom,prenom,ambiance) values ('TEST','Nina','3-6') returning id`); check('direction ajoute un élève (avec retour)', r.rows?.length===1, r);
const nid=r.rows?.[0]?.id;
r=await as(U.e36,`insert into inscriptions values ('${nid}','20000000-0000-0000-0000-000000000001','GS')`); check('éduc ne peut pas inscrire un élève', !!r.err, r);
r=await as(U.dir,`insert into inscriptions values ('${nid}','20000000-0000-0000-0000-000000000001','GS')`); check('direction inscrit l’élève', !r.err, r);
r=await as(U.e36,`select niveau from inscriptions where eleve_id='${nid}'`); check('éduc lit le niveau de son élève', r.rows?.length===1, r);
r=await as(U.e36,`insert into bulletins (eleve_id,semestre_id) values ('${nid}','30000000-0000-0000-0000-000000000001') returning id`); check('éduc crée le bulletin (avec retour)', r.rows?.length===1, r);
const nb=r.rows?.[0]?.id;
r=await as(U.e36,`insert into positions values ('${nb}','C2-FR-LEC-1','2',null) on conflict (bulletin_id,ligne_code) do update set valeur=excluded.valeur, proposee=excluded.proposee`); check('éduc enregistre une position (upsert)', !r.err, r);
r=await as(U.e36,`insert into positions values ('${nb}','C2-FR-LEC-1','3','2') on conflict (bulletin_id,ligne_code) do update set valeur=excluded.valeur, proposee=excluded.proposee`); check('éduc modifie la position (upsert)', !r.err, r);
r=await as(U.e36,`insert into appreciations values ('${nb}','__gen','Bien') on conflict (bulletin_id,cle) do update set texte=excluded.texte`); check('éduc enregistre une appréciation', !r.err, r);
await db.exec(`insert into activites (id,cycle,domaine,rubrique,ordre,nom) values ('M1','C1','d','r',1,'n')`);
r=await as(U.e36,`insert into statuts (eleve_id,activite_id,annee_id,statut,modifie_par) values ('${nid}','M1','20000000-0000-0000-0000-000000000001',2,'${U.e36}') on conflict (eleve_id,activite_id,annee_id) do update set statut=excluded.statut`); check('éduc enregistre un statut d’activité', !r.err, r);
r=await as(U.e36,`update eleves set prenom='Nina B.' where id='${nid}'`); check('éduc ne modifie pas la fiche d’un élève', r.n===0, r);
r=await as(U.e36,`update inscriptions set niveau='MS' where eleve_id='${nid}'`); check('éduc ne change pas le niveau', r.n===0, r);
r=await as(U.e36,`update eleves set ambiance='6-12' where id='${nid}'`); check('éduc ne peut pas passer un élève dans l’autre ambiance', !!r.err||r.n===0, r);
r=await as(U.e612,`update eleves set prenom='X' where id='${nid}'`); check('éduc 6-12 ne modifie pas un élève 3-6', r.n===0, r);
r=await as(U.e36,`update eleves set actif=false where id='${nid}'`); check('éduc ne retire pas un élève', r.n===0, r);
r=await as(U.dir,`update eleves set actif=false where id='${nid}'`); check('direction retire un élève', r.n===1, r);
r=await as(U.dir,`update eleves set actif=true, ambiance='6-12' where id='${nid}'`); check('direction réintègre et change d’ambiance', r.n===1, r);
r=await as(U.e36,`insert into lignes values ('X','C1','d','d','l',false,9) on conflict (code) do update set libelle=excluded.libelle`); check('éduc ne peut pas charger les référentiels', !!r.err, r);
r=await as(U.dir,`insert into lignes values ('X','C1','d','d','l',false,9) on conflict (code) do update set libelle=excluded.libelle`); check('direction charge les référentiels', !r.err, r);
r=await as(U.dir,`update profils set actif=true, nom='Nouvelle', ambiance='3-6' where id='${U.inconnu}'`); check('direction active un compte', r.n===1, r);
r=await as(U.dir,`update semestres set cloture=true where id='30000000-0000-0000-0000-000000000001'`); check('direction clôture un semestre', r.n===1, r);
r=await as(U.e612,`update semestres set cloture=false where id='30000000-0000-0000-0000-000000000001'`); check('éduc ne peut pas toucher aux semestres', r.n===0||!!r.err, r);
console.log(`\n${ok} vérifications réussies, ${ko} en échec`);
