import asyncio, json, sys, http.server, threading, functools, glob, os
from playwright.async_api import async_playwright
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','app')
h=functools.partial(http.server.SimpleHTTPRequestHandler,directory=ROOT)
h.log_message=lambda *a,**k:None
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),h); port=srv.server_address[1]
threading.Thread(target=srv.serve_forever,daemon=True).start()
MOCK=open(''+os.path.dirname(os.path.abspath(__file__))+'/faux-supabase.js').read()
USERS=[{'id':'u-dir','email':'dir@e.fr','pw':'x1'},{'id':'u-edu','email':'edu@e.fr','pw':'x2'},{'id':'u-new','email':'new@e.fr','pw':'x3'}]
ok=0;ko=0
def check(label,cond,got=''):
    global ok,ko
    if cond: ok+=1; print('OK   ',label)
    else: ko+=1; print('ÉCHEC',label,got)
async def main():
    async with async_playwright() as pw:
        exe=None
        for c in ['/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome']:
            if os.path.exists(c): exe=c;break
        b=await pw.chromium.launch(executable_path=exe) if exe else await pw.chromium.launch()
        ctx=await b.new_context(viewport={'width':1200,'height':900})
        pg=await ctx.new_page(); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e)))
        await pg.route('**/supabase-js@2',lambda r:r.fulfill(body='window.__USERS=%s;'%json.dumps(USERS)+MOCK,content_type='application/javascript'))
        await pg.route('**/fonts.googleapis.com/**',lambda r:r.abort())
        seed="window.__T.profils.push({id:'u-dir',nom:'Directrice',role:'direction',ambiance:'6-12',actif:true},{id:'u-edu',nom:'Educ',role:'educateur',ambiance:'3-6',actif:true},{id:'u-new',nom:'new@e.fr',role:'educateur',ambiance:'6-12',actif:false})"
        async def login(e,p):
            await pg.fill('#em',e); await pg.fill('#pw',p); await pg.click('#flogin button[type=submit]'); await pg.wait_for_timeout(400)
        txt=lambda: pg.inner_text('#app')
        await pg.goto(f'http://127.0.0.1:{port}/index.html'); await pg.wait_for_selector('#flogin')
        await pg.evaluate(seed)
        check('écran de connexion sans session', 'Connexion' in await txt())
        await login('dir@e.fr','faux'); check('mauvais mot de passe refusé', 'Connexion refusée' in await txt())
        await login('new@e.fr','x3'); check('compte non activé bloqué', 'attente d’activation' in await txt(), await txt())
        await pg.click('#sortir'); await pg.wait_for_selector('#flogin')
        await login('edu@e.fr','x2'); check('éduc sans année : message', 'direction doit d’abord créer' in await txt(), await txt())
        await pg.click('#sortir'); await pg.wait_for_selector('#flogin')
        await login('dir@e.fr','x1'); check('direction : création de l’année proposée', 'Créer l’année' in await txt(), await txt())
        await pg.click('#fannee button[type=submit]'); await pg.wait_for_timeout(500)
        check('année créée, référentiels à charger', 'Charger les référentiels' in await txt() and 'Semestre 1, 2026-2027' in await pg.inner_text('#periode'), await txt())
        await pg.click('[data-import]'); await pg.wait_for_function("document.querySelector('#app').innerText.includes('Référentiels chargés')",timeout=20000)
        n=await pg.evaluate("[__T.lignes.length,__T.activites.length,__T.activite_lignes.length,__T.seuils.length]")
        check('import : 175 lignes, 1546 activités, seuils 18', n[0]==175 and n[1]==1546 and n[3]==18 and n[2]>1546, n)
        check('paramétrage complet après import', 'Seuils' in await txt() and 'Utilisateurs' in await txt() and 'Activités Montessori' in await txt())
        check('rechargement des référentiels retiré une fois chargés', await pg.query_selector('[data-import]') is None)
        await pg.click('[data-ptab=users]')
        # activer le nouveau compte
        await pg.check('input[data-user="u-new"][data-f="actif"]'); await pg.wait_for_timeout(200)
        check('activation d’un compte enregistrée', await pg.evaluate("__T.profils.find(p=>p.id==='u-new').actif")==True)
        check('la direction ne peut pas se désactiver', await pg.is_disabled('input[data-user="u-dir"][data-f="actif"]'))
        # élèves
        await pg.click('[data-nav=eleves]'); 
        for pr,no,lv in [('Camille','EXEMPLE','CE1'),('Léa','EXEMPLE','GS'),('Jules','EXEMPLE','CM2')]:
            await pg.fill('#ep',pr); await pg.fill('#en',no); await pg.select_option('#el',lv); await pg.click('#feleve button[type=submit]'); await pg.wait_for_timeout(300)
        n=await pg.evaluate("[__T.eleves.length,__T.inscriptions.length,__T.bulletins.length,__T.eleves.map(e=>e.ambiance).join()]")
        check('3 élèves ajoutés avec inscription, bulletin et ambiance', n[:3]==[3,3,3] and n[3]=='6-12,3-6,6-12', n)
        cam=await pg.evaluate("__T.eleves.find(e=>e.prenom==='Camille').id")
        # tri de la liste
        noms=lambda: pg.evaluate("[...document.querySelectorAll('th[scope=row]')].map(t=>t.innerText.trim()).join('|')")
        n0=await noms()
        await pg.click('[data-sort=classe]'); n1=await noms(); await pg.click('[data-sort=classe]'); n2=await noms(); await pg.click('[data-sort=nom]')
        check('tri par niveau, croissant puis décroissant, dans chaque ambiance', n0=='Camille EXEMPLE|Jules EXEMPLE|Léa EXEMPLE' and n1=='Camille EXEMPLE|Jules EXEMPLE|Léa EXEMPLE' and n2=='Jules EXEMPLE|Camille EXEMPLE|Léa EXEMPLE' and await noms()==n0, [n0,n1,n2])
        # fiche élève : modification, changement de niveau, retrait, réintégration
        jul=await pg.evaluate("__T.eleves.find(e=>e.prenom==='Jules').id")
        await pg.click(f'[data-edit="{jul}"]'); await pg.fill('#mp','Julien'); await pg.select_option('#ml','CE2'); await pg.click('#fedit button[type=submit]'); await pg.wait_for_timeout(300)
        r=await pg.evaluate(f"[__T.eleves.find(e=>e.id==='{jul}').prenom,__T.inscriptions.find(i=>i.eleve_id==='{jul}').niveau]")
        check('fiche modifiée : prénom et niveau enregistrés', r==['Julien','CE2'] and 'Julien EXEMPLE' in await txt(), r)
        await pg.click(f'[data-edit="{jul}"]'); await pg.click('[data-retire=ask]'); await pg.click('[data-retire=yes]'); await pg.wait_for_timeout(300)
        t0=await txt(); check('élève retiré : hors liste, données gardées, visible dans les retirés', await pg.evaluate(f"__T.eleves.find(e=>e.id==='{jul}').actif")==False and '2 élèves' in t0 and 'Élèves retirés' in t0 and await pg.evaluate("__T.bulletins.length")==3, t0[:200])
        await pg.click(f'[data-restore="{jul}"]'); await pg.wait_for_timeout(500)
        check('élève réintégré', '3 élèves' in await txt() and await pg.evaluate("__T.bulletins.length")==3, (await txt())[:120])
        # photo de l'élève
        import io
        from PIL import Image
        def png(w,h,c):
            b=io.BytesIO(); Image.new('RGB',(w,h),c).save(b,'PNG'); return b.getvalue()
        await pg.click(f'[data-edit="{cam}"]'); await pg.set_input_files('#pfile',{'name':'portrait.png','mimeType':'image/png','buffer':png(1600,1200,'#c96')}); await pg.wait_for_timeout(800)
        r=await pg.evaluate(f"[JSON.stringify(__S['photos-eleves']||{{}}),__T.eleves.find(e=>e.id==='{cam}').photo]")
        o=json.loads(r[0]).get(cam+'.jpg',{})
        check('photo élève : réduite, en JPEG, rangée sous l’identifiant de l’élève', o.get('type')=='image/jpeg' and 0<o.get('size',0)<200000 and r[1]==cam+'.jpg', r)
        await pg.wait_for_timeout(300); n=await pg.evaluate("[...document.querySelectorAll('img.avatar')].filter(i=>i.getAttribute('src')).length")
        check('photo élève affichée dans la liste et la fiche', n>=1, n)
        await pg.click(f'[data-edit="{cam}"]'); await pg.click('[data-pphotodel]'); await pg.wait_for_timeout(500)
        check('photo élève retirée', await pg.evaluate(f"[Object.keys(__S['photos-eleves']).length,__T.eleves.find(e=>e.id==='{cam}').photo]")==[0,None])
        await pg.click(f'[data-edit="{cam}"]'); await pg.set_input_files('#pfile',{'name':'notes.txt','mimeType':'text/plain','buffer':b'bonjour'}); await pg.wait_for_timeout(600)
        check('fichier non image refusé avec un message', 'pas une image lisible' in await txt() and await pg.evaluate("Object.keys(__S['photos-eleves']).length")==0, (await txt())[:160])
        await pg.evaluate("document.querySelector('.err')&&document.querySelector('.err').remove()")
        # activités
        await pg.click(f'[data-open="{cam}"][data-view=plan]')
        btns=await pg.query_selector_all('[data-act][data-s="2"]')
        for x in range(3):
            btns=await pg.query_selector_all('[data-act][data-s="2"]'); await btns[x].click()
        await pg.wait_for_timeout(300)
        check('3 activités acquises enregistrées', await pg.evaluate("__T.statuts.filter(s=>s.statut===2&&s.modifie_par==='u-dir').length")==3)
        # bulletin
        await pg.click('[data-view=bulletin]')
        check('bulletin : proposition affichée', 'Proposé par l’appli' in await txt(), (await txt())[:300])
        await pg.click('[data-send]'); check('envoi bloqué tant que des lignes manquent', 'à renseigner avant l’envoi' in await txt())
        # renseigner toutes les lignes directes
        while True:
            tabs=await pg.query_selector_all('[data-disc]'); todo=None
            for t in tabs:
                if 'à renseigner' in await t.inner_text(): todo=t;break
            if not todo: break
            await todo.click()
            while True:
                rows=await pg.query_selector_all('.line'); done=True
                for r in rows:
                    if 'À renseigner' in await r.inner_text():
                        await (await r.query_selector('[data-v="3"]')).click(); done=False; break
                if done: break
        await pg.fill('#ap','Très bon semestre.'); await pg.wait_for_timeout(1000)
        check('appréciation enregistrée (différée)', await pg.evaluate("__T.appreciations.some(a=>a.texte==='Très bon semestre.')"))
        await pg.click('[data-suggest]'); await pg.wait_for_timeout(1000)
        check('texte proposé enregistré', await pg.evaluate("__T.appreciations.some(a=>a.texte.includes('Camille'))"), await pg.evaluate("JSON.stringify(__T.appreciations)"))
        npos=await pg.evaluate("__T.positions.length")
        await pg.click('[data-send]'); await pg.wait_for_timeout(400)
        st=await pg.evaluate(f"[__T.bulletins.find(b=>b.eleve_id==='{cam}').etat,__T.positions.length,__T.positions.filter(p=>p.proposee).length]")
        check('envoi en relecture : état + 68 positions figées, propositions tracées', st[0]=='relecture' and st[1]==68 and st[2]>0, [st,npos])
        check('positions verrouillées à l’écran', await pg.is_disabled('[data-pos]'))
        order=await pg.evaluate("(()=>{const c=__calls;return c.lastIndexOf('upsert positions')<c.lastIndexOf('update bulletins')})()")
        check('positions écrites avant le changement d’état', order)
        # relecture
        await pg.click('[data-nav=relecture]'); check('relecture : 1 à relire', '1\nà relire' in (await txt()).replace('\n\n','\n'), await txt())
        await pg.click(f'[data-valid="{cam}"]'); await pg.wait_for_timeout(300)
        v=await pg.evaluate(f"(()=>{{const b=__T.bulletins.find(b=>b.eleve_id==='{cam}');return [b.etat,b.valide_par]}})()")
        check('validation enregistrée avec son auteur', v==['valide','u-dir'], v)
        await pg.click(f'[data-open="{cam}"][data-view=apercu]')
        t=await txt(); check('aperçu du livret avec bouton PDF', 'Livret scolaire · Cycle 2' in t and 'Imprimer ou enregistrer en PDF' in t)
        check('aperçu : pas de trace d’origine', 'Proposé par' not in await pg.inner_text('.sheet'))
        # seuils
        await pg.click('[data-nav=param]'); await pg.click('[data-ptab=seuils]'); await pg.fill('input[data-seuil="CE1-1"][data-i="0"]','7'); await pg.dispatch_event('input[data-seuil="CE1-1"][data-i="0"]','change'); await pg.wait_for_timeout(300)
        check('seuil modifié enregistré', await pg.evaluate("__T.seuils.find(s=>s.niveau==='CE1'&&s.semestre===1).partiel")==7)
        await pg.click('[data-ptab=annee]'); await pg.fill('input[data-sem][data-f="remise"]','2027-02-12'); await pg.dispatch_event('input[data-sem][data-f="remise"]','change'); await pg.wait_for_timeout(300)
        check('date de semestre enregistrée', await pg.evaluate("__T.semestres[0].remise")=='2027-02-12')
        # gestion des activités
        await pg.click('[data-ptab=acts]')
        check('activités : cycle 2, première rubrique listée', 'Dessineo' in await txt(), (await txt())[:200])
        await pg.click('[data-aedit=new]'); await pg.fill('#an','Activité d’essai'); await pg.select_option('#ac0','C2-FR-LEC-1'); await pg.select_option('#ac1','C2-MA-NC-1'); await pg.select_option('#ac2','C2-FR-LEC-1'); await pg.click('#fact button[type=submit]'); await pg.wait_for_timeout(600)
        r=await pg.evaluate("(()=>{const a=__T.activites.find(x=>x.nom==='Activité d’essai');return [a.cycle,a.rubrique,__T.activite_lignes.filter(l=>l.activite_id===a.id).map(l=>l.ligne_code).sort().join(),a.id]})()")
        check('activité ajoutée, rattachée à 2 lignes (doublon écarté)', r[:3]==['C2','Arts','C2-FR-LEC-1,C2-MA-NC-1'], r)
        nid=r[3]; n0=await pg.evaluate("__T.activite_lignes.length")
        await pg.click(f'[data-aedit="{nid}"]'); await pg.fill('#an','Activité renommée'); await pg.select_option('#at','P'); await pg.select_option('#ac1',''); await pg.click('#fact button[type=submit]'); await pg.wait_for_timeout(600)
        r=await pg.evaluate(f"(()=>{{const a=__T.activites.find(x=>x.id==='{nid}');return [a.nom,a.type,__T.activite_lignes.filter(l=>l.activite_id===a.id).length,__T.activite_lignes.length]}})()")
        check('activité modifiée : nom, type, un rattachement retiré, les autres intacts', r==['Activité renommée','P',1,n0-1], r)
        await pg.click(f'[data-aedit="{nid}"]'); await pg.click('[data-aarch="1"]'); await pg.wait_for_timeout(600)
        check('activité archivée : marquée, gardée en base', 'Archivée' in await txt() and await pg.evaluate(f"__T.activites.find(x=>x.id==='{nid}').archivee")==True and await pg.evaluate("__T.activites.length")==1547)
        await pg.click('[data-aedit="A0001"]'); await pg.set_input_files('#afile',{'name':'x.png','mimeType':'image/png','buffer':png(2000,1250,'#39c')}); await pg.wait_for_timeout(800)
        check('photo d’activité enregistrée', await pg.evaluate("[!!__S['photos-activites']['A0001.jpg'],__T.activites.find(a=>a.id==='A0001').photo]")==[True,'A0001.jpg'])
        await pg.set_input_files('#lot',[{'name':'a0002.JPG','mimeType':'image/jpeg','buffer':png(800,500,'#693')},{'name':'A0003.png','mimeType':'image/png','buffer':png(800,500,'#963')},{'name':'vacances.png','mimeType':'image/png','buffer':png(50,50,'#000')}]); await pg.wait_for_timeout(1500)
        t1=await txt(); check('import en lot : 2 photos rattachées par nom de fichier, 1 fichier signalé inconnu', '2 photos importées sur 3' in t1 and 'vacances.png' in t1 and await pg.evaluate("Object.keys(__S['photos-activites']).sort().join()")=='A0001.jpg,A0002.jpg,A0003.jpg', t1[:300])
        await pg.click('[data-nav=eleves]'); await pg.click(f'[data-open="{cam}"][data-view=plan]'); await pg.wait_for_timeout(400)
        n=await pg.evaluate("[...document.querySelectorAll('.act img.thumb')].filter(i=>i.getAttribute('src')).length"); check('vignettes visibles pendant la saisie des activités', n==3, n)
        # plan de travail
        await pg.click('[data-nav=eleves]'); await pg.click(f'[data-open="{cam}"][data-view=bulletin]'); await pg.click('[data-view=plan]')
        check('plan : aucun plan au départ, création proposée', 'n’a pas encore de plan' in await txt(), (await txt())[:200])
        await pg.click('[data-plnew] >> nth=0'); await pg.wait_for_timeout(400)
        pl=await pg.evaluate("__T.plans[0]"); import datetime as _d
        d0=_d.date.fromisoformat(pl['debut']); d1=_d.date.fromisoformat(pl['fin'])
        check('plan créé du lundi au vendredi', d0.weekday()==0 and (d1-d0).days==4 and pl['eleve_id']==cam, pl)
        n0=len(await pg.query_selector_all('[data-pltog]'))
        await pg.check('[data-phide]'); n1=len(await pg.query_selector_all('[data-pltog]')); await pg.uncheck('[data-phide]')
        check('même page : statut et plan côte à côte ; 9 activités, 6 une fois les acquises masquées', n0==9 and n1==6 and len(await pg.query_selector_all('[data-act][data-s="2"]'))==9, [n0,n1])
        await pg.click('[data-pltog="A0004"]'); await pg.click('[data-pltog="A0005"]'); await pg.click('[data-psub="Autres activités|Activités logiques"]'); await pg.click('[data-pltog] >> nth=0'); await pg.wait_for_timeout(400)
        r=await pg.evaluate("__T.plan_activites.map(x=>x.activite_id).join()"); check('3 activités ajoutées au plan et enregistrées', r.startswith('A0004,A0005,') and r.count(',')==2, r)
        t2=await pg.inner_text('.plansheet'); check('feuille : prénom, période, 3 cartes, 5 cases par carte', 'Camille' in t2 and 'Mon plan de travail · Du lundi' in t2 and await pg.evaluate("[document.querySelectorAll('.pcard').length,document.querySelectorAll('.pcard .box').length,[...document.querySelectorAll('.pcard:first-child .box')].map(b=>b.textContent).join('')]")==[3,15,'LMMJV'], t2[:200])
        await pg.click('[data-pltog="'+r.split(',')[2]+'"]'); await pg.wait_for_timeout(300)
        check('activité retirée du plan', await pg.evaluate("__T.plan_activites.length")==2)
        await pg.click('[data-plnew] >> nth=2'); await pg.wait_for_timeout(400)
        check('plan à la journée : 1 case par activité après reprise', await pg.evaluate("__T.plans.length")==2 and await pg.evaluate("__T.plans[1].debut===__T.plans[1].fin"))
        vis=await pg.query_selector('[data-plcopy]')
        if vis:
            await pg.click('[data-plcopy]'); await pg.wait_for_timeout(400)
        check('reprise du plan précédent', vis is not None and await pg.evaluate("__T.plan_activites.length")==4 and await pg.evaluate("document.querySelectorAll('.pcard .box').length")==2, await pg.evaluate("__T.plan_activites.length"))
        await pg.fill('#plf','2027-01-29'); await pg.dispatch_event('#plf','change'); await pg.fill('#pld','2027-01-11'); await pg.dispatch_event('#pld','change'); await pg.wait_for_timeout(300)
        check('autre période : dates enregistrées, 5 cases sans lettre', await pg.evaluate("[__T.plans[1].debut,__T.plans[1].fin]")==['2027-01-11','2027-01-29'] and await pg.evaluate("[...document.querySelectorAll('.pcard:first-child .box')].map(b=>b.textContent||'_').join('')")=='_____')
        await pg.pdf(path='/tmp/uit/plan.pdf',prefer_css_page_size=True)
        # mise en page : 16 activités sur une page, 9 sur une page, 17 sur deux
        import pypdf
        for n,pages,cls in ((16,1,True),(9,1,False),(17,2,True),(32,2,True)):
            await pg.evaluate("(n)=>{const pl=curPlan();const p=pupil(ui.pupil);pl.acts=Array.from({length:n},(_,i)=>DATA.acts[i%DATA.acts.length].id);render()}",n)
            await pg.pdf(path=f'/tmp/uit/plan{n}.pdf',prefer_css_page_size=True)
            np_=len(pypdf.PdfReader(f'/tmp/uit/plan{n}.pdf').pages); c4=await pg.evaluate("!!document.querySelector('.pgrid.c4')")
            check(f'impression : {n} activités sur {pages} page(s)', np_==pages and c4==cls and len(await pg.query_selector_all('.pcard'))==n, [np_,c4])
        await pg.evaluate("loadAll().then(render)"); await pg.wait_for_timeout(500)
        await pg.click('[data-pldel=ask]'); await pg.click('[data-pldel=yes]'); await pg.wait_for_timeout(400)
        check('plan supprimé, l’autre conservé', await pg.evaluate("__T.plans.length")==1)
        await pg.click('[data-nav=eleves]'); await pg.click('[data-gplans="6-12"]'); await pg.fill('#gd',pl['debut']); await pg.dispatch_event('#gd','change'); await pg.wait_for_timeout(300)
        t3=await txt(); check('impression groupée : 1 plan, les élèves sans plan sont nommés', '1 plan à imprimer' in t3 and 'Chaque élève a son propre plan' in t3 and 'Sans plan à cette date' in t3 and len(await pg.query_selector_all('.plansheet'))==1, t3[:260])
        await pg.click('[data-nav=eleves]'); await pg.click(f'[data-open="{jul}"][data-view=plan]'); np=await pg.evaluate("__T.plans.length")
        await pg.click('[data-pltog] >> nth=1'); await pg.wait_for_timeout(500)
        r=await pg.evaluate(f"(()=>{{const p=__T.plans.filter(x=>x.eleve_id==='{jul}');return [__T.plans.length,p.length,p[0]&&__T.plan_activites.filter(a=>a.plan_id===p[0].id).length]}})()")
        check('ajout au plan sans plan existant : le plan de la semaine se crée tout seul', r==[np+1,1,1], r)
        await (await pg.query_selector_all('[data-act][data-s="1"]'))[1].click(); await pg.wait_for_timeout(300)
        check('statut saisi depuis la même page', await pg.evaluate(f"__T.statuts.filter(x=>x.eleve_id==='{jul}'&&x.statut===1).length")==1)
        await pg.click('[data-nav=eleves]'); check('activité archivée : plus comptée pour les élèves', '/ 622' in await txt(), (await txt())[:200])
        await pg.click('[data-nav=param]')
        # rechargement : tout revient de la base
        await pg.evaluate("window.__keep=JSON.stringify(__T)"); keep=await pg.evaluate("window.__keep")
        await pg.click('#sortir'); await pg.wait_for_selector('#flogin'); await login('edu@e.fr','x2')
        t=await txt(); check('éduc 3-6 : rubrique de son ambiance seulement', 'Ambiance 3-6' in t and 'Ambiance 6-12' not in t, t[:200])
        check('éduc : pas de menu direction', 'Paramétrage' not in await pg.inner_text('#nav'))
        n=await pg.evaluate("[document.querySelectorAll('#feleve').length,document.querySelectorAll('[data-edit]').length,document.querySelectorAll('[data-open]').length]"); check('éduc : ni ajout ni modification d’élève, mais accès au plan, au suivi et au bulletin', n[0]==0 and n[1]==0 and n[2]==2, n)
        await pg.click('#sortir'); await pg.wait_for_selector('#flogin'); await login('dir@e.fr','x1')
        await pg.click(f'[data-open="{cam}"][data-view=bulletin]')
        check('après reconnexion : bulletin validé relu depuis la base', 'validé et verrouillé' in await txt())
        # clôture du semestre
        await pg.click('[data-nav=param]'); await pg.click('[data-ptab=annee]'); await pg.click('[data-closesem=ask]'); await pg.click('[data-closesem=yes]'); await pg.wait_for_timeout(500)
        s=await pg.evaluate("[document.querySelector('#periode').textContent,__T.bulletins.length]")
        check('clôture S1 : passage au S2 et nouveaux bulletins', s[0].startswith('Semestre 2') and s[1]==6, s)
        await pg.click('[data-nav=eleves]'); await pg.click(f'[data-open="{cam}"][data-view=bulletin]'); await pg.click('[data-view=apercu]')
        cells=await pg.evaluate("document.querySelectorAll('.sheet td.p .pill').length")
        check('livret S2 : les positions du S1 restent affichées', cells>=68, cells)
        await pg.click('[data-nav=eleves]'); check('acquis conservés du S1 au S2', '3 / 622' in await txt(), (await txt())[:300]); await pg.click(f'[data-open="{cam}"][data-view=bulletin]')
        # panne d'enregistrement
        await pg.click('[data-view=plan]'); await pg.evaluate("void (window.__fail=function(q){return q.op==='upsert'&&q.t==='statuts'})")
        await (await pg.query_selector('[data-act][data-s="1"]')).click(); await pg.wait_for_timeout(300)
        check('panne : message clair et indicateur', 'n’a pas abouti' in await txt() and await pg.inner_text('#sync')=='Non enregistré', await pg.inner_text('#sync'))
        pass
        check('aucune erreur JavaScript', not errs, errs)
        await b.close()
asyncio.run(main()); print(f'\n{ok} vérifications réussies, {ko} en échec')
