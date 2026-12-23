"use strict";
/* Livrets EMBA — application reliée à Supabase.
   Les données vivent dans la base ; la mémoire du navigateur ne garde que la session de connexion. */

/* ---------- constantes ---------- */
const CYCLE={TPS:"C1",PS:"C1",MS:"C1",GS:"C1",CP:"C2",CE1:"C2",CE2:"C2",CM1:"C3",CM2:"C3"};
const LEVELS={C1:["TPS","PS","MS","GS"],C2:["CP","CE1","CE2"],C3:["CM1","CM2"]};
const AMB_LEVELS={"3-6":LEVELS.C1,"6-12":LEVELS.C2.concat(LEVELS.C3)};
const AMB_OF=lv=>CYCLE[lv]==="C1"?"3-6":"6-12";
const CYNAME={C1:"Cycle 1 · maternelle",C2:"Cycle 2",C3:"Cycle 3"};
const DEFAULT_SEUILS={"TPS-1":[5,15,40],"TPS-2":[10,30,55],"PS-1":[8,20,45],"PS-2":[15,40,65],"MS-1":[10,25,50],"MS-2":[15,45,70],"GS-1":[10,30,55],"GS-2":[20,50,75],
 "CP-1":[10,30,55],"CP-2":[20,50,75],"CE1-1":[10,30,55],"CE1-2":[20,50,75],"CE2-1":[10,30,55],"CE2-2":[15,40,65],
 "CM1-1":[8,20,45],"CM1-2":[12,28,50],"CM2-1":[8,20,45],"CM2-2":[12,28,50]};
const POS=[[1,"NA","Non atteints"],[2,"PA","Partiellement atteints"],[3,"A","Atteints"],[4,"D","Dépassés"],["L","→","Prévu plus tard dans le cycle"],["N","○","Non évalué ce semestre"]];
const POSLAB=Object.fromEntries(POS.map(p=>[p[0],p[1]]));
const STAT=["Pas présenté","En cours","Acquis"];
const STATE={b:["Brouillon",""],r:["En relecture","r"],v:["Validé","v"]};
const ETAT={brouillon:"b",relecture:"r",valide:"v"}, ETAT_DB={b:"brouillon",r:"relecture",v:"valide"};
const EN1={"ANG-1":"understanding spoken English","ANG-2":"topic vocabulary","ANG-3":"using words and short phrases","ANG-4":"songs and games"};
const EN={"ANG-1":"listening","ANG-2":"speaking","ANG-3":"conversation","ANG-4":"songs and pronunciation","ANG-5":"reading","ANG-6":"writing","ANG-7":"cultural awareness"};

/* ---------- état ---------- */
const sb=window.supabase.createClient(window.EMBA_CONFIG.url,window.EMBA_CONFIG.key);
let me=null;            // {id,nom,role,ambiance,actif,email}
let YEAR=null, SEMS=[], SEMROW=null, SEM=1;
let PUPILS=[], RETIRES=[]; // {id,n,prenom,nom,lv,amb}
let DATA={grid:{C1:[],C2:[],C3:[]},acts:[]}, byCycle={}, byCode={};
let store={status:{},bull:{},seuils:{},hist:{},plans:{}};
let PROFILS=[], ALLACTS=[], MAXORDRE=0;
const ui={view:"eleves",pupil:null,sub:null,disc:null,open:{},amb:"6-12",note:"",err:"",phase:"boot",confirmClose:false,busy:"",edit:null,confirmRetire:false,ptab:"annee",acy:"C2",asub:null,aedit:null,plan:null,psub:null,phide:false,sort:"nom",sdir:1,pdel:false,gamb:null,gdate:null};
const isDir=()=>me&&me.role==="direction";

/* ---------- outils ---------- */
function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function pupil(id){return PUPILS.find(p=>p.id===id);}
function seuils(){return store.seuils;}
function seuil(lv,s){return store.seuils[lv+"-"+s]||DEFAULT_SEUILS[lv+"-"+s];}
function bull(pid){return store.bull[pid]||(store.bull[pid]={id:null,pos:{},app:{},state:"b",comment:""});}
function locked(pid){return bull(pid).state!=="b";}
function val(v){return /^\d$/.test(String(v))?+v:v;}

/* ---------- accès à la base ---------- */
async function all(table,order,filter){
 const out=[];
 for(let from=0;;from+=1000){
  let q=sb.from(table).select("*");
  if(filter) q=filter(q);
  for(const o of order) q=q.order(o);
  const {data,error}=await q.range(from,from+999);
  if(error) throw error;
  out.push(...data);
  if(data.length<1000) break;
 }
 return out;
}
async function run(q){const {data,error}=await q; if(error) throw error; return data;}

/* ---------- photos (stockage privé, adresses temporaires) ---------- */
const B_ELEVES="photos-eleves", B_ACTS="photos-activites";
const urlCache={};
function ph(bucket,path,cls,alt){return path?`<img class="${cls}" data-ph="${bucket}|${esc(path)}" alt="${esc(alt||"")}" ${urlCache[bucket+"|"+path]?`src="${urlCache[bucket+"|"+path]}"`:""}>`:"";}
/* Les images sont téléchargées une fois et gardées en mémoire : elles ne périment pas tant que la page est ouverte. */
let hydrating=null;
async function hydrate(){
 const need=[];
 for(const im of document.querySelectorAll("img[data-ph]")){const k=im.dataset.ph; if(urlCache[k]){if(im.getAttribute("src")!==urlCache[k]) im.src=urlCache[k];} else if(!need.includes(k)) need.push(k);}
 if(!need.length) return;
 let i=0;
 const worker=async()=>{ while(i<need.length){ const k=need[i++], [b,pa]=k.split("|");
   try{ const {data,error}=await sb.storage.from(b).download(pa); if(error||!data) continue; urlCache[k]=URL.createObjectURL(data);
    for(const im of document.querySelectorAll("img[data-ph]")) if(im.dataset.ph===k) im.src=urlCache[k]; }catch(e){} } };
 await Promise.all([1,2,3,4,5,6].map(worker));
}
function imagesReady(){
 return Promise.all([...document.querySelectorAll("#app img[src]")].map(im=>im.complete?null:new Promise(r=>{im.onload=im.onerror=r;setTimeout(r,8000);})));
}
function fileName(){
 const clean=t=>String(t).replace(/[\\/:*?"<>|]+/g," ").replace(/\s+/g," ").trim();
 const p=pupil(ui.pupil);
 if(ui.view==="plan"&&p){const pl=curPlan(); return clean(`Plan de travail_${p.prenom}_${p.nom}_${pl?pl.debut:iso(new Date())}`);}
 if(ui.view==="plans") return clean(`Plans de travail_Ambiance ${ui.gamb}_${ui.gdate||workDay()}`);
 if(ui.view==="apercu"&&p) return clean(`Livret_${p.prenom}_${p.nom}_S${SEM}_${YEAR.libelle}`);
 return "Livrets EMBA";
}
async function printNow(){
 ui.busy="Préparation de l’impression…"; const btn=document.querySelector("[data-print]"); if(btn){btn.disabled=true;btn.textContent="Préparation…";}
 await hydrate(); await imagesReady();
 const manque=[...document.querySelectorAll("#app img[data-ph]")].filter(im=>!(im.complete&&im.naturalWidth>0)).length;
 ui.busy="";
 document.title=fileName();
 if(manque){ui.note=`${manque} photo${manque>1?"s n’ont":" n’a"} pas pu être chargée${manque>1?"s":""} : vérifiez la connexion avant d’imprimer.`; render(); return;}
 render(); await imagesReady();
 window.print();
}
window.addEventListener("beforeprint",()=>{document.title=fileName();});
window.addEventListener("afterprint",()=>{document.title="Livrets EMBA";});
function shrink(file,max,quality){
 return new Promise((res,rej)=>{
  const img=new Image(), u=URL.createObjectURL(file);
  img.onload=()=>{const k=Math.min(1,max/Math.max(img.width,img.height)), c=document.createElement("canvas");
   c.width=Math.max(1,Math.round(img.width*k)); c.height=Math.max(1,Math.round(img.height*k));
   const g=c.getContext("2d"); g.fillStyle="#fff"; g.fillRect(0,0,c.width,c.height); g.drawImage(img,0,0,c.width,c.height); URL.revokeObjectURL(u);
   c.toBlob(b=>b?res(b):rej(new Error("image illisible")),"image/jpeg",quality);};
  img.onerror=()=>{URL.revokeObjectURL(u);rej(new Error("ce fichier n’est pas une image lisible"));};
  img.src=u;});
}
async function putPhoto(bucket,path,file,max){
 const blob=await shrink(file,max,0.82);
 const {error}=await sb.storage.from(bucket).upload(path,blob,{upsert:true,contentType:"image/jpeg",cacheControl:"3600"});
 if(error) throw error;
 if(urlCache[bucket+"|"+path]) URL.revokeObjectURL(urlCache[bucket+"|"+path]);
 delete urlCache[bucket+"|"+path];
}
async function dropPhoto(bucket,path){
 const {error}=await sb.storage.from(bucket).remove([path]); if(error) throw error;
 if(urlCache[bucket+"|"+path]) URL.revokeObjectURL(urlCache[bucket+"|"+path]);
 delete urlCache[bucket+"|"+path];
}

/* file d'attente des enregistrements : dans l'ordre, arrêt à la première erreur */
let chain=Promise.resolve(), pending=0, broken=false;
function push(fn){
 if(broken) return;
 pending++; syncLabel();
 chain=chain.then(async()=>{ if(!broken) await fn(); })
  .catch(e=>{broken=true;ui.err="Un enregistrement n’a pas abouti ("+(e&&e.message?e.message:"erreur inconnue")+"). Rechargez la page pour repartir de ce qui est réellement enregistré.";render();})
  .finally(()=>{pending--;syncLabel();});
}
function syncLabel(){const el=document.getElementById("sync"); if(el) el.textContent=broken?"Non enregistré":pending?"Enregistrement…":(me&&ui.phase==="app"?"Enregistré":"");}

/* ---------- calculs ---------- */
function status(p,a){const s=store.status[p.id]&&store.status[p.id][a.id];return s===undefined?0:s;}
function setStatus(p,a,v){
 (store.status[p.id]||(store.status[p.id]={}))[a.id]=v;
 push(()=>run(sb.from("statuts").upsert({eleve_id:p.id,activite_id:a.id,annee_id:YEAR.id,statut:v,modifie_le:new Date().toISOString(),modifie_par:me.id},{onConflict:"eleve_id,activite_id,annee_id"})));
}
function countAcq(p,list){let n=0;for(const a of list) if(status(p,a)===2) n++;return n;}
function countEnc(p,list){let n=0;for(const a of list) if(status(p,a)===1) n++;return n;}
const plur=(n,s)=>n+" "+s+(n>1?"s":"");
function proposal(p,line){
 if(!line.auto) return null;
 const acts=byCode[line.c]||[]; if(!acts.length) return null;
 const pct=100*countAcq(p,acts)/acts.length, s=seuil(p.lv,SEM);
 return pct>=s[2]?4:pct>=s[1]?3:pct>=s[0]?2:1;
}
function effective(p,line){const st=bull(p.id).pos[line.c];return st!==undefined?st:proposal(p,line);}
function missing(p){return DATA.grid[CYCLE[p.lv]].filter(l=>effective(p,l)==null);}
function discs(cy){const o=[];for(const l of DATA.grid[cy]) if(!o.includes(l.disc)) o.push(l.disc);return o;}
function posRow(b,l,v,prop){return {bulletin_id:b.id,ligne_code:l.c,valeur:String(v),proposee:prop==null?null:String(prop)};}
function setPos(p,l,v){
 const b=bull(p.id); b.pos[l.c]=v; const prop=proposal(p,l);
 push(()=>run(sb.from("positions").upsert(posRow(b,l,v,prop),{onConflict:"bulletin_id,ligne_code"})));
}
function setState(pid,state,comment){
 const b=bull(pid); b.state=state; b.comment=comment||"";
 const patch={etat:ETAT_DB[state],commentaire_direction:b.comment||null,valide_par:state==="v"?me.id:null,valide_le:state==="v"?new Date().toISOString():null};
 push(()=>run(sb.from("bulletins").update(patch).eq("id",b.id)));
}
function sendToReview(p){
 const b=bull(p.id), rows=[];
 for(const l of DATA.grid[CYCLE[p.lv]]){const e=effective(p,l), prop=proposal(p,l); if(e!=null){b.pos[l.c]=e;rows.push(posRow(b,l,e,prop));}}
 push(()=>run(sb.from("positions").upsert(rows,{onConflict:"bulletin_id,ligne_code"})));
 setState(p.id,"r","");
}
const appTimers={};
function setApp(pid,key,text){
 const b=bull(pid); b.app[key]=text; const k=pid+"|"+key;
 clearTimeout(appTimers[k]);
 appTimers[k]=setTimeout(()=>{delete appTimers[k];const t=b.app[key];push(()=>run(sb.from("appreciations").upsert({bulletin_id:b.id,cle:key,texte:t},{onConflict:"bulletin_id,cle"})));},700);
}

/* ---------- chargement ---------- */
async function loadAll(){
 const user=(await sb.auth.getUser()).data.user;
 const prof=await run(sb.from("profils").select("*").eq("id",user.id).maybeSingle());
 me=prof?Object.assign({email:user.email},prof):{id:user.id,email:user.email,actif:false,nom:user.email};
 if(!me.actif){ui.phase="attente";return;}
 ui.amb=me.ambiance;
 const years=await all("annees",["libelle"]);
 YEAR=years.find(y=>y.courante)||null;
 if(!YEAR){ui.phase="sansannee";return;}
 const allSems=await all("semestres",["annee_id","numero"]);
 SEMS=allSems.filter(s=>s.annee_id===YEAR.id);
 SEMROW=SEMS.find(s=>!s.cloture)||SEMS[SEMS.length-1]||null;
 if(!SEMROW){ui.phase="sansannee";return;}
 SEM=SEMROW.numero;
 const [lignes,acts,liens,seu]=await Promise.all([all("lignes",["ordre"]),all("activites",["ordre","id"]),all("activite_lignes",["activite_id","ligne_code"]),all("seuils",["niveau","semestre"])]);
 buildRef(lignes,acts,liens);
 store.seuils={}; for(const s of seu) store.seuils[s.niveau+"-"+s.semestre]=[s.partiel,s.atteint,s.depasse];
 if(isDir()) PROFILS=await all("profils",["nom"]);
 if(!lignes.length){ui.phase="sansref";return;}
 await loadPupils(years,allSems);
 ui.phase="app";
}
function buildRef(lignes,acts,liens){
 DATA={grid:{C1:[],C2:[],C3:[]},acts:[]}; byCode={};
 for(const cy of ["C1","C2","C3"]) byCycle[cy]={all:[],subs:{}};
 for(const l of lignes) DATA.grid[l.cycle].push({c:l.code,disc:l.discipline,dom:l.domaine,el:l.libelle,auto:l.auto});
 const byId={}; ALLACTS=[]; MAXORDRE=0;
 for(const a of acts){ const x={id:a.id,cy:a.cycle,d:a.domaine,sub:a.rubrique,n:a.nom,t:a.type,arch:!!a.archivee,codes:[],photo:a.photo||null}; byId[a.id]=x; ALLACTS.push(x); if(a.ordre>MAXORDRE) MAXORDRE=a.ordre;
  if(x.arch) continue; DATA.acts.push(x);
  const C=byCycle[x.cy]; C.all.push(x); (C.subs[x.d+"|"+x.sub]||(C.subs[x.d+"|"+x.sub]=[])).push(x);}
 for(const k of liens){const a=byId[k.activite_id]; if(!a) continue; a.codes.push(k.ligne_code); if(!a.arch) (byCode[k.ligne_code]||(byCode[k.ligne_code]=[])).push(a);}
}
async function loadPupils(years,allSems){
 const [eleves,insc,bulls,pos,apps,stats]=await Promise.all([
  all("eleves",["nom","prenom","id"]), all("inscriptions",["eleve_id","annee_id"]), all("bulletins",["id"]),
  all("positions",["bulletin_id","ligne_code"]), all("appreciations",["bulletin_id","cle"]), all("statuts",["eleve_id","activite_id"],q=>q.eq("annee_id",YEAR.id))]);
 const [plans,pacts]=await Promise.all([all("plans",["debut","id"]),all("plan_activites",["plan_id","ordre","activite_id"])]);
 const pa={}; for(const x of pacts) (pa[x.plan_id]||(pa[x.plan_id]=[])).push(x.activite_id);
 store.plans={}; for(const pl of plans) (store.plans[pl.eleve_id]||(store.plans[pl.eleve_id]=[])).push({id:pl.id,debut:pl.debut,fin:pl.fin,acts:pa[pl.id]||[]});
 const lvOf={}; for(const i of insc) lvOf[i.eleve_id+"|"+i.annee_id]=i.niveau;
 RETIRES=eleves.filter(e=>!e.actif).map(e=>({id:e.id,n:e.prenom+" "+e.nom,amb:e.ambiance}));
 PUPILS=eleves.filter(e=>e.actif&&lvOf[e.id+"|"+YEAR.id]).map(e=>({id:e.id,prenom:e.prenom,nom:e.nom,n:e.prenom+" "+e.nom,lv:lvOf[e.id+"|"+YEAR.id],amb:e.ambiance,photo:e.photo||null}));
 store.status={}; for(const s of stats) (store.status[s.eleve_id]||(store.status[s.eleve_id]={}))[s.activite_id]=s.statut;
 const semById={}; for(const s of allSems) semById[s.id]=s;
 const posBy={}, appBy={};
 for(const x of pos) (posBy[x.bulletin_id]||(posBy[x.bulletin_id]={}))[x.ligne_code]=val(x.valeur);
 for(const x of apps) (appBy[x.bulletin_id]||(appBy[x.bulletin_id]={}))[x.cle]=x.texte;
 store.bull={}; store.hist={};
 for(const b of bulls){
  const p=pupil(b.eleve_id); if(!p) continue;
  if(b.semestre_id===SEMROW.id){store.bull[p.id]={id:b.id,pos:posBy[b.id]||{},app:appBy[b.id]||{},state:ETAT[b.etat],comment:b.commentaire_direction||""};continue;}
  const s=semById[b.semestre_id]; if(!s) continue;
  const lv=lvOf[p.id+"|"+s.annee_id]; if(!lv||CYCLE[lv]!==CYCLE[p.lv]) continue;
  (store.hist[p.id]||(store.hist[p.id]={}))[LEVELS[CYCLE[lv]].indexOf(lv)*2+s.numero-1]=posBy[b.id]||{};
 }
 const sans=PUPILS.filter(p=>!store.bull[p.id]);
 if(sans.length){
  const made=await run(sb.from("bulletins").insert(sans.map(p=>({eleve_id:p.id,semestre_id:SEMROW.id}))).select());
  for(const b of made) store.bull[b.eleve_id]={id:b.id,pos:{},app:{},state:"b",comment:""};
 }
}

/* ---------- rendu ---------- */
const app=document.getElementById("app");
function render(){
 const inApp=ui.phase==="app";
 document.getElementById("sortir").hidden=!me;
 document.getElementById("qui").textContent=me?(me.nom||me.email)+(me.actif?(isDir()?" · direction":" · éducateur"):""):"";
 document.getElementById("periode").textContent=YEAR&&SEMROW?"Semestre "+SEM+", "+YEAR.libelle:"";
 const nav=[]; if(inApp){nav.push(["eleves","Élèves"]); if(isDir()) nav.push(["relecture","Relecture"]);}
 if(me&&me.actif&&isDir()&&ui.phase!=="boot") nav.push(["param","Paramétrage"]);
 const cur=["activites","bulletin","apercu","plan","plans"].includes(ui.view)?"eleves":ui.view;
 document.getElementById("nav").innerHTML=nav.map(([v,l])=>`<button data-nav="${v}" ${v===cur?'aria-current="page"':""}>${l}</button>`).join("");
 syncLabel();
 const err=ui.err?`<p class="err" role="alert">${esc(ui.err)} <button class="btn sm" data-reload="1">Recharger</button></p>`:"";
 let h;
 if(ui.phase==="boot") h=`<p class="mute">Chargement…</p>`;
 else if(ui.phase==="login") h=vLogin();
 else if(ui.phase==="attente") h=`<section class="card pad"><h1>Compte en attente d’activation</h1><p>Votre compte (${esc(me.email)}) existe, mais la direction ne l’a pas encore activé. Revenez après son accord.</p></section>`;
 else if(ui.phase==="sansannee") h=isDir()?vParam():`<section class="card pad"><h1>Année scolaire à préparer</h1><p>La direction doit d’abord créer l’année scolaire.</p></section>`;
 else if(ui.phase==="sansref") h=isDir()?vParam():`<section class="card pad"><h1>Référentiels à charger</h1><p>La direction doit d’abord charger les grilles et les activités.</p></section>`;
 else{
  if((ui.view==="relecture"||ui.view==="param")&&!isDir()) ui.view="eleves";
  if(ui.view==="activites") ui.view="plan";
  if(["bulletin","apercu","plan"].includes(ui.view)&&!pupil(ui.pupil)) ui.view="eleves";
  h=({eleves:vEleves,bulletin:vBulletin,apercu:vApercu,relecture:vRelecture,param:vParam,plan:vPlan,plans:vPlansGroupe})[ui.view]();
 }
 app.innerHTML=`<table class="pp"><thead><tr><td></td></tr></thead><tbody><tr><td>${err+h}</td></tr></tbody><tfoot><tr><td></td></tr></tfoot></table>`;
 hydrate();
}
function vLogin(){
 return `<section class="card login"><h1>Connexion</h1><p class="mute" style="margin:4px 0 0">Application réservée à l’équipe de l’école.</p>
 <form id="flogin"><div class="field"><label for="em">Adresse e-mail</label><input type="email" id="em" autocomplete="username" required></div>
 <div class="field"><label for="pw">Mot de passe</label><input type="password" id="pw" autocomplete="current-password" required></div>
 ${ui.note?`<p class="err" role="alert" style="margin-top:12px">${esc(ui.note)}</p>`:""}
 <div class="row" style="margin-top:16px"><button class="btn pri" type="submit">${ui.busy?"Connexion…":"Se connecter"}</button></div></form></section>`;
}
function head(p,title,right){
 return `<div class="row between end noprint"><div><p class="mute" style="margin:0"><a href="#" data-nav="eleves">Élèves</a> › ${esc(p.n)} · ${p.lv}</p><h1>${title}</h1></div>${ph(B_ELEVES,p.photo,"avatar lg","Photo de "+p.n)}<div class="row">${right}</div></div>
 <div class="tabs"><button data-view="plan" aria-pressed="${ui.view==="plan"}">Suivi et plan de travail</button><button data-view="bulletin" aria-pressed="${ui.view==="bulletin"}">Bulletin</button><button data-view="apercu" aria-pressed="${ui.view==="apercu"}">Aperçu du livret</button></div>`;
}
function chipState(pid){const s=STATE[bull(pid).state];return `<span class="chip ${s[1]}">${s[0]}</span>`;}

const LVORD=["TPS","PS","MS","GS","CP","CE1","CE2","CM1","CM2"], STORD={b:0,r:1,v:2};
function sorted(list){
 const nom=(a,b)=>a.nom.localeCompare(b.nom,"fr")||a.prenom.localeCompare(b.prenom,"fr");
 const acq=p=>countAcq(p,byCycle[CYCLE[p.lv]].all);
 const cmp={nom,classe:(a,b)=>LVORD.indexOf(a.lv)-LVORD.indexOf(b.lv)||nom(a,b),
  acquis:(a,b)=>acq(a)-acq(b)||nom(a,b), statut:(a,b)=>STORD[bull(a.id).state]-STORD[bull(b.id).state]||nom(a,b)}[ui.sort]||nom;
 return list.slice().sort((a,b)=>ui.sdir*cmp(a,b));
}
function sh(k,label){
 const on=ui.sort===k;
 return `<th scope="col" aria-sort="${on?(ui.sdir>0?"ascending":"descending"):"none"}"><button class="tri" data-sort="${k}" title="Trier par cette colonne">${label}<span aria-hidden="true">${on?(ui.sdir>0?" ▲":" ▼"):" ↕"}</span></button></th>`;
}
function vEleves(){
 const tbl=list=>`<div class="card wrap"><table style="min-width:700px"><thead><tr>${sh("nom","Élève")}${sh("classe","Niveau")}${sh("acquis","Avancement cette année")}${sh("statut","Bulletin du semestre")}<th scope="col"><span class="small">Ouvrir</span></th></tr></thead><tbody>${sorted(list).map(p=>{const all=byCycle[CYCLE[p.lv]].all,a=countAcq(p,all),e=countEnc(p,all),lp=plansOf(p.id).find(x=>x.acts.length)||plansOf(p.id)[0],np=lp?lp.acts.length:0,pc=x=>all.length&&x?Math.max(1,Math.round(100*x/all.length)):0;
  return `<tr><th scope="row"><span class="who">${ph(B_ELEVES,p.photo,"avatar","")||`<span class="avatar vide" aria-hidden="true"></span>`}${esc(p.n)}</span></th><td>${p.lv}</td><td><div class="bar"><div><i style="width:${pc(a)}%"></i><i class="enc" style="width:${pc(e)}%"></i></div><span>${a} / ${all.length}</span></div><div class="avc"><span><i class="pt acq"></i>${plur(a,"acquise")}</span><span><i class="pt enc"></i>${e} en cours</span><span title="${lp?esc(periodLabel(lp.debut,lp.fin)):"Aucun plan de travail"}"><i class="pt pln"></i>${lp?np+" au dernier plan":"pas de plan"}</span></div></td><td>${chipState(p.id)}</td>
  <td style="text-align:right"><span class="row" style="justify-content:flex-end"><button class="btn sm pri" data-open="${p.id}" data-view="plan">Suivi et plan de travail</button><button class="btn sm bul" data-open="${p.id}" data-view="bulletin">Bulletin</button>${isDir()?`<button class="lien" data-edit="${p.id}" aria-label="Modifier la fiche de ${esc(p.n)}">Modifier</button>`:""}</span></td></tr>`;}).join("")}</tbody></table></div>`;
 const ambs=isDir()?(me.ambiance==="3-6"?["3-6","6-12"]:["6-12","3-6"]):[me.ambiance];
 const lvls=ambs.flatMap(a=>AMB_LEVELS[a]);
 let h=`<div><h1>Élèves</h1><p class="mute" style="margin:4px 0 0">${PUPILS.length} élève${PUPILS.length>1?"s":""} · année ${esc(YEAR.libelle)}</p></div>`;
 if(ui.note) h+=`<p class="msg" role="status">${esc(ui.note)}</p>`;
 for(const a of ambs){const L=PUPILS.filter(p=>p.amb===a); h+=`<div class="row between"><h2>Ambiance ${a}${a==="3-6"?" · maternelle":" · cycles 2 et 3"}</h2>${L.length?`<button class="lien" data-gplans="${a}">Imprimer d’un coup les plans de tous les élèves</button>`:""}</div>`+(L.length?tbl(L):`<p class="mute">Aucun élève pour l’instant.</p>`);}
 if(!isDir()) return h+`<p class="mute small" style="margin:0">L’ajout d’un élève, la modification de sa fiche et son retrait sont faits par la direction.</p>`;
 const ed=ui.edit&&pupil(ui.edit);
 if(ed){
  const edl=lvls, figé=locked(ed.id);
  h+=`<section class="card pad" id="fiche"><h2>Modifier la fiche de ${esc(ed.n)}</h2><form id="fedit" class="grid2" style="margin-top:6px">
  <div class="field"><label for="mp">Prénom</label><input type="text" id="mp" required maxlength="60" value="${esc(ed.prenom)}"></div>
  <div class="field"><label for="mn">Nom</label><input type="text" id="mn" required maxlength="60" value="${esc(ed.nom)}"></div>
  <div class="field"><label for="ml">Niveau</label><select id="ml" class="in" ${figé?"disabled":""}>${edl.map(l=>`<option ${l===ed.lv?"selected":""}>${l}</option>`).join("")}</select></div>
  <button class="btn pri" type="submit">Enregistrer</button><button class="btn" type="button" data-edit="">Fermer</button></form>
  <div class="row" style="margin-top:12px;align-items:center">${ph(B_ELEVES,ed.photo,"avatar xl","Photo de "+ed.n)||`<span class="avatar xl vide" aria-hidden="true"></span>`}
  <div><label class="btn" for="pfile">${ed.photo?"Changer la photo":"Ajouter une photo"}</label><input type="file" id="pfile" accept="image/*" data-pphoto="${ed.id}" class="vh">
  ${ed.photo?` <button class="btn" type="button" data-pphotodel="${ed.id}">Retirer la photo</button>`:""}
  <p class="mute small" style="margin:6px 0 0">La photo est réduite avant l’envoi et n’est visible que de l’équipe de l’ambiance et de la direction.</p></div></div>
  <p class="mute small" style="margin:8px 0 0">${figé?"Le niveau ne se change pas tant que le bulletin du semestre est en relecture ou validé : faites-le rouvrir d’abord.":"Changer de niveau garde les activités déjà acquises. Si l’élève change de cycle, le bulletin en cours repart de la grille du nouveau cycle."}</p>
  ${ui.confirmRetire?`<p class="msg" style="margin-top:10px">Retirer ${esc(ed.n)} de la liste ? Ses activités et ses bulletins sont conservés, et la direction peut le réintégrer. <button class="btn sm pri" data-retire="yes">Confirmer le retrait</button> <button class="btn sm" data-retire="no">Annuler</button></p>`:`<div class="row" style="margin-top:10px"><button class="btn" data-retire="ask">Retirer de la liste (départ de l’école)</button></div>`}</section>`;
 }
 h+=`<section class="card pad"><h2>Ajouter un élève</h2><form id="feleve" class="grid2" style="margin-top:6px">
 <div class="field"><label for="ep">Prénom</label><input type="text" id="ep" required maxlength="60"></div>
 <div class="field"><label for="en">Nom</label><input type="text" id="en" required maxlength="60"></div>
 <div class="field"><label for="el">Niveau</label><select id="el" class="in">${lvls.map(l=>`<option>${l}</option>`).join("")}</select></div>
 <button class="btn pri" type="submit">Ajouter</button></form></section>`;
 if(isDir()&&RETIRES.length) h+=`<section class="card pad"><h2>Élèves retirés de la liste</h2><div class="wrap" style="margin-top:6px"><table><tbody>${RETIRES.map(r=>`<tr><th scope="row">${esc(r.n)}</th><td>Ambiance ${r.amb}</td><td style="text-align:right"><button class="btn sm" data-restore="${r.id}">Réintégrer</button></td></tr>`).join("")}</tbody></table></div></section>`;
 return h;
}

function lineHtml(p,l,lock){
 const acts=byCode[l.c]||[], prop=proposal(p,l), st=bull(p.id).pos[l.c], eff=effective(p,l);
 let trace;
 if(!l.auto) trace=eff==null?"À renseigner par l’éducateur":"Positionnement direct";
 else if(st===undefined) trace="Proposé par l’appli";
 else if(st===prop) trace="Proposition confirmée";
 else trace=`Modifié (proposé : ${POSLAB[prop]})`;
 const cnt=l.auto?`${countAcq(p,acts)} / ${acts.length} activités · `:"";
 const tog=l.auto?`<button class="btn sm" data-tog="${l.c}" aria-expanded="${!!ui.open[l.c]}">${ui.open[l.c]?"Masquer":"Voir"} les activités</button>`:"";
 const det=l.auto&&ui.open[l.c]?`<div class="det">${acts.map(a=>{const s=status(p,a);return `<div><span>${a.t==="P"?"★ ":""}${esc(a.n)}</span><span class="chip ${s===2?"v":s===1?"r":"w"}">${STAT[s]}</span></div>`;}).join("")}</div>`:"";
 return `<div class="line"><div class="h"><div class="t"><b>${esc(l.el)}</b><div class="small mute">${cnt}${trace}</div></div>${tog}
 <div class="pos" role="group" aria-label="Position">${POS.map(([v,lab,full])=>`<button data-pos="${l.c}" data-v="${v}" aria-label="${full}" title="${full}" aria-pressed="${eff===v}" ${lock?"disabled":""}>${lab}</button>`).join("")}</div></div>${det}</div>`;
}
function vBulletin(){
 const p=pupil(ui.pupil), cy=CYCLE[p.lv], D=discs(cy).concat(["Appréciation générale"]), b=bull(p.id), lock=locked(p.id);
 if(!ui.disc||!D.includes(ui.disc)) ui.disc=D[0];
 const miss=missing(p);
 const tabs=D.map(d=>{const n=miss.filter(l=>l.disc===d).length;return `<button data-disc="${esc(d)}" aria-pressed="${d===ui.disc}">${esc(d)}${n?` <span class="todo">· ${n} à renseigner</span>`:""}</button>`;}).join("");
 let body;
 if(ui.disc==="Appréciation générale"){
  body=`<section class="card pad"><label for="ag"><h2>Appréciation générale</h2></label><textarea id="ag" rows="4" data-app="__gen" ${lock?"disabled":""}>${esc(b.app.__gen||"")}</textarea>
  <label for="age"><h2 style="margin-top:14px">General comment (English)</h2></label><textarea id="age" rows="3" data-app="__gen_en" ${lock?"disabled":""}>${esc(b.app.__gen_en||"")}</textarea></section>`;
 }else{
  const lines=DATA.grid[cy].filter(l=>l.disc===ui.disc); let h="",dom=null;
  for(const l of lines){ if(l.dom!==dom){ if(dom!==null) h+="</section>"; dom=l.dom; h+=`<section class="card"><div class="pad"><h2>${esc(dom)}</h2></div>`;} h+=lineHtml(p,l,lock);} h+="</section>";
  const isEn=ui.disc.startsWith("Anglais");
  body=h+`<section class="card pad"><label for="ap"><h2>${isEn?"Teacher’s comment (en anglais)":"Appréciation · "+esc(ui.disc)}</h2></label><textarea id="ap" rows="3" data-app="${esc(ui.disc)}" ${lock?"disabled":""}>${esc(b.app[ui.disc]||"")}</textarea>
  <div class="row" style="margin-top:8px"><button class="btn sm" data-suggest="1" ${lock?"disabled":""}>Proposer un texte à partir des acquis</button><span class="mute small">Le texte reste entièrement modifiable.</span></div></section>`;
 }
 const action=b.state==="b"?`<button class="btn pri" data-send="1">Envoyer en relecture</button>`:
  (isDir()&&b.state==="r"?`<button class="btn pri" data-nav="relecture">Aller à la relecture</button>`:"");
 return head(p,"Bulletin du semestre "+SEM,chipState(p.id)+action)+
 (ui.note?`<p class="msg" role="status">${esc(ui.note)}</p>`:"")+
 (b.state==="b"&&b.comment?`<p class="msg"><b>Commentaire de la direction :</b> ${esc(b.comment)}</p>`:"")+
 (lock?`<p class="msg">Bulletin ${b.state==="v"?"validé et verrouillé":"en relecture"} : il n’est plus modifiable${isDir()?" tant qu’il n’est pas renvoyé ou rouvert depuis la relecture":" par l’éducateur"}.</p>`:"")+
 `<div class="tabs">${tabs}</div><p class="mute small" style="margin:0">NA non atteints · PA partiellement atteints · A atteints · D dépassés · → prévu plus tard dans le cycle · ○ non évalué ce semestre</p>${body}`;
}

function pill(v){return v==null?"":`<span class="pill c${v}">${POSLAB[v]}</span>`;}
function sheet(p){
 const cy=CYCLE[p.lv], L=LEVELS[cy], cur=L.indexOf(p.lv)*2+(SEM-1), b=bull(p.id), hist=store.hist[p.id]||{};
 let h=`<div class="sheet"><div class="hd"><div><h1 style="font-size:22px">Livret scolaire · ${CYNAME[cy]}</h1><div class="mute">École Montessori Bilingue d’Andrésy</div></div><div style="text-align:right"><b>${p.lv} · semestre ${SEM}</b><div class="mute">Année scolaire ${esc(YEAR.libelle)}</div></div></div>
 <p style="margin:10px 0 0"><b>Élève :</b> ${esc(p.n)} · <b>Classe :</b> Ambiance ${p.amb}</p>
 <div class="lg"><span><span class="pill c1">NA</span> Non atteints</span><span><span class="pill c2">PA</span> Partiellement atteints</span><span><span class="pill c3">A</span> Atteints</span><span><span class="pill c4">D</span> Dépassés</span><span>→ Prévu plus tard dans le cycle</span><span>○ Non évalué ce semestre</span></div>`;
 for(const d of discs(cy)){
  h+=`<div class="keep"></div><h2>${esc(d)}</h2><div class="wrap"><table><thead><tr><th scope="col" rowspan="2">Éléments évalués</th>${L.map((lv,i)=>`<th scope="col" colspan="2" class="${Math.floor(cur/2)===i?"now":""}">${lv}</th>`).join("")}<th scope="col" rowspan="2">Activités acquises cette année</th></tr><tr>${L.map((lv,i)=>[1,2].map(s=>`<th scope="col" class="p ${cur===i*2+s-1?"now":""}">S${s}</th>`).join("")).join("")}</tr></thead><tbody>`;
  let dom="";
  for(const l of DATA.grid[cy].filter(x=>x.disc===d)){
   if(l.dom!==dom&&l.dom!==d){dom=l.dom;h+=`<tr class="dom"><td colspan="${L.length*2+2}">${esc(dom)}</td></tr>`;}
   let cells="";
   for(let k=0;k<L.length*2;k++){
    if(k===cur) cells+=`<td class="p now">${pill(effective(p,l))}</td>`;
    else if(k<cur&&hist[k]&&hist[k][l.c]!=null) cells+=`<td class="p">${pill(hist[k][l.c])}</td>`;
    else cells+=`<td class="p fut"></td>`;
   }
   const acts=byCode[l.c]||[];
   h+=`<tr><td>${esc(l.el)}</td>${cells}<td class="m">${l.auto?countAcq(p,acts)+" / "+acts.length:""}</td></tr>`;
  }
  h+=`</tbody></table></div><div class="ap"><b>${d.startsWith("Anglais")?"Teacher’s comment":"Appréciation"}</b><div>${esc(b.app[d]||"")}</div></div>`;
 }
 h+=`<div class="keep"></div><h2>Appréciation générale</h2><div class="ap"><div>${esc(b.app.__gen||"")}</div><div style="margin-top:6px">${esc(b.app.__gen_en||"")}</div></div></div>`;
 return h;
}
function vApercu(){
 const p=pupil(ui.pupil), st=bull(p.id).state;
 return head(p,"Aperçu du livret",chipState(p.id)+`<button class="btn" data-print="1">Imprimer ou enregistrer en PDF</button>`)+
 `<p class="mute small noprint" style="margin:0">Ce que les parents recevront. L’origine des positions n’y figure pas.${st!=="v"?" Ce bulletin n’est pas encore validé : le PDF définitif se tire après validation.":""}</p>`+sheet(p);
}

/* ---------- plans de travail ---------- */
function iso(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
function pdate(v){const [y,m,d]=v.split("-").map(Number);return new Date(y,m-1,d);}
function addDays(d,n){return new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);}
function weekOf(n){const t=new Date(), wd=(t.getDay()+6)%7; let mon=addDays(t,-wd); if(wd>4) mon=addDays(mon,7); mon=addDays(mon,7*n); return [iso(mon),iso(addDays(mon,4))];}
function workDay(){const t=new Date(), wd=(t.getDay()+6)%7; return iso(wd>4?addDays(t,7-wd):t);}
const FJ=new Intl.DateTimeFormat("fr-FR",{weekday:"long",day:"numeric",month:"long"}), FA=new Intl.DateTimeFormat("fr-FR",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
function cap(t){return t.charAt(0).toUpperCase()+t.slice(1);}
function periodLabel(a,b){return a===b?cap(FA.format(pdate(a))):"Du "+FJ.format(pdate(a))+" au "+FA.format(pdate(b));}
function planBoxes(a,b){
 const out=[]; let d=pdate(a); const end=pdate(b);
 for(let i=0;i<60&&d<=end;i++,d=addDays(d,1)){const wd=(d.getDay()+6)%7; if(wd<5) out.push("LMMJV"[wd]);}
 if(!out.length) return [""]; if(out.length>5) return ["","","","",""]; return out;
}
function plansOf(pid){return (store.plans[pid]||[]).slice().sort((x,y)=>x.debut<y.debut?1:x.debut>y.debut?-1:0);}
function actById(id){return ALLACTS.find(a=>a.id===id);}
function planSheet(p,pl){
 const boxes=planBoxes(pl.debut,pl.fin), acts=pl.acts.map(actById).filter(Boolean);
 return `<div class="plansheet"><div class="phead">${ph(B_ELEVES,p.photo,"avatar xl","Photo de "+p.n)||`<span class="avatar xl vide" aria-hidden="true"></span>`}
 <div><div class="pname">${esc(p.prenom)}</div><div class="mute">${esc(p.n)} · ${p.lv}</div><div class="pper">Mon plan de travail · ${esc(periodLabel(pl.debut,pl.fin))}</div></div></div>
 ${acts.length?`<div class="pgrid${acts.length>9?" c4":""}">${acts.map(a=>`<div class="pcard">${ph(B_ACTS,a.photo,"","")||`<div class="noimg" aria-hidden="true"></div>`}<div class="nm">${esc(a.n)}</div><div class="boxes">${boxes.map(b=>`<span class="box">${b}</span>`).join("")}</div></div>`).join("")}</div>`
  :`<p class="mute" style="margin-top:14px">Aucune activité dans ce plan pour l’instant.</p>`}</div>`;
}
function vPlan(){
 const p=pupil(ui.pupil), list=plansOf(p.id), C=byCycle[CYCLE[p.lv]];
 let pl=list.find(x=>x.id===ui.plan); if(!pl){pl=list[0]||null;ui.plan=pl?pl.id:null;}
 const [w0a,w0b]=weekOf(0), [w1a,w1b]=weekOf(1), day=workDay();
 let h=head(p,"Suivi des activités et plan de travail",chipState(p.id)+(pl?`<button class="btn" data-print="1">Imprimer le plan</button>`:""));
 if(ui.note) h+=`<p class="msg noprint" role="status">${esc(ui.note)}</p>`;
 if(locked(p.id)) h+=`<p class="msg noprint">Le bulletin de ce semestre est ${bull(p.id).state==="v"?"validé":"en relecture"} : le suivi reste possible, mais il ne modifiera plus ce bulletin.</p>`;
 const prev=pl&&list.find(x=>x.id!==pl.id&&x.debut<=pl.debut&&x.acts.length);
 h+=`<section class="card pad noprint"><h2>Plan de travail</h2>
 ${list.length?`<div class="grid2" style="margin-top:6px"><div class="field" style="flex:1 1 300px"><label for="plsel">Plan affiché</label><select id="plsel" class="in" data-plsel="1">${list.map(x=>`<option value="${x.id}" ${pl&&x.id===pl.id?"selected":""}>${esc(periodLabel(x.debut,x.fin))} · ${x.acts.length} activité${x.acts.length>1?"s":""}</option>`).join("")}</select></div>
 <div class="field"><label for="pld">Début</label><input type="date" id="pld" data-pldate="debut" value="${pl.debut}"></div>
 <div class="field"><label for="plf">Fin</label><input type="date" id="plf" data-pldate="fin" value="${pl.fin}"></div></div>`
  :`<p class="mute" style="margin:4px 0 0">${esc(p.prenom)} n’a pas encore de plan. Créez-en un ci-dessous, ou cliquez directement sur « Ajouter au plan » à côté d’une activité : le plan de la semaine se crée tout seul.</p>`}
 <div class="row" style="margin-top:12px"><span class="small"><b>Nouveau plan :</b></span><button class="btn sm" data-plnew="${w0a}|${w0b}">Semaine du ${esc(FJ.format(pdate(w0a)))}</button><button class="btn sm" data-plnew="${w1a}|${w1b}">Semaine suivante</button><button class="btn sm" data-plnew="${day}|${day}">Une journée (${esc(FJ.format(pdate(day)))})</button>
 ${prev?`<button class="btn sm" data-plcopy="${prev.id}" title="Ajoute les activités du plan précédent qui ne sont pas encore acquises">Reprendre le plan précédent</button>`:""}
 ${pl?(ui.pdel?`<span class="msg" style="padding:6px 10px">Supprimer ce plan ? <button class="btn sm pri" data-pldel="yes">Confirmer</button> <button class="btn sm" data-pldel="no">Annuler</button></span>`:`<button class="lien" data-pldel="ask">Supprimer ce plan</button>`):""}</div>
 <p class="mute small" style="margin:8px 0 0">Les dates se modifient librement, pour une journée ou toute autre période.</p></section>`;
 if(!ui.psub||!C.subs[ui.psub]) ui.psub=Object.keys(C.subs)[0];
 let side="",last="";
 for(const k of Object.keys(C.subs)){const [d,sb2]=k.split("|"); if(d!==last){side+=`<h3>${esc(d)}</h3>`;last=d;}
  const n=pl?C.subs[k].filter(a=>pl.acts.includes(a.id)).length:0;
  side+=`<button data-psub="${esc(k)}" aria-pressed="${k===ui.psub}"><b style="font-weight:inherit">${esc(sb2)}</b><span class="cpt"><span>${countAcq(p,C.subs[k])}/${C.subs[k].length}</span>${(e=>e||n?`<small>${e?e+" en cours":""}${e&&n?" · ":""}${n?n+" au plan":""}</small>`:"")(countEnc(p,C.subs[k]))}</span></button>`;}
 const all=C.subs[ui.psub], shown=all.filter(a=>!ui.phide||status(p,a)!==2||(pl&&pl.acts.includes(a.id)));
 const cards=shown.map(a=>{const st=status(p,a), inp=!!pl&&pl.acts.includes(a.id);
  return `<div class="card act ${a.t}${inp?" inplan":""}">${ph(B_ACTS,a.photo,"thumb","")}<div class="n">${a.t==="P"?"★ ":""}${esc(a.n)}</div>
  <div class="seg" role="group" aria-label="Niveau">${STAT.map((l,i)=>`<button data-act="${a.id}" data-s="${i}" aria-pressed="${st===i}">${l}</button>`).join("")}</div>
  <button class="btn sm ${inp?"":"pri"} pltog" data-pltog="${a.id}" aria-pressed="${inp}">${inp?"✓ Au plan · retirer":"Ajouter au plan"}</button></div>`;}).join("");
 h+=`<div class="split noprint"><aside class="card side" aria-label="Rubriques">${side}</aside><section class="list"><div class="row between"><h2>${esc(ui.psub.split("|")[1])}</h2>
 <span class="row"><span class="mute small">${plur(countAcq(p,all),"acquise")} · ${countEnc(p,all)} en cours · ${pl?all.filter(a=>pl.acts.includes(a.id)).length:0} au plan · sur ${all.length} · ★ palier · <i>italique</i> : entraînement</span><label class="small"><input type="checkbox" data-phide="1" ${ui.phide?"checked":""}> Masquer les acquises</label></span></div>${cards||`<p class="mute">Toutes les activités de cette rubrique sont acquises.</p>`}</section></div>`;
 const hors=pl?pl.acts.map(actById).filter(x=>x&&x.cy!==CYCLE[p.lv]):[];
 if(hors.length) h+=`<section class="list noprint"><div><h2>Activités d’un autre cycle dans ce plan</h2><p class="mute small" style="margin:2px 0 0">Elles figurent sur la feuille imprimée, mais ne comptent pas dans le suivi ni dans le bulletin du cycle de l’élève.</p></div>${hors.map(x=>{const st=status(p,x);
  return `<div class="card act ${x.t} inplan">${ph(B_ACTS,x.photo,"thumb","")}<div class="n">${esc(x.n)} <span class="mute small">${CYNAME[x.cy]} · ${esc(x.sub)}</span></div>
  <div class="seg" role="group" aria-label="Niveau">${STAT.map((l,i)=>`<button data-act="${x.id}" data-s="${i}" aria-pressed="${st===i}">${l}</button>`).join("")}</div>
  <button class="btn sm pltog" data-pltog="${x.id}" aria-pressed="true">✓ Au plan · retirer</button></div>`;}).join("")}</section>`;
 if(pl) h+=`<h2 class="noprint">Feuille imprimée · ${pl.acts.length} activité${pl.acts.length>1?"s":""}</h2>`+planSheet(p,pl);
 return h;
}
function vPlansGroupe(){
 const amb=ui.gamb, date=ui.gdate||workDay(), L=PUPILS.filter(p=>p.amb===amb), avec=[], sans=[];
 for(const p of L){const pl=plansOf(p.id).find(x=>x.debut<=date&&date<=x.fin&&x.acts.length); if(pl) avec.push([p,pl]); else sans.push(p);}
 return `<div class="row between end noprint"><div><p class="mute" style="margin:0"><a href="#" data-nav="eleves">Élèves</a> › Ambiance ${esc(amb)}</p><h1>Impression groupée des plans de travail</h1></div>
 <div class="row"><div class="field" style="margin:0"><label for="gd">Plans couvrant le</label><input type="date" id="gd" data-gdate="1" value="${date}"></div>${avec.length?`<button class="btn pri" data-print="1">Imprimer les ${avec.length} plan${avec.length>1?"s":""}</button>`:""}</div></div>
 <p class="msg noprint">Chaque élève a son propre plan, préparé depuis sa ligne dans la liste des élèves. Cet écran ne fait que les imprimer ensemble : ${avec.length} plan${avec.length>1?"s":""} à imprimer, une page par élève.${sans.length?` Sans plan à cette date : ${sans.map(p=>esc(p.n)).join(", ")}.`:""}</p>
 ${avec.map(([p,pl])=>planSheet(p,pl)).join("")}`;
}

function vRelecture(){
 const PL=PUPILS.filter(p=>p.amb===ui.amb), n={b:0,r:0,v:0}; PL.forEach(p=>n[bull(p.id).state]++);
 const rows=PL.map(p=>{const b=bull(p.id);
  const act=b.state==="r"?`<button class="btn sm" data-open="${p.id}" data-view="apercu">Relire</button><button class="btn sm pri" data-valid="${p.id}">Valider et verrouiller</button><button class="btn sm" data-back="${p.id}">Renvoyer</button>`
   :b.state==="v"?`<button class="btn sm" data-open="${p.id}" data-view="apercu">Voir le livret</button><button class="btn sm" data-reopen="${p.id}">Rouvrir</button>`:`<span class="mute small">En cours de rédaction</span>`;
  return `<tr><th scope="row">${esc(p.n)}</th><td>${p.lv}</td><td>${chipState(p.id)}</td><td><span class="row" style="justify-content:flex-end">${act}</span></td></tr>`;}).join("");
 return `<div class="row between end"><div><h1>Relecture par la direction</h1><p class="mute" style="margin:4px 0 0">Votre ambiance est affichée par défaut.</p></div>
 <div class="seg" role="group" aria-label="Ambiance"><button aria-pressed="${ui.amb==="6-12"}" data-amb="6-12">Ambiance 6-12</button><button aria-pressed="${ui.amb==="3-6"}" data-amb="3-6">Ambiance 3-6</button></div></div>
 <div class="row"><div class="card tile" style="background:#fff6dc"><b>${n.r}</b>à relire</div><div class="card tile" style="background:#e3f3f8"><b>${n.v}</b>validés et verrouillés</div><div class="card tile"><b>${n.b}</b>en brouillon</div></div>
 ${ui.note?`<p class="msg" role="status">${esc(ui.note)}</p>`:""}
 <div class="card wrap"><table style="min-width:720px"><thead><tr><th scope="col">Élève</th><th scope="col">Niveau</th><th scope="col">État</th><th scope="col"><span class="small">Actions</span></th></tr></thead><tbody>${rows||`<tr><td colspan="4" class="mute">Aucun élève dans cette ambiance.</td></tr>`}</tbody></table></div>
 <section class="card pad"><label for="com"><h2>Commentaire en cas de renvoi à l’éducateur</h2></label><textarea id="com" rows="2" placeholder="Facultatif : ce qu’il faut revoir avant validation"></textarea>
 <p class="mute small" style="margin:8px 0 0">Un bulletin validé se tire en PDF depuis « Voir le livret », puis « Imprimer ou enregistrer en PDF ».</p></section>`;
}

function vParam(){
 let h=`<div><h1>Paramétrage</h1><p class="mute" style="margin:4px 0 0">Réservé à la direction</p></div>`;
 if(ui.note) h+=`<p class="msg" role="status">${esc(ui.note)}</p>`;
 if(!YEAR||!SEMROW){
  h+=`<section class="card pad"><h2>Année scolaire</h2><p>Aucune année scolaire en cours. Créez-la pour commencer : elle contiendra deux semestres, dont les dates se règlent ensuite ici.</p>
  <form id="fannee" class="grid2"><div class="field"><label for="al">Libellé</label><input type="text" id="al" value="2026-2027" required pattern="[0-9]{4}-[0-9]{4}"></div><button class="btn pri" type="submit">Créer l’année</button></form></section>`;
  return h;
 }
 const nl=DATA.grid.C1.length+DATA.grid.C2.length+DATA.grid.C3.length;
 const T=[["annee","Année et semestres"],["users","Utilisateurs"]]; if(nl) T.push(["acts","Activités Montessori"],["seuils","Seuils"]);
 if(!T.some(t=>t[0]===ui.ptab)) ui.ptab="annee";
 h+=`<div class="tabs">${T.map(([k,l])=>`<button data-ptab="${k}" aria-pressed="${ui.ptab===k}">${l}</button>`).join("")}</div>`;
 if(ui.ptab==="annee"){
  h+=`<section class="card pad"><h2>Année ${esc(YEAR.libelle)} · semestres</h2><div class="wrap" style="margin-top:8px"><table style="min-width:620px"><thead><tr><th scope="col">Semestre</th><th scope="col">Début</th><th scope="col">Fin</th><th scope="col">Remise aux parents</th><th scope="col">État</th></tr></thead><tbody>${
   SEMS.map(s=>`<tr><th scope="row">S${s.numero}</th>${["debut","fin","remise"].map(f=>`<td><input type="date" data-sem="${s.id}" data-f="${f}" value="${esc(s[f]||"")}" aria-label="${f} du semestre ${s.numero}"></td>`).join("")}<td>${s.cloture?"Clôturé":s.id===SEMROW.id?"En cours":"À venir"}</td></tr>`).join("")}</tbody></table></div>
   ${SEM===1&&!SEMROW.cloture?(ui.confirmClose?`<p class="msg" style="margin-top:10px">Clôturer le semestre 1 fait passer toute l’appli au semestre 2 : de nouveaux bulletins en brouillon sont créés, ceux du semestre 1 restent consultables dans le livret. <button class="btn sm pri" data-closesem="yes">Confirmer la clôture</button> <button class="btn sm" data-closesem="no">Annuler</button></p>`:`<div class="row" style="margin-top:10px"><button class="btn" data-closesem="ask">Clôturer le semestre 1</button></div>`):""}</section>`;
  h+=`<section class="card pad"><h2>Grilles et activités de référence</h2>`+(nl?`<p style="margin:6px 0 0">${nl} lignes de bulletin et ${DATA.acts.length} activités sont chargées. Les activités se gèrent désormais dans l’onglet « Activités Montessori ».</p>`
   :`<p style="margin:6px 0">Rien n’est encore chargé. Le chargement reprend le classeur de référence : 175 lignes de bulletin, 1 546 activités et leurs rattachements.</p>
   <div class="row"><button class="btn pri" data-import="1" ${ui.busy?"disabled":""}>Charger les référentiels</button><span class="mute small" role="status">${esc(ui.busy)}</span></div>`)+`</section>`;
 }
 if(ui.ptab==="users"){
  h+=`<section class="card pad"><h2>Utilisateurs</h2><p class="mute small" style="margin:4px 0 8px">Un compte créé dans Supabase apparaît ici désactivé : donnez-lui un nom, un rôle et une ambiance, puis activez-le. Un départ se traite en désactivant le compte.</p><div class="wrap"><table style="min-width:680px"><thead><tr><th scope="col">Nom affiché</th><th scope="col">Rôle</th><th scope="col">Ambiance</th><th scope="col">Actif</th></tr></thead><tbody>${
   PROFILS.map(u=>{const self=u.id===me.id;return `<tr><td><input type="text" data-user="${u.id}" data-f="nom" value="${esc(u.nom)}" maxlength="80" aria-label="Nom affiché"></td>
   <td><select class="in" data-user="${u.id}" data-f="role" ${self?"disabled":""} aria-label="Rôle"><option value="educateur" ${u.role==="educateur"?"selected":""}>Éducateur</option><option value="direction" ${u.role==="direction"?"selected":""}>Direction</option></select></td>
   <td><select class="in" data-user="${u.id}" data-f="ambiance" aria-label="Ambiance"><option ${u.ambiance==="6-12"?"selected":""}>6-12</option><option ${u.ambiance==="3-6"?"selected":""}>3-6</option></select></td>
   <td><input type="checkbox" data-user="${u.id}" data-f="actif" ${u.actif?"checked":""} ${self?"disabled":""} aria-label="Compte actif" style="width:22px;height:22px">${self?` <span class="mute small">vous</span>`:""}</td></tr>`;}).join("")}</tbody></table></div></section>`;
 }
 if(ui.ptab==="acts"&&nl) h+=vActsParam();
 if(ui.ptab==="seuils"&&nl){
  const tb=lvls=>`<div class="wrap"><table style="min-width:620px"><thead><tr><th scope="col">Niveau</th><th scope="col">Semestre</th><th scope="col">Partiellement atteints dès</th><th scope="col">Atteints dès</th><th scope="col">Dépassés dès</th></tr></thead><tbody>${
   lvls.map(lv=>[1,2].map(s=>`<tr><th scope="row">${lv}</th><td>S${s}${s===SEM?" · en cours":""}</td>${[0,1,2].map(i=>`<td><input type="number" min="0" max="100" data-seuil="${lv}-${s}" data-i="${i}" value="${seuil(lv,s)[i]}" aria-label="Seuil en pourcentage"> %</td>`).join("")}</tr>`).join("")).join("")}</tbody></table></div>`;
  h+=`<section class="card pad"><h2>Seuils de proposition</h2><p style="margin:6px 0 0">Pour chaque ligne, l’appli calcule la part d’activités acquises depuis la rentrée parmi celles du cycle, puis la compare aux seuils du niveau et du semestre de l’élève. Une modification s’applique tout de suite aux bulletins en brouillon ; les bulletins en relecture ou validés ne changent pas.</p></section>
  <section class="card pad"><h2 style="margin-bottom:10px">Cycle 1 · maternelle</h2>${tb(LEVELS.C1)}</section>
  <section class="card pad"><h2 style="margin-bottom:10px">Cycle 2</h2>${tb(LEVELS.C2)}</section>
  <section class="card pad"><h2 style="margin-bottom:10px">Cycle 3</h2>${tb(LEVELS.C3)}</section>`;
 }
 return h;
}
const TYPES={A:"Activité",E:"Entraînement",P:"Palier ★"};
function lineLabel(c){for(const cy of ["C1","C2","C3"]){const l=DATA.grid[cy].find(x=>x.c===c); if(l) return l.disc+" › "+l.el;} return c;}
function vActsParam(){
 const cy=ui.acy, list=ALLACTS.filter(a=>a.cy===cy), subs=[];
 for(const a of list){const k=a.d+"|"+a.sub; if(!subs.includes(k)) subs.push(k);}
 if(!ui.asub||!subs.includes(ui.asub)) ui.asub=subs[0]||null;
 const rows=list.filter(a=>a.d+"|"+a.sub===ui.asub);
 let h=`<section class="card pad"><h2>Activités Montessori</h2><p class="mute small" style="margin:4px 0 10px">Une activité se rattache à une, deux ou trois lignes du bulletin. Un changement s’applique tout de suite aux bulletins en brouillon ; les bulletins en relecture ou validés ne changent pas. Une activité ne se supprime pas : elle s’archive, et les acquis déjà saisis sont conservés.</p>
 <div class="grid2"><div class="field"><label for="acy">Cycle</label><select id="acy" class="in" data-acy="1">${["C1","C2","C3"].map(c=>`<option value="${c}" ${c===cy?"selected":""}>${CYNAME[c]}</option>`).join("")}</select></div>
 <div class="field"><label for="asub">Rubrique</label><select id="asub" class="in" data-asub="1">${subs.map(k=>`<option value="${esc(k)}" ${k===ui.asub?"selected":""}>${esc(k.replace("|"," › "))}</option>`).join("")}</select></div>
 <button class="btn" data-aedit="new">Ajouter une activité</button></div>
 <div class="row" style="margin-top:14px;align-items:center"><label class="btn" for="lot">Importer des photos en lot</label><input type="file" id="lot" accept="image/*" multiple data-lot="1" class="vh">
 <span class="mute small">${ALLACTS.filter(a=>a.photo).length} activités sur ${ALLACTS.length} ont une photo. En lot, chaque fichier porte l’identifiant de son activité, par exemple A0001.jpg.</span></div>
 ${ui.busy?`<p class="msg" role="status" style="margin-top:10px">${esc(ui.busy)}</p>`:""}</section>`;
 if(ui.aedit){
  const isNew=ui.aedit==="new", a=isNew?{id:"",n:"",t:"A",d:(ui.asub||"|").split("|")[0],sub:(ui.asub||"|").split("|")[1],codes:[],arch:false}:ALLACTS.find(x=>x.id===ui.aedit);
  if(a){
   const opts=sel=>`<option value="">Aucune</option>`+DATA.grid[cy].map(l=>`<option value="${l.c}" ${l.c===sel?"selected":""}>${esc((l.disc+" › "+l.el).slice(0,110))}</option>`).join("");
   const doms=[...new Set(list.map(x=>x.d))], rubs=[...new Set(list.map(x=>x.sub))];
   h+=`<section class="card pad" id="factbox"><h2>${isNew?"Nouvelle activité":"Modifier l’activité"}</h2><form id="fact" style="margin-top:6px">
   <div class="grid2"><div class="field" style="flex:1 1 320px"><label for="an">Nom</label><input type="text" id="an" required maxlength="200" value="${esc(a.n)}"></div>
   <div class="field"><label for="at">Type</label><select id="at" class="in">${Object.entries(TYPES).map(([k,l])=>`<option value="${k}" ${k===a.t?"selected":""}>${l}</option>`).join("")}</select></div></div>
   <div class="grid2"><div class="field"><label for="ad">Domaine</label><input type="text" id="ad" required maxlength="80" value="${esc(a.d)}" list="ldom"><datalist id="ldom">${doms.map(d=>`<option value="${esc(d)}">`).join("")}</datalist></div>
   <div class="field"><label for="as">Rubrique</label><input type="text" id="as" required maxlength="80" value="${esc(a.sub)}" list="lrub"><datalist id="lrub">${rubs.map(d=>`<option value="${esc(d)}">`).join("")}</datalist></div></div>
   ${[0,1,2].map(i=>`<div class="field"><label for="ac${i}">Ligne du bulletin ${i+1}${i?" (facultative)":""}</label><select id="ac${i}" class="in">${opts(a.codes[i]||"")}</select></div>`).join("")}
   ${isNew?`<p class="mute small" style="margin:12px 0 0">La photo s’ajoute après le premier enregistrement.</p>`:`<div class="row" style="margin-top:12px;align-items:center">${ph(B_ACTS,a.photo,"thumb xl","Photo de l’activité")||`<span class="thumb xl vide" aria-hidden="true"></span>`}
   <div><label class="btn" for="afile">${a.photo?"Changer la photo":"Ajouter une photo"}</label><input type="file" id="afile" accept="image/*" data-aphoto="${a.id}" class="vh">${a.photo?` <button class="btn" type="button" data-aphotodel="${a.id}">Retirer la photo</button>`:""}</div></div>`}
   <div class="row" style="margin-top:14px"><button class="btn pri" type="submit">Enregistrer</button><button class="btn" type="button" data-aedit="">Fermer</button>
   ${isNew?"":`<button class="btn" type="button" data-aarch="${a.arch?"0":"1"}">${a.arch?"Remettre en service":"Archiver cette activité"}</button>`}</div></form></section>`;
  }
 }
 h+=`<section class="card wrap"><table style="min-width:720px"><thead><tr><th scope="col">Activité</th><th scope="col">Type</th><th scope="col">Lignes du bulletin rattachées</th><th scope="col"><span class="small">Action</span></th></tr></thead><tbody>${
  rows.map(a=>`<tr ${a.arch?'style="opacity:.55"':""}><th scope="row"><span class="who">${ph(B_ACTS,a.photo,"thumb","")}<span>${esc(a.n)} <span class="mute small">${a.id}</span></span></span>${a.arch?` <span class="chip">Archivée</span>`:""}</th><td>${TYPES[a.t]||a.t}</td><td class="small">${a.codes.length?a.codes.map(c=>esc(lineLabel(c))).join("<br>"):`<span class="mute">Aucune</span>`}</td><td style="text-align:right"><button class="btn sm" data-aedit="${a.id}">Modifier</button></td></tr>`).join("")||`<tr><td colspan="4" class="mute">Aucune activité dans cette rubrique.</td></tr>`}</tbody></table></section>`;
 return h;
}

/* texte proposé à partir des positions de la discipline */
function suggest(p,disc){
 const lines=DATA.grid[CYCLE[p.lv]].filter(l=>l.disc===disc), first=p.prenom;
 const short=l=>{const t=l.el.split(/[:;(]/)[0].trim();return t.charAt(0).toLowerCase()+t.slice(1);};
 const g={hi:[],mid:[],lo:[]};
 for(const l of lines){const e=effective(p,l); if(e===4||e===3) g.hi.push(l); else if(e===2) g.mid.push(l); else if(e===1) g.lo.push(l);}
 if(disc.startsWith("Anglais")){
  const en=l=>(CYCLE[p.lv]==="C1"?EN1:EN)[l.c.slice(3)]||"English"; let t=[];
  if(g.hi.length) t.push(`${first} is doing well in ${g.hi.slice(0,3).map(en).join(", ")}.`);
  if(g.mid.length) t.push(`Still developing: ${g.mid.slice(0,3).map(en).join(", ")}.`);
  if(g.lo.length) t.push(`Needs more support with ${g.lo.slice(0,2).map(en).join(", ")}.`);
  return t.join(" ")||`${first} takes part in the English sessions.`;
 }
 let t=[];
 if(g.hi.length) t.push(`${first} réussit bien dans les domaines suivants : ${g.hi.slice(0,3).map(short).join(" ; ")}.`);
 if(g.mid.length) t.push(`En cours d’acquisition : ${g.mid.slice(0,3).map(short).join(" ; ")}.`);
 if(g.lo.length) t.push(`À travailler en priorité : ${g.lo.slice(0,2).map(short).join(" ; ")}.`);
 return t.join(" ")||"Les éléments de cette discipline n’ont pas encore été évalués ce semestre.";
}

/* ---------- actions asynchrones ---------- */
async function guard(fn){
 try{await fn();}catch(e){ui.err="L’opération n’a pas abouti : "+(e&&e.message?e.message:"erreur inconnue")+".";ui.busy="";}
 render();
}
async function start(){
 ui.phase="boot";ui.err="";render();
 const {data}=await sb.auth.getSession();
 if(!data.session){me=null;ui.phase="login";render();return;}
 await guard(loadAll);
}
async function importRef(){
 const d=await (await fetch("referentiels.json")).json();
 const lignes=[], acts=[], liens=[]; let o=0;
 for(const cy of ["C1","C2","C3"]) for(const l of d.grid[cy]) lignes.push({code:l.c,cycle:cy,discipline:l.disc,domaine:l.dom,libelle:l.el,auto:!!l.auto,ordre:o++});
 d.acts.forEach((a,i)=>{acts.push({id:a.id,cycle:a.cy,domaine:a.d,rubrique:a.sub,ordre:i,nom:a.n,type:a.t});
  for(const c of [a.c1,a.c2,a.c3]) if(c) liens.push({activite_id:a.id,ligne_code:c});});
 const step=async(label,table,rows,conflict)=>{for(let i=0;i<rows.length;i+=400){ui.busy=`${label} : ${Math.min(i+400,rows.length)} / ${rows.length}`;render();await run(sb.from(table).upsert(rows.slice(i,i+400),{onConflict:conflict}));}};
 await step("Lignes de bulletin","lignes",lignes,"code");
 await step("Activités","activites",acts,"id");
 await step("Rattachements","activite_lignes",liens,"activite_id,ligne_code");
 if(!Object.keys(store.seuils).length){
  const rows=Object.entries(DEFAULT_SEUILS).map(([k,v])=>{const [niveau,s]=k.split("-");return {niveau,semestre:+s,partiel:v[0],atteint:v[1],depasse:v[2]};});
  await step("Seuils","seuils",rows,"niveau,semestre");
 }
 ui.busy="";ui.note=`Référentiels chargés : ${lignes.length} lignes, ${acts.length} activités, ${liens.length} rattachements.`;
 await loadAll(); ui.view="param"; ui.ptab="annee";
}
async function createYear(lib){
 const y=(await run(sb.from("annees").insert({libelle:lib,courante:true}).select()))[0];
 await run(sb.from("semestres").insert([{annee_id:y.id,numero:1},{annee_id:y.id,numero:2}]));
 ui.note=`Année ${lib} créée avec ses deux semestres.`;
 await loadAll(); ui.view="param";
}
async function addPupil(prenom,nom,lv){
 const e=(await run(sb.from("eleves").insert({prenom,nom,ambiance:AMB_OF(lv)}).select()))[0];
 await run(sb.from("inscriptions").insert({eleve_id:e.id,annee_id:YEAR.id,niveau:lv}));
 const b=(await run(sb.from("bulletins").insert({eleve_id:e.id,semestre_id:SEMROW.id}).select()))[0];
 PUPILS.push({id:e.id,prenom,nom,n:prenom+" "+nom,lv,amb:e.ambiance,photo:null});
 PUPILS.sort((a,b)=>a.nom.localeCompare(b.nom,"fr")||a.prenom.localeCompare(b.prenom,"fr"));
 store.bull[e.id]={id:b.id,pos:{},app:{},state:"b",comment:""};
 ui.note=`${prenom} ${nom} ajouté en ${lv}.`;
}
async function editPupil(id,prenom,nom,lv){
 const p=pupil(id), amb=AMB_OF(lv);
 await run(sb.from("eleves").update({prenom,nom,ambiance:amb}).eq("id",id));
 if(lv!==p.lv) await run(sb.from("inscriptions").update({niveau:lv}).eq("eleve_id",id).eq("annee_id",YEAR.id));
 Object.assign(p,{prenom,nom,n:prenom+" "+nom,lv,amb});
 PUPILS.sort((a,b)=>a.nom.localeCompare(b.nom,"fr")||a.prenom.localeCompare(b.prenom,"fr"));
 ui.edit=null;ui.confirmRetire=false;ui.note=`Fiche de ${p.n} mise à jour (${lv}).`;
}
async function retirePupil(id){
 const p=pupil(id);
 await run(sb.from("eleves").update({actif:false}).eq("id",id));
 PUPILS=PUPILS.filter(x=>x.id!==id); RETIRES.push({id,n:p.n,amb:p.amb});
 ui.edit=null;ui.confirmRetire=false;ui.note=`${p.n} a été retiré de la liste. Ses données sont conservées.`;
}
async function restorePupil(id){
 await run(sb.from("eleves").update({actif:true}).eq("id",id));
 ui.note="Élève réintégré.";
 await loadAll();
}
async function setPupilPhoto(id,file){
 const p=pupil(id), path=id+".jpg";
 if(file){await putPhoto(B_ELEVES,path,file,480); await run(sb.from("eleves").update({photo:path}).eq("id",id)); p.photo=path; ui.note=`Photo de ${p.n} enregistrée.`;}
 else{await dropPhoto(B_ELEVES,path); await run(sb.from("eleves").update({photo:null}).eq("id",id)); p.photo=null; ui.note=`Photo de ${p.n} retirée.`;}
}
async function setActPhoto(id,file){
 const a=ALLACTS.find(x=>x.id===id), path=id+".jpg";
 if(file){await putPhoto(B_ACTS,path,file,640); await run(sb.from("activites").update({photo:path}).eq("id",id)); a.photo=path; ui.note="Photo de l’activité enregistrée.";}
 else{await dropPhoto(B_ACTS,path); await run(sb.from("activites").update({photo:null}).eq("id",id)); a.photo=null; ui.note="Photo de l’activité retirée.";}
}
async function importPhotos(files){
 const byId={}; for(const a of ALLACTS) byId[a.id.toUpperCase()]=a;
 let ok=0; const inconnus=[], rates=[];
 for(let i=0;i<files.length;i++){
  const f=files[i], a=byId[f.name.replace(/\.[^.]*$/,"").trim().toUpperCase()];
  ui.busy=`Import des photos : ${i+1} / ${files.length}`; render();
  if(!a){inconnus.push(f.name);continue;}
  try{const path=a.id+".jpg"; await putPhoto(B_ACTS,path,f,640); await run(sb.from("activites").update({photo:path}).eq("id",a.id)); a.photo=path; ok++;}
  catch(e){rates.push(f.name);}
 }
 ui.busy="";
 ui.note=`${ok} photo${ok>1?"s":""} importée${ok>1?"s":""} sur ${files.length}.`+(inconnus.length?` ${inconnus.length} fichier${inconnus.length>1?"s":""} sans activité correspondante : ${inconnus.slice(0,5).join(", ")}${inconnus.length>5?"…":""}.`:"")+(rates.length?` ${rates.length} en échec : ${rates.slice(0,5).join(", ")}${rates.length>5?"…":""}.`:"");
}
async function newPlan(pid,debut,fin){
 const row=(await run(sb.from("plans").insert({eleve_id:pid,debut,fin,cree_par:me.id}).select()))[0];
 (store.plans[pid]||(store.plans[pid]=[])).push({id:row.id,debut,fin,acts:[]});
 ui.plan=row.id;ui.pdel=false;ui.note="Plan créé : "+periodLabel(debut,fin)+".";
}
async function deletePlan(pid,id){
 await run(sb.from("plans").delete().eq("id",id));
 store.plans[pid]=(store.plans[pid]||[]).filter(x=>x.id!==id);
 ui.plan=null;ui.pdel=false;ui.note="Plan supprimé.";
}
function curPlan(){return (store.plans[ui.pupil]||[]).find(x=>x.id===ui.plan);}
function planAdd(pl,ids){
 const rows=[]; for(const id of ids){ if(pl.acts.includes(id)) continue; pl.acts.push(id); rows.push({plan_id:pl.id,activite_id:id,ordre:pl.acts.length}); }
 if(rows.length) push(()=>run(sb.from("plan_activites").upsert(rows,{onConflict:"plan_id,activite_id"})));
 return rows.length;
}
function planRemove(pl,id){
 pl.acts=pl.acts.filter(x=>x!==id);
 push(()=>run(sb.from("plan_activites").delete().eq("plan_id",pl.id).eq("activite_id",id)));
}
async function saveAct(id,f){
 const codes=[...new Set(f.codes.filter(Boolean))];
 if(id==="new"){
  id="N"+Date.now().toString(36).toUpperCase();
  await run(sb.from("activites").insert({id,cycle:ui.acy,domaine:f.d,rubrique:f.sub,ordre:MAXORDRE+1,nom:f.n,type:f.t}));
 }else{
  await run(sb.from("activites").update({domaine:f.d,rubrique:f.sub,nom:f.n,type:f.t}).eq("id",id));
  await run(sb.from("activite_lignes").delete().eq("activite_id",id));
 }
 if(codes.length) await run(sb.from("activite_lignes").insert(codes.map(c=>({activite_id:id,ligne_code:c}))));
 ui.aedit=null;ui.asub=f.d+"|"+f.sub;ui.note=`Activité « ${f.n} » enregistrée, rattachée à ${codes.length} ligne${codes.length>1?"s":""}.`;
 await loadAll(); ui.view="param";
}
async function archiveAct(id,on){
 await run(sb.from("activites").update({archivee:on}).eq("id",id));
 ui.aedit=null;ui.note=on?"Activité archivée : elle n’est plus proposée, les acquis déjà saisis sont conservés.":"Activité remise en service.";
 await loadAll(); ui.view="param";
}
async function closeSem(){
 await run(sb.from("semestres").update({cloture:true}).eq("id",SEMROW.id));
 ui.confirmClose=false;ui.note="Semestre 1 clôturé : l’appli est passée au semestre 2.";
 await loadAll(); ui.view="param";
}

/* ---------- événements ---------- */
document.addEventListener("click",e=>{
 const t=e.target.closest("button,a"); if(!t) return; const d=t.dataset; let keepNote=false;
 if(ui.err&&!broken&&!d.reload) ui.err="";
 if(t.id==="sortir"){sb.auth.signOut().then(()=>{me=null;YEAR=null;SEMROW=null;PUPILS=[];ui.phase="login";ui.note="";ui.err="";render();});return;}
 if(d.reload){location.reload();return;}
 if(d.print){printNow();return;}
 if(d.import&&isDir()&&!DATA.acts.length&&!ALLACTS.length){ui.busy="Lecture du classeur…";ui.note="";render();guard(importRef);return;}
 if(d.closesem){ if(d.closesem==="yes"){guard(closeSem);return;} ui.confirmClose=d.closesem==="ask"; render(); return; }
 if(d.plnew&&pupil(ui.pupil)){const [a,b]=d.plnew.split("|");guard(()=>newPlan(ui.pupil,a,b));return;}
 if(d.pldel){ if(d.pldel==="yes"&&curPlan()){guard(()=>deletePlan(ui.pupil,ui.plan));return;} ui.pdel=d.pldel==="ask"; render(); return; }
 if(d.pltog&&pupil(ui.pupil)){
  const y=window.scrollY, id=d.pltog, pl=curPlan();
  if(pl){ if(pl.acts.includes(id)) planRemove(pl,id); else planAdd(pl,[id]); ui.note=""; render(); window.scrollTo(0,y); return; }
  const [a,b]=weekOf(0); guard(async()=>{await newPlan(ui.pupil,a,b); planAdd(curPlan(),[id]);}).then(()=>window.scrollTo(0,y)); return;
 }
 if(d.plcopy&&curPlan()){const pl=curPlan(), src=(store.plans[ui.pupil]||[]).find(x=>x.id===d.plcopy), p=pupil(ui.pupil);
  const n=src?planAdd(pl,src.acts.filter(id=>{const a=actById(id);return a&&!a.arch&&status(p,a)!==2;})):0;
  ui.note=n?`${n} activité${n>1?"s":""} reprise${n>1?"s":""} du plan précédent.`:"Rien à reprendre : les activités du plan précédent sont acquises ou déjà dans ce plan."; render(); return;}
 if(d.psub){ui.psub=d.psub; const y=window.scrollY; render(); window.scrollTo(0,y); return;}
 if(d.gplans){ui.view="plans";ui.gamb=d.gplans;ui.gdate=null;ui.note="";render();window.scrollTo(0,0);return;}
 if(d.pphotodel&&isDir()){guard(()=>setPupilPhoto(d.pphotodel,null));return;}
 if(d.aphotodel&&isDir()){guard(()=>setActPhoto(d.aphotodel,null));return;}
 if(d.sort){ if(ui.sort===d.sort) ui.sdir=-ui.sdir; else {ui.sort=d.sort;ui.sdir=1;} const y=window.scrollY; render(); window.scrollTo(0,y); return; }
 if(d.ptab){ui.ptab=d.ptab;ui.aedit=null;ui.note="";render();return;}
 if(d.aedit!==undefined&&isDir()){ui.aedit=d.aedit||null;ui.note="";render();const f=document.getElementById("factbox");if(f)f.scrollIntoView({block:"start"});return;}
 if(d.aarch&&isDir()&&ui.aedit&&ui.aedit!=="new"){guard(()=>archiveAct(ui.aedit,d.aarch==="1"));return;}
 if(d.edit!==undefined&&isDir()){ui.edit=d.edit||null;ui.confirmRetire=false;ui.note="";render();const f=document.getElementById("fiche");if(f)f.scrollIntoView({block:"center"});return;}
 if(d.retire&&isDir()){ if(d.retire==="yes"){guard(()=>retirePupil(ui.edit));return;} ui.confirmRetire=d.retire==="ask"; render(); return; }
 if(d.restore&&isDir()){guard(()=>restorePupil(d.restore));return;}
 if(d.nav){e.preventDefault();ui.view=d.nav;ui.edit=null;}
 else if(d.open){ui.pupil=d.open;ui.view=d.view;ui.open={};ui.plan=null;ui.pdel=false;}
 else if(d.view){ui.view=d.view;}
 else if(d.sub){ui.sub=d.sub;}
 else if(d.act){const p=pupil(ui.pupil);setStatus(p,DATA.acts.find(a=>a.id===d.act),+d.s);}
 else if(d.disc){ui.disc=d.disc;}
 else if(d.tog){ui.open[d.tog]=!ui.open[d.tog];}
 else if(d.pos){const p=pupil(ui.pupil); if(locked(p.id)) return; setPos(p,DATA.grid[CYCLE[p.lv]].find(l=>l.c===d.pos),val(d.v));}
 else if(d.suggest){const p=pupil(ui.pupil); if(locked(p.id)) return; setApp(p.id,ui.disc,suggest(p,ui.disc));}
 else if(d.send){const p=pupil(ui.pupil),m=missing(p);
  if(m.length){ui.note=`Il reste ${m.length} ligne${m.length>1?"s":""} à renseigner avant l’envoi en relecture (onglets signalés).`;keepNote=true;}
  else{sendToReview(p);ui.note="Bulletin envoyé en relecture.";keepNote=true;}}
 else if(d.valid&&isDir()){setState(d.valid,"v","");ui.note=`Bulletin de ${pupil(d.valid).n} validé et verrouillé.`;keepNote=true;}
 else if(d.back&&isDir()){const c=document.getElementById("com");setState(d.back,"b",c?c.value.trim():"");ui.note=`Bulletin de ${pupil(d.back).n} renvoyé à l’éducateur.`;keepNote=true;}
 else if(d.reopen&&isDir()){setState(d.reopen,"b","");ui.note=`Bulletin de ${pupil(d.reopen).n} rouvert.`;keepNote=true;}
 else if(d.amb){ui.amb=d.amb;}
 else return;
 if(!keepNote) ui.note="";
 const y=window.scrollY, same=!(d.nav||d.open||d.view); render(); if(same) window.scrollTo(0,y); else window.scrollTo(0,0);
});
document.addEventListener("input",e=>{
 const d=e.target.dataset;
 if(d.app!==undefined&&ui.pupil&&!locked(ui.pupil)) setApp(ui.pupil,d.app,e.target.value);
});
document.addEventListener("change",e=>{
 const t=e.target, d=t.dataset;
 if(t.type==="file"){
  const files=[...t.files]; t.value=""; if(!files.length||!isDir()) return;
  if(d.pphoto) guard(()=>setPupilPhoto(d.pphoto,files[0]));
  else if(d.aphoto) guard(()=>setActPhoto(d.aphoto,files[0]));
  else if(d.lot) guard(()=>importPhotos(files));
  return;
 }
 if(d.plsel){ui.plan=t.value;ui.pdel=false;ui.note="";render();return;}
 if(d.phide){ui.phide=t.checked;const y=window.scrollY;render();window.scrollTo(0,y);return;}
 if(d.gdate){ui.gdate=t.value||null;render();return;}
 if(d.pldate&&curPlan()){
  const pl=curPlan(), v=t.value; if(!v){t.value=pl[d.pldate];return;}
  pl[d.pldate]=v; if(pl.fin<pl.debut){ if(d.pldate==="debut") pl.fin=v; else pl.debut=v; }
  const patch={debut:pl.debut,fin:pl.fin}; push(()=>run(sb.from("plans").update(patch).eq("id",pl.id)));
  render();return;
 }
 if(d.acy){ui.acy=t.value;ui.asub=null;ui.aedit=null;render();return;}
 if(d.asub){ui.asub=t.value;ui.aedit=null;render();return;}
 if(d.seuil&&isDir()){
  const [lv,s]=d.seuil.split("-"), cur=seuil(lv,+s).slice(), v=Math.max(0,Math.min(100,Math.round(+t.value||0)));
  cur[+d.i]=v; store.seuils[d.seuil]=cur; t.value=v;
  push(()=>run(sb.from("seuils").upsert({niveau:lv,semestre:+s,partiel:cur[0],atteint:cur[1],depasse:cur[2]},{onConflict:"niveau,semestre"})));
 }else if(d.sem&&isDir()){
  const s=SEMS.find(x=>x.id===d.sem); s[d.f]=t.value||null;
  push(()=>run(sb.from("semestres").update({[d.f]:t.value||null}).eq("id",s.id)));
 }else if(d.user&&isDir()){
  const u=PROFILS.find(x=>x.id===d.user), v=d.f==="actif"?t.checked:t.value.trim();
  if(d.f==="nom"&&!v){t.value=u.nom;return;}
  u[d.f]=v; if(u.id===me.id) me[d.f]=v;
  push(()=>run(sb.from("profils").update({[d.f]:v}).eq("id",u.id)));
  if(u.id===me.id) render();
 }
});
document.addEventListener("submit",e=>{
 e.preventDefault(); const f=e.target;
 if(f.id==="flogin"){
  const email=f.querySelector("#em").value.trim(), password=f.querySelector("#pw").value;
  ui.busy="1";ui.note="";
  sb.auth.signInWithPassword({email,password}).then(({error})=>{ui.busy="";
   if(error){ui.note="Connexion refusée : vérifiez l’adresse et le mot de passe.";render();const em=document.getElementById("em");if(em) em.value=email;}
   else{ui.note="";start();}});
 }else if(f.id==="fannee"){guard(()=>createYear(f.querySelector("#al").value.trim()));}
 else if(f.id==="fact"){
  const v=id=>f.querySelector("#"+id).value.trim(), x={n:v("an"),t:v("at"),d:v("ad"),sub:v("as"),codes:[v("ac0"),v("ac1"),v("ac2")]};
  if(isDir()&&x.n&&x.d&&x.sub&&TYPES[x.t]&&!x.d.includes("|")&&!x.sub.includes("|")) guard(()=>saveAct(ui.aedit,x));
 }
 else if(f.id==="fedit"){
  const prenom=f.querySelector("#mp").value.trim(), nom=f.querySelector("#mn").value.trim(), lv=f.querySelector("#ml").value;
  if(isDir()&&prenom&&nom&&CYCLE[lv]&&pupil(ui.edit)) guard(()=>editPupil(ui.edit,prenom,nom,lv));
 }
 else if(f.id==="feleve"){
  const prenom=f.querySelector("#ep").value.trim(), nom=f.querySelector("#en").value.trim(), lv=f.querySelector("#el").value;
  if(isDir()&&prenom&&nom&&CYCLE[lv]) guard(()=>addPupil(prenom,nom,lv));
 }
});
window.addEventListener("beforeunload",e=>{if(pending||Object.keys(appTimers).length){e.preventDefault();e.returnValue="";}});

start();
