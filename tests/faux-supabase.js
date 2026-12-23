// Faux client Supabase en mémoire, pour tester les écrans sans réseau
(function(){
 const T=window.__T={profils:[],annees:[],semestres:[],lignes:[],activites:[],activite_lignes:[],seuils:[],eleves:[],inscriptions:[],bulletins:[],positions:[],appreciations:[],statuts:[],plans:[],plan_activites:[]};
 const USERS=window.__USERS; let session=null, n=0; window.__calls=[];
 const uid=()=>"id-"+(++n);
 function Q(table){this.t=table;this.f=[];this.op="select";}
 Q.prototype.select=function(){if(this.op!=="select")this.ret=true;return this;};
 Q.prototype.eq=function(k,v){this.f.push(r=>r[k]===v);return this;};
 Q.prototype.order=function(k){(this.o||(this.o=[])).push(k);return this;};
 Q.prototype.range=function(a,b){this.r=[a,b];return this;};
 Q.prototype.maybeSingle=function(){this.single=true;return this;};
 Q.prototype.insert=function(rows){this.op="insert";this.rows=[].concat(rows);return this;};
 Q.prototype.upsert=function(rows,o){this.op="upsert";this.rows=[].concat(rows);this.keys=o.onConflict.split(",");return this;};
 Q.prototype.update=function(p){this.op="update";this.patch=p;return this;};
 Q.prototype.delete=function(){this.op="delete";return this;};
 Q.prototype.then=function(res,rej){return Promise.resolve().then(()=>{
  const tab=T[this.t]; window.__calls.push(this.op+" "+this.t);
  if(window.__fail&&window.__fail(this)) return {data:null,error:{message:"panne simulée"}};
  if(this.op==="select"){let d=tab.filter(r=>this.f.every(f=>f(r)));
   if(this.o) d=d.slice().sort((a,b)=>{for(const k of this.o){if(a[k]<b[k])return -1;if(a[k]>b[k])return 1;}return 0;});
   if(this.r) d=d.slice(this.r[0],this.r[1]+1);
   return {data:this.single?(d[0]||null):JSON.parse(JSON.stringify(d)),error:null};}
  if(this.op==="insert"){const out=this.rows.map(r=>{const x=Object.assign({},r);if(!("id" in x)&&["eleves","annees","semestres","bulletins","plans"].includes(this.t))x.id=uid();
    if(this.t==="bulletins"){x.etat=x.etat||"brouillon";} if(this.t==="eleves")x.actif=true; if(this.t==="activites"&&!("archivee" in x))x.archivee=false; if(this.t==="semestres")x.cloture=false; tab.push(x);return x;});return {data:JSON.parse(JSON.stringify(out)),error:null};}
  if(this.op==="upsert"){for(const r of this.rows){const i=tab.findIndex(x=>this.keys.every(k=>x[k]===r[k]));if(i>=0)Object.assign(tab[i],r);else tab.push(Object.assign({},r));}return {data:null,error:null};}
  if(this.op==="delete"){const keep=tab.filter(r=>!this.f.every(f=>f(r)));tab.length=0;tab.push(...keep);return {data:null,error:null};}
  if(this.op==="update"){tab.filter(r=>this.f.every(f=>f(r))).forEach(r=>Object.assign(r,this.patch));return {data:null,error:null};}
 }).then(res,rej);};
 const S=window.__S={};
 const storage={from:b=>({
  upload:async(path,blob,o)=>{window.__calls.push("upload "+b);if(window.__failUp&&window.__failUp(path))return {error:{message:"refus"}};(S[b]||(S[b]={}))[path]={size:blob.size,type:blob.type,opts:o};return {data:{path},error:null};},
  remove:async paths=>{window.__calls.push("remove "+b);for(const p of paths) if(S[b]) delete S[b][p];return {data:[],error:null};},
  download:async path=>{window.__calls.push("download "+b);if(!(S[b]&&S[b][path]))return {data:null,error:{message:"absent"}};const c=document.createElement("canvas");c.width=64;c.height=40;const g=c.getContext("2d");g.fillStyle="#"+((path.length*2654435761>>>8)&0xffffff).toString(16).padStart(6,"0");g.fillRect(0,0,64,40);return {data:await new Promise(r=>c.toBlob(r,"image/jpeg")),error:null};},
  createSignedUrls:async paths=>({data:paths.map(p=>({path:p,signedUrl:(S[b]&&S[b][p])?"data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==#"+p:null})),error:null})})};
 window.supabase={createClient:()=>({storage,from:t=>new Q(t),auth:{
  getSession:async()=>({data:{session}}), getUser:async()=>({data:{user:session&&session.user}}),
  signInWithPassword:async({email,password})=>{const u=USERS.find(x=>x.email===email&&x.pw===password);if(!u)return {error:{message:"bad"}};session={user:{id:u.id,email}};return {error:null};},
  signOut:async()=>{session=null;return {};}}})};
})();
