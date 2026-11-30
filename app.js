/* Dashboard Maison — app autonome.
   Les données vivent dans le Google Sheet de la maison. L'app ne parle qu'au script Google (Apps Script)
   du Sheet, avec un code d'accès. Aucun identifiant (Sheet, agenda, code) n'est écrit dans ce fichier. */
(function(){
  'use strict';
  /* Jamais affichée à l'intérieur d'un autre site : GitHub Pages ne permet pas d'envoyer
     l'en-tête frame-ancestors, donc on refuse ici (un site piège pourrait sinon faire
     cliquer sur des boutons de l'app à l'insu de la personne). */
  if(window.top!==window.self){document.documentElement.textContent='Cette application ne peut pas s\'afficher à l\'intérieur d\'un autre site.';return}
  var S={projects:[],routines:[],shop:[],courses:[],voyages:[]};
  var GROUPS=['Kimchi','Plantes','Maison'];
  var PRIO={high:'Urgent',med:'Pas urgent',low:'Idée'}, PW={high:3,med:2,low:1}, PEMO={high:'🔥',med:'⏳',low:'💡'};
  /* Urgence d'une quête : juste un émoji ; un appui ouvre un petit menu (🔥 Urgent, ⏳ Pas urgent, 💡 Idée) */
  function prioBtn(o){var p=PRIO[o.prio]?o.prio:'med';return '<button type="button" class="prb '+p+'" data-act="prio-menu" data-id="'+esc(o.id)+'" aria-haspopup="menu" aria-label="Urgence : '+PRIO[p]+'" title="'+PRIO[p]+'">'+PEMO[p]+'</button>'}
  var NEXT={todo:'doing',doing:'done',done:'todo'};
  var loaded={};
  var cal={status:'loading',events:[]};
  var UNDO='<svg class="ico-undo" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';
  var CHECK='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function $(id){return document.getElementById(id)}
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function pad(n){return String(n).padStart(2,'0')}
  function iso(d){return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())}
  function parse(s){var p=s.split('-').map(Number);return new Date(p[0],p[1]-1,p[2])}
  function t0(){var d=new Date();d.setHours(0,0,0,0);return d}
  function diff(s){return Math.round((parse(s)-t0())/864e5)}
  function cap(s){return s.charAt(0).toUpperCase()+s.slice(1)}
  function safeUrl(u){u=String(u||'').trim();if(!u)return '';if(!/^https?:\/\//i.test(u))u='https://'+u;return /^https?:\/\/[^\s<>"']+$/i.test(u)?u:''}

  /* ---- Connexion au script Google ---- */
  var LS_API='maison-api',LS_KEY='maison-key',CK='maison-cache-v2';
  var API_RE=/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/;
  function lsGet(k){try{return localStorage.getItem(k)}catch(e){return null}}
  function lsSet(k,v){try{if(v==null)localStorage.removeItem(k);else localStorage.setItem(k,v)}catch(e){}}
  var API=lsGet(LS_API),KEY=lsGet(LS_KEY);
  if(API&&!API_RE.test(API))API=null;
  /* accepte l'adresse du script seule, encodée, ou le lien d'installation complet */
  function normApi(v){v=String(v||'').trim();var m=v.match(/#setup=(.+)$/);if(m)v=m[1];
    for(var i=0;i<2&&/%2F/i.test(v);i++){try{v=decodeURIComponent(v)}catch(e){break}}
    v=v.replace(/\s+/g,'').replace(/\/exec[?#].*$/,'/exec');return v}
  (function(){ /* lien d'installation : …/#setup=<adresse du script> (le # n'est jamais envoyé à un serveur) */
    var m=location.hash.match(/^#setup=(.+)$/);
    if(m){var u=normApi(m[1]);
      try{history.replaceState(null,'',location.pathname+location.search)}catch(e){}
      if(!API_RE.test(u))return;
      if(API&&u!==API){
        /* changer de script en gardant le code reviendrait à l'envoyer à ce nouveau script :
           on demande confirmation et on redemande le code dans tous les cas */
        if(!confirm('Ce lien veut connecter l\'application à un AUTRE script que celui enregistré.\n\nN\'accepte que si tu viens de créer ce lien toi-même. Le code d\'accès sera redemandé.'))return;
        KEY=null;lsSet(LS_KEY,null);lsSet(CK,null);
      }
      API=u;lsSet(LS_API,u)}
  })();

  function AuthError(code){this.code=code}
  async function api(action,data){
    if(!API||!KEY)throw new AuthError('auth');
    var ctl=new AbortController(),tm=setTimeout(function(){ctl.abort()},30000);
    try{
      var res=await fetch(API,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(Object.assign({k:KEY,a:action},data||{})),
        redirect:'follow',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:ctl.signal});
      var j=await res.json();
      if(!j||j.ok!==true){if(j&&(j.error==='auth'||j.error==='locked'))throw new AuthError(j.error);var er=new Error((j&&j.error)||'erreur');er.server=true;throw er}
      return j;
    }finally{clearTimeout(tm)}
  }
  function showLogin(msg){
    var L=$('login');L.hidden=false;
    $('login-url').hidden=!!API;$('login-url').required=!API;
    $('login-err').textContent=msg||'';
    setTimeout(function(){(API?$('login-code'):$('login-url')).focus()},50);
  }
  function logout(msg){
    KEY=null;lsSet(LS_KEY,null);lsSet(CK,null);OB=[];lsSet(OB_KEY,null);
    S={projects:[],routines:[],shop:[],courses:[],voyages:[]};PEOPLE={p1:'',p2:''};cal={status:'loading',events:[]};W=null;HID=[];EVN={};sig='';
    vOpen=null;render();renderCal();renderWeather();
    showLogin(msg);
  }
  function authFail(e){
    if(e&&e.code==='locked'){logout('Trop d\'essais ratés. Réessaie dans 15 minutes.');return true}
    if(e&&e.code==='auth'){logout(KEY?'Code d\'accès refusé ou changé.':'');return true}
    return false;
  }
  $('login-form').addEventListener('submit',async function(e){
    e.preventDefault();
    var u=normApi($('login-url').value),c=$('login-code').value;
    if(!API){if(!API_RE.test(u)){$('login-err').textContent='Adresse du script invalide.';return}API=u;lsSet(LS_API,u)}
    KEY=c;$('login-go').disabled=true;$('login-err').textContent='';
    try{var j=await api('load');lsSet(LS_KEY,c);$('login-code').value='';$('login').hidden=true;applyLoad(j);startPolling()}
    catch(err){KEY=null;
      $('login-err').textContent=err&&err.code==='locked'?'Trop d\'essais ratés. Réessaie dans 15 minutes.':err&&err.code==='auth'?'Code incorrect.':'Le script ne répond pas. Vérifie ta connexion.'}
    $('login-go').disabled=false;
  });

  /* ---- Google Sheet : conversion lignes <-> objets ---- */
  var SHT={
    routines:{cols:['id','group','emoji','title','lastDone','everyN','everyUnit','_t']},
    shop:{cols:['id','emoji','title','budget','who','urgency','link','note','done','_t']},
    projects:{cols:['id','emoji','title','main','steps','_t']},
    courses:{cols:['id','emoji','title','qty','rayon','done','_t']},
    voyages:{cols:['id','trip','type','title','start','end','place','ref','link','notes','done','_t']}
  };
  function nrm(v){return String(v==null?'':v).trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'')}
  function nDate(v){v=String(v==null?'':v).trim();if(!v)return null;var m;
    if((m=v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)))return m[1]+'-'+pad(m[2])+'-'+pad(m[3]);
    if((m=v.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/))){var y=m[3].length===2?'20'+m[3]:m[3];return y+'-'+pad(m[2])+'-'+pad(m[1])}
    if(/^\d{5}(\.\d+)?$/.test(v)){var d=new Date(Date.UTC(1899,11,30)+Math.floor(+v)*864e5);return d.getUTCFullYear()+'-'+pad(d.getUTCMonth()+1)+'-'+pad(d.getUTCDate())}
    return null}
  function yes(v){return /^(oui|yes|x|vrai|true|1|ok|fait|✓|✔|✅)$/i.test(String(v==null?'':v).trim())}
  var URG={'un jour':'low',low:'low',bientot:'med',med:'med',vite:'high',high:'high',urgent:'high'};
  var URGL={low:'Un jour',med:'Bientôt',high:'Vite'};
  var DONE_RE=/^(✓|✔|✅|\[x\]|x\s)\s*/i;
  var PEOPLE={p1:'',p2:''}; /* prénoms : réglés dans le script Google, jamais dans le code */
  function setPeople(pp){pp=pp||{};PEOPLE={p1:String(pp.p1||'').slice(0,30),p2:String(pp.p2||'').slice(0,30)}}
  /* Une ligne de valise : « ✓ », une quantité facultative (« 3× », ou « n× » = selon le voyage), le nom */
  var Q_RE=/^(\d{1,2}|n)\s*[×xX*]\s+/;
  var W_RE=/\s@([12])$/;
  function pkItem(x){var done=DONE_RE.test(x),t=x.replace(DONE_RE,'').trim(),q=null,w=null,m=Q_RE.exec(t);
    if(m){var r=t.slice(m[0].length).trim();
      if(r){q=m[1]==='n'?'n':String(Math.max(1,Math.min(99,+m[1])));t=r}}
    var mw=W_RE.exec(t);if(mw&&t.length>mw[0].length){w=mw[1];t=t.slice(0,t.length-mw[0].length).trim()}
    var o={t:t,done:done};if(q)o.q=q;if(w)o.w=w;return o}
  function fromRow(k,r,i){var c=SHT[k].cols,o={},t={};
    try{t=JSON.parse(r[c.indexOf('_t')]||'{}')||{}}catch(e){t={}}
    if(typeof t!=='object'||Array.isArray(t))t={};
    Object.assign(o,t);
    c.forEach(function(f,j){if(f!=='_t')o[f]=r[j]==null?'':String(r[j]).trim()});
    if(!o.createdAt)o.createdAt=9e12+i;
    if(k==='routines'){o.lastDone=nDate(o.lastDone);o.snoozeUntil=nDate(o.snoozeUntil);o.everyN=o.everyN?(Number(String(o.everyN).replace(',','.'))||''):'';o.everyUnit=/^s/i.test(o.everyUnit)?'sem':'j';o.mode='rec';
      var g=nrm(o.group);o.group=g.indexOf('plant')===0?'Plantes':(g.indexOf('kim')===0||g.indexOf('chien')===0)?'Kimchi':(!g||g==='maison'||g==='menage'||g==='entretien')?'Maison':String(o.group).trim().slice(0,24)}
    if(k==='shop'){o.budget=o.budget?(Number(String(o.budget).replace(/[^\d.,]/g,'').replace(',','.'))||''):'';
      var w=nrm(o.who);o.who=(PEOPLE.p1&&w===nrm(PEOPLE.p1))?'p1':(PEOPLE.p2&&w===nrm(PEOPLE.p2))?'p2':'couple';o.urgency=URG[nrm(o.urgency)]||'med';o.done=yes(o.done)}
    if(k==='courses'){o.done=yes(o.done)}
    if(k==='voyages'){o.type=vType(o.type)||(o.trip?'activite':'voyage');o.start=nDT(o.start);o.end=nDT(o.end);o.done=yes(o.done);
      if(o.price!=null&&o.price!=='')o.price=Number(String(o.price).replace(',','.'))||'';
      if(o.type==='valise')o.items=String(o.notes||'').split(/\n/).map(function(x){return x.trim()}).filter(Boolean).map(function(x){return /^#\s*/.test(x)?{h:x.replace(/^#\s*/,'')}:pkItem(x)})}
    if(k==='projects'){o.main=yes(o.main);o.steps=String(o.steps||'').split(/\n/).map(function(x){return x.trim()}).filter(Boolean).map(function(x){return {t:x.replace(DONE_RE,''),done:DONE_RE.test(x)}})}
    return o}
  function toRow(k,o){var c=SHT[k].cols,t={};
    Object.keys(o).forEach(function(f){if(c.indexOf(f)<0&&(f!=='mode'||k==='voyages')&&f!=='items'&&o[f]!=null&&!(f==='createdAt'&&o[f]>=9e12))t[f]=o[f]});
    return c.map(function(f){var v=o[f];
      if(f==='_t')return JSON.stringify(t);
      if(k==='routines'&&f==='everyUnit')return v==='sem'?'semaines':'jours';
      if(k==='shop'&&f==='who')return (v==='p1'||v==='p2')&&PEOPLE[v]?PEOPLE[v]:'Couple';
      if(k==='shop'&&f==='urgency')return URGL[v]||'Bientôt';
      if((k==='shop'&&f==='done')||(k==='projects'&&f==='main')||(k==='courses'&&f==='done'))return v?'oui':'';
      if(k==='voyages'&&f==='type')return VT[v]||'Activité';
      if(k==='voyages'&&f==='done')return v?'oui':'';
      if(k==='voyages'&&f==='notes'&&o.type==='valise')return (o.items||[]).map(function(x){return x.h?'# '+x.h:(x.done?'✓ ':'')+(x.q?x.q+'× ':'')+x.t+(x.w?' @'+x.w:'')}).join('\n');
      if(k==='projects'&&f==='steps')return (v||[]).map(function(x){return (x.done?'✓ ':'')+x.t}).join('\n');
      if(typeof v==='number')return v;
      return v==null?'':String(v)})}

  /* ---- Chargement et écritures ---- */
  var sig='',busy=false,Q=Promise.resolve(),soonT=null,pollT=null;
  function applyLoad(j){
    var s=JSON.stringify([j.sheets,j.settings,j.events,j.weather,j.calError||null,j.people||null]);
    if(fromCache){fromCache=false;$('banner').innerHTML=''}
    loaded.projects=loaded.routines=loaded.shop=loaded.courses=loaded.voyages=true;
    V_OLD=!(j.sheets&&Array.isArray(j.sheets.voyages)); /* ancien script : pas encore d'onglet Voyages */
    if(s===sig)return;sig=s;
    setPeople(j.people);
    Object.keys(SHT).forEach(function(k){var list=[];
      ((j.sheets&&j.sheets[k])||[]).forEach(function(r,i){if(!Array.isArray(r))return;var o=fromRow(k,r,i);if(!o.title||!o.id)return;list.push(o)});
      S[k]=list});
    var st=j.settings||{};HID=Array.isArray(st.hiddenEvents)?st.hiddenEvents.map(String):[];EVN=(st.eventNames&&typeof st.eventNames==='object')?st.eventNames:{};
    overlayOutbox();
    W=j.weather||null;
    if(Array.isArray(j.events))cal={status:'ok',events:j.events};else if(cal.status!=='ok')cal={status:'error',events:[]};
    renderWeather();renderCal();render();
  }
  async function load(){
    if(busy||!KEY)return;
    if(isOffline()){syncNote();return}
    busy=true;lastLoad=Date.now();var started=Date.now();
    try{var j=await api('load');if(started<lastWriteAt||flushing){busy=false;soon();return}applyLoad(j);flush()}
    catch(e){if(!authFail(e)){if(cal.status!=='ok'){cal={status:'error',events:[]};renderCal()}if(OB.length)syncNote();else if(!fromCache)$('banner').innerHTML='<div class="note">Réseau lent ou absent · dernières données</div>'}}
    busy=false;
  }
  var lastLoad=0;
  function startPolling(){clearInterval(pollT);pollT=setInterval(function(){if(document.hidden)return;var every=(TAB==='courses'||cOpen)?15000:60000;if(Date.now()-lastLoad>=every-1000)load()},5000)}
  /* ---- File d'attente hors ligne (« outbox ») ----
     Chaque modification est d'abord enregistrée sur l'appareil, puis envoyée au script dès que le réseau
     répond. Si le réseau coupe (en magasin…), rien n'est perdu : l'envoi reprend tout seul. */
  var OB_KEY='maison-outbox',OB=(function(){try{var x=JSON.parse(lsGet(OB_KEY)||'[]');return Array.isArray(x)?x:[]}catch(e){return []}})();
  var flushing=false,retryT=null,retryMs=3000,lastWriteAt=0;
  function obSave(){lsSet(OB_KEY,OB.length?JSON.stringify(OB):null);syncNote()}
  function enqueue(op){
    OB=OB.filter(function(o){return op.a==='setting'?!(o.a==='setting'&&o.name===op.name):!(o.a!=='setting'&&o.t===op.t&&o.id===op.id)});
    OB.push(op);obSave();flush();
  }
  function isOffline(){return navigator.onLine===false}
  async function flush(){
    if(flushing||!KEY||!OB.length)return;
    if(isOffline()){syncNote();return}
    flushing=true;clearTimeout(retryT);syncNote();
    try{
      while(OB.length){
        var op=OB[0],payload=op.a==='put'?{t:op.t,row:op.row}:op.a==='del'?{t:op.t,id:op.id}:{name:op.name,value:op.value};
        try{await api(op.a,payload)}
        catch(e){if(!e||!e.server)throw e;fail()} /* refus du script : on n'insiste pas sur cette modif */
        OB=OB.filter(function(x){return x!==op});lastWriteAt=Date.now();obSave();retryMs=3000;
      }
      soon();
    }catch(e){
      if(!authFail(e)){clearTimeout(retryT);retryT=setTimeout(flush,retryMs);retryMs=Math.min(retryMs*2,60000)}
    }
    flushing=false;syncNote();
  }
  function syncNote(){
    var n=OB.length,off=isOffline(),txt=n?('⏳ '+n+' modif'+(n>1?'s':'')+' en attente'+(off?' · hors ligne, enregistré sur l\'appareil':' · envoi…')):(off?'Hors ligne · dernières données':'');
    var b=$('banner');if(b){if(txt)b.innerHTML='<div class="note" data-sync>'+esc(txt)+'</div>';else if(b.querySelector('[data-sync]'))b.innerHTML=''}
    var cn=$('cv-net');if(cn){cn.textContent=n?(off?'Hors ligne · '+n+' en attente':'Envoi…'):(off?'Hors ligne':'');cn.hidden=!cn.textContent}
  }
  function overlayOutbox(){
    OB.forEach(function(op){
      if(op.a==='put'&&SHT[op.t]){var o=fromRow(op.t,op.row,0),L=S[op.t],i=L.findIndex(function(x){return x.id===o.id});if(i>=0)L[i]=o;else L.push(o)}
      else if(op.a==='del'&&SHT[op.t]){S[op.t]=S[op.t].filter(function(x){return x.id!==op.id})}
      else if(op.a==='setting'){if(op.name==='hiddenEvents')HID=op.value;else if(op.name==='eventNames')EVN=op.value}
    });
  }
  function soon(){clearTimeout(soonT);soonT=setTimeout(load,2500)}
  function shWrite(k,o){enqueue({a:'put',t:k,id:o.id,row:toRow(k,o)});return Promise.resolve()}
  function shDel(k,id){enqueue({a:'del',t:k,id:id});return Promise.resolve()}
  function saveSetting(name,value){enqueue({a:'setting',name:name,value:JSON.parse(JSON.stringify(value))});return Promise.resolve()}

  function upd(key,id,data){var it=find(key,id);if(!it)return;Object.assign(it,data);render();return shWrite(key,it)}
  function fail(){$('banner').innerHTML='<div class="note">Enregistrement impossible. Recharge la page.</div>'}
  function steps(o){return (o.steps||[]).map(function(x){return {t:x.t,done:!!x.done}})}
  /* Renommer une mini-quête : on touche son texte, il devient un champ. Entrée ou un clic ailleurs enregistre, Échap annule. */
  function stepRen(b){
    var id=b.getAttribute('data-id'),i=Number(b.getAttribute('data-i')),pr=find('projects',id);
    if(!pr||!(pr.steps||[])[i])return;
    var inp=document.createElement('input');
    inp.className='in st-edit';inp.maxLength=120;inp.value=pr.steps[i].t;
    inp.setAttribute('data-stepedit','');inp.setAttribute('data-id',id);inp.setAttribute('data-i',String(i));inp.setAttribute('data-orig',pr.steps[i].t);
    inp.setAttribute('enterkeyhint','done');inp.setAttribute('aria-label','Renommer la mini-quête');
    b.replaceWith(inp);inp.focus();inp.select();
  }
  function stepRenEnd(inp,save,late){
    if(inp._end)return;inp._end=true;
    var id=inp.getAttribute('data-id'),orig=inp.getAttribute('data-orig'),v=inp.value.trim().slice(0,120),pr=find('projects',id),i=Number(inp.getAttribute('data-i'));
    if(save&&v&&v!==orig&&pr){
      var st=steps(pr);
      if(!st[i]||st[i].t!==orig)i=st.findIndex(function(x){return x.t===orig});
      if(i>=0&&st[i]){st[i].t=v;pr.steps=st;shWrite('projects',pr)}
    }
    /* Clic ailleurs : on attend un peu avant de redessiner, pour ne pas avaler le clic sur l'autre bouton */
    if(late)setTimeout(render,350);else{inp.blur();render()}
  }
  function find(key,id){return S[key].find(function(x){return x.id===id})}
  function empty(key,txt){return '<p class="empty">'+(loaded[key]?txt:'Chargement…')+'</p>'}

  /* care cards: "Fait il y a X jours", tinted by each item's own thresholds */
  var openId=null,confirmDel=null,projId=null;
  function splitEmoji(v){
    var m=String(v).match(/^(\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*)\s*([\s\S]*)$/u);
    return m?{emoji:m[1],title:m[2].trim().slice(0,80)}:{emoji:'',title:String(v).trim().slice(0,80)};
  }
  var histFor=null,histM=null;   /* page d'historique d'une routine */
  /* Période d'une quête : un seul sélecteur. Le premier jour touché est le début,
     un second jour plus tard devient la fin. Toucher un jour avant le début recommence. */
  var qCal=null,qCalM=null;
  function qRangeTxt(o){
    var a=o.qfrom,b=o.quntil;
    if(a&&b)return fmtDay(a,{day:'numeric',month:'short'})+' → '+fmtDay(b,{day:'numeric',month:'short'});
    if(a)return fmtDay(a,{day:'numeric',month:'short'});   /* une seule date : pas de flèche */
    if(b)return '→ '+fmtDay(b,{day:'numeric',month:'short'});
    return '';
  }
  /* Calendrier de période, partagé par les quêtes et les voyages : on touche le premier
     jour, puis un second plus tard pour la fin. `act` préfixe les gestes (qcal, vcal). */
  function rangeCal(a,b,m,act,id,hint){
    var y=m.getFullYear(),mo=m.getMonth(),startDow=(new Date(y,mo,1).getDay()+6)%7,days=new Date(y,mo+1,0).getDate(),today=iso(new Date());
    a=a||'';b=b||'';id=esc(id);
    var h='<div class="cal qcal">'+(hint?'<div class="cal-t">'+hint+'</div>':'')+'<div class="cal-h"><button type="button" class="lnk" data-act="'+act+'-prev" aria-label="Mois précédent">‹</button><b>'+esc(cap(m.toLocaleDateString('fr-FR',{month:'long',year:'numeric'})))+'</b><button type="button" class="lnk" data-act="'+act+'-next" aria-label="Mois suivant">›</button></div><div class="cal-g">';
    ['L','M','M','J','V','S','D'].forEach(function(d){h+='<i>'+d+'</i>'});
    for(var k=0;k<startDow;k++)h+='<span></span>';
    for(var d=1;d<=days;d++){
      var di=y+'-'+pad(mo+1)+'-'+pad(d),c='cd';
      if(di===a)c+=' r0'+(b&&b!==a?'':' only');
      else if(di===b)c+=' r1';
      else if(a&&b&&di>a&&di<b)c+=' rin';
      if(di===today)c+=' today';
      h+='<button type="button" class="'+c+'" data-act="'+act+'-pick" data-id="'+id+'" data-date="'+di+'">'+d+'</button>';
    }
    return h+'</div></div>';
  }
  function qCalHtml(o){return rangeCal(o.qfrom,o.quntil,qCalM,'qcal',o.id)}
  /* Historique d'une routine : les dates où elle a été faite, de la plus récente à la plus
     ancienne, dans la colonne technique. Avant cette version on ne gardait que la dernière
     et la précédente : elles servent de point de départ. */
  var HIST_MAX=180;
  function histOf(r){
    var h=(Array.isArray(r.hist)?r.hist:[]).map(nDate).filter(Boolean);
    if(!h.length)h=[r.lastDone,r.prevDone].map(nDate).filter(Boolean);
    var seen={},out=[];
    h.sort().reverse().forEach(function(d){if(!seen[d]){seen[d]=1;out.push(d)}});
    return out.slice(0,HIST_MAX);
  }
  function histStat(h){
    if(!h.length)return '';
    var n=h.length,txt=n+' fois';
    if(n>=3){var span=Math.round((parse(h[0])-parse(h[n-1]))/864e5),avg=Math.round(span/(n-1));
      if(avg>0)txt+=' · tous les '+avg+' jour'+(avg>1?'s':'')+' en moyenne'}
    return txt;
  }
  function histCal(r){
    var h=histOf(r),on={};h.forEach(function(d){on[d]=1});
    var m=histM,y=m.getFullYear(),mo=m.getMonth();
    var startDow=(new Date(y,mo,1).getDay()+6)%7,days=new Date(y,mo+1,0).getDate(),today=iso(new Date());
    var nowM=new Date(),isLast=(y>nowM.getFullYear()||(y===nowM.getFullYear()&&mo>=nowM.getMonth()));
    var out='<div class="cal hcal"><div class="cal-h"><button type="button" class="lnk" data-act="hist-prev" aria-label="Mois précédent">‹</button><b>'+esc(cap(m.toLocaleDateString('fr-FR',{month:'long',year:'numeric'})))+'</b><button type="button" class="lnk" data-act="hist-next" aria-label="Mois suivant"'+(isLast?' disabled':'')+'>›</button></div><div class="cal-g">';
    ['L','M','M','J','V','S','D'].forEach(function(d){out+='<i>'+d+'</i>'});
    for(var k=0;k<startDow;k++)out+='<span></span>';
    for(var d=1;d<=days;d++){
      var di=y+'-'+pad(mo+1)+'-'+pad(d);
      out+='<button type="button" class="cd'+(on[di]?' sel':'')+(di===today?' today':'')+'" data-act="hist-pick" data-id="'+esc(r.id)+'" data-date="'+di+'"'+(di>today?' disabled':'')+' aria-pressed="'+!!on[di]+'" aria-label="'+esc(fmtDay(di,{weekday:'long',day:'numeric',month:'long'}))+(on[di]?' : fait':'')+'">'+d+'</button>';
    }
    return out+'</div></div>';
  }
  function histPage(r){
    var h=histOf(r),st=histStat(h);
    return '<div class="panel qpage hpage">'+
      '<header class="qp-head"><button class="sheet-x" type="button" data-act="hist-close" aria-label="Retour">‹</button><span class="qp-tt">Historique</span></header>'+
      '<section class="qp-box"><div class="hp-t"><span class="em" aria-hidden="true">'+esc(r.emoji||'🔁')+'</span><b>'+esc(r.title)+'</b></div>'+
      (st?'<div class="hp-s">'+esc(st)+'</div>':'')+
      histCal(r)+'</section></div>';
  }

  function everyDays(r){var n=Number(r.everyN);if(!(n>0))return 0;return r.everyUnit==='sem'?n*7:n}
  var iconOpen=false;
  var AUTO=[[/vin|biere|apero|cocktail|cidre/,'🍷'],[/noel|sapin/,'🎄'],[/cadeau|anniv|surprise|fete/,'🎁'],[/kimchi|chou|cuisin|recette|repas|gateau|pizza|soupe|manger|diner|dejeuner|four\b/,'🍳'],[/joint|bricol|repar|perceu|visser|monter|plomb|robinet|serrure|colle/,'🔧'],[/peintur|peindre|deco|cadre|tableau|mur\b/,'🎨'],[/douche|bain|toilett/,'🛁'],[/linge|lessive|drap/,'🧺'],[/menage|nettoy|aspir|vitre|poussiere|balai|serpill/,'🧹'],[/plante|arros|rempot|jardin|fleur|monstera|lierre|pachira/,'🪴'],[/medic|veto|croquette|promen|laisse|chien|chat\b/,'💊'],[/brita|filtre|eau\b/,'💧'],[/voyage|vacances|vol\b|avion|week-?end|billet|hotel|train/,'✈️'],[/livre|lire|roman|bd\b/,'📚'],[/film|serie|cine|netflix/,'🎬'],[/musique|concert|guitare|piano/,'🎵'],[/sport|courir|gym|velo|yoga|piscine/,'🏃'],[/casque|ecouteur|enceinte|audio/,'🎧'],[/telephone|iphone|portable/,'📱'],[/ordi|clavier|ecran|souris|laptop/,'💻'],[/chaussure|basket|botte/,'👟'],[/pull|veste|manteau|robe|chemise|pantalon|vetement/,'👕'],[/canape|meuble|lampe|etagere|table|chaise|lit\b|armoire/,'🛋️'],[/impot|admin|facture|dossier|assurance|banque|papier|contrat/,'🗂️'],[/docteur|medecin|dentiste|rdv|sante|ordonnance/,'🩺'],[/voiture|garage|permis|pneu/,'🚗'],[/course|supermarche/,'🛒'],[/photo|album/,'📷'],[/jeu\b|jeux|console|switch|jouer/,'🎮'],[/ranger|tri\b|trier|rangement|cave|grenier/,'📦']];
  function autoEmoji(t){var n=nrm(t);for(var i=0;i<AUTO.length;i++)if(AUTO[i][0].test(n))return AUTO[i][1];return '✨'}
  function iconField(emoji,fieldAttr,title,place,pickAct,list,cur){
    return '<div class="ifield"><button type="button" class="ibtn'+(iconOpen?' open':'')+'" data-act="icon-toggle" aria-label="Choisir l\'icône" title="Icône">'+esc(emoji||'🙂')+'</button><input class="in" maxlength="80" '+fieldAttr+' value="'+esc(title)+'" placeholder="'+place+'" aria-label="Titre"></div>'+
      (iconOpen?'<div class="emos pop">'+list.map(function(e){return '<button type="button" class="emo'+(cur===e?' on':'')+'" '+pickAct+' data-e="'+e+'" data-v="'+e+'" aria-label="Icône '+e+'">'+e+'</button>'}).join('')+'</div>':'');
  }
  var QEMO=['🔧','🍷','🥬','🎁','🏠','🪴','🧹','🎨','📦','🛒','✈️','🎄','🍳','📚','🛠️','🎉'];
  var EMO=['🛁','💊','🦴','🐕','🪴','🌿','💧','🚿','🧹','🧺','🍽️','🗑️','🔧','🧴'];
  /* Pause : une tâche « en pause » disparaît des listes À faire jusqu'à la date snoozeUntil (stockée dans _t) */
  function snoozed(r){return !!r.snoozeUntil&&r.snoozeUntil>iso(new Date())}
  function snzDate(r){var m=String(r.snoozeUntil||'').match(/^\d{4}-(\d\d)-(\d\d)$/);return m?m[2]+'/'+m[1]:''}
  function isDue(x){return !x.r.grp&&!snoozed(x.r)&&(x.st.c==='r'||x.st.c==='o')}
  function careState(r){
    var has=!!r.lastDone, d=has?-diff(r.lastDone):null, c='n', txt='À renseigner';
    if(has){
      txt=d<=0?"Aujourd'hui":d===1?'Hier':(d>=14&&d%7===0)?'Il y a '+(d/7)+' semaines':'Il y a '+d+' jours';
      var g=Number(r.green),o=Number(r.orange),ev=everyDays(r);if(ev>0){o=ev;g=ev-(ev>=14?3:ev>=5?2:1)}
      /* g=0 est valable : « tous les 1 jour » est à jour le jour même (d=0) et à faire dès le lendemain (d=1) */
      if(g>0||ev>0){c=d<=g?'g':(o>0&&d<=o)?'o':(o>0?'r':'g')}
    }else if(everyDays(r)>0){c='o';txt=''} /* un rappel est réglé mais la tâche n'a jamais été faite : elle est à faire, sans rien afficher */
    if(r.forceColor&&/^[gorn]$/.test(r.forceColor))c=r.forceColor;
    if(r.customText)txt=String(r.customText).replace(/^\S+ (il y a)/i,function(){return 'Il y a'});
    return {c:c,txt:txt,snz:snoozed(r)};
  }
  /* Règle unique : le rond = marquer comme fait (ou annuler si fait aujourd'hui), le texte = ouvrir le détail */
  function careChk(r){var on=r.lastDone===iso(new Date())||careState(r).c==='g'; /* vert = à jour = déjà coché */
    return '<button class="chk care-chk'+(on?' on':'')+'" data-act="care-chk" data-id="'+esc(r.id)+'" aria-pressed="'+on+'" aria-label="'+(r.lastDone===iso(new Date())?'Annuler, pas encore fait : ':on?'À jour, refait aujourd\'hui : ':'Fait aujourd\'hui : ')+esc(r.title)+'">'+CHECK+'</button>'}
  function careToggle(id){var r=find('routines',id);if(!r)return;
    if(r.lastDone===iso(new Date())&&r.hasPrev){undoDate(id);toastMsg('Remis comme avant');return}
    var before=dueList().length;var pv=snap('routines',id,['hist','lastDone','hasPrev','prevDone','prevForce','prevCustom','forceColor','customText','snoozeUntil']);setDate(id,iso(new Date()));offerUndo('routines',id,pv,'Marqué comme fait ✓');if(before>0&&!dueList().length)celebrate()}
  function careRow(r){
    var st=careState(r);
    return '<div class="row '+st.c+(st.snz?' snz':'')+' care" role="button" tabindex="0" aria-haspopup="dialog" data-act="care-open" data-id="'+esc(r.id)+'">'+careChk(r)+
      (r.emoji?'<span class="em" aria-hidden="true">'+esc(r.emoji)+'</span>':'<span class="dot"></span>')+
      '<div class="main"><span class="t">'+esc(r.title)+'</span><span class="sub">'+esc(st.txt)+'</span>'+(st.snz?'<span class="sub snzl">💤 En pause jusqu\'au '+snzDate(r)+'</span>':'')+'</div></div>';
  }
  var snzOther=false; /* champ « Autre… » de la pause ouvert ? */
  function snoozeHtml(r){
    var id=esc(r.id);
    if(snoozed(r))return '<div class="lab">Pause</div><div class="snzon"><span>💤 En pause jusqu\'au <b>'+snzDate(r)+'</b></span><button type="button" class="btn snzgo" data-act="snooze-clear" data-id="'+id+'">Reprendre</button></div>';
    return '<div class="lab">Pause</div><div class="snzchips">'+
      [[1,'1 jour'],[7,'1 semaine'],[30,'1 mois']].map(function(x){return '<button type="button" class="snzc" data-act="snooze" data-n="'+x[0]+'" data-id="'+id+'">'+x[1]+'</button>'}).join('')+
      '<button type="button" class="snzc ghost" data-act="snz-other" data-id="'+id+'" aria-expanded="'+snzOther+'">Autre…</button></div>'+
      (snzOther?'<div class="thr snzrow">Pendant <input class="in" type="number" min="1" max="365" inputmode="numeric" data-snzn value="10" aria-label="Nombre de jours de pause"> jours <button type="button" class="btn snzgo" data-act="snooze" data-id="'+id+'">OK</button></div>':'');
  }
  function panelHtml(r){
    var st=careState(r),un=r.everyUnit==='sem'?'sem':'j';
    return '<div class="panel" data-id="'+esc(r.id)+'">'+
      iconField(r.emoji,'data-field="name"',r.title,'Titre','data-act="pick-emoji" data-id="'+esc(r.id)+'"',EMO,r.emoji)+
      (r.lastDone&&r.lastDone!==iso(new Date())?'<div class="pstate">'+esc(st.txt)+'</div>':'')+
      (r.lastDone===iso(new Date())?'<button class="btn ghost donetoday" data-act="care-chk" data-id="'+esc(r.id)+'">✓ Fait aujourd\'hui</button>':'<button class="bigdone" data-act="done-today" data-id="'+esc(r.id)+'">✓ FAIT</button>')+
      '<div class="plinks"><button class="lnk" data-act="hist-open" data-id="'+esc(r.id)+'">📅 Historique</button>'+(r.hasPrev?'<button class="lnk" data-act="undo" data-id="'+esc(r.id)+'">'+UNDO+'Annuler</button>':'')+'</div>'+
      '<hr class="sep">'+
      '<div class="lab">Rappel</div>'+
      '<div class="thr">Tous les <input class="in" type="number" min="1" max="999" data-field="everyN" value="'+esc(r.everyN||'')+'" aria-label="Fréquence"> <select class="in" data-field="everyUnit" aria-label="Unité"><option value="j"'+(un==='j'?' selected':'')+'>jours</option><option value="sem"'+(un==='sem'?' selected':'')+'>semaines</option></select></div>'+
      '<hr class="sep">'+
      snoozeHtml(r)+
      '<div class="prow"><button class="lnk del" data-act="del" data-id="'+esc(r.id)+'">Supprimer</button><button class="btn valid" data-act="sheet-close">Valider</button></div></div>';
  }
  /* La fiche est redessinée souvent (sauvegarde, rafraîchissement…). Si le contenu est identique,
     on ne remplace rien : sinon le DOM change sous le doigt et le tout premier appui est perdu. */
  var sheetGuard=false,sheetPressed=false,vPressed=false;
  function guardSheet(){
    if(sheetGuard)return;var el=$('sheet');if(!el||!Object.getOwnPropertyDescriptor)return;
    var d=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');if(!d||!d.set)return;
    try{Object.defineProperty(el,'innerHTML',{configurable:true,get:function(){return d.get.call(this)},
      set:function(v){if(this._lastHTML===v)return;this._lastHTML=v;d.set.call(this,v)}});sheetGuard=true}catch(e){}
  }
  function renderSheet(soft){
    var sh=$('sheet');if(!sh)return;guardSheet();
    /* un doigt est posé sur la fiche : on ne la reconstruit pas sous lui, l'appui serait perdu */
    if(soft&&sheetPressed)return;
    if(!(projId&&!openId&&!grpEdit&&!evEdit&&!agOpen&&!bilPop&&!tplMgr&&!tplEdit&&!tEdit&&!wishOpen&&!impOpen))sh.classList.remove('pagemode');
    if(soft&&(wishOpen||evEdit||tEdit||tplMgr||tplEdit||bilPop||agOpen||grpEdit||impOpen))return;
    var ae=document.activeElement,refocus=false;
    if(ae&&(ae.tagName==='INPUT'||ae.tagName==='TEXTAREA')&&sh.contains(ae)){
      if(soft&&ae.value)return;
      refocus=ae.hasAttribute('data-stepinput');
    }
    if(grpEdit){sh.innerHTML='<div class="sheet-bg" data-act="sheet-close"></div><div class="sheet-card" role="dialog" aria-modal="true" aria-label="Routine"><button class="sheet-x" data-act="sheet-close" aria-label="Fermer">×</button><div class="panel"><div class="pj-title">'+(grpEdit.id==='new'?'Nouvelle routine':'Modifier la routine')+'</div>'+
      iconField(grpEdit.emoji,'data-grp="name"',grpEdit.name,'Vélo, Voiture, Potager…','data-act="grp-emo"',GEMO,grpEdit.emoji)+
      '<div class="prow">'+(grpEdit.id==='new'?'':'<button class="lnk del" data-act="grp-del">Supprimer</button>')+'<button class="btn valid" data-act="grp-save">Valider</button></div></div></div>';
      sh.hidden=false;var gqi=sh.querySelector('[data-grp]');if(gqi&&grpEdit.id==='new')gqi.focus();return}
    if(evPick&&!evEdit){sh.innerHTML='<div class="sheet-bg" data-act="sheet-close"></div><div class="sheet-card" role="dialog" aria-modal="true" aria-label="Lier à l\'agenda"><button class="sheet-x" data-act="sheet-close" aria-label="Fermer">\u00d7</button>'+evPickPanel()+'</div>';sh.hidden=false;return}
    if(evEdit){sh.innerHTML='<div class="sheet-bg" data-act="sheet-close"></div><div class="sheet-card" role="dialog" aria-modal="true" aria-label="Événement"><button class="sheet-x" data-act="sheet-close" aria-label="Fermer">×</button>'+evPanel()+'</div>';sh.hidden=false;var ei=sh.querySelector('[data-evn]');if(ei){ei.focus();ei.select()}return}
    if(agOpen&&!evEdit){sh.innerHTML='<div class="sheet-bg" data-act="sheet-close"></div><div class="sheet-card wide" role="dialog" aria-modal="true" aria-label="Agenda"><button class="sheet-x" data-act="sheet-close" aria-label="Fermer">×</button>'+agendaPanel()+'</div>';sh.hidden=false;return}
    if(impOpen){sh.innerHTML='<div class="sheet-bg" data-act="sheet-close"></div><div class="sheet-card" role="dialog" aria-modal="true" aria-label="Billet"><button class="sheet-x" data-act="sheet-close" aria-label="Fermer">\u00d7</button>'+impPanel()+'</div>';sh.hidden=false;return}
    if(bilPop){sh.innerHTML='<div class="sheet-bg" data-act="sheet-close"></div><div class="sheet-card" role="dialog" aria-modal="true" aria-label="Billets"><button class="sheet-x" data-act="sheet-close" aria-label="Fermer">×</button>'+bilPanel()+'</div>';sh.hidden=false;return}
    if(tplMgr||tplEdit){sh.innerHTML='<div class="sheet-bg" data-act="sheet-close"></div><div class="sheet-card wide" role="dialog" aria-modal="true" aria-label="Listes types"><button class="sheet-x" data-act="sheet-close" aria-label="Fermer">×</button>'+tplPanel()+'</div>';sh.hidden=false;return}
    if(tEdit){sh.innerHTML='<div class="sheet-bg" data-act="sheet-close"></div><div class="sheet-card wide" role="dialog" aria-modal="true" aria-label="'+esc(VT[tEdit.type]||'Voyage')+'"><button class="sheet-x" data-act="sheet-close" aria-label="Fermer">×</button>'+tPanel()+'</div>';sh.hidden=false;return}
    if(wishOpen){sh.innerHTML='<div class="sheet-bg" data-act="sheet-close"></div><div class="sheet-card wide" role="dialog" aria-modal="true" aria-label="Envie"><button class="sheet-x" data-act="sheet-close" aria-label="Fermer">×</button>'+wishPanel()+'</div>';sh.hidden=false;return}
    var r=openId?find('routines',openId):null,pj=projId?find('projects',projId):null;
    if(histFor){var hr=find('routines',histFor);
      if(hr){sh.classList.add('pagemode');sh.innerHTML='<div class="sheet-card page" role="dialog" aria-modal="true" aria-label="Historique">'+histPage(hr)+'</div>';sh.hidden=false;return}
      histFor=null}
    if(!r&&!pj){sh.hidden=true;sh.innerHTML='';return}
    var lbl=r?r.title:pj.title;
    sh.classList.toggle('pagemode',!r);
    sh.innerHTML=r?'<div class="sheet-bg" data-act="sheet-close"></div><div class="sheet-card" role="dialog" aria-modal="true" aria-label="'+esc(lbl)+'"><button class="sheet-x" data-act="sheet-close" aria-label="Fermer">×</button>'+panelHtml(r)+'</div>'
      :'<div class="sheet-card page" role="dialog" aria-modal="true" aria-label="'+esc(lbl)+'">'+projPanel(pj)+'</div>';
    sh.hidden=false;
    if(refocus){var si=sh.querySelector('[data-stepinput]');if(si)si.focus()}
  }

  var PL={
    monstera:'<path d="M50 118V70" stroke="#5E9B6B" stroke-width="3"/><path d="M50 72C28 70 14 52 20 30c18-2 34 10 30 42z" fill="#7DBB86"/><path d="M50 78C74 78 88 58 80 36c-20 0-34 14-30 42z" fill="#5FA56C"/><path d="M50 60C40 48 42 32 52 20c10 12 8 28-2 40z" fill="#8CCB95"/><path d="M26 44l12 8M34 36l10 10M70 48l-12 8M74 40l-12 8" stroke="#E8F6EA" stroke-width="3" stroke-linecap="round"/>',
    lierre:'<path d="M20 0C30 30 14 50 34 70S70 90 60 118" stroke="#5E9B6B" stroke-width="2.5" fill="none"/><g fill="#7DBB86"><path d="M20 20l14-4-4 14z"/><path d="M30 52l-16 2 8 12z"/><path d="M42 70l16-6-2 16z"/><path d="M62 90l-14 2 6 14z"/><path d="M52 28l14 6-12 8z"/><path d="M70 62l12 4-10 10z"/></g><g fill="#5FA56C"><path d="M24 36l12 2-6 12z"/><path d="M46 52l-14 4 10 8z"/><path d="M58 100l14-2-6 14z"/></g>',
    pachira:'<path d="M50 118V56" stroke="#9A7B5E" stroke-width="5" stroke-linecap="round"/><g fill="#7DBB86"><ellipse cx="50" cy="26" rx="6" ry="18"/><ellipse cx="32" cy="34" rx="6" ry="17" transform="rotate(-45 32 34)"/><ellipse cx="68" cy="34" rx="6" ry="17" transform="rotate(45 68 34)"/></g><g fill="#5FA56C"><ellipse cx="22" cy="52" rx="5" ry="15" transform="rotate(-70 22 52)"/><ellipse cx="78" cy="52" rx="5" ry="15" transform="rotate(70 78 52)"/><ellipse cx="42" cy="46" rx="5" ry="15" transform="rotate(-25 42 46)"/><ellipse cx="58" cy="46" rx="5" ry="15" transform="rotate(25 58 46)"/></g>',
    autre:'<path d="M50 118V60" stroke="#5E9B6B" stroke-width="3"/><g fill="#7DBB86"><ellipse cx="34" cy="50" rx="10" ry="18" transform="rotate(-35 34 50)"/><ellipse cx="66" cy="50" rx="10" ry="18" transform="rotate(35 66 50)"/><ellipse cx="50" cy="34" rx="9" ry="20"/></g>'
  };
  function plantArt(r){var t=(r.title||'').toLowerCase(),k=t.indexOf('monstera')>=0?'monstera':t.indexOf('lierre')>=0?'lierre':t.indexOf('pachira')>=0?'pachira':'autre';
    return '<svg class="pa" viewBox="0 0 100 120" preserveAspectRatio="xMidYMax meet" aria-hidden="true">'+PL[k]+'<path d="M32 104h36l-4 16H36z" fill="#E7B896"/></svg>'}
  function plantTile(r){
    var st=careState(r),lab={g:'Ça va, merci !',o:"J'ai un peu soif…",r:"J'ai soooif !",n:'À renseigner'}[st.c],
      d=(r.lastDone?st.txt:'')+(st.snz?' · 💤 pause jusqu\'au '+snzDate(r):'');
    return '<div class="ptile '+st.c+'" role="button" tabindex="0" aria-haspopup="dialog" data-act="care-open" data-id="'+esc(r.id)+'">'+plantArt(r)+careChk(r)+
      '<div class="pt"><span class="pn">'+esc(r.title)+'</span><span class="ps">'+lab+'</span><span class="pd">'+esc(d||'')+'</span></div></div>';
  }
  function sortCare(a,b){var R={r:0,o:1,n:2,g:3},ca=careState(a).c,cb=careState(b).c;if(R[ca]!==R[cb])return R[ca]-R[cb];var da=a.lastDone||'9999',db_=b.lastDone||'9999';if(da!==db_)return da<db_?-1:1;return (a.createdAt||0)-(b.createdAt||0)}
  /* Sections de routines personnalisées : une ligne « marqueur » (grp dans _t) porte le nom et l'icône */
  function customGroups(){var m={},out=[];
    S.routines.forEach(function(r){if(r.grp&&r.group){var k=nrm(r.group);if(!m[k]){m[k]=1;out.push({id:r.id,name:r.group,emoji:r.emoji||'📦',at:r.createdAt||0})}}});
    S.routines.forEach(function(r){if(!r.grp&&GROUPS.indexOf(r.group)<0&&r.group){var k=nrm(r.group);if(!m[k]){m[k]=1;out.push({id:'orph-'+k,name:r.group,emoji:'📦',at:r.createdAt||0})}}});
    return out.sort(function(a,b){return a.at-b.at})}
  function groupTasks(g){return S.routines.filter(function(r){return !r.grp&&nrm(r.group)===nrm(g)})}
  function renderCare(){
    GROUPS.forEach(function(g){
      var list=S.routines.filter(function(r){return !r.grp&&r.group===g}).sort(sortCare);
      $('l-'+g).innerHTML=list.length?list.map(g==='Plantes'?plantTile:careRow).join(''):empty('routines','Rien ici pour le moment.');
    });
    renderCustomCare();
  }
  function renderCustomCare(){
    var host=$('l-custom');if(!host)return;
    var Gs=customGroups(),sig=JSON.stringify(Gs.map(function(g){return [g.name,g.emoji]}));
    var ae=document.activeElement,typing=ae&&host.contains(ae)&&ae.tagName==='INPUT';
    if(host.getAttribute('data-sig')!==sig&&!typing){host.setAttribute('data-sig',sig);
      host.innerHTML=Gs.map(function(g){return '<section class="card minor cgrp"><div class="ch"><span class="ic lav gic">'+esc(g.emoji)+'</span><h2>'+esc(g.name)+'</h2><button class="mini ghost gedit" data-act="grp-edit" data-id="'+esc(g.id)+'" data-name="'+esc(g.name)+'" data-e="'+esc(g.emoji)+'" aria-label="Modifier cette routine" title="Modifier">✎</button><button class="mini" data-act="care-add" data-group="'+esc(g.name)+'" aria-label="Ajouter une tâche" title="Ajouter">+</button></div>'+
        '<form class="addform care-add" data-group="'+esc(g.name)+'" hidden><input class="in" required maxlength="80" placeholder="Nouvelle tâche" aria-label="Nouvelle tâche"><button class="btn" type="submit">OK</button><button class="btn ghost" type="button" data-act="add-detail" title="Ajouter et compléter les détails" aria-label="Ajouter et compléter les détails"><svg class="ico-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg></button></form>'+
        '<div class="body" data-glist="'+esc(g.name)+'"></div></section>'}).join('')+
        '<button type="button" class="card minor addgrp" data-act="grp-new">+ Nouvelle routine</button>';}
    [].forEach.call(host.querySelectorAll('[data-glist]'),function(el){
      var g=el.getAttribute('data-glist'),list=groupTasks(g).sort(sortCare);
      el.innerHTML=list.length?list.map(careRow).join(''):empty('routines','Rien ici pour le moment.')});
  }
  var grpEdit=null,GEMO=['🚲','🚗','🧽','🏋️','🎮','🧵','🛠️','🧯','📦','🧼','🐱','🎹','🖥️','🌻'];
  /* ---- Onglet « Test » : accueil en raccourcis (une phrase + des tuiles qui ouvrent chaque espace) ---- */
  /* Vue simple (raccourcis) ou détaillée (toutes les cartes) : choix gardé sur chaque appareil */
  var VIEW=lsGet('maison-view');if(VIEW!=='simple'&&VIEW!=='detail')VIEW=matchMedia('(min-width:900px) and (orientation:landscape)').matches?'detail':'simple';
  function setView(v){VIEW=v==='detail'?'detail':'simple';lsSet('maison-view',VIEW);document.body.setAttribute('data-view',VIEW);
    var tg=$('viewtg');if(tg){var toD=VIEW==='simple',lab=toD?'Passer à la vue détaillée':'Passer à la vue simple';tg.setAttribute('aria-label',lab);tg.title=lab;
      tg.setAttribute('data-to',toD?'detail':'simple');tg.innerHTML=(toD?'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>'
        :'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="7" rx="2.5"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>')+'<span>'+(toD?'Détails':'Simple')+'</span>'}
    renderHub();fitTodo();window.scrollTo(0,0)}
  var agOpen=false;
  function agendaPanel(){var nt=$('trip-next'),cl=$('l-cal');
    return '<div class="panel ag"><div class="pj-title">📅 Agenda</div>'+(nt&&!nt.hidden?nt.outerHTML.replace(' id="trip-next"',''):'')+'<div class="ag-list">'+(cl?cl.innerHTML:'')+'</div>'+
      '<div class="prow"><button class="lnk" data-act="ag-detail">Voir la vue détaillée</button><a class="btn ghost" href="https://calendar.google.com/calendar/u/0/r/week" target="_blank" rel="noopener noreferrer" data-close>Google Agenda ↗</a></div></div>'}
  function renderHub(){renderHub3()}
  /* ---- Onglet « Test » : vue simple v2 — une grande carte « Aujourd'hui » (quête, 3 choses, vacances) + un dock de raccourcis ---- */
  /* Les quêtes principales (3 au maximum) ; une période facultative limite leur présence sur l'accueil */
  function qStarted(o){return !o.qfrom||iso(new Date())>=o.qfrom}
  function qExpired(o){return !!(o.quntil&&iso(new Date())>o.quntil)}
  function qPeriod(o){if(o.qfrom&&!qStarted(o))return '⏳ à partir du '+fmtDay(o.qfrom);if(o.quntil&&!qExpired(o))return '📅 jusqu\'au '+fmtDay(o.quntil);return ''}
  function qPaused(o){return !!o.paused}
  /* mise de côté : en pause, ou dont la date de début n'est pas encore arrivée */
  function qIdle(o){return qPaused(o)||!qStarted(o)}
  function mains3(){return S.projects.filter(function(p){return p.main&&p.status!=='done'&&!qPaused(p)&&qStarted(p)&&!qExpired(p)}).slice(0,3)}
  function dueList(){var R={r:0,o:1};return S.routines.map(function(r){return {r:r,st:careState(r)}}).filter(isDue).sort(function(a,b){return R[a.st.c]-R[b.st.c]})}
  /* Kimchi réagit au moment, à la météo et au voyage — pas aux choses à faire (elles sont juste en dessous) */
  /* Vue simple : une carte « Aujourd'hui » (prochainement, à faire, quête principale, vacances) + 6 raccourcis */
  /* ---- Onglet Test : accueil « scène » — Kimchi dans un décor qui suit l'heure et la météo, une jauge arc-en-ciel, puis 4 lignes ---- */
  function sceneMood(){var h=new Date().getHours(),c=W&&W.cond,night=W?W.isDay===false:(h>=20||h<7);
    if(c==='rain'||c==='storm')return night?'night rain':'rain';if(c==='snow')return 'snow';
    if(night)return 'night';if(c==='cloudy'||c==='fog')return 'grey';if(h>=18)return 'dusk';return 'day'}
  /* Décor de la carte : soleil, nuages, pluie, neige ou étoiles selon la météo, et une colline pour Kimchi */
  function sceneDeco(mood){var d='';
    if(/night/.test(mood))d+='<circle cx="292" cy="40" r="15" fill="#FFF3C4"/><circle cx="299" cy="35" r="13" fill="#5A4BA8"/><g fill="#fff" opacity=".85"><circle cx="190" cy="26" r="1.6"/><circle cx="230" cy="58" r="1.2"/><circle cx="330" cy="76" r="1.4"/><circle cx="160" cy="70" r="1.1"/></g>';
    else if(mood==='day')d+='<circle cx="300" cy="44" r="26" fill="#FFD36E"/><circle cx="300" cy="44" r="38" fill="#FFD36E" opacity=".25"/>';
    else if(mood==='dusk')d+='<circle cx="300" cy="80" r="26" fill="#FFB27A" opacity=".9"/>';
    if(/rain|grey|snow/.test(mood)||mood==='day')d+='<g fill="#fff" opacity="'+(mood==='day'?'.85':'.95')+'"><ellipse cx="225" cy="52" rx="34" ry="13"/><ellipse cx="248" cy="44" rx="22" ry="14"/>'+(mood==='day'?'':'<ellipse cx="320" cy="70" rx="30" ry="12"/><ellipse cx="300" cy="64" rx="18" ry="11"/>')+'</g>';
    if(/rain/.test(mood))d+='<g stroke="#8FB4E8" stroke-width="2.4" stroke-linecap="round" class="sc-rain"><path d="M215 72l-4 10M235 74l-4 10M255 70l-4 10M305 86l-4 10M325 88l-4 10"/></g>';
    if(mood==='snow')d+='<g fill="#fff" class="sc-rain"><circle cx="215" cy="80" r="2.5"/><circle cx="240" cy="86" r="2.5"/><circle cx="300" cy="92" r="2.5"/><circle cx="322" cy="84" r="2.5"/></g>';
    d+='<ellipse cx="290" cy="232" rx="150" ry="46" fill="'+(/night/.test(mood)?'#3B3374':mood==='snow'?'#F4F6FB':'#BFE8C9')+'"/>';
    return '<svg class="sc-svg" viewBox="0 0 360 230" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">'+d+'</svg>'}
  function renderHub3(){var el=$('hub3');if(!el||TAB!=='home'||VIEW!=='simple')return;
    var due=dueList(),td=iso(new Date()),done=S.routines.filter(function(r){return r.lastDone===td}).length,nt=nextTrip(),ts=nt&&tripState(nt),mood=sceneMood();
    var hr=new Date().getHours(),c=W&&W.cond,night=/night/.test(mood);
    /* Une seule phrase, sur la météo */
    var title=!W?'Kimchi regarde le ciel…':c==='storm'?'Orage dehors, on reste au chaud ⛈️':c==='rain'?'Il pleut, parfait pour rester au chaud ☔':c==='snow'?'Il neige ! Kimchi colle son nez à la vitre ❄️':c==='fog'?'Brouillard, tout est tout doux 🌫️':night?'Nuit calme, Kimchi dort 🌙':c==='cloudy'?'Ciel gris, Kimchi fait la sieste ☁️':hr>=18?'Belle fin de journée 🌇':c==='partly'?'Quelques éclaircies, Kimchi est de bonne humeur 🌤️':'Grand soleil, Kimchi est ravie ☀️';
    var t=function(n){return Math.round(n)+'°'};
    var wx=W&&typeof W.temp==='number'?'<div class="sc-wx"><span class="sc-wic">'+wIcon(W.cond,W.isDay)+'</span><span class="sc-temp">'+t(W.temp)+'</span><span class="sc-wl"><b>'+esc(W.label||'')+'</b>'+esc(W.city||'')+(typeof W.low==='number'?' · '+t(W.low)+' / '+t(W.high):'')+'</span></div>':'';
    var h='<section class="scene '+mood+'">'+sceneDeco(mood)+wx+'<div class="sc-txt"><h2>'+esc(title)+'</h2></div><img class="sc-k" src="assets/kimchi-anim.svg" alt="Kimchi"></section>';
    /* En ce moment : prochain événement, missions maison, quête principale, voyage */
    var rows='';
    mains3().forEach(function(m){var ss=m.steps||[],dn=ss.filter(function(x){return x.done}).length,id=esc(m.id);
      rows+='<div class="sc-card"><button class="sc-row in" data-act="hub-go" data-v="quetes"><span class="sc-ic">'+esc(m.emoji||'✨')+'</span><span class="sc-m"><span class="sc-t">'+esc(m.title)+'</span><span class="sc-s">Quête principale'+(ss.length?' · '+dn+'/'+ss.length:'')+'</span>'+(ss.length?'<span class="sc-bar"><i style="width:'+Math.round(dn/ss.length*100)+'%"></i></span>':'')+'</span><span class="sc-go" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6"/></svg></span></button>'+
        (ss.length?'<ul class="sc-list">'+ss.map(function(x,i){return '<li class="tq-step'+(x.done?' done':'')+'"><button class="chk" data-act="ps" data-id="'+id+'" data-i="'+i+'" aria-label="'+(x.done?'Décocher : ':'Terminer : ')+esc(x.t)+'">'+CHECK+'</button><button class="tq-st" data-act="proj-open" data-id="'+id+'">'+esc(x.t)+'</button></li>'}).join('')+'</ul>':'')+'</div>'});
    var qH=rows;rows='';
    if(cal.status==='ok'){var now=new Date(),e=cal.events.filter(function(x){return x&&HID.indexOf(x.id)<0}).map(function(x){return {e:x,i:evInfo(x)}}).filter(function(x){return x.i&&x.i.n>=0&&(x.i.n>0||x.i.allDay||x.i.d>now)})[0];
      if(e)rows+='<button class="sc-ev" data-act="hub-go" data-v="agenda"><span class="k2-evd"><b>'+e.i.d.getDate()+'</b>'+esc(e.i.d.toLocaleDateString('fr-FR',{month:'short'}).replace('.',''))+'</span><span class="k2-evm"><span class="k2-evt">'+esc(EVN[e.e.id]||e.e.summary||'Événement')+'</span><span class="k2-evs">'+esc(cap(e.i.n===0?"aujourd'hui":e.i.n===1?'demain':e.i.d.toLocaleDateString('fr-FR',{weekday:'long'})))+(e.i.allDay?'':' · '+e.i.d.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}))+'</span></span></button>'}
    var evH=rows;rows='';
    if(nt){var da=departAt(nt),cd=ts.k==='now'?'<span class="k2-now">🌴 En vacances · jour '+ts.day+' sur '+ts.tot+'</span>':ts.n===0?'<span class="k2-now">🎉 C\'est aujourd\'hui !</span>':da?'<span class="flap" role="timer" data-cd="'+da.d.getTime()+'">'+flapInner(da.d-Date.now())+'</span>':'<span class="k2-now">J-'+ts.n+'</span>';
      rows+='<button class="sc-trip" data-act="hub-go" data-v="voyage"><span class="sc-tl">'+esc(tEmo(nt)+' '+nt.title)+(ts.k==='soon'&&ts.n>0?' dans':'')+'</span>'+cd+'</button>'}
    var trH=rows;rows='';
    var mdn=S.routines.filter(function(r){return r.lastDone===iso(new Date())}).length;
    rows+='<div class="sc-card"><button class="sc-row in" data-act="hub-go" data-v="todo"><span class="sc-ic">🧹'+(due.length?'<b class="sc-badge">'+due.length+'</b>':'')+'</span><span class="sc-m"><span class="sc-t">Missions maison</span>'+(mdn?'<span class="sc-s sc-win"><span class="sc-paws" aria-hidden="true">'+new Array(Math.min(mdn,5)+1).join('🐾')+'</span>'+mdn+(mdn>1?' faites':' faite')+' aujourd\'hui, bravo !</span>':due.length?'<span class="sc-s">'+due.length+(due.length>1?' petites choses':' petite chose')+', quand tu veux</span>':'')+'</span><span class="sc-go" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6"/></svg></span></button>'+
      (due.length?'<ul class="sc-list">'+due.map(function(x){var r=x.r;return '<li class="sc-mi">'+careChk(r)+'<button class="tq-st" data-act="care-open" data-id="'+esc(r.id)+'">'+(r.emoji?esc(r.emoji)+' ':'')+esc(r.title)+'</button></li>'}).join('')+'</ul>':'<p class="sc-ok">Tout est fait ✨</p>')+'</div>';
    /* Ordre par défaut : agenda, missions maison, quête principale, vacances ; la semaine du
       départ et pendant le voyage, les vacances remontent sous l'agenda. Dès que Victor a rangé
       l'accueil lui-même (appui long), c'est son ordre qui compte : on ne déplace plus rien. */
    var trUp=ts&&(ts.k==='now'||(ts.k==='soon'&&ts.n<=7)),B={ev:evH,care:rows,quest:qH,trip:trH};
    rows=(homeOrd()||(trUp?['ev','trip','care','quest']:HOME_DEF)).map(function(k){
      return B[k]?'<div class="hbk" data-hb="'+k+'">'+B[k]+'</div>':''}).join('');
    h+='<div class="sc-sec">En ce moment</div><div class="sc-rows">'+rows+'</div>';
    /* n'apparaît qu'une fois l'accueil rangé à la main : rien à montrer tant qu'il n'y a rien à défaire */
    if(homeOrd())h+='<button class="hreset" type="button" data-act="home-reset">Remettre l\'ordre d\'origine</button>';
    h+='<button class="viewbot" type="button" data-act="view-toggle">Passer à la vue détaillée</button>';
    el.innerHTML=h}
  /* Ranger l'accueil soi-même : appui long sur un bloc puis glisser, comme la liste de courses.
     L'ordre reste sur l'appareil (chacun range son écran), dans `maison-home-ord`. */
  var HOME_DEF=['ev','care','quest','trip'],LS_HORD='maison-home-ord';
  function homeOrd(){var t=(lsGet(LS_HORD)||'').split(',');
    var a=t.filter(function(k,i){return HOME_DEF.indexOf(k)>=0&&t.indexOf(k)===i});
    if(!a.length)return null;
    HOME_DEF.forEach(function(k){if(a.indexOf(k)<0)a.push(k)});return a}
  var hDrag=null,hNoClick=0;
  (function(){
    var pend=null,HOLD=350;
    function begin(b,y){var list=b.parentElement,r=b.getBoundingClientRect();
      hDrag={b:b,list:list,y:y,y0:y,top0:r.top,sc:scrollerOf(b),raf:0};
      b.classList.add('hdrag');list.classList.add('hdragging');
      try{if(navigator.vibrate)navigator.vibrate(12)}catch(e){}
      var sel=window.getSelection&&window.getSelection();if(sel&&sel.removeAllRanges)sel.removeAllRanges();
      frame()}
    function frame(){
      if(!hDrag)return;var d=hDrag,b=d.b,y=d.y;
      var vh=window.innerHeight,sp=y<90?-Math.ceil((90-y)/6):y>vh-110?Math.ceil((y-(vh-110))/6):0;
      if(sp){if(d.sc)d.sc.scrollTop+=sp;else window.scrollBy(0,sp);d.top0-=sp}
      var mid,moved=true;
      while(moved){moved=false;
        var nx=b.nextElementSibling,pv=b.previousElementSibling;
        if(nx){var rn=nx.getBoundingClientRect();mid=rn.top+rn.height/2;if(rn.height&&y>mid){d.list.insertBefore(b,nx.nextSibling);moved=true;continue}}
        if(pv){var rp=pv.getBoundingClientRect();mid=rp.top+rp.height/2;if(rp.height&&y<mid){d.list.insertBefore(b,pv);moved=true}}}
      b.style.transform='';var lay=b.getBoundingClientRect().top;
      b.style.transform='translateY('+(d.top0+(y-d.y0)-lay)+'px)';
      d.raf=requestAnimationFrame(frame)}
    function finish(){
      var d=hDrag;if(!d)return;cancelAnimationFrame(d.raf);hDrag=null;hNoClick=Date.now()+500;
      d.b.classList.remove('hdrag');d.list.classList.remove('hdragging');d.b.style.transform='';
      var vis=[].slice.call(d.list.children).map(function(x){return x.getAttribute('data-hb')}).filter(Boolean),i=0;
      /* un bloc absent aujourd'hui (pas d'événement, pas de voyage) garde sa place dans l'ordre */
      var ks=(homeOrd()||HOME_DEF).map(function(k){return vis.indexOf(k)>=0?vis[i++]:k});
      lsSet(LS_HORD,ks.join(','));renderHub3()}
    function cancelPend(){if(pend){clearTimeout(pend.t);pend=null}}
    function start(e,x,y){var b=e.target.closest&&e.target.closest('.hbk');
      if(!b||!b.parentElement||!b.parentElement.classList.contains('sc-rows'))return;
      if(b.parentElement.children.length<2)return;
      cancelPend();pend={b:b,x:x,y:y,t:setTimeout(function(){var p=pend;pend=null;if(p)begin(p.b,p.y)},HOLD)}}
    function move(x,y,e){
      if(hDrag){hDrag.y=y;if(e&&e.cancelable)e.preventDefault();return}
      if(pend&&(Math.abs(x-pend.x)>8||Math.abs(y-pend.y)>8))cancelPend()}
    document.addEventListener('touchstart',function(e){if(e.touches.length!==1){cancelPend();return}var t=e.touches[0];start(e,t.clientX,t.clientY)},{passive:true});
    document.addEventListener('touchmove',function(e){var t=e.touches[0];if(t)move(t.clientX,t.clientY,e)},{passive:false});
    document.addEventListener('touchend',function(){cancelPend();finish()});
    document.addEventListener('touchcancel',function(){cancelPend();finish()});
    document.addEventListener('mousedown',function(e){if(e.button===0)start(e,e.clientX,e.clientY)});
    document.addEventListener('mousemove',function(e){move(e.clientX,e.clientY,e)});
    document.addEventListener('mouseup',function(){cancelPend();finish()});
    document.addEventListener('contextmenu',function(e){if(hDrag||(e.target.closest&&e.target.closest('.sc-rows .hbk')))e.preventDefault()});
    document.addEventListener('click',function(e){if(Date.now()<hNoClick&&e.target.closest&&e.target.closest('.hbk')){e.preventDefault();e.stopPropagation()}},true);
  })();
  /* ---- Onglet Agenda : ce qui va se passer dans les prochains jours et semaines ---- */
  var agSel=null;
  /* ---- Agenda : un calendrier du mois en haut, le jour choisi en dessous ---- */
  var agSel='',agM=null,agView=lsGet('maison-ag-view')||'mois';
  function agAll(){var out=[];
    if(cal.status==='ok')cal.events.forEach(function(e){if(!e||HID.indexOf(e.id)>=0)return;var i=evInfo(e);if(!i)return;
      out.push({iso:iso(i.d),d:i.d,k:i.allDay?'':hm(i.d),t:EVN[e.id]||e.summary||'Sans titre',
        id:e.id,type:'ev',loc:e.location||'',fin:(e.end&&e.end.dateTime)?e.end.dateTime:''})});
    trips().forEach(function(t){var sp=tripSpan(t);if(!sp.s)return;
      out.push({iso:sp.s,d:parse(sp.s),k:hPart(t.start),t:'Départ · '+t.title,em:tEmo(t),id:t.id,type:'trip'});
      if(sp.e&&sp.e!==sp.s)out.push({iso:sp.e,d:parse(sp.e),k:hPart(t.end),t:'Retour · '+t.title,em:'🏠',id:t.id,type:'trip'})});
    out.sort(function(a,b){return a.iso<b.iso?-1:a.iso>b.iso?1:((a.k||'00:00')<(b.k||'00:00')?-1:1)});
    return out}
  function agGrid(items){
    var td=iso(new Date()),sel=agSel||td;
    var base=agM?new Date(agM):parse(sel)||new Date();
    var y=base.getFullYear(),mo=base.getMonth();
    var first=new Date(y,mo,1),dow=(first.getDay()+6)%7;      /* lundi = 0 */
    var start=new Date(y,mo,1-dow);
    var by={};items.forEach(function(x){(by[x.iso]=by[x.iso]||[]).push(x)});
    var weeks=6,sd=parse(sel);
    if(agView==='semaine'){                                   /* une seule ligne : la semaine du jour choisi */
      var wd=(sd.getDay()+6)%7;start=new Date(sd.getFullYear(),sd.getMonth(),sd.getDate()-wd);weeks=1}
    var h='<div class="agc-h"><button class="agc-nav" data-act="ag-prev" aria-label="Avant">‹</button>'+
      '<b>'+esc(cap(base.toLocaleDateString('fr-FR',{month:'long',year:'numeric'})))+'</b>'+
      '<button class="agc-nav" data-act="ag-next" aria-label="Après">›</button></div>'+
      '<div class="agc-d" aria-hidden="true"><span>L</span><span>M</span><span>M</span><span>J</span><span>V</span><span>S</span><span>D</span></div><div class="agc-g">';
    for(var i=0;i<weeks*7;i++){
      var d=new Date(start.getFullYear(),start.getMonth(),start.getDate()+i),ds=iso(d);
      var L=by[ds]||[],off=agView==='mois'&&d.getMonth()!==mo;
      h+='<button class="agc-c'+(off?' off':'')+(ds===td?' td':'')+(ds===sel?' sel':'')+'" data-act="ag-day" data-v="'+ds+'"'+
        (L.length?' aria-label="'+esc(fmtDay(ds,{weekday:'long',day:'numeric',month:'long'}))+' : '+L.length+'"':'')+'>'+
        '<i>'+d.getDate()+'</i><u>'+L.slice(0,3).map(function(x){return '<s class="'+(x.type==='trip'?'tr':'ev')+'"></s>'}).join('')+'</u></button>'}
    return '<div class="agcal">'+h+'</div>'+
      '<div class="agc-sw"><button class="'+(agView==='mois'?'on':'')+'" data-act="ag-view" data-v="mois">Vue mois</button>'+
      '<button class="'+(agView==='semaine'?'on':'')+'" data-act="ag-view" data-v="semaine">Vue semaine</button></div>'}
  function agCard(x){
    var meta='<span class="agx-m">';
    if(x.k){meta+='<span>🕐 '+esc(x.k)+(x.fin&&!isNaN(new Date(x.fin))?' → '+esc(hm(new Date(x.fin))):'')+'</span>'}
    else meta+='<span>🕐 Toute la journée</span>';
    if(x.loc)meta+='<span>📍 '+esc(x.loc)+'</span>';
    meta+='</span>';
    if(x.type==='trip')return '<button class="agx trip" data-act="trip-open" data-id="'+esc(x.id)+'"><span class="agx-r" aria-hidden="true">'+esc(x.em||'🚆')+'</span><span class="agx-b"><b>'+esc(x.t)+'</b>'+meta+'</span></button>';
    return '<div class="agx" role="button" tabindex="0" data-act="ev-edit" data-id="'+esc(x.id)+'"><span class="agx-r ring" aria-hidden="true"></span><span class="agx-b"><b>'+esc(x.t)+'</b>'+meta+'</span>'+
      '<button class="evx" data-act="ev-hide" data-id="'+esc(x.id)+'" aria-label="Masquer" title="Masquer">×</button></div>'}
  function renderAgenda(){var el=$('agtab');if(!el||TAB!=='agenda')return;
    var items=agAll(),td=iso(new Date()),sel=agSel||td;
    var day=items.filter(function(x){return x.iso===sel});
    var body='<div class="agc-day"><h3>'+esc(cap(fmtDay(sel,{weekday:'long',day:'numeric',month:'long'})))+(sel===td?' · aujourd\'hui':'')+'</h3>'+
      (day.length?day.map(agCard).join(''):'<p class="ag-none">'+(cal.status==='ok'?'Rien ce jour-là 🐾':cal.status==='loading'?'Chargement…':'—')+'</p>')+'</div>';
    if(!day.length){var next=items.filter(function(x){return x.iso>sel}).slice(0,3);
      if(next.length)body+='<div class="agc-day next"><h3>À venir</h3>'+next.map(function(x){
        return '<div class="agx-n"><span>'+esc(cap(fmtDay(x.iso,{weekday:'short',day:'numeric',month:'short'})))+'</span>'+agCard(x)+'</div>'}).join('')+'</div>'}
    if(cal.status!=='ok'&&cal.status!=='loading')body='<p class="empty">L\'agenda ne répond pas pour le moment.</p>'+body;
    var nHid=cal.status==='ok'?cal.events.filter(function(e){return e&&HID.indexOf(e.id)>=0}).length:0;
    el.innerHTML=agGrid(items)+body+
      (nHid?'<button class="lnk ag-hid" data-act="ag-hid">'+nHid+' événement'+(nHid>1?'s':'')+' masqué'+(nHid>1?'s':'')+' · tout réafficher</button>':'')+
      ((cal.status==='ok'&&cal.events.length&&!calRich())?'<p class="ag-old">⚠️ Script à redéployer : l\'agenda n\'envoie que le titre et l\'heure de début. Dans Apps Script, <b>Gérer les déploiements → crayon → Nouvelle version</b> (et non « Nouveau déploiement », qui crée une autre adresse).</p>':'')+
      '<a class="ag-gc" href="https://calendar.google.com/calendar/u/0/r/week" target="_blank" rel="noopener noreferrer">Ouvrir Google Agenda ↗</a>'}
  /* Petite fête quand on coche la dernière chose du jour */
  function celebrate(){[].forEach.call(document.querySelectorAll('.k2,.sc-k'),function(k){k.classList.remove('jump');void k.offsetWidth;k.classList.add('jump')});
    if(matchMedia('(prefers-reduced-motion:reduce)').matches)return;
    var box=document.createElement('div');box.className='confetti';box.setAttribute('aria-hidden','true');
    var C=['#8D7BF0','#FF9E73','#52C496','#FFC857','#B9AEF5'];
    for(var i=0;i<28;i++){var p=document.createElement('i');p.style.left=(5+Math.random()*90)+'%';p.style.background=C[i%C.length];p.style.animationDelay=(Math.random()*.25)+'s';p.style.transform='rotate('+(Math.random()*360)+'deg)';box.appendChild(p)}
    document.body.appendChild(box);setTimeout(function(){box.remove()},1800)}
  /* Raccourcis : chaque tuile ouvre directement l'espace voulu */
  function hubGo(v){
    if(v==='courses'){cview(true,true)}
    else if(v==='todo'){setTab('maison')}
    else if(v==='voyage'){setTab('voyage')}
    else if(v==='quetes'){setTab('quetes')}
    else if(v==='wish'){setTab('courses');setTimeout(function(){var w=document.querySelector('.s-wish');if(w)w.scrollIntoView({block:'start',behavior:'smooth'})},60)}
    else if(v==='agenda'){setTab('agenda')}}
  /* Routines : checklist globale de tout ce qui est en retard (rouge) ou bientôt dû (orange) */
  function renderTodoAll(){var el=$('l-todoall');if(!el)return;
    var R={r:0,o:1},GL={Kimchi:'Kimchi',Plantes:'Plantes',Maison:'Maison'};
    var L=S.routines.map(function(r){return {r:r,st:careState(r)}}).filter(isDue)
      .sort(function(a,b){if(R[a.st.c]!==R[b.st.c])return R[a.st.c]-R[b.st.c];return (a.r.lastDone||'')<(b.r.lastDone||'')?-1:1});
    var td=iso(new Date()),D=S.routines.filter(function(r){return !r.grp&&r.lastDone===td}),dn=D.length,c=$('ta-count');if(c)c.textContent=dn?dn+'/'+(L.length+dn):'';   /* jamais « 0/N » */
    var trow=function(r,cl,sub){return '<div class="tarow '+cl+'">'+careChk(r)+
      '<div class="main" role="button" tabindex="0" data-act="care-open" data-id="'+esc(r.id)+'"><span class="t">'+(r.emoji?esc(r.emoji)+' ':'')+esc(r.title)+'</span><span class="sub">'+esc(sub)+'</span></div></div>'};
    var gl=function(r){return GL[r.group]||r.group||'Maison'};
    var h=L.length?L.map(function(x){return trow(x.r,x.st.c,gl(x.r)+(x.st.txt?' · '+x.st.txt:''))}).join('')
      :'<p class="empty">'+(loaded.routines?'Tout est à jour ✨':'Chargement…')+'</p>';
    /* Fait aujourd'hui : la tâche reste barrée en bas de la liste jusqu'à minuit, le temps
       de voir ce qui a été fait et de pouvoir se décocher ; elle disparaît seule le lendemain. */
    h+=D.sort(function(a,b){return gl(a)+a.title<gl(b)+b.title?-1:1}).map(function(r){return trow(r,'done',gl(r))}).join('');
    el.innerHTML=h}
  function setDate(id,val){
    var r=find('routines',id);if(!r)return;
    var h=histOf(r);if(val&&h.indexOf(val)<0){h.push(val);h.sort().reverse()}
    upd('routines',id,{hist:h.slice(0,HIST_MAX),lastDone:val||null,hasPrev:true,prevDone:r.lastDone||null,prevForce:r.forceColor||null,prevCustom:r.customText||null,forceColor:null,customText:null,snoozeUntil:null});
  }
  function undoDate(id){
    var r=find('routines',id);if(!r)return;
    var last=r.lastDone,h=histOf(r).filter(function(d){return d!==last});
    upd('routines',id,{hist:h,lastDone:r.prevDone||null,forceColor:r.prevForce||null,customText:r.prevCustom||null,hasPrev:false});
  }
  function delDoc(key,id){S[key]=S[key].filter(function(x){return x.id!==id});render();return shDel(key,id)}
  var lastDel=null,toastT=null;
  function hideToast(){clearTimeout(toastT);var el=$('toast');if(el){el.hidden=true;el.innerHTML=''}}
  /* Modification annulable : bouton « Annuler » quelques secondes */
  var lastUpd=null;
  function snap(key,id,fields){var it=find(key,id);if(!it)return null;var o={};fields.forEach(function(k){o[k]=it[k]===undefined?null:JSON.parse(JSON.stringify(it[k]))});return o}
  function offerUndo(key,id,prev,label){
    if(!prev)return;lastUpd={key:key,id:id,prev:prev};var el=$('toast');if(!el)return;
    el.innerHTML='<span>'+esc(label)+'</span><button type="button" data-act="undo-upd">Annuler</button>';el.hidden=false;
    clearTimeout(toastT);toastT=setTimeout(function(){lastUpd=null;hideToast()},6000);
  }
  function updUndo(key,id,data,label){var prev=snap(key,id,Object.keys(data));upd(key,id,data);offerUndo(key,id,prev,label)}
  function undoUpd(){if(!lastUpd)return;var u=lastUpd;lastUpd=null;hideToast();upd(u.key,u.id,u.prev)}
  function delUndo(key,id,label){
    var it=find(key,id);if(!it)return;
    lastDel={key:key,item:JSON.parse(JSON.stringify(it))};delDoc(key,id);
    var el=$('toast');if(!el)return;
    el.innerHTML='<span>'+esc(label)+'</span><button type="button" data-act="undo-del">Annuler</button>';el.hidden=false;
    clearTimeout(toastT);toastT=setTimeout(function(){lastDel=null;hideToast()},6000);
  }
  function restoreDel(){
    if(!lastDel)return;var k=lastDel.key,o=lastDel.item;lastDel=null;hideToast();
    if(!find(k,o.id)){S[k].push(o);render()}return shWrite(k,o);
  }
  function newId(){var a=new Uint8Array(6);crypto.getRandomValues(a);return 'g'+Date.now().toString(36)+Array.from(a,function(b){return (b%36).toString(36)}).join('')}
  function addDoc(key,data){
    data.createdAt=Date.now();var nid=newId();data.id=nid;
    S[key].push(data);render();shWrite(key,data);return nid;
  }
  function newCare(grp,sp){var nr={title:sp.title||sp.emoji,emoji:sp.title?(sp.emoji||autoEmoji(sp.title)):'',autoIcon:!sp.emoji,group:grp,lastDone:null};
    if(grp==='Plantes'){nr.emoji=sp.emoji||'🪴';nr.everyN=7;nr.everyUnit='j';nr.verb='Arrosé'}return nr}
  function newProj(sp){return {title:sp.title||sp.emoji,emoji:sp.title?(sp.emoji||autoEmoji(sp.title)):'',autoIcon:!sp.emoji,prio:'med',status:'todo',steps:[]}}
  var showDone=lsGet('maison-show-done')==='1';
  function renderTodo(){
    var ae=document.activeElement;
    if(ae&&ae.hasAttribute&&ae.hasAttribute('data-stepinput')&&ae.value)return;
    if(ae&&ae.matches&&ae.matches('select.pr'))return;
    var list=S.projects.filter(function(o){return !o.main}).sort(function(a,b){
      if((a.status==='done')!==(b.status==='done'))return a.status==='done'?1:-1;
      var p=(PW[b.prio]||2)-(PW[a.prio]||2);if(p)return p;
      return (a.createdAt||0)-(b.createdAt||0)});
    var isFin=function(o){var ss=o.steps||[];return o.status==='done'||qExpired(o)||(ss.length&&ss.every(function(x){return x.done}))};
    var rowH=function(o){
      var st=o.steps||[],nx=st.filter(function(x){return !x.done})[0],fin=o.status==='done'||(st.length&&!nx);
      var dots=st.length?'<span class="dots" aria-label="'+st.filter(function(x){return x.done}).length+' sur '+st.length+'">'+st.map(function(x){return '<i'+(x.done?' class="on"':'')+'></i>'}).join('')+'</span>':'';
      var sub=fin?'✨ Terminé':nx?'<span class="nx">→ '+esc(nx.t)+'</span>':'Pas encore d\'étape';
      var p=PRIO[o.prio]?o.prio:'med';
      return '<div class="row projrow'+(fin?' done':'')+'" role="button" tabindex="0" aria-haspopup="dialog" data-act="proj-open" data-id="'+esc(o.id)+'">'+
        (o.emoji?'<span class="em" aria-hidden="true">'+esc(o.emoji)+'</span>':'<span class="dot"></span>')+
        '<div class="main"><span class="t">'+esc(o.title)+'</span><span class="sub">'+sub+'</span></div>'+
        prioBtn(o)+'</div>';
    };
    var act=list.filter(function(o){return !isFin(o)}),fin=list.filter(isFin);
    $('l-todo').innerHTML=(act.length?act.map(rowH).join(''):(fin.length?'<p class="empty">Tout est terminé ✨</p>':empty('projects','Une idée ? Ajoute-la ci-dessus.')))+
      (fin.length?'<button type="button" class="lnk donetog" data-act="done-tog" aria-expanded="'+showDone+'">'+(showDone?'▾':'▸')+' Terminées ('+fin.length+')</button>'+(showDone?fin.map(rowH).join(''):''):'');
    fitTodo();
  }
  function fitTodo(){
    var L=$('l-todo');if(!L)return;var rs=L.querySelectorAll('.projrow');
    L.style.overflowX='hidden';
    if(!matchMedia('(max-width:899px),(orientation:portrait)').matches){L.style.maxHeight='';L.style.overflowY='';return}
    if(rs.length>3){var r=rs[2];L.style.maxHeight=(r.offsetTop+r.offsetHeight+22)+'px';L.style.overflowY='auto'}
    else{L.style.maxHeight='';L.style.overflowY=''}
  }
  window.addEventListener('resize',fitTodo);
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fitTodo);
  function projPanel(o){
    var st=o.status||'todo',ss=o.steps||[],done=ss.filter(function(x){return x.done}).length,pc=ss.length?Math.round(done/ss.length*100):0,id=esc(o.id);
    var sel=function(f,lab,opts,cur,full){return '<label class="qp-f'+(full?' full':'')+'"><span class="lab">'+lab+'</span><select class="in" data-field="'+f+'" aria-label="'+lab+'">'+opts.map(function(x){return '<option value="'+x[0]+'"'+(cur===x[0]?' selected':'')+'>'+esc(x[1])+'</option>'}).join('')+'</select></label>'};
    var us=String(o.notes||'').match(/https?:\/\/[^\s<>"']+/g)||[];
    return '<div class="panel pj qpage" data-id="'+id+'">'+
      '<header class="qp-head"><button class="sheet-x" type="button" data-act="sheet-close" aria-label="Retour">‹</button><span class="qp-tt">Quête</span>'+
        '<button type="button" class="qpz'+(o.paused?' on':'')+'" data-act="ppause" data-id="'+id+'" aria-pressed="'+(!!o.paused)+'" aria-label="'+(o.paused?'Reprendre la quête':'Mettre la quête en pause')+'">'+
          (o.paused?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6L19 12z"/></svg>'
                   :'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="5" width="4" height="14" rx="1.4"/><rect x="13" y="5" width="4" height="14" rx="1.4"/></svg>')+
          '<span>'+(o.paused?'En pause':'En cours')+'</span></button></header>'+
      iconField(o.emoji,'data-field="pname"',o.title,'Titre de la quête','data-act="ppick" data-id="'+id+'"',QEMO,o.emoji)+
      '<section class="qp-box"><div class="lab">Mini-quêtes'+(ss.length?' · '+done+'/'+ss.length:'')+'</div>'+
        (ss.length?'<div class="bar"><i style="width:'+pc+'%"></i></div>':'')+
        (ss.length?'<ul class="steps">'+ss.map(function(x,i){return '<li class="step'+(x.done?' done':'')+'"><button class="chk" data-act="ps" data-id="'+id+'" data-i="'+i+'" aria-label="Mini-quête : '+esc(x.t)+'">'+CHECK+'</button><button type="button" class="st-t" data-act="step-ren" data-id="'+id+'" data-i="'+i+'" title="Toucher pour renommer">'+esc(x.t)+'</button><button class="sx" data-act="sd" data-id="'+id+'" data-i="'+i+'" aria-label="Supprimer : '+esc(x.t)+'" title="Supprimer">×</button></li>'}).join('')+'</ul>':'')+
        '<form class="stepform" data-form="step" data-id="'+id+'"><input class="in" maxlength="120" data-stepinput required placeholder="Nouvelle mini-quête" aria-label="Nouvelle mini-quête"><button class="btn" type="submit">+</button></form></section>'+
      '<section class="qp-box"><div class="qp-grid">'+
        sel('pstatus','Avancement',[['todo','À faire'],['doing','En cours'],['done','Terminé']],st)+
        sel('pprio','Urgence',[['high','🔥 Urgent'],['med','⏳ Pas urgent'],['low','💡 Idée']],PRIO[o.prio]?o.prio:'med')+
        sel('pcat','Catégorie',QCATS.map(function(c){return [c[0],c[1]+' '+c[2]]}),qCat(o),true)+
        '<div class="qp-f full"><span class="lab">C\'est quand ?</span><div class="qdrow"><button type="button" class="in qdbtn'+(qCal===o.id?' open':'')+(qRangeTxt(o)?' set':'')+'" data-act="qcal" data-id="'+id+'" aria-expanded="'+(qCal===o.id)+'">'+(qRangeTxt(o)||'Choisir une date')+'</button>'+
          (o.qfrom||o.quntil?'<button type="button" class="sx" data-act="qdclear" data-id="'+id+'" aria-label="Effacer la période" title="Effacer">×</button>':'')+'</div>'+
          (qCal===o.id?qCalHtml(o):'')+'</div>'+
        '</div>'+
        '<div class="qp-sw"><span>📌 Quête principale</span><button type="button" class="sw" role="switch" aria-checked="'+(!!o.main)+'" aria-label="Quête principale" data-act="pmain" data-id="'+id+'"></button></div>'+'</section>'+
      '<section class="qp-box"><div class="lab">Liens et notes</div><textarea class="in notes" maxlength="2000" data-field="pnotes" rows="3" placeholder="" aria-label="Liens et notes">'+esc(o.notes||'')+'</textarea>'+
        (us.length?'<div class="nlinks">'+us.map(function(u){return '<a class="btn ghost" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">↗ '+esc(u.replace(/^https?:\/\/(www\.)?/,'').split('/')[0])+'</a>'}).join('')+'</div>':'')+'</section>'+
      '<footer class="qp-foot"><button class="btn ghost del" data-act="pdel" data-id="'+id+'">Supprimer</button><button class="btn valid" data-act="proj-save" data-id="'+id+'">Valider</button></footer></div>';
  }

  /* Page dédiée aux quêtes (plein écran) */
  /* Deux formes de carte : compacte dans les listes (voir et cocher), complète pour
     les quêtes principales mises en avant (c'est là qu'on travaille). */
  function qHead(o,fin,chk){
    var id=esc(o.id);
    return (qPaused(o)&&!fin?'<div class="qc-main qc-zz">💤 En pause</div>':o.main?'<div class="qc-main">📌 Quête principale</div>':'')+
      '<div class="qc-h"><span class="em" aria-hidden="true">'+esc(o.emoji||'✨')+'</span><button class="qc-t" data-act="proj-open" data-id="'+id+'">'+esc(o.title)+'</button>'+prioBtn(o)+(chk?'<button class="chk qc-chk'+(fin?' on':'')+'" data-act="pset" data-id="'+id+'" data-f="status" data-v="'+(fin?'todo':'done')+'" aria-label="'+(fin?'Rouvrir : ':'Terminer : ')+esc(o.title)+'">'+CHECK+'</button>':'')+'</div>'+
      (qPeriod(o)?'<div class="qc-when">'+qPeriod(o)+'</div>':'');
  }
  function qMini(o){
    var ss=o.steps||[],done=ss.filter(function(x){return x.done}).length,pc=ss.length?Math.round(done/ss.length*100):0,id=esc(o.id);
    var fin=o.status==='done'||(ss.length&&done===ss.length)||qExpired(o),nx=-1;
    for(var i=0;i<ss.length;i++)if(!ss[i].done){nx=i;break}
    return '<article class="qcard compact'+(fin?' done':'')+(o.main?' main':'')+(qIdle(o)&&!fin?' idle':'')+'">'+
      qHead(o,fin,fin||!ss.length)+
      (ss.length?'<div class="qc-prog"><div class="bar"><i style="width:'+pc+'%"></i></div>'+(done?'<span>'+done+'/'+ss.length+'</span>':'')+'</div>':'')+
      (nx>=0?'<ul class="steps"><li class="step"><button class="chk" data-act="ps" data-id="'+id+'" data-i="'+nx+'" aria-label="Mini-quête : '+esc(ss[nx].t)+'">'+CHECK+'</button><button type="button" class="st-t" data-act="proj-open" data-id="'+id+'">'+esc(ss[nx].t)+'</button>'+(ss.length-done>1?'<span class="qc-more">+'+(ss.length-done-1)+'</span>':'')+'</li></ul>':'')+
      '</article>';
  }
  function qCard(o){
    var ss=o.steps||[],done=ss.filter(function(x){return x.done}).length,pc=ss.length?Math.round(done/ss.length*100):0,id=esc(o.id);
    var fin=o.status==='done'||(ss.length&&done===ss.length)||qExpired(o),p=PRIO[o.prio]?o.prio:'med',st=o.status||'todo';
    var us=String(o.notes||'').match(/https?:\/\/[^\s<>"']+/g)||[];
    var note=String(o.notes||'').replace(/https?:\/\/[^\s<>"']+/g,'').trim();
    return '<article class="qcard'+(fin?' done':'')+(o.main?' main':'')+(qIdle(o)&&!fin?' idle':'')+'">'+
      qHead(o,fin)+
      (ss.length?'<div class="qc-prog"><div class="bar"><i style="width:'+pc+'%"></i></div><span>'+done+'/'+ss.length+'</span></div>':'')+
      (ss.length?'<ul class="steps">'+ss.map(function(x,i){return '<li class="step'+(x.done?' done':'')+'"><button class="chk" data-act="ps" data-id="'+id+'" data-i="'+i+'" aria-label="Mini-quête : '+esc(x.t)+'">'+CHECK+'</button><button type="button" class="st-t" data-act="step-ren" data-id="'+id+'" data-i="'+i+'" title="Toucher pour renommer">'+esc(x.t)+'</button><button class="sx" data-act="sd" data-id="'+id+'" data-i="'+i+'" aria-label="Supprimer : '+esc(x.t)+'" title="Supprimer">×</button></li>'}).join('')+'</ul>':'')+
      '<form class="stepform" data-form="step" data-id="'+id+'"><input class="in" maxlength="120" data-stepinput required placeholder="Nouvelle mini-quête" aria-label="Nouvelle mini-quête pour '+esc(o.title)+'"><button class="btn" type="submit">+</button></form>'+
      (note?'<p class="qc-note">'+esc(note)+'</p>':'')+
      (us.length?'<div class="nlinks">'+us.map(function(u){return '<a class="btn ghost" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">↗ '+esc(u.replace(/^https?:\/\/(www\.)?/,'').split('/')[0])+'</a>'}).join('')+'</div>':'')+
      '<div class="qc-f">'+
      (st==='done'?'<button class="lnk" data-act="pset" data-id="'+id+'" data-f="status" data-v="todo">'+UNDO+'Rouvrir</button>':fin?'':'<button class="qc-end" data-act="pset" data-id="'+id+'" data-f="status" data-v="done">✓ Terminer</button>')+'</div></article>';
  }
  /* Catégories de quêtes (filtres de l'onglet Quêtes). Sans catégorie choisie, on devine d'après le titre. */
  var QCATS=[['date','💕','Date'],['maison','🏠','Maison'],['afaire','📋','À faire'],['activite','🎨','Activités']],QCATL={};
  QCATS.forEach(function(c){QCATL[c[0]]=c});
  var QCAT_RX=[['date',/cine|resto|restaurant|expo|musee|concert|theatre|spectacle|balade|rando|soiree|diner|brunch|week-?end|escape|bowling|casse-tete|puzzle|jeu de societe|pique-nique|patinoire|\bdate\b/],
    ['maison',/joint|rideau|decor|repar|antivol|velo|peint|menage|nettoy|ranger|rangement|meuble|ampoule|lampe|etagere|jardin|balcon|frigo|salle de bain|bricol|vitre|tapis|canape|placard|lavabo|evier|robinet|entretien/],
    ['afaire',/achet|cadeau|recuper|carte|biblio|papier|impot|banque|rdv|rendez|appel|reserv|command|rendre|renouvel|inscri|passeport|mairie|colis|payer|resili|dossier|formulaire|mutuelle|assurance|rembours/]];
  function qCat(o){if(QCATL[o.cat])return o.cat;var t=nrm(o.title);for(var i=0;i<QCAT_RX.length;i++)if(QCAT_RX[i][1].test(t))return QCAT_RX[i][0];return 'activite'}
  var qtCat='all';try{qtCat=localStorage.getItem('maison-qcat')||'all'}catch(e){}if(qtCat!=='all'&&!QCATL[qtCat])qtCat='all';
  /* Onglet Quêtes : la quête principale mise en avant (avec Kimchi), puis les quêtes secondaires */
  var qtDone=false;
  function renderQTab(){var L=$('qt-list');if(!L||TAB!=='quetes')return;
    var ae=document.activeElement;if(ae&&$('qtab').contains(ae)&&(ae.tagName==='INPUT'||ae.tagName==='TEXTAREA')&&ae.value)return;
    if(ae&&ae.matches&&ae.matches('#qtab select.pr'))return;
    var isFin=function(o){var ss=o.steps||[];return o.status==='done'||qExpired(o)||(ss.length&&ss.every(function(x){return x.done}))};
    var srt=function(a,b){var sa=a.status==='doing'?0:1,sb=b.status==='doing'?0:1;if(sa!==sb)return sa-sb;var q=(PW[b.prio]||2)-(PW[a.prio]||2);if(q)return q;return (a.createdAt||0)-(b.createdAt||0)};
    var MQ=S.projects.filter(function(o){return o.main&&!isFin(o)&&!qIdle(o)}).slice(0,3);
    var inCat=function(o){return qtCat==='all'||qCat(o)===qtCat};
    var all=S.projects.filter(function(o){return !isFin(o)&&MQ.indexOf(o)<0}),act=all.filter(inCat).sort(srt).sort(function(a,b){return (qIdle(a)?1:0)-(qIdle(b)?1:0)}),fin=S.projects.filter(isFin).filter(inCat).sort(srt);
    var chips='<div class="qfil" role="tablist" aria-label="Filtrer les quêtes">'+[['all','🗂️','Toutes']].concat(QCATS).map(function(c){return '<button type="button" role="tab" class="qf'+(qtCat===c[0]?' on':'')+'" aria-selected="'+(qtCat===c[0])+'" data-act="qt-cat" data-v="'+c[0]+'">'+(c[1]?'<span aria-hidden="true">'+c[1]+'</span>':'')+c[2]+'</button>'}).join('')+'</div>';
    var cl=QCATL[qtCat],emptyTxt=qtCat==='all'?'Aucune autre quête. Une idée ? Ajoute-la avec « + Nouvelle ».':'Rien dans '+cl[1]+' '+cl[2]+' pour l\'instant.';
    var hero=MQ.length?'<div class="qhero"><div class="qhero-h"><span>📌 Quête'+(MQ.length>1?'s':'')+' principale'+(MQ.length>1?'s':'')+'</span><img src="assets/kimchi-anim.svg" alt=""></div>'+MQ.map(function(o){return qCard(o)}).join('')+'</div>'
      :'<div class="qhero empty"><div class="qhero-h"><span>📌 Quête principale</span><img src="assets/kimchi.svg" alt=""></div><p>Pas encore de quête principale. Touche 📌 sur une quête pour la mettre en avant (jusqu\'à 3).</p></div>';
    L.innerHTML=(loaded.projects?hero:'<p class="empty">Chargement…</p>')+
      '<div class="qt-sec">Quêtes secondaires'+(all.length?' <i>'+all.length+'</i>':'')+'</div>'+chips+
      (act.length?'<div class="qv-list">'+act.map(qMini).join('')+'</div>':'<p class="empty">'+emptyTxt+'</p>')+
      (fin.length?'<button type="button" class="lnk donetog" data-act="qt-done" aria-expanded="'+qtDone+'">'+(qtDone?'▾':'▸')+' Terminées ('+fin.length+')</button>'+(qtDone?'<div class="qv-list">'+fin.map(qMini).join('')+'</div>':''):'')}

  /* ---- Courses ---- */
  function parseCourse(v){ /* « 2 lait », « lait x2 », « 🥛 lait 1L » */
    var sp=splitEmoji(v),t=sp.title,q='',m;
    if((m=t.match(/^(\d+[.,]?\d*\s?(?:kg|g|l|cl|ml|x)?)\s+(.+)$/i))){q=m[1];t=m[2]}
    else if((m=t.match(/^(.+?)\s+x\s?(\d+)$/i))){t=m[1];q=m[2]}
    t=t.trim().slice(0,60);
    return {title:t,qty:q.slice(0,12),emoji:sp.emoji||'',done:false};
  }
  var cFil=lsGet('maison-cfil');if(['all','std','exc'].indexOf(cFil)<0)cFil='all'; /* filtre d'affichage de la liste */
  function cExc(c){return c.cat==='exc'}
  /* Ordre de la liste : champ "ord" (dans _t), sinon date d'ajout */
  function cKey(c){return typeof c.ord==='number'&&isFinite(c.ord)?c.ord:Number(c.createdAt)||0}
  function renderCourses(){
    if(cDrag){cDirty=true;return}
    var el=$('l-courses');if(!el)return;
    var todo=S.courses.filter(function(c){return !c.done}),inCart=S.courses.filter(function(c){return c.done});
    $('c-count').textContent='';var cvc=$('cv-count');if(cvc)cvc.textContent='';
    var row=function(c){return '<div class="crow'+(c.done?' done':'')+'" data-cid="'+esc(c.id)+'"><button class="cchk" data-act="c-toggle" data-id="'+esc(c.id)+'" aria-label="'+(c.done?'Remettre dans la liste : ':'Dans le panier : ')+esc(c.title)+'"><span class="circ">'+CHECK+'</span><span class="ct">'+esc(c.title)+'</span>'+(c.qty?'<span class="cq">'+esc(c.qty)+'</span>':'')+'</button><button class="sx" data-act="c-del" data-id="'+esc(c.id)+'" aria-label="Supprimer : '+esc(c.title)+'" title="Supprimer">×</button></div>'};
    var srt=function(a,b){return cKey(a)-cKey(b)},std=todo.filter(function(c){return !cExc(c)}).sort(srt),exc=todo.filter(cExc).sort(srt),h;
    if(todo.length){
      h='<div class="cfil" role="tablist" aria-label="Filtrer la liste">'+[['all','Tout'],['std','🧺 Quotidien'],['exc','✨ Exceptionnel']].map(function(f){return '<button type="button" role="tab" class="vtw'+(cFil===f[0]?' on':'')+'" aria-selected="'+(cFil===f[0])+'" data-act="cfil" data-v="'+f[0]+'">'+f[1]+'</button>'}).join('')+'</div>';
      if(cFil==='all')h+='<div class="csec" data-sec="std"><span class="sec-label">🧺 Quotidien</span></div>'+std.map(row).join('')+
        '<div class="csec" data-sec="exc"><span class="sec-label">✨ Exceptionnel</span></div>'+exc.map(row).join('');
      else{var FL=cFil==='exc'?exc:std;h+='<div class="csec" data-sec="'+cFil+'" hidden></div>'+(FL.length?FL.map(row).join(''):'<p class="empty">Rien ici.</p>')}
    }else h='<p class="empty">'+(loaded.courses?(inCart.length?'Tout est dans le panier 🎉':'La liste est vide.'):'Chargement…')+'</p>';
    if(inCart.length)h+='<div class="cart-h"><span class="sec-label">Dans le panier ('+inCart.length+')</span><button class="lnk" data-act="c-clear">Vider le panier</button></div>'+inCart.map(row).join('');
    el.innerHTML=h;
    if(cOpen){var cl=$('cv-list'),ae=document.activeElement;if(cl&&!(ae&&cl.contains(ae)&&ae.tagName==='INPUT'))cl.innerHTML=h}
  }
  /* Conteneur qui défile autour d'un élément, pour faire défiler pendant un glisser */
  function scrollerOf(el){for(var p=el.parentElement;p&&p!==document.body;p=p.parentElement){var o=getComputedStyle(p).overflowY;if((o==='auto'||o==='scroll')&&p.scrollHeight>p.clientHeight)return p}return null}
  /* Réordonner la liste de courses : appui long sur un article puis glisser */
  var cDrag=null,cDirty=false,cNoClick=0;
  (function(){
    var pend=null,HOLD=350;
    function rowsOf(list){return [].slice.call(list.querySelectorAll('.crow:not(.done)'))}
    function secOf(r){for(var q=r.previousElementSibling;q;q=q.previousElementSibling)if(q.classList&&q.classList.contains('csec'))return q.getAttribute('data-sec')==='exc'?'exc':'std';return 'std'}
    function begin(row,y){
      var list=row.parentElement,r=row.getBoundingClientRect();
      cDrag={row:row,list:list,y:y,y0:y,top0:r.top,sc:scrollerOf(row),raf:0};
      row.classList.add('cdrag');list.classList.add('cdragging');
      try{if(navigator.vibrate)navigator.vibrate(12)}catch(e){}
      var sel=window.getSelection&&window.getSelection();if(sel&&sel.removeAllRanges)sel.removeAllRanges();
      frame()}
    function frame(){
      if(!cDrag)return;var d=cDrag,row=d.row,y=d.y;
      /* défilement auto près des bords */
      var vh=window.innerHeight,sp=y<90?-Math.ceil((90-y)/6):y>vh-110?Math.ceil((y-(vh-110))/6):0;
      if(sp){if(d.sc)d.sc.scrollTop+=sp;else window.scrollBy(0,sp);d.top0-=sp}
      /* déplacer la ligne dans la liste quand on passe la moitié d'une voisine */
      /* la ligne peut passer les en-têtes de section (Quotidien / Exceptionnel), pas le panier */
      var mid,moved=true;
      while(moved){moved=false;
        var nx=row.nextElementSibling,pv=row.previousElementSibling;
        if(nx&&!nx.classList.contains('cart-h')&&!nx.classList.contains('done')){var rn=nx.getBoundingClientRect();mid=rn.top+rn.height/2;if(rn.height&&y>mid){d.list.insertBefore(row,nx.nextSibling);moved=true;continue}}
        if(pv&&!pv.classList.contains('cfil')&&!(pv.classList.contains('csec')&&pv.getAttribute('data-sec')==='std')){var rp=pv.getBoundingClientRect();mid=rp.top+rp.height/2;if(rp.height&&y<mid){d.list.insertBefore(row,pv);moved=true}}}
      row.style.transform='';var lay=row.getBoundingClientRect().top;
      row.style.transform='translateY('+(d.top0+(y-d.y0)-lay)+'px)';
      d.raf=requestAnimationFrame(frame)}
    function finish(){
      var d=cDrag;if(!d)return;cancelAnimationFrame(d.raf);cDrag=null;cNoClick=Date.now()+500;
      d.row.classList.remove('cdrag');d.list.classList.remove('cdragging');d.row.style.transform='';
      var sec=secOf(d.row),rows=rowsOf(d.list).filter(function(r){return secOf(r)===sec}),i=rows.indexOf(d.row),id=d.row.getAttribute('data-cid'),it=find('courses',id);
      var key=function(r){var o=r&&find('courses',r.getAttribute('data-cid'));return o?cKey(o):null};
      var a=key(rows[i-1]),b=key(rows[i+1]),cur=it?cKey(it):null,ch={},ord;
      if(it&&cExc(it)!==(sec==='exc'))ch.cat=sec==='exc'?'exc':null; /* la ligne a changé de section */
      if(it&&!((a===null||a<cur)&&(b===null||cur<b))){
        if(a===null&&b===null)ord=cur;else if(a===null)ord=b-1000;else if(b===null)ord=a+1000;else ord=(a+b)/2;
        if(a!==null&&b!==null&&!(b-a>1e-3)){ /* plus de place : on renumérote la section */
          var base=key(rows[0]);if(base===null)base=0;
          rows.forEach(function(r,j){var o=find('courses',r.getAttribute('data-cid'));if(o&&o.id!==id&&cKey(o)!==base+j*1000)upd('courses',o.id,{ord:base+j*1000})});ord=base+i*1000}
        if(ord!==cur)ch.ord=ord}
      if(it&&('ord' in ch||'cat' in ch)){cDirty=false;upd('courses',id,ch);return}
      if(cDirty){cDirty=false;render()}}
    function cancelPend(){if(pend){clearTimeout(pend.t);pend=null}}
    function start(e,x,y){
      var row=e.target.closest&&e.target.closest('.crow:not(.done)');
      if(!row||!row.parentElement||!/^(l-courses|cv-list)$/.test(row.parentElement.id)||e.target.closest('.sx'))return;
      if(rowsOf(row.parentElement).length<2)return;
      cancelPend();pend={row:row,x:x,y:y,t:setTimeout(function(){var p=pend;pend=null;if(p)begin(p.row,p.y)},HOLD)}}
    function move(x,y,e){
      if(cDrag){cDrag.y=y;if(e&&e.cancelable)e.preventDefault();return}
      if(pend&&(Math.abs(x-pend.x)>8||Math.abs(y-pend.y)>8))cancelPend()}
    document.addEventListener('touchstart',function(e){if(e.touches.length!==1){cancelPend();return}var t=e.touches[0];start(e,t.clientX,t.clientY)},{passive:true});
    document.addEventListener('touchmove',function(e){var t=e.touches[0];if(t)move(t.clientX,t.clientY,e)},{passive:false});
    document.addEventListener('touchend',function(){cancelPend();finish()});
    document.addEventListener('touchcancel',function(){cancelPend();finish()});
    document.addEventListener('mousedown',function(e){if(e.button===0)start(e,e.clientX,e.clientY)});
    document.addEventListener('mousemove',function(e){move(e.clientX,e.clientY,e)});
    document.addEventListener('mouseup',function(){cancelPend();finish()});
    document.addEventListener('contextmenu',function(e){if(cDrag||(e.target.closest&&e.target.closest('.crow:not(.done)')&&e.target.closest('#l-courses,#cv-list')))e.preventDefault()});
    document.addEventListener('click',function(e){if(Date.now()<cNoClick&&e.target.closest&&e.target.closest('.crow')){e.preventDefault();e.stopPropagation()}},true);
  })();
  /* Courses en plein écran (mode magasin) : grandes cases, écran gardé allumé */
  var cOpen=false,wake=null;
  function cview(open,push){
    cOpen=open;var el=$('cview');el.hidden=!open;document.documentElement.classList.toggle('q-open',open);
    if(push){try{if(open)history.pushState({c:1},'','#courses');else if(history.state&&history.state.c)history.back();else history.replaceState(null,'',location.pathname+location.search)}catch(e){}}
    if(open){renderCourses();syncNote();el.scrollTop=0;if(Date.now()-lastLoad>15000)load();
      try{if(navigator.wakeLock&&navigator.wakeLock.request)navigator.wakeLock.request('screen').then(function(w){wake=w},function(){})}catch(e){}}
    else if(wake){try{wake.release()}catch(e){}wake=null}
  }
  window.addEventListener('popstate',function(){var want=location.hash==='#courses';if(want!==cOpen)cview(want,false)});
  document.addEventListener('visibilitychange',function(){if(!document.hidden&&cOpen&&!wake&&navigator.wakeLock){navigator.wakeLock.request('screen').then(function(w){wake=w},function(){})}});
  var lastClear=null;
  function clearCart(){
    var items=S.courses.filter(function(c){return c.done});if(!items.length)return;
    lastClear=JSON.parse(JSON.stringify(items));
    items.forEach(function(c){delDoc('courses',c.id)});
    var el=$('toast');el.innerHTML='<span>Panier vidé</span><button type="button" data-act="c-unclear">Annuler</button>';el.hidden=false;
    clearTimeout(toastT);toastT=setTimeout(function(){lastClear=null;hideToast()},6000);
  }
  function unclearCart(){if(!lastClear)return;var l=lastClear;lastClear=null;hideToast();l.forEach(function(o){if(!find('courses',o.id)){S.courses.push(o);shWrite('courses',o)}});render()}

  /* ---- Onglets (Accueil / Maison / Courses) ---- */
  var TAB=lsGet('maison-tab')||'home';if(TAB==='test')TAB='home';if(['home','maison','courses','voyage','quetes','agenda'].indexOf(TAB)<0)TAB='home';
  function setTab(t){TAB=t;lsSet('maison-tab',t);document.body.setAttribute('data-tab',t);
    var PT={maison:'Routines',courses:'Courses',voyage:'Voyages',agenda:'Agenda'},ph=$('pt-h');if(ph)ph.textContent=PT[t]||'';var pa=$('pt-act');if(pa)pa.hidden=t!=='voyage';
    [].forEach.call(document.querySelectorAll('.tabbar button'),function(b){var on=b.getAttribute('data-tab')===t;b.classList.toggle('on',on);b.setAttribute('aria-current',on?'page':'false')});
    window.scrollTo(0,0);fitTodo();if(t==='home')renderHub();if(t==='quetes')renderQTab();if(t==='agenda')renderAgenda();if((t==='courses'||t==='voyage')&&Date.now()-lastLoad>15000)load()}
  function whoLabel(k){return k==='couple'?'Couple':(PEOPLE[k]||(k==='p1'?'Personne 1':k==='p2'?'Personne 2':''))}
  var UW={high:3,med:2,low:1};
  function fitTotal(){var te=$('w-total');if(!te)return;te.style.visibility='';requestAnimationFrame(function(){if(te.scrollWidth>te.clientWidth+1)te.style.visibility='hidden'})}
  window.addEventListener('resize',fitTotal);
  function renderShop(){
    var list=S.shop.slice().sort(function(a,b){if(!!a.done!==!!b.done)return a.done?1:-1;var u=(UW[b.urgency]||2)-(UW[a.urgency]||2);if(u)return u;return (a.createdAt||0)-(b.createdAt||0)});
    var el=$('l-wish');if(!el)return;
    var tot=S.shop.filter(function(w){return !w.done&&Number(w.budget)>0}).reduce(function(t,w){return t+Number(w.budget)},0);
    var te=$('w-total');if(te){te.textContent=tot?'≈ '+Math.round(tot).toLocaleString('fr-FR')+' €':'';fitTotal()}
    el.innerHTML=list.length?list.map(function(w){
      var meta=[];if(Number(w.budget)>0)meta.push('<b>'+Math.round(Number(w.budget))+' €</b>');var wl=w.who==='couple'?'Couple':PEOPLE[w.who];if(wl)meta.push(esc(wl));if(w.urgency==='high')meta.push('🔥 Vite');else if(w.urgency==='low')meta.push('🌱 Un jour');
      return '<button class="wrow'+(w.done?' done':'')+(w.urgency==='high'?' hot':'')+'" data-act="wish-open" data-id="'+esc(w.id)+'"><span class="em" aria-hidden="true">'+esc(w.emoji||'🎁')+'</span><span class="main"><span class="t">'+esc(w.title)+'</span>'+(meta.length?'<span class="sub">'+meta.join(' · ')+'</span>':'')+'</span></button>';
    }).join(''):'<span class="empty" style="padding:0">'+(loaded.shop?'Rien pour le moment, ajoute une envie !':'Chargement…')+'</span>';
  }

  /* Wishlist: fiche détaillée en pop-up */
  var wishOpen=null,wd={};
  var WEMO=['🎧','📱','👟','👕','📚','🎮','🏠','🍳','🪴','🎁','✈️','💄','⌚','🛋️','🎨','🧸'];
  function wishPanel(){
    var isNew=wishOpen==='new',amz='https://www.amazon.fr/s?k='+encodeURIComponent(wd.title||''),lk=safeUrl(wd.link);
    var seg=function(f,opts,cur){return '<div class="seg">'+opts.map(function(o){return '<button type="button" class="'+(cur===o[0]?'on':'')+'" data-act="wf-set" data-f="'+f+'" data-v="'+o[0]+'">'+o[1]+'</button>'}).join('')+'</div>'};
    return '<div class="panel wish">'+
      '<div class="pj-title">'+(isNew?'Nouvelle envie ✨':'Modifier l\'envie')+'</div>'+
      '<div class="lab">Icône et titre</div>'+iconField(wd.emoji||(wd.title?autoEmoji(wd.title):''),'data-wf="title"',wd.title||'','','data-act="wf-set" data-f="emoji"',WEMO,wd.emoji)+
      '<div class="wgrid"><div><div class="lab">Pour qui ?</div>'+seg('who',[['p1',esc(whoLabel('p1'))],['p2',esc(whoLabel('p2'))],['couple','💑 Couple']],wd.who)+'</div>'+
      '<div><div class="lab">Urgence</div>'+seg('urgency',[['low','🌱 Un jour'],['med','⏳ Bientôt'],['high','🔥 Vite']],wd.urgency)+'</div></div>'+
      '<div class="wgrid"><div><div class="lab">Budget</div><div class="eur"><input class="in" type="number" min="0" max="1000000" step="1" inputmode="decimal" data-wf="budget" value="'+esc(wd.budget||'')+'" placeholder="0" aria-label="Budget"><span>€</span></div></div>'+
      '<div><div class="lab">Idée de prix</div><a class="btn ghost wamz" id="wf-amz" href="'+esc(amz)+'" target="_blank" rel="noopener noreferrer">🔎 Chercher sur Amazon</a></div></div>'+
      '<div class="lab">Lien</div><div class="lrow"><input class="in" maxlength="500" data-wf="link" value="'+esc(wd.link||'')+'" placeholder="https://…" aria-label="Lien">'+(lk?'<a class="btn ghost" href="'+esc(lk)+'" target="_blank" rel="noopener noreferrer">Ouvrir ↗</a>':'')+'</div>'+
      '<div class="lab">Note</div><input class="in" maxlength="200" data-wf="note" value="'+esc(wd.note||'')+'" placeholder="" aria-label="Note">'+
      '<div class="prow">'+(isNew?'':'<button class="lnk del" data-act="wf-del">Supprimer</button><button class="lnk" data-act="wf-got">'+(wd.done?UNDO+'Pas encore':'✓ Obtenu')+'</button>')+'<button class="btn valid" data-act="wf-save">'+(isNew?'Ajouter':'Valider')+'</button></div></div>';
  }
  function wishSave(){
    var sp=splitEmoji(wd.title||'');var title=sp.title||'';if(!title){var ti=document.querySelector('[data-wf="title"]');if(ti)ti.focus();return}
    var b=parseFloat(String(wd.budget).replace(',','.'));
    var data={title:title,emoji:sp.emoji||wd.emoji||autoEmoji(title),budget:b>0?b:null,urgency:wd.urgency||'med',who:wd.who||'couple',link:safeUrl(wd.link),note:String(wd.note||'').trim().slice(0,200)};
    if(wishOpen==='new'){data.done=false;addDoc('shop',data)}else upd('shop',wishOpen,data);
    wishOpen=null;renderSheet();
  }

  /* ---- Voyages ----
     Un seul onglet « Voyages » dans le Sheet, une ligne par élément : le voyage, puis ses trajets, transports
     sur place, hébergements, activités et sa valise (une seule ligne, un objet par ligne de texte).
     Pas de fichier : un billet = une référence + un lien (le script n'a volontairement pas accès à Drive). */
  var VT={voyage:'Voyage',trajet:'Trajet',transport:'Transport sur place',logement:'Hébergement',activite:'Activité',valise:'Valise'};
  var TRIPEMO=['🚆','🏖️','🏔️','🏙️','🏝️','🎿','⛺','🌍','🗺️','🏰','🌴','❄️','🎒','🚗','🍷'];
  var V_OLD=false,showPast=false,vOpen=null,tEdit=null,lastMulti=null,evPick=null;
  /* La valise reste dépliée : ouverte par défaut, et le choix de la replier est mémorisé */
  var LS_PACK='maison-pack-open',LS_TK='maison-tk-open';
  var vtWhen=null,vtFocus=false,vEmoOpen=false,vPackOpen=lsGet(LS_PACK)!=='0',vTkOpen=lsGet(LS_TK)==='1',vDelConfirm=false;
  function vType(v){var n=nrm(v);if(!n)return '';
    if(n.indexOf('traj')===0)return 'trajet';if(n.indexOf('transp')===0)return 'transport';
    if(n.indexOf('heberg')===0||n.indexOf('logement')===0||n.indexOf('hotel')===0)return 'logement';
    if(n.indexOf('activ')===0)return 'activite';if(n.indexOf('valise')===0)return 'valise';if(n.indexOf('voyage')===0)return 'voyage';return ''}
  /* « 2026-12-20 08:35 », « 20/12/2026 08:35:00 » ou « 2026-12-20 » → « 2026-12-20 08:35 » / « 2026-12-20 » */
  function nDT(v){v=String(v==null?'':v).trim();var d=nDate(v);if(!d)return '';var m=v.match(/[T\s](\d{1,2})[:h](\d{2})/);return m?d+' '+pad(m[1])+':'+m[2]:d}
  function dPart(s){return String(s||'').slice(0,10)}
  function hPart(s){var m=String(s||'').match(/\s(\d{2}:\d{2})$/);return m?m[1]:''}
  function fmtDay(ds,o){return parse(ds).toLocaleDateString('fr-FR',o||{weekday:'short',day:'numeric',month:'short'}).replace(/\./g,'')}
  function relDay(ds){var n=diff(ds);return n===0?"aujourd'hui":n===1?'demain':fmtDay(ds)}
  function mapsUrl(q){return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(q)}
  /* Icône d'un voyage : le train par défaut (l'ancien avion par défaut devient un train) */
  function tEmo(t){return !t.emoji||t.emoji==='✈️'?'🚆':t.emoji}
  function trips(){return S.voyages.filter(function(x){return x.type==='voyage'})}
  function kids(tid,type){return S.voyages.filter(function(x){return x.trip===tid&&x.type!=='voyage'&&(!type||x.type===type)})}
  function byStart(a,b){var sk=function(v){return !v?'9999':v.length===10?v+' 99:99':v},x=sk(a.start),y=sk(b.start);if(x!==y)return x<y?-1:1;return (a.createdAt||0)-(b.createdAt||0)}
  function vEmoji(o){
    if(o.type==='logement')return '🛏️';if(o.type==='valise')return '🧳';
    return o.emoji||(o.type==='activite'?'📍':'🚆')}
  function tripSpan(t){var s=dPart(t.start),e=dPart(t.end),ds=[];
    if(!s||!e)kids(t.id).forEach(function(k){if(k.type==='valise')return;if(k.start)ds.push(dPart(k.start));if(k.end)ds.push(dPart(k.end))});
    ds.sort();if(!s)s=ds[0]||'';if(!e)e=ds[ds.length-1]||s;if(s&&e<s)e=s;return {s:s,e:e}}
  function tripState(t){var sp=tripSpan(t),td=iso(new Date());
    if(!sp.s)return {k:'nodate',sp:sp};
    if(td<sp.s)return {k:'soon',n:diff(sp.s),sp:sp};
    if(td>sp.e)return {k:'past',sp:sp};
    return {k:'now',day:Math.round((t0()-parse(sp.s))/864e5)+1,tot:Math.round((parse(sp.e)-parse(sp.s))/864e5)+1,sp:sp}}
  function tripBadge(st){return st.k==='soon'?(st.n===1?'Demain !':'J-'+st.n):st.k==='now'?'Jour '+st.day+'/'+st.tot:st.k==='past'?'Terminé':'Dates à fixer'}
  function spanTxt(sp){if(!sp.s)return 'Dates à définir';
    var o={day:'numeric',month:'short'},y=parse(sp.s).getFullYear(),yy=y!==new Date().getFullYear()?' '+y:'';
    if(sp.e===sp.s)return cap(fmtDay(sp.s,{weekday:'long',day:'numeric',month:'long'}))+yy;
    var n=Math.round((parse(sp.e)-parse(sp.s))/864e5);
    return fmtDay(sp.s,o)+' → '+fmtDay(sp.e,o)+yy+' · '+n+' nuit'+(n>1?'s':'')}
  function nextTrip(){var best=null,bs=null;
    trips().forEach(function(t){var st=tripState(t);
      if(st.k==='now'){if(!bs||bs.k!=='now'||st.sp.s<bs.sp.s){best=t;bs=st}}
      else if(st.k==='soon'&&(!bs||(bs.k==='soon'&&st.n<bs.n))){best=t;bs=st}});
    return best}
  function nextEv(t){var now=new Date(),td=iso(now),hm=pad(now.getHours())+':'+pad(now.getMinutes());
    var k=kids(t.id).filter(function(x){if(x.type!=='activite'||!x.start)return false;var d=dPart(x.start),h=hPart(x.start);return d>td||(d===td&&(!h||h>=hm))}).sort(byStart)[0];
    if(!k)return '';var h=hPart(k.start);return vEmoji(k)+' '+k.title+' · '+relDay(dPart(k.start))+(h?' '+h:'')}

  /* Accueil : compte à rebours du prochain voyage (ou « Jour 2 sur 5 » pendant le voyage) */
  function renderTripNext(){var el=$('trip-next');if(!el)return;var t=nextTrip();
    if(!t){el.hidden=true;el.innerHTML='';return}
    var st=tripState(t),big=st.k==='now'?'Jour '+st.day+' sur '+st.tot:st.n===1?'Départ demain !':'Départ dans '+st.n+' jours';
    /* Même gabarit qu'un événement « À venir » : pastille à gauche, titre, une ligne de détail */
    var sub=st.k==='now'?(nextEv(t)||(hPart(t.end)?'Retour '+relDay(dPart(t.end))+' à '+hPart(t.end):big)):('Départ '+relDay(dPart(t.start))+(hPart(t.start)?' · '+hPart(t.start):''));
    el.className='tripnext '+st.k;el.setAttribute('data-id',t.id);el.setAttribute('aria-label','Voyage '+t.title+' : '+big);
    el.innerHTML=(st.k==='soon'?'<span class="tn-n"><b>J-'+st.n+'</b></span>':'<span class="tn-em" aria-hidden="true">'+esc(tEmo(t))+'</span>')+
      '<span class="tn-main"><span class="tn-t">'+esc(tEmo(t)+' '+t.title)+'</span><span class="tn-s">'+esc(sub)+'</span></span>'+
      (st.k==='soon'&&departAt(t)?'<span class="tn-cd"><span class="tn-cdk">Prochaines vacances dans</span><span class="flap" role="timer" data-cd="'+departAt(t).d.getTime()+'">'+flapInner(departAt(t).d-Date.now())+'</span></span>':'');
    el.hidden=false}

  /* Onglet Voyages : la liste des voyages */
  function tripCounts(t){var K=kids(t.id),out=[],c=function(ty){return K.filter(function(k){return k.type===ty}).length};
    var l=c('logement'),ac=c('activite');
    if(l)out.push(l+' hébergement'+(l>1?'s':''));if(ac)out.push(ac+' activité'+(ac>1?'s':''));
    var v=packOf(t.id);if(v&&pcount(v.items))out.push('🧳 '+v.items.filter(function(x){return !x.h&&x.done}).length+'/'+pcount(v.items));
    return out.join(' · ')}
  /* Un trajet est souvent déjà dans l'agenda : on le repère pour proposer le voyage.
     On ne dispose que du titre et de l'heure de début de chaque événement. */
  var TRIP_RE=/(^|[\s(\[-])(train|tgv|ouigo|inoui|intercit|eurostar|thalys|ter\b|vol\b|avion|flight|ferry|bateau|navette|bus\b|blablacar|🚆|🚄|🚅|🚂|✈|🛫|🛬|⛴|🚢|🚌)/i;
  var TRIP_EMO=/vol\b|avion|flight|✈|🛫|🛬/i;
  function tripDest(title){
    var t=String(title||'').replace(/[🚆🚄🚅🚂✈️✈🛫🛬⛴🚢🚌]/g,' ').replace(/\s+/g,' ').trim();
    var m=t.match(/(?:→|->|–|—|\u2192|\bvers\b|\bpour\b|\ba destination de\b|>)\s*([^,;(]{2,40})/i);
    if(!m)m=t.match(/\b(?:aller|retour|depart|départ)\s+(?:a|à|pour|vers)\s+([^,;(]{2,40})/i);
    var d=m?m[1]:'';
    if(!d){ /* sinon : le dernier mot capitalisé qui n'est pas un mode de transport */
      var w=t.split(/[\s,;:()\[\]-]+/).filter(function(x){return x.length>2&&!TRIP_RE.test(x)&&/^[A-ZÀ-Ý]/.test(x)});
      d=w.length?w[w.length-1]:'';
    }
    return d.replace(/\s+/g,' ').trim().slice(0,40);
  }
  /* ================= Importer un billet =================
     Le PDF est lu ENTIÈREMENT sur l'appareil : rien n'est envoyé au script, à Google
     ni ailleurs, et le fichier n'est jamais enregistré. On en tire les dates, les
     heures, les gares et les numéros de train, puis on fait valider avant de créer. */
  /* ---- Lire le texte d'un PDF, sans bibliothèque et sans rien envoyer : tout se passe
     dans le navigateur. Gère les flux compressés, les objets compressés (PDF 1.5+) et
     les polices sous-ensemble via leur table ToUnicode. ---- */
  var PDF=(function(){
    function lat1(u8){var s='',i,n=u8.length;for(i=0;i<n;i+=8192)s+=String.fromCharCode.apply(null,u8.subarray(i,Math.min(i+8192,n)));return s}
    function bytes(s){var u=new Uint8Array(s.length),i;for(i=0;i<s.length;i++)u[i]=s.charCodeAt(i)&255;return u}
    function inf(u8,raw){try{
        var ds=new DecompressionStream(raw?'deflate-raw':'deflate');
        var st=new Blob([u8]).stream().pipeThrough(ds);
        return new Response(st).arrayBuffer().then(function(b){return new Uint8Array(b)})
      }catch(e){return Promise.reject(e)}}
    function unzip(u8){return inf(u8,false).catch(function(){return inf(u8,true)}).catch(function(){return null})}
  
    /* Tous les « n 0 obj … endobj » du fichier, flux compris */
    function objects(s){
      var re=/(\d+)\s+\d+\s+obj\b/g,m,out=[];
      while((m=re.exec(s))){
        var st=m.index+m[0].length,end=s.indexOf('endobj',st);if(end<0)end=s.length;
        var body=s.slice(st,end),k=body.search(/\bstream\r?\n/),dict=k<0?body:body.slice(0,k),data=null;
        if(k>=0){var b=k+body.slice(k).match(/\bstream\r?\n/)[0].length,e=body.indexOf('endstream',b);
          data=body.slice(b,e<0?body.length:e).replace(/[\r\n \t]+$/,'')}   /* sinon le décompresseur refuse */
        out.push({num:+m[1],dict:dict,raw:data});
        re.lastIndex=end}
      return out}
  
    function deflated(o){return /\/FlateDecode/.test(o.dict)}
    /* Certains générateurs encodent le flux en ASCII avant de le compresser */
    function a85(s){s=s.replace(/\s+/g,'').replace(/^<~/,'');var e=s.indexOf('~>');if(e>=0)s=s.slice(0,e);
      var o=[],i=0;while(i<s.length){
        if(s[i]==='z'){o.push(0,0,0,0);i++;continue}
        var g=s.substr(i,5),n=g.length;if(n<2)break;
        while(g.length<5)g+='u';
        var v=0,j;for(j=0;j<5;j++)v=v*85+(g.charCodeAt(j)-33);
        var b=[(v>>>24)&255,(v>>>16)&255,(v>>>8)&255,v&255];
        for(j=0;j<n-1;j++)o.push(b[j]);i+=n}
      return new Uint8Array(o)}
    function ahex(s){s=s.replace(/[^0-9a-fA-F>]/g,'');var e=s.indexOf('>');if(e>=0)s=s.slice(0,e);
      if(s.length%2)s+='0';var o=new Uint8Array(s.length/2),i;
      for(i=0;i<o.length;i++)o[i]=parseInt(s.substr(i*2,2),16);return o}
    function pre(o,u8){
      if(/\/ASCII85Decode/.test(o.dict))return a85(lat1(u8));
      if(/\/ASCIIHexDecode/.test(o.dict))return ahex(lat1(u8));
      return u8}
  
    /* Les objets rangés dans un flux d'objets (PDF 1.5+) : on les remet à plat */
    function expand(objs,txt){
      var add=[];objs.forEach(function(o){
        if(!/\/ObjStm/.test(o.dict)||!o.data)return;
        var n=+(o.dict.match(/\/N\s+(\d+)/)||[])[1]||0,first=+(o.dict.match(/\/First\s+(\d+)/)||[])[1]||0;
        var head=txt(o.data).slice(0,first).trim().split(/\s+/),body=txt(o.data);
        for(var i=0;i<n;i++){var num=+head[2*i],off=+head[2*i+1];if(isNaN(num)||isNaN(off))continue;
          var nx=(i+1<n?+head[2*i+3]:body.length-first);
          add.push({num:num,dict:body.slice(first+off,first+nx),raw:null,data:null})}});
      return objs.concat(add)}
  
    /* Table ToUnicode : code affiché -> vrai caractère */
    function cmap(src){
      var m={},r,wide=false;
      var cs=/begincodespacerange([\s\S]*?)endcodespacerange/.exec(src);
      if(cs&&/<([0-9a-fA-F]{4,})>/.test(cs[1]))wide=(RegExp.$1.length>=4);
      var rc=/beginbfchar([\s\S]*?)endbfchar/g;
      while((r=rc.exec(src))){var p=/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g,q;
        while((q=p.exec(r[1])))m[parseInt(q[1],16)]=hex2str(q[2])}
      var rr=/beginbfrange([\s\S]*?)endbfrange/g;
      while((r=rr.exec(src))){
        var p2=/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<([0-9a-fA-F]+)>|\[([\s\S]*?)\])/g,q2;
        while((q2=p2.exec(r[1]))){
          var a=parseInt(q2[1],16),b=parseInt(q2[2],16);
          if(q2[4]!==undefined){var base=parseInt(q2[4],16);
            for(var c=a;c<=b&&c-a<65536;c++)m[c]=String.fromCharCode(base+(c-a))}
          else{var lst=q2[5].match(/<([0-9a-fA-F]+)>/g)||[];
            lst.forEach(function(h,i){m[a+i]=hex2str(h.slice(1,-1))})}}}
      return{m:m,wide:wide}}
    function hex2str(h){var s='',i;if(h.length%2)h+='0';
      for(i=0;i+3<h.length+1;i+=4)s+=String.fromCharCode(parseInt(h.substr(i,4),16));
      if(h.length<4)s=String.fromCharCode(parseInt(h,16));return s}
  
    /* Opérateurs de texte d'un flux de contenu */
    function text(src,fonts){
      var out='',cur=null,sz=10,re=/\/([A-Za-z0-9#+._-]+)\s+([\d.]+)\s+Tf|\[((?:[^\]\\]|\\.)*)\]\s*TJ|\(((?:[^()\\]|\\.|\([^)]*\))*)\)\s*(Tj|')|<([0-9a-fA-F\s]*)>\s*(Tj|')|(-?[\d.]+)\s+(-?[\d.]+)\s+(Td|TD)|(T\*|Tm|ET|BT)/g,m;
      while((m=re.exec(src))){
        if(m[1]!==undefined){cur=fonts[m[1]]||null;sz=+m[2]||10;continue}
        /* un Td qui ne change pas de hauteur reste sur la même ligne : certains générateurs
           placent chaque lettre avec son propre Td, et tout finirait coupé */
        if(m[10]!==undefined){if(Math.abs(+m[9])>0.6)out+='\n';else if(+m[8]>sz*1.4)out+=' ';continue}
        if(m[11]!==undefined){out+='\n';continue}
        if(m[3]!==undefined){
          var p=/\(((?:[^()\\]|\\.|\([^)]*\))*)\)|(-?[\d.]+)/g,q;
          while((q=p.exec(m[3]))){
            if(q[1]!==undefined)out+=dec(q[1],cur);
            else if(+q[2]<-120)out+=' '}
          continue}
        if(m[4]!==undefined){out+=dec(m[4],cur);if(m[5]==="'")out+='\n';continue}
        if(m[6]!==undefined){out+=decHex(m[6],cur);if(m[7]==="'")out+='\n'}}
      return out}
  
    function unesc(s){return s.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g,function(a,c){
      if(c==='n')return'\n';if(c==='r')return'\r';if(c==='t')return'\t';
      if(c==='b'||c==='f')return' ';if(c==='('||c===')'||c==='\\')return c;
      return String.fromCharCode(parseInt(c,8))})}
    /* WinAnsi : les quelques codes qui ne sont pas du Latin-1 */
    var WA={128:'\u20ac',130:'\u201a',131:'\u0192',132:'\u201e',133:'\u2026',134:'\u2020',135:'\u2021',136:'\u02c6',
      137:'\u2030',138:'\u0160',139:'\u2039',140:'\u0152',142:'\u017d',145:'\u2018',146:'\u2019',147:'\u201c',
      148:'\u201d',149:'\u2022',150:'\u2013',151:'\u2014',152:'\u02dc',153:'\u2122',154:'\u0161',155:'\u203a',
      156:'\u0153',158:'\u017e',159:'\u0178'};
    function fromCodes(a,f){var o='',i,c;
      for(i=0;i<a.length;i++){c=a[i];
        if(f&&f.m[c]!==undefined)o+=f.m[c];
        else if(f&&f.wide)continue;                    /* police sous-ensemble sans table : illisible */
        else o+=(WA[c]||String.fromCharCode(c))}
      return o}
    function codes(s,wide){var a=[],i;
      if(wide){for(i=0;i+1<s.length;i+=2)a.push((s.charCodeAt(i)<<8)|s.charCodeAt(i+1))}
      else for(i=0;i<s.length;i++)a.push(s.charCodeAt(i)&255);
      return a}
    function dec(s,f){return fromCodes(codes(unesc(s),f&&f.wide),f)}
    function decHex(h,f){h=h.replace(/\s+/g,'');var w=f&&f.wide,st=w?4:2,a=[],i;
      for(i=0;i+st<=h.length;i+=st)a.push(parseInt(h.substr(i,st),16)||0);
      return fromCodes(a,f)}
  
    /* Point d'entrée : un ArrayBuffer -> le texte du billet */
    function read(buf){
      var u8=new Uint8Array(buf),s=lat1(u8),objs=objects(s);
      return Promise.all(objs.map(function(o){
        if(!o.raw)return Promise.resolve(null);
        var d=pre(o,bytes(o.raw));
        if(!deflated(o))return Promise.resolve(d);
        return unzip(d)})).then(function(datas){
        objs.forEach(function(o,i){o.data=datas[i]});
        var all=expand(objs,lat1),byNum={};
        all.forEach(function(o){if(byNum[o.num]===undefined)byNum[o.num]=o});
        /* polices : nom de ressource -> table ToUnicode */
        var fonts={};
        all.forEach(function(o){
          var fm=/\/Font\s*<<([\s\S]*?)>>/.exec(o.dict);
          if(!fm){var fr=/\/Font\s+(\d+)\s+\d+\s+R/.exec(o.dict);   /* dictionnaire des polices à part */
            if(fr&&byNum[+fr[1]])fm=[0,byNum[+fr[1]].dict]}
          if(!fm)return;
          var p=/\/([A-Za-z0-9#+._-]+)\s+(\d+)\s+\d+\s+R/g,q;
          while((q=p.exec(fm[1]))){
            var fo=byNum[+q[2]];if(!fo)continue;
            var tu=/\/ToUnicode\s+(\d+)\s+\d+\s+R/.exec(fo.dict);if(!tu)continue;
            var to=byNum[+tu[1]];if(!to||!to.data)continue;
            fonts[q[1]]=cmap(lat1(to.data))}});
        var txt='';
        all.forEach(function(o){
          if(!o.data)return;var c=lat1(o.data);
          if(!/BT[\s\S]*?(Tj|TJ|')/.test(c))return;
          txt+=text(c,fonts)+'\n'});
        return txt.replace(/[ \t]+/g,' ').replace(/\n{2,}/g,'\n').trim()})}
    return{read:read}
  })();
  /* ---- Comprendre un billet : dates, heures, gares, aller et retour ---- */
  var BIL=(function(){
    function noAcc(s){return s.normalize?s.normalize('NFD').replace(/[̀-ͯ]/g,''):s}
    var MOIS={jan:1,fev:2,mar:3,avr:4,mai:5,may:5,jun:6,jui:7,aou:8,aug:8,sep:9,oct:10,nov:11,dec:12};
    function moisOf(w){w=noAcc(w).toLowerCase().replace(/\.$/,'');
      var k4=w.slice(0,4);if(k4==='juin')return 6;if(k4==='juil')return 7;
      return MOIS[w.slice(0,3)]||0}
    function pad(n){return(n<10?'0':'')+n}
    function mkDate(y,m,d){return(m<1||m>12||d<1||d>31)?null:y+'-'+pad(m)+'-'+pad(d)}
    /* Année absente : on prend celle qui place la date dans les mois à venir */
    function guessY(m,d){var y=new Date().getFullYear(),a=new Date(y,m-1,d,12);
      var lim=new Date();lim.setHours(0,0,0,0);lim.setDate(lim.getDate()-2);
      return a<lim?y+1:y}
    function findDate(s){
      var m=/(\d{4})-(\d{2})-(\d{2})/.exec(s);
      if(m)return mkDate(+m[1],+m[2],+m[3]);
      m=/\b(\d{1,2})[\/.](\d{1,2})[\/.](\d{2,4})\b/.exec(s);
      if(m){var y=+m[3];if(y<100)y+=2000;return mkDate(y,+m[2],+m[1])}
      m=/\b(\d{1,2})\s*(?:er)?\s+([A-Za-zÀ-ÿ]{3,10})\.?\s*(\d{4})?/.exec(s);
      if(m){var mo=moisOf(m[2]);if(mo)return mkDate(m[3]?+m[3]:guessY(mo,+m[1]),mo,+m[1])}
      return null}
    var RE_H=/\b([0-2]?\d)\s*[h:]\s*([0-5]\d)\b/g;
    function times(s){var m,o=[];RE_H.lastIndex=0;
      while((m=RE_H.exec(s))){var h=+m[1];if(h<24)o.push(pad(h)+':'+m[2])}
      return o}
    function noH(s){return s.replace(/\b[0-2]?\d\s*[h:]\s*[0-5]\d\b/g,'')}
  
    var TRAIN=/\b(TGV|OUIGO|INOUI|INTERCIT[EÉ]S?|TER|EUROSTAR|THALYS|LYRIA|ICE|RENFE|AVE|IZY|NOMAD|VOL|FLIGHT)\b/i;
    var HORSJEU=/^(aller|retour|voyage|billet|dossier|passager|voiture|place|classe|tarif|prix|total|train|trajet|confirmation|reference|bagage|siege|quai|duree|correspondance|echange|conditions)\b/i;
    var MARQUE=/^(ouigo|tgv|ter|sncf|inoui|eurostar|thalys|trainline|oui\.sncf)$/i;
    /* Une gare : une ligne surtout en majuscules, qui ne parle ni de train ni de place */
    function isStation(l){var t=l.trim();
      if(t.length<3||t.length>48)return false;
      if(/\d{2}\s*[h:]\s*\d{2}/.test(t))return false;
      if(HORSJEU.test(noAcc(t)))return false;
      if(MARQUE.test(t))return false;
      if(TRAIN.test(t)&&/\d/.test(t))return false;
      if(/\d{3}/.test(t))return false;
      var L=t.replace(/[^A-Za-zÀ-ÿ]/g,'');
      if(L.length<3)return false;
      return L===L.toUpperCase()}
  
    var PETIT=/^(et|de|du|des|le|la|les|sur|sous|en|aux|au|d')$/;
    function titleCase(s){return s.toLowerCase()
      .replace(/(^|[\s'-])([a-zà-ÿ])/g,function(a,b,c){return b+c.toUpperCase()})
      .replace(/\s+/g,' ').trim()
      /* « 1 Et 2 » se lit mal : les petits mots restent en minuscules, sauf en tête */
      .replace(/(?!^)\b([A-Z][a-z']*)\b/g,function(w){return PETIT.test(w.toLowerCase())?w.toLowerCase():w})}
    var ART=/^(la|le|les|l')$/i;
    /* La ville d'une gare : « BORDEAUX ST JEAN » -> Bordeaux, « AIX EN PROVENCE TGV » -> Aix en Provence */
    function city(st){if(!st)return'';
      var t=titleCase(st).split(' '),o=[t[0]],i=1;
      if(ART.test(t[0])&&t[1]){o.push(t[1]);i=2}
      while(i+1<t.length&&/^(en|sur|sous|aux|d')$/i.test(t[i])){o.push(t[i].toLowerCase(),t[i+1]);i+=2}
      return o.join(' ')}
  
    /* Un segment de billet -> un trajet */
    function leg(lines){
      var date=null,ts=[],st=[],tr=null,i,l;
      for(i=0;i<lines.length;i++){l=lines[i];
        if(!date)date=findDate(l);
        if(!tr){var t=/\b((?:TGV|OUIGO|INOUI|INTERCIT[EÉ]S|TER|EUROSTAR|THALYS|LYRIA|ICE|RENFE|AVE|VOL|FLIGHT)(?:\s+[A-Z]+)*\s*\d{1,5})\b/i.exec(l);
          if(t)tr=t[1].replace(/\s+/g,' ').trim()}
        var lab=/^\s*(départ(?:ure)?|departure|depart|arrivée?|arrival|de|from|à|a|to)\s*[:\-]\s*(.+)$/i.exec(l);
        if(lab){var rest=lab[2],h=times(rest);if(h.length)ts=ts.concat(h);
          var nm=noH(rest).replace(/[,;]\s*$/,'').replace(/\s+(à|a|at)\s*$/i,'').replace(/\s{2,}/g,' ').trim();
          nm=nm.replace(/^\d{1,2}\s+[A-Za-zÀ-ÿ]{3,10}\.?\s*\d{0,4}\s*/,'');   /* une date collée devant */
          if(nm.length>2&&!TRAIN.test(nm)&&!/^\d+$/.test(nm))st.push(nm);continue}
        var h2=times(l);if(h2.length)ts=ts.concat(h2);
        var nl=noH(l).trim();
        if(isStation(nl))st.push(nl)}
      if(!date&&!ts.length)return null;
      return{date:date,dep:ts[0]||'',arr:ts.length>1?ts[ts.length-1]:'',
        from:st.length?titleCase(st[0]):'',to:st.length>1?titleCase(st[st.length-1]):'',train:tr||''}}
  
    function parse(txt){
      var lines=String(txt||'').split('\n').map(function(l){return l.replace(/\s+/g,' ').trim()}).filter(Boolean);
      var cuts=[],i;
      for(i=0;i<lines.length;i++){var n=noAcc(lines[i]).toLowerCase();
        if(/(^|\b)(trajet |voyage )?aller\b/.test(n)&&!/retour/.test(n))cuts.push([i,'go']);
        else if(/(^|\b)(trajet |voyage )?retour\b/.test(n))cuts.push([i,'back'])}
      var segs=[];
      if(cuts.length){for(i=0;i<cuts.length;i++)
        segs.push({k:cuts[i][1],l:lines.slice(cuts[i][0],i+1<cuts.length?cuts[i+1][0]:lines.length)})}
      else{var cur=[],seen=null;        /* sans étiquette : on coupe au changement de date */
        lines.forEach(function(l){var d=findDate(l);
          if(d&&seen&&d!==seen&&cur.length){segs.push({k:null,l:cur});cur=[]}
          if(d)seen=d;cur.push(l)});
        if(cur.length)segs.push({k:null,l:cur})}
      var legs=segs.map(function(s){var g=leg(s.l);if(g)g.k=s.k;return g})
        .filter(function(g){return g&&(g.date||g.dep)});
      var go=null,back=null;
      legs.forEach(function(g){if(g.k==='go'&&!go)go=g;else if(g.k==='back'&&!back)back=g});
      if(!go)go=legs[0]||null;
      if(!back&&legs.length>1&&legs[legs.length-1]!==go)back=legs[legs.length-1];
      if(back&&go&&back.date&&go.date&&back.date<go.date){var t2=go;go=back;back=t2}
      return{go:go,back:back,dest:go?(city(go.to)||city(back&&back.from)||''):''}}
    return{parse:parse,findDate:findDate,city:city}
  })();

  var impOpen=null,impBusy=false;
  function impField(k,lab,v,ty){return '<label class="im-f"><small>'+lab+'</small><input class="in" type="'+(ty||'text')+'" data-imp="'+k+'" value="'+esc(v||'')+'"'+(ty==='text'||!ty?' maxlength="60"':'')+'></label>'}
  function impSeg(k,lab,g){
    if(!g)return '<div class="im-seg off"><div class="im-n">'+lab+'</div><p class="im-no">Rien trouvé '+(impOpen&&impOpen.src==='agenda'?'dans l\'agenda':'sur le billet')+'</p></div>';
    return '<div class="im-seg"><div class="im-n">'+lab+'</div>'+
      '<div class="im-g3">'+impField(k+'.date','Date',g.date,'date')+impField(k+'.dep','Départ',g.dep,'time')+impField(k+'.arr','Arrivée',g.arr,'time')+'</div>'+
      '<div class="im-g2">'+impField(k+'.from','De',g.from)+impField(k+'.to','À',g.to)+'</div>'+
      (g.train?'<div class="im-tr">'+esc(g.train)+'</div>':'')+'</div>'}
  function impPanel(){var b=impOpen;
    if(b.err)return '<div class="panel"><div class="pj-title">Billet illisible</div><p class="im-no">'+esc(b.err)+'</p>'+
      '<div class="prow"><button class="btn valid" data-act="sheet-close">Fermer</button></div></div>';
    return '<div class="panel"><div class="pj-title">'+(b.src==='agenda'?'Ce que dit l\'agenda':'Ce que dit le billet')+'</div>'+
      (b.src==='agenda'&&!calRich()?'<p class="im-warn">Le script Google n\'envoie encore que le titre et l\'heure de début : ni heure de fin, ni lieu, ni notes. Il faut le redéployer pour que la lecture soit complète.</p>':'')+
      impField('dest','Destination',b.dest)+impSeg('go','Aller',b.go)+impSeg('back','Retour',b.back)+
      '<div class="prow"><button class="lnk" data-act="sheet-close">Annuler</button>'+
      '<button class="btn valid" data-act="imp-create">'+(b.fill?'Compléter le voyage':'Créer le voyage')+'</button></div></div>'}
  function impSet(k,v){var a=k.split('.');
    if(a.length===1){impOpen[a[0]]=v;return}
    if(!impOpen[a[0]])impOpen[a[0]]={};
    impOpen[a[0]][a[1]]=v}
  function impBtn(fill,lab){return '<label class="bimport'+(impBusy?' busy':'')+(fill?' mini':'')+'">'+
    '<input type="file" accept="application/pdf,.pdf" data-billet'+(fill?' data-fill="'+esc(fill)+'"':'')+' hidden'+(impBusy?' disabled':'')+'>'+
    (impBusy?'Lecture du billet\u2026':(lab||'\ud83d\udcc4 Importer un billet (PDF)'))+'</label>'}
  function impPaint(){if(vOpen)renderVView();else renderTrips()}
  function impRead(file,fill){
    if(!file)return;
    if(!/\.pdf$/i.test(file.name||'')&&file.type!=='application/pdf'){
      bilPop=null;impOpen={err:'Seuls les PDF peuvent être lus : une photo ou une capture d\'écran ne contient pas de texte.'};renderSheet();return}
    impBusy=true;impPaint();
    file.arrayBuffer().then(PDF.read).then(function(txt){
      impBusy=false;impPaint();
      if(!txt||txt.replace(/\s/g,'').length<20){
        bilPop=null;impOpen={err:'Aucun texte dans ce PDF : c\'est sans doute une image scannée.'};renderSheet();return}
      var b=BIL.parse(txt);
      if(!b.go){bilPop=null;impOpen={err:'Ni date ni horaire trouvés dans ce billet.'};renderSheet();return}
      if(fill){var ft=find('voyages',fill);
        if(ft){b.fill=fill;if(ft.title)b.dest=ft.title}}   /* on ne renomme pas un voyage déjà nommé */
      bilPop=null;impOpen=b;renderSheet()
    }).catch(function(){impBusy=false;impPaint();
      impOpen={err:'Ce PDF n\'a pas pu être ouvert.'};renderSheet()})}
  function impTk(g){if(!g)return null;
    var o={};['arr','from','to','train'].forEach(function(k){if(g[k])o[k]=g[k]});
    return Object.keys(o).length?o:null}

  function tripGuess(){
    if(cal.status!=='ok'||V_OLD)return null;
    var skip=(lsGet('maison-trip-skip')||'').split(',');
    var evs=cal.events.filter(function(e){
      if(!e||e.status==='cancelled'||HID.indexOf(e.id)>=0)return false;
      var i=evInfo(e);if(!i||i.n<0||i.allDay)return false;
      return TRIP_RE.test(EVN[e.id]||e.summary||'');
    }).map(function(e){return {e:e,d:evInfo(e).d}}).sort(function(a,b){return a.d-b.d});
    for(var k=0;k<evs.length;k++){
      var go=evs[k];if(skip.indexOf(go.e.id)>=0)continue;
      var back=null;
      for(var j=k+1;j<evs.length;j++){var gap=(evs[j].d-go.d)/864e5;if(gap>0.4&&gap<=30){back=evs[j];break}}
      var dest=tripDest(EVN[go.e.id]||go.e.summary)||(back?tripDest(EVN[back.e.id]||back.e.summary):'');
      if(!dest)continue;
      /* déjà enregistré ? (même destination, ou un voyage qui part le même jour) */
      var gd=iso(go.d),known=trips().some(function(t){
        var a=dPart(t.start),z=dPart(t.end)||a;
        /* déjà enregistré : même destination, ou un trajet qui tombe pendant ce voyage (le retour) */
        return nrm(t.title)===nrm(dest)||(a&&gd>=a&&gd<=z);
      });
      if(known)continue;
      return {id:go.e.id,ids:[go.e.id].concat(back?[back.e.id]:[]),dest:dest,start:go.d,end:back?back.d:null,
        emoji:TRIP_EMO.test((go.e.summary||'')+' '+(back?back.e.summary:''))?'✈️':'🚆'};
    }
    return null;
  }
  function tripGuessHtml(){
    var g=tripGuess();if(!g)return '';
    var dd=fmtDay(iso(g.start),{day:'numeric',month:'short'})+(g.end?' → '+fmtDay(iso(g.end),{day:'numeric',month:'short'}):'');
    return '<div class="tguess"><span class="tg-em" aria-hidden="true">'+esc(g.emoji)+'</span>'+
      '<span class="tg-main"><b>'+esc(g.dest)+'</b><small>📅 '+esc(dd)+'</small></span>'+
      '<button type="button" class="btn tg-go" data-act="tguess-add" data-id="'+esc(g.id)+'">Créer</button>'+
      '<button type="button" class="sx" data-act="tguess-skip" data-id="'+esc(g.id)+'" aria-label="Ignorer">×</button></div>';
  }
  function renderTrips(){var el=$('l-voyages');if(!el)return;
    if(V_OLD){el.innerHTML='<p class="empty">Presque prêt ! Il reste à publier la nouvelle version du script Google pour enregistrer les voyages.</p>';return}
    var all=trips().map(function(t){return {t:t,st:tripState(t)}}),R={now:0,soon:1,nodate:2};
    var up=all.filter(function(x){return x.st.k!=='past'}).sort(function(a,b){if(R[a.st.k]!==R[b.st.k])return R[a.st.k]-R[b.st.k];return a.st.sp.s<b.st.sp.s?-1:a.st.sp.s>b.st.sp.s?1:0});
    var past=all.filter(function(x){return x.st.k==='past'}).sort(function(a,b){return a.st.sp.s<b.st.sp.s?1:-1});
    var tile=function(x){var t=x.t,c=tripCounts(t);
      return '<button class="ttile '+x.st.k+'" data-act="trip-open" data-id="'+esc(t.id)+'"><span class="tt-em" aria-hidden="true">'+esc(tEmo(t))+'</span>'+
        '<span class="tt-main"><span class="tt-t">'+esc(t.title)+'</span><span class="tt-d">'+esc(spanTxt(x.st.sp))+'</span>'+(c?'<span class="tt-c">'+esc(c)+'</span>':'')+'</span>'+
        '<span class="tt-b">'+esc(tripBadge(x.st))+'</span></button>'};
    var nt=nextTrip(),hero='';
    if(nt){var hs=tripState(nt);hero='<button class="thero '+hs.k+'" data-act="trip-open" data-id="'+esc(nt.id)+'"><span class="th-k">'+(hs.k==='now'?'Voyage en cours':'Prochain départ')+'</span><span class="th-t">'+esc(tEmo(nt)+' '+nt.title)+'</span>'+countdownHtml(nt)+'</button>'}
    el.innerHTML=hero+tripGuessHtml()+impBtn()+(up.length?'<div class="trips">'+up.map(tile).join('')+'</div>':empty('voyages','Aucun voyage prévu.<br>Ajoute ton prochain départ avec « + Nouveau ».'))+
      (past.length?'<button type="button" class="lnk donetog" data-act="trips-past" aria-expanded="'+showPast+'">'+(showPast?'▾':'▸')+' Voyages passés ('+past.length+')</button>'+(showPast?'<div class="trips">'+past.map(tile).join('')+'</div>':''):'')}

  /* Page d'un voyage (plein écran) */
  function vview(id,push){
    if((id||null)!==vOpen)vtWhen=null;vOpen=id||null;var el=$('vview');el.hidden=!vOpen;document.documentElement.classList.toggle('q-open',!!vOpen);
    if(vOpen)lsSet('maison-trip',vOpen);
    if(push){try{if(vOpen)history.pushState({v:1},'','#voyage');else if(history.state&&history.state.v)history.back();else history.replaceState(null,'',location.pathname+location.search)}catch(e){}}
    if(vOpen&&vPackOpen){seedTpls();upgradeTpls();upgradeQ()}   /* la valise s'ouvre dépliée : ses listes types doivent exister */
    if(vOpen){renderVView();el.scrollTop=0;var b=el.querySelector('.qv-back');if(b)b.focus({preventScroll:true})}
  }
  window.addEventListener('popstate',function(){if(location.hash!=='#voyage'&&vOpen)vview(null,false)});
  var TPLEMO=['🧳','🎒','⛺','🌤️','🐕','🏠','🏖️','🎿','🏔️','🚗','👶','💼','🎉','🧺'];
  var TPL_SEED=[['🎒','Essentiels',['# 🪪 Papiers et argent','Papiers d\'identité','Billets et réservations','Carte bancaire','Clés de la maison',
      '# 💻 Tech','Chargeur de téléphone','Batterie externe','Adaptateur de prise','Écouteurs',
      '# 🧴 Toilette et santé','Médicaments','Brosse à dents et dentifrice','Trousse de toilette',
      '# 👖 Vêtements','Pyjama','n× Sous-vêtements','n× Chaussettes','n× Hauts','Bas','Veste','Chaussures','Lunettes de soleil',
      '# 🐶 Kimchi','Garde de Kimchi organisée']],
    ['⛺','Camping',['# ⚠️ À ne pas oublier','Passeport','Passeport de Kimchi','Cadenas',
      '# 👖 Vêtements','T-shirts (4 + 1 de secours)','Sous-vêtements (4 + 1 de secours)','Chaussettes (4 + 1 de secours)','1 pull','1 pantalon « dégueu »','1 jean','Pantalon habillé','Chemise','Pyjama','Kway','Tenue de sport','2e paire de chaussures',
      '# 🧴 Hygiène','Brosse à dents','Petite brosse','Dentifrice','Soins de peau','Déodorant','Parfum',
      '# 💻 Tech','Batterie externe','Chargeur de téléphone','Écouteurs','Ordinateur portable et son chargeur',
      '# 🐶 Kimchi','Laisse','Laisse rétractable','Longe','Collier','Friandises','Sacs à crottes','Truc à mâcher','Petscool','Balle','Corde','Gourde de Kimchi','Sac à dos de Kimchi',
      '# ⛺ Camping','Tente','Sacs de couchage','Matelas gonflables','Lampes frontales','Réchaud et gaz','Briquet','Gourde',
      '# 🎉 Bonus','Jeu de cartes','Liseuse','Peluche']],
    ['🌤️','Sortie à la journée',['# 🎒 Dans le sac','Gourde','Pique-nique','Batterie externe','Mouchoirs',
      '# 🌞 Météo','Crème solaire','Lunettes de soleil','Casquette','Veste de pluie',
      '# 🪪 Essentiels','Carte bancaire','Clés']],
    ['🐕','Avec Kimchi',['# 🍽️ Repas','Croquettes','Gamelles','Friandises',
      '# 🦮 Balade','Laisse et harnais','Sacs à crottes','Longe',
      '# 💊 Santé','Médicaments de Kimchi','Carnet de santé',
      '# 😴 Confort','Panier ou couverture','Jouet','Serviette pour le chien']],
    ['🏠','Sans Kimchi',['# 🐕 Organisation de la garde','Garde de Kimchi organisée','Clés pour le gardien','Numéro du véto donné',
      '# 🥣 À laisser au gardien','Croquettes','Médicaments de Kimchi','Carnet de santé']]];
  function packOf(tid){return kids(tid,'valise')[0]||null}
  /* Déplacer un objet d'une catégorie à l'autre : appui long puis glisser, comme les courses.
     Les titres restent en place et servent de repères : lâcher sous un titre range dedans. */
  var pDrag=null,pNoClick=0;
  (function(){
    var pend=null,HOLD=350;
    function begin(li,y){var ul=li.parentElement,r=li.getBoundingClientRect();
      pDrag={li:li,ul:ul,i:+li.getAttribute('data-i'),y:y,y0:y,top0:r.top,sc:scrollerOf(li),raf:0};
      li.classList.add('pdrag');ul.classList.add('pdragging');
      try{if(navigator.vibrate)navigator.vibrate(12)}catch(e){}
      var sel=window.getSelection&&window.getSelection();if(sel&&sel.removeAllRanges)sel.removeAllRanges();
      frame()}
    function frame(){
      if(!pDrag)return;var d=pDrag,li=d.li,y=d.y;
      var vh=window.innerHeight,sp=y<90?-Math.ceil((90-y)/6):y>vh-110?Math.ceil((y-(vh-110))/6):0;
      if(sp){if(d.sc)d.sc.scrollTop+=sp;else window.scrollBy(0,sp);d.top0-=sp}
      var mid,moved=true;
      while(moved){moved=false;
        var nx=li.nextElementSibling,pv=li.previousElementSibling;
        if(nx){var rn=nx.getBoundingClientRect();mid=rn.top+rn.height/2;if(rn.height&&y>mid){d.ul.insertBefore(li,nx.nextSibling);moved=true;continue}}
        if(pv){var rp=pv.getBoundingClientRect();mid=rp.top+rp.height/2;if(rp.height&&y<mid){d.ul.insertBefore(li,pv);moved=true}}}
      li.style.transform='';var lay=li.getBoundingClientRect().top;
      li.style.transform='translateY('+(d.top0+(y-d.y0)-lay)+'px)';
      d.raf=requestAnimationFrame(frame)}
    function finish(){
      var d=pDrag;if(!d)return;cancelAnimationFrame(d.raf);pDrag=null;pNoClick=Date.now()+500;
      d.li.classList.remove('pdrag');d.ul.classList.remove('pdragging');d.li.style.transform='';
      var t=vOpen&&find('voyages',vOpen);if(!t){vPaint();return}
      var src=pitems((packOf(t.id)||{items:[]}).items),me=src[d.i];
      if(!me||me.h){vPaint();return}
      var lis=[].slice.call(d.ul.children),pos=lis.indexOf(d.li),prev=null,k;
      for(k=pos-1;k>=0;k--){var n=+lis[k].getAttribute('data-i');if(!isNaN(n)){prev=src[n];break}}
      src.splice(src.indexOf(me),1);
      src.splice(prev?src.indexOf(prev)+1:0,0,me);
      setPack(t.id,src);vPaint()}
    function cancelPend(){if(pend){clearTimeout(pend.t);pend=null}}
    function start(e,x,y){if(!e.target.closest)return;
      var li=e.target.closest('.vpack .steps>li.step');
      if(!li||isNaN(+li.getAttribute('data-i')))return;
      if(e.target.closest('input,select'))return;           /* un renommage en cours ne se glisse pas */
      cancelPend();pend={li:li,x:x,y:y,t:setTimeout(function(){var q=pend;pend=null;if(q)begin(q.li,q.y)},HOLD)}}
    function move(x,y,e){
      if(pDrag){pDrag.y=y;if(e&&e.cancelable)e.preventDefault();return}
      if(pend&&(Math.abs(x-pend.x)>8||Math.abs(y-pend.y)>8))cancelPend()}
    document.addEventListener('touchstart',function(e){if(e.touches.length!==1){cancelPend();return}var t=e.touches[0];start(e,t.clientX,t.clientY)},{passive:true});
    document.addEventListener('touchmove',function(e){var t=e.touches[0];if(t)move(t.clientX,t.clientY,e)},{passive:false});
    document.addEventListener('touchend',function(){cancelPend();finish()});
    document.addEventListener('touchcancel',function(){cancelPend();finish()});
    document.addEventListener('mousedown',function(e){if(e.button===0)start(e,e.clientX,e.clientY)});
    document.addEventListener('mousemove',function(e){move(e.clientX,e.clientY,e)});
    document.addEventListener('mouseup',function(){cancelPend();finish()});
    document.addEventListener('contextmenu',function(e){if(pDrag||(e.target.closest&&e.target.closest('.vpack .steps>li.step')))e.preventDefault()});
    document.addEventListener('click',function(e){if(Date.now()<pNoClick&&e.target.closest&&e.target.closest('.vpack .steps>li')){e.preventDefault();e.stopPropagation()}},true);
  })();
  /* Renommer un objet de la valise en touchant son texte, comme une mini-quête */
  function packRen(b){
    var i=+b.getAttribute('data-i'),t=vOpen&&find('voyages',vOpen),li=b.parentElement;
    if(!t||!li||isNaN(i))return;
    var cur=b.textContent,fini=false;
    var x0=pitems((packOf(t.id)||{items:[]}).items)[i]||{},w=x0.w||'';
    var box=document.createElement('span');box.className='pk-ren';
    var inp=document.createElement('input');
    inp.className='in pk-ed';inp.value=cur;inp.maxLength=80;
    inp.setAttribute('enterkeyhint','done');inp.setAttribute('aria-label','Renommer : '+cur);
    box.appendChild(inp);
    /* Le même geste sert à dire à qui sont ces affaires */
    var sel=document.createElement('select');sel.className='pk-ws';
    sel.setAttribute('aria-label','À qui sont ces affaires');
    [['','Les deux'],['1',pplName('1')],['2',pplName('2')]].forEach(function(o){
      var op=document.createElement('option');op.value=o[0];op.textContent=o[1];
      if(w===o[0])op.selected=true;sel.appendChild(op)});
    sel.addEventListener('change',function(){w=sel.value});
    box.appendChild(sel);
    li.replaceChild(box,b);
    inp.focus();try{inp.setSelectionRange(cur.length,cur.length)}catch(e){}
    var end=function(save){
      if(fini)return;fini=true;
      var v=inp.value.trim().slice(0,80);inp.blur();sel.blur();
      var it=pitems((packOf(t.id)||{items:[]}).items),x=it[i],ch=false;
      if(save&&x&&!x.h){
        if(v&&v!==cur){x.t=v;ch=true}
        if((x.w||'')!==w){if(w)x.w=w;else delete x.w;ch=true}}
      if(ch)setPack(t.id,it);
      vPaint()};
    var key=function(e){
      if(e.key==='Enter'){e.preventDefault();e.stopPropagation();end(true)}
      else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();end(false)}};
    var out=function(){setTimeout(function(){
      if(box.contains(document.activeElement))return;   /* on est juste passé au sélecteur */
      end(true)},0)};
    inp.addEventListener('keydown',key);inp.addEventListener('focusout',out);
    sel.addEventListener('keydown',key);sel.addEventListener('focusout',out)}
  function setPack(tid,items){var v=packOf(tid);items=items.slice(0,200);
    if(v)upd('voyages',v.id,{items:items});else addDoc('voyages',{trip:tid,type:'valise',title:'Valise',items:items,done:false})}
  function pcopy(x,done){var o={t:x.t,done:done===undefined?!!x.done:done};if(x.q)o.q=x.q;if(x.w)o.w=x.w;return o}
  function pitems(arr){return (arr||[]).map(function(x){return x.h?{h:x.h}:pcopy(x)})}
  /* Trois onglets dans la valise : les deux, puis chacun. Les affaires communes restent visibles. */
  var LS_WHO='maison-pack-who',pkWho=lsGet(LS_WHO)||'';
  /* Les onglets s'affichent toujours : sans prénoms réglés dans le script, on dit
     « Personne 1 » / « Personne 2 », comme la wishlist le fait déjà. */
  function pplName(w){return whoLabel('p'+w)}
  function pplIni(w){var k='p'+w;if(!PEOPLE[k])return w;   /* pas de prénom : le numéro suffit */
    var a=(PEOPLE.p1||'').charAt(0),b=(PEOPLE.p2||'').charAt(0);
    return PEOPLE[k].slice(0,(a&&b&&a.toLowerCase()===b.toLowerCase())?2:1).toUpperCase()}
  function pkShow(x){return !pkWho||!x.w||x.w===pkWho}
  /* Nuits du voyage : c'est ce que vaut une quantité « selon le voyage » */
  function nightsOf(t){var sp=t&&tripState(t).sp;
    if(!sp||!sp.s||!sp.e)return 0;return Math.max(0,Math.round((parse(sp.e)-parse(sp.s))/864e5))}
  function qNum(x,nu){if(!x||!x.q)return 0;
    return x.q==='n'?Math.max(1,nu||1):Math.max(1,+x.q||1)}
  /* Le sélecteur de quantité : un petit nombre, et le choix natif par-dessus */
  function qSel(i,x,nu){var q=x&&x.q||'',o='<option value=""'+(q?'':' selected')+'>Sans nombre</option>'+
      '<option value="n"'+(q==='n'?' selected':'')+'>Selon le voyage ('+Math.max(1,nu||1)+')</option>',k;
    for(k=1;k<=12;k++)o+='<option value="'+k+'"'+(q===String(k)?' selected':'')+'>'+k+'</option>';
    return '<span class="pk-q'+(q?'':' none')+(q==='n'?' auto':'')+'"><b>'+(q?qNum(x,nu):'\u2013')+'</b>'+
      '<select data-packq="'+i+'" aria-label="Combien en prendre">'+o+'</select></span>'}
  function pcount(arr){return (arr||[]).filter(function(x){return !x.h}).length}
  function packCopy(fromId){var src=fromId&&packOf(fromId);if(!src||!vOpen)return;
    setPack(vOpen,src.items.map(function(x){return x.h?{h:x.h}:pcopy(x,false)}))}
  /* Listes types : lignes « Valise » sans voyage parent, dans le même onglet du Sheet */
  function tpls(){return S.voyages.filter(function(x){return x.type==='valise'&&!x.trip}).sort(function(a,b){return (a.createdAt||0)-(b.createdAt||0)})}
  function seedItems(lines){return lines.map(function(x){return /^#\s*/.test(x)?{h:x.replace(/^#\s*/,'')}:{t:x,done:false}})}
  function seedTpls(){if(V_OLD||!loaded.voyages||fromCache||tpls().length||lsGet('maison-tpl-seed')==='1')return;lsSet('maison-tpl-seed','1');lsSet('maison-tpl-v2','1');lsSet('maison-tpl-q','1');
    TPL_SEED.forEach(function(x){addDoc('voyages',{trip:'',type:'valise',title:x[1],emoji:x[0],items:seedItems(x[2]),done:false})})}
  /* 16/11 : les listes types passent en sections ; les 5 listes d'origine sont mises à niveau une seule fois */
  function upgradeTpls(){if(V_OLD||!loaded.voyages||fromCache||!tpls().length||lsGet('maison-tpl-v2')==='1')return;
    TPL_SEED.forEach(function(x){var tp=tpls().filter(function(t){return nrm(t.title)===nrm(x[1])})[0];
      if(tp&&!(tp.items||[]).some(function(it){return it.h}))upd('voyages',tp.id,{items:seedItems(x[2])})});
    lsSet('maison-tpl-v2','1')}
  /* 27/11 : les vêtements suivent la durée du voyage. On marque « selon le voyage » les lignes
     de vêtements des listes types, sauf celles où Victor a déjà écrit un nombre lui-même. */
  var PERNUIT=/^(t-?shirts?|hauts?|maillots?|sous-?v[ê e]tements?|slips?|culottes?|cale[çc]ons?|chaussettes?|bas)\b/i;
  function upgradeQ(){if(V_OLD||!loaded.voyages||fromCache||lsGet('maison-tpl-q')==='1'||!tpls().length)return;
    lsSet('maison-tpl-q','1');
    tpls().forEach(function(tp){var it=pitems(tp.items),ch=false;
      it.forEach(function(x){if(!x.h&&!x.q&&!/\d/.test(x.t)&&PERNUIT.test(x.t)){x.q='n';ch=true}});
      if(ch)upd('voyages',tp.id,{items:it})})}
  function applyTpl(id){var tp=find('voyages',id);if(!tp||!vOpen)return;var p=packOf(vOpen),cur=pitems(p?p.items:[]),have={},n=0,curKey=null;
    cur.forEach(function(x){if(x.t)have[nrm(x.t)]=1});
    (tp.items||[]).forEach(function(x){
      if(x.h){curKey=nrm(x.h);if(!cur.some(function(y){return y.h&&nrm(y.h)===curKey}))cur.push({h:x.h});return}
      if(x.t&&!have[nrm(x.t)]){
        var at=cur.length;
        if(curKey!==null){for(var j=0;j<cur.length;j++)if(cur[j].h&&nrm(cur[j].h)===curKey){at=j+1;while(at<cur.length&&!cur[at].h)at++;break}}
        cur.splice(at,0,pcopy(x,false));have[nrm(x.t)]=1;n++}});
    if(n)setPack(vOpen,cur);toastMsg(n?'« '+tp.title+' » : '+n+' objet'+(n>1?'s':'')+' ajouté'+(n>1?'s':''):'Tout est déjà dans la valise')}
  function vPack(t){var v=packOf(t.id),items=v?v.items:[],nu=nightsOf(t);
    var form='<form class="stepform" data-form="pack"><input class="in" maxlength="80" data-packinput required enterkeyhint="done" placeholder="Ajouter…" aria-label="Ajouter à la valise"><button class="btn" type="submit">+</button></form>';
    var T=tpls(),chips='<div class="lab">Ajouter une liste type</div><div class="tchips">'+T.map(function(tp){return '<button class="tchip" data-act="tpl-use" data-id="'+esc(tp.id)+'">'+esc((tp.emoji||'🧳')+' '+tp.title)+' <i>'+pcount(tp.items)+'</i></button>'}).join('')+
      '<button class="tchip ghost" data-act="tpl-mgr">⚙️ Gérer les listes</button></div>';
    if(!items.length){
      var others=trips().filter(function(o){var p=packOf(o.id);return o.id!==t.id&&p&&pcount(p.items)});
      return '<div class="vpack">'+tabs+'<p class="empty">La valise est vide.</p>'+chips+
        (others.length?'<select class="in" data-pack-copy aria-label="Copier la valise d\'un autre voyage"><option value="">Ou copier la valise d\'un autre voyage…</option>'+others.map(function(o){return '<option value="'+esc(o.id)+'">'+esc(tEmo(o)+' '+o.title)+'</option>'}).join('')+'</select>':'')+
        '<div class="lab">Ou ajoute tes objets un par un</div>'+form+'</div>'}
    var tabs='<div class="cfil pkwho" role="tablist" aria-label="À qui sont les affaires">'+
      [['','Les deux'],['1',pplName('1')],['2',pplName('2')]].map(function(f){
        return '<button type="button" role="tab" class="vtw'+(pkWho===f[0]?' on':'')+'" aria-selected="'+(pkWho===f[0])+'" data-act="pk-who" data-v="'+f[0]+'">'+esc(f[1])+'</button>'}).join('')+'</div>';
    var vis=items.filter(function(x){return !x.h&&pkShow(x)});
    var nb=vis.length,done=vis.filter(function(x){return x.done}).length,pc=nb?Math.round(done/nb*100):0;
    /* tri : chaque section garde ses objets, les cochés descendent dans leur section */
    var secs=[],curS={h:null,rows:[]};
    items.forEach(function(x,i){if(x.h){if(curS.rows.length||curS.h)secs.push(curS);curS={h:x.h,hi:i,rows:[]}}else if(pkShow(x))curS.rows.push({x:x,i:i})});
    if(curS.rows.length||curS.h)secs.push(curS);
    var srt=[];secs.forEach(function(sc){if(pkWho&&!sc.rows.length)return;   /* catégorie vide pour cette personne */
      if(sc.h)srt.push({hdr:sc.h,i:sc.hi});sc.rows.sort(function(a,b){return (a.x.done?1:0)-(b.x.done?1:0)||a.i-b.i}).forEach(function(r){srt.push(r)})});
    return '<div class="vpack">'+tabs+'<div class="qc-prog"><div class="bar"><i style="width:'+pc+'%"></i></div><span>'+done+'/'+nb+(nb&&done===nb?' · prête ! 🎉':'')+'</span></div>'+form+
      '<ul class="steps">'+srt.map(function(o){if(o.hdr)return '<li class="vt-g pk-g" data-i="'+o.i+'">'+esc(o.hdr)+'</li>';var x=o.x,i=o.i;return '<li class="step'+(x.done?' done':'')+'" data-i="'+i+'"><button class="chk" data-act="pack-tog" data-i="'+i+'" aria-label="'+(x.done?'Ressortir : ':'Dans la valise : ')+esc(x.t)+'">'+CHECK+'</button>'+qSel(i,x,nu)+(x.w&&!pkWho?'<span class="pk-w'+(pplIni(x.w).length>1?' two':'')+'" title="'+esc(pplName(x.w))+'">'+esc(pplIni(x.w))+'</span>':'')+'<button class="pk-t" data-act="pack-ren" data-i="'+i+'">'+esc(x.t)+'</button><button class="sx" data-act="pack-del" data-i="'+i+'" aria-label="Retirer : '+esc(x.t)+'" title="Retirer">×</button></li>'}).join('')+'</ul>'+
      '<div class="prow">'+(done?'<button class="lnk" data-act="pack-reset">'+UNDO+'Tout décocher</button>':'')+'<button class="lnk" data-act="tpl-from-pack">💾 Enregistrer comme liste type</button></div>'+chips+'</div>'}
  /* Départ = date et heure de l'aller, enregistrées sur le voyage lui-même */
  function departAt(t){if(!t.start)return null;var h=hPart(t.start);return h?{d:new Date(dPart(t.start)+'T'+h),exact:true}:{d:parse(dPart(t.start)),exact:false}}
  /* Compte à rebours façon panneau d'aéroport : une case par chiffre, qui bascule quand il change */
  function flapParts(ms){var s=Math.max(0,Math.floor(ms/1000));return [String(Math.floor(s/86400)).padStart(2,'0'),pad(Math.floor(s%86400/3600)),pad(Math.floor(s%3600/60)),pad(s%60)]}
  function flapInner(ms){var L=['jours','heures','min','sec'];
    return flapParts(ms).map(function(v,i){return '<span class="fg"><span class="fd">'+v.split('').map(function(c){return '<i><b>'+c+'</b></i>'}).join('')+'</span><small>'+L[i]+'</small></span>'}).join('<span class="fsep" aria-hidden="true"><b></b><b></b></span>')}
  function tickFlaps(){var now=Date.now();
    [].forEach.call(document.querySelectorAll('.flap[data-cd]'),function(el){var p=flapParts(Number(el.getAttribute('data-cd'))-now),G=el.querySelectorAll('.fd');
      if(G.length!==4||G[0].children.length!==p[0].length){el.innerHTML=flapInner(Number(el.getAttribute('data-cd'))-now);return}
      p.forEach(function(v,i){var C=G[i].children;for(var k=0;k<C.length;k++){var b=C[k].firstChild;if(b.textContent!==v[k]){b.textContent=v[k];C[k].classList.remove('flip');void C[k].offsetWidth;C[k].classList.add('flip')}}});
      el.setAttribute('aria-label','Départ dans '+Number(p[0])+' jours, '+Number(p[1])+' heures et '+Number(p[2])+' minutes')})}
  setInterval(function(){if(!document.hidden)tickFlaps()},1000);
  function countdownHtml(t){var st=tripState(t);
    if(st.k==='now'){var r=hPart(t.end)&&dPart(t.end)===iso(new Date())?' · retour aujourd\'hui à '+hPart(t.end):'';return '<span class="vcd-now">🌴 En plein voyage · jour '+st.day+' sur '+st.tot+esc(r)+'</span>'}
    if(st.k==='past')return '<span class="vcd-past">Voyage terminé</span>';
    var da=departAt(t);if(!da)return '<span class="vcd-past">Choisis la date de départ pour lancer le compte à rebours</span>';
    return '<span class="flap" role="timer" data-cd="'+da.d.getTime()+'">'+flapInner(da.d-Date.now())+'</span>'+
      '<span class="vcd-sub">Départ '+esc(relDay(dPart(t.start)))+(da.exact?' à '+esc(hPart(t.start)):'')+'</span>'}
  /* Événements d'agenda rattachés à un voyage : les billets de train vivent souvent là */
  function tEvIds(t){return Array.isArray(t.evs)?t.evs.filter(Boolean).map(String):[]}
  function tEvs(t){var ids=tEvIds(t);if(!ids.length||cal.status!=='ok')return[];
    return cal.events.filter(function(e){return e&&ids.indexOf(e.id)>=0})
      .sort(function(a,b){var x=evInfo(a),y=evInfo(b);return(x?+x.d:0)-(y?+y.d:0)})}
  function tEvSet(t,ids){upd('voyages',t.id,{evs:ids.length?ids:null})}
  function evWhen(e){var i=evInfo(e);if(!i)return'';
    var d=cap(fmtDay(iso(i.d),{weekday:'short',day:'numeric',month:'short'}));
    if(i.allDay)return d+' \u00b7 toute la journ\u00e9e';
    var f=(e.end&&e.end.dateTime)?new Date(e.end.dateTime):null;
    return d+' \u00b7 '+hm(i.d)+((f&&!isNaN(f.getTime())&&f>i.d)?' \u2192 '+hm(f):'')}
  function tEvRow(e){
    return '<article class="vcard tev"><div class="vc-top"><div class="vc-h" role="button" tabindex="0" data-act="ev-edit" data-id="'+esc(e.id)+'" aria-label="Détails : '+esc(EVN[e.id]||e.summary||'')+'">'+
      '<span class="em" aria-hidden="true">\ud83d\uddd3\ufe0f</span><div class="main"><span class="t">'+esc(EVN[e.id]||e.summary||'Sans titre')+'</span>'+
      '<span class="sub">'+esc(evWhen(e))+'</span>'+(e.location?'<span class="vmeta">'+esc(e.location)+'</span>':'')+'</div></div>'+
      '<button class="sx" data-act="tev-off" data-id="'+esc(e.id)+'" aria-label="Détacher de ce voyage" title="Détacher">\u00d7</button></div></article>'}
  /* Un événement d'agenda lu comme un billet : c'est tout l'intérêt de le rattacher.
     L'heure vient de l'événement lui-même ; le titre, le lieu et les notes passent par
     l'analyseur de billets pour la gare, le numéro de train et la destination. */
  function evOrig(title){var t=String(title||'').replace(/[\ud83d\ude86\ud83d\ude84\ud83d\ude85\ud83d\ude82\u2708\ufe0f\u2708\ud83d\udeeb\ud83d\udeec\u26f4\ud83d\udea2\ud83d\udecc]/g,' ');
    var m=/^(.*?)\s*(?:\u2192|->|=>)\s*(.+)$/.exec(t);if(!m)return'';
    var g=m[1].replace(/\b(train|tgv|ouigo|inoui|intercit[ée]s?|ter|eurostar|thalys|vol|avion|flight|ferry|bateau|bus|navette|trajet|aller|retour)\b/ig,'').replace(/\s+/g,' ').trim();
    return g.length>1?g:''}
  /* Le script déployé envoie-t-il autre chose que le titre et l'heure de début ? */
  function calRich(){return cal.status==='ok'&&cal.events.some(function(e){return e&&e.end})}
  function evLeg(e){var i=evInfo(e);if(!i)return null;
    var ttl=EVN[e.id]||e.summary||'';
    var txt=[ttl,e.location||'',e.desc||''].filter(Boolean).join('\n');
    var p=BIL.parse(txt)||{},g=p.go||{};
    var fin=(e.end&&e.end.dateTime)?new Date(e.end.dateTime):null;
    return{date:iso(i.d),dep:i.allDay?'':hm(i.d),
      arr:(fin&&!isNaN(fin.getTime())&&fin>i.d)?hm(fin):(g.arr||''),
      /* On ne devine rien de plus : une gare seulement si le titre ressemble vraiment à un
         trajet, et jamais d'heure inventée — un champ vide vaut mieux qu'un champ faux. */
      from:g.from||evOrig(ttl),to:g.to||((TRIP_RE.test(ttl)||/\u2192|->|=>/.test(ttl))?tripDest(ttl):'')||'',train:g.train||''}}
  function evFill(t){var EV=t&&tEvs(t);if(!EV||!EV.length)return null;
    var go=evLeg(EV[0]),back=EV.length>1?evLeg(EV[EV.length-1]):null;
    if(!go)return null;
    if(back&&back.date===go.date&&back.dep===go.dep)back=null;
    return{go:go,back:back,dest:(t.title||BIL.city(go.to)||''),fill:t.id,src:'agenda'}}
  /* Choisir les événements à rattacher : ceux qui tombent pendant le voyage d'abord */
  function evPickPanel(){var t=evPick&&find('voyages',evPick);if(!t)return'<div class="panel"></div>';
    var ids=tEvIds(t),sD=dPart(t.start),eD=dPart(t.end)||sD;
    var all=(cal.status==='ok'?cal.events:[]).filter(function(e){return e&&evInfo(e)})
      .sort(function(a,b){return +evInfo(a).d-+evInfo(b).d});
    var dur=function(e){var d=iso(evInfo(e).d);return sD&&d>=sD&&d<=eD},dedans=all.filter(dur),dehors=all.filter(function(e){return !dur(e)});
    var row=function(e){var on=ids.indexOf(e.id)>=0;
      return '<button type="button" class="epk'+(on?' on':'')+'" data-act="tev-tog" data-id="'+esc(e.id)+'">'+
        '<span class="epk-c" aria-hidden="true">'+(on?CHECK:'')+'</span>'+
        '<span class="epk-m"><b>'+esc(EVN[e.id]||e.summary||'Sans titre')+'</b><small>'+esc(evWhen(e))+'</small></span></button>'};
    var h='<div class="panel"><div class="pj-title">Lier à l\'agenda</div>';
    if(!all.length)h+='<p class="empty">'+(cal.status==='ok'?'Aucun événement dans les 35 prochains jours.':'Agenda indisponible.')+'</p>';
    if(dedans.length)h+='<div class="epk-s">Pendant le voyage</div>'+dedans.map(row).join('');
    if(dehors.length)h+='<div class="epk-s">'+(dedans.length?'Autres':'Prochains événements')+'</div>'+dehors.map(row).join('');
    return h+'<div class="prow"><button class="btn valid" data-act="evpick-done">Terminé</button></div></div>'}
  function vSecH(ic,lab,type,act,blab){return '<div class="vsec-h"><h3>'+ic+' '+lab+'</h3>'+
    (type?'<button class="mini" data-act="v-add" data-v="'+type+'">+ Ajouter</button>'
        :act?'<button class="mini" data-act="'+act+'">'+esc(blab||'+ Ajouter')+'</button>':'')+'</div>'}
  function vStay(k){var btn=k.place?'<a class="btn ghost" href="'+esc(mapsUrl(k.place))+'" target="_blank" rel="noopener noreferrer">📍 Plan ↗</a>':'';
    return '<article class="vcard"><div class="vc-top"><div class="vc-h" role="button" tabindex="0" data-act="v-item" data-id="'+esc(k.id)+'" aria-label="Modifier : '+esc(k.title)+'"><span class="em" aria-hidden="true">'+(k.hk==='ami'?'🏡':'🛏️')+'</span><div class="main"><span class="t">'+esc(k.title)+'</span>'+(k.place?'<span class="sub">'+esc(k.place)+'</span>':'')+(k.notes?'<span class="vmeta">'+esc(k.notes)+'</span>':'')+'</div></div>'+btn+'</div></article>'}
  /* Trucs à faire du voyage (avant, sur place, après) : checklist comme une quête */
  var WHEN=[['avant','Avant'],['place','Sur place'],['apres','Après']],WHENL={avant:'Avant le départ',place:'Sur place',apres:'Au retour'};
  function whenOf(k){return WHENL[k.when]?k.when:'place'}
  function defWhen(t){var k=tripState(t).k;return k==='now'?'place':k==='past'?'apres':'avant'}
  function vTodo(t){var A=kids(t.id,'activite').sort(function(a,b){return (a.createdAt||0)-(b.createdAt||0)}),dn=A.filter(function(x){return x.done}).length,w=vtWhen||defWhen(t);
    var h='<div class="vsec-h"><h3>✅ Trucs à faire</h3></div><section class="vtodo">';
    if(A.length)h+='<div class="qc-prog"><div class="bar"><i style="width:'+Math.round(dn/A.length*100)+'%"></i></div><span>'+dn+'/'+A.length+'</span></div>';
    WHEN.forEach(function(g){var L=A.filter(function(x){return whenOf(x)===g[0]});if(!L.length)return;
      h+='<div class="vt-g">'+WHENL[g[0]]+'</div><ul class="tq-steps">'+L.map(function(k){var id=esc(k.id);
        return '<li class="tq-step'+(k.done?' done':'')+'"><button class="chk" data-act="v-done" data-id="'+id+'" aria-label="'+(k.done?'Pas encore fait : ':'Fait : ')+esc(k.title)+'">'+CHECK+'</button><button class="tq-st" data-act="v-item" data-id="'+id+'" aria-label="Modifier : '+esc(k.title)+'">'+esc(k.title)+(k.start?'<small class="vt-d">'+esc(cap(fmtDay(dPart(k.start))))+'</small>':'')+'</button></li>'}).join('')+'</ul>'});
    h+='<form class="vt-add" id="f-vtodo"><div class="vt-when" role="radiogroup" aria-label="Quand">'+WHEN.map(function(g){return '<button type="button" class="vtw'+(w===g[0]?' on':'')+'" role="radio" aria-checked="'+(w===g[0])+'" data-act="vt-when" data-v="'+g[0]+'">'+g[1]+'</button>'}).join('')+'</div>'+
      '<div class="vt-row"><input class="in" id="vt-in" maxlength="120" autocomplete="off" placeholder="Ajouter…" aria-label="Nouveau truc à faire"><button class="btn">OK</button></div></form>';
    return h+'</section>'}
  /* Ce que le billet importé disait de ce trajet : gares, arrivée, numéro de train */
  function tkOf(t,step){var k=step===1?'back':'go';return(t.tk&&typeof t.tk==='object'&&t.tk[k])||null}
  function tkLine(t,step){var d=tkOf(t,step);if(!d)return'';
    var p=[];if(d.from&&d.to)p.push(d.from+' \u2192 '+d.to);
    if(d.train)p.push(d.train);
    return p.length?'<small class="vl-tk">'+esc(p.join(' \u00b7 '))+'</small>':''}
  /* Durée entre deux heures ; après minuit, le trajet passe au lendemain */
  function runTxt(dep,arr){
    if(!/^\d{2}:\d{2}$/.test(dep||'')||!/^\d{2}:\d{2}$/.test(arr||''))return'';
    var a=+dep.slice(0,2)*60+ +dep.slice(3),b=+arr.slice(0,2)*60+ +arr.slice(3),d=b-a;
    if(d<0)d+=1440;if(!d)return'';
    var h=Math.floor(d/60),m=d%60;
    return h?(h+' h'+(m?' '+(m<10?'0':'')+m:'')):(m+' min')}
  function vMain(t){var h='';
    var sD=dPart(t.start),eD=dPart(t.end);
    /* Un bloc par trajet, comme un billet de train : date et heure sont deux champs
       distincts et visibles ; la date ouvre le calendrier (aller, puis retour). */
    var leg=function(lab,aria,p,v,day,step){var op=vCal&&vCalStep===step,
      /* retour le jour même : le dire plutôt que répéter la date de l'aller */
      dtx=day?(step===1&&day===sD?'Même jour':cap(fmtDay(day,{weekday:'short',day:'numeric',month:'short'}))):'Choisir';
      var dep=hPart(v),arr=(tkOf(t,step)||{}).arr||'',dur=runTxt(dep,arr);
      var hf=function(cl,sub,fld,val,al){return '<label class="vf vft'+(day?'':' off')+'"><small>'+sub+'</small>'+
        '<input class="vt-i" type="time" data-trip="'+fld+'" value="'+esc(val)+'"'+(day?'':' disabled')+' aria-label="'+al+'"></label>'};
      return '<div class="vleg'+(day?'':' off')+'"><span class="vg-n"><i aria-hidden="true"></i>'+lab+'</span>'+
        '<button type="button" class="vf vfd vfw'+(op?' open':'')+(day?' set':'')+'" data-act="vcal" data-step="'+step+'" aria-expanded="'+op+'"><small>Date</small><b>'+esc(dtx)+'</b></button>'+
        '<div class="vrun">'+hf('','Départ',p+'T',dep,'Heure de départ '+aria)+
          '<span class="vrl" aria-hidden="true"><i class="vrt">'+esc(tEmo(t))+'</i>'+(dur?'<b class="vrd">'+dur+'</b>':'')+'</span>'+
          hf('','Arrivée',p+'A',arr,'Heure d\'arrivée '+aria)+'</div>'+
        tkLine(t,step)+'</div>'};
    h+='<section class="vinfo"><div class="vi-row"><button type="button" class="ibtn'+(vEmoOpen?' open':'')+'" data-act="trip-emo-tog" aria-label="Changer l\'icône">'+esc(tEmo(t))+'</button>'+
      '<input class="in vi-title" maxlength="80" data-trip="title" value="'+esc(t.title)+'" aria-label="Destination" placeholder="Destination"></div>'+
      (vEmoOpen?'<div class="emos pop">'+TRIPEMO.map(function(e){return '<button type="button" class="emo'+(t.emoji===e?' on':'')+'" data-act="trip-emo" data-e="'+e+'" aria-label="Icône '+e+'">'+e+'</button>'}).join('')+'</div>':'')+
      '<div class="vtrip">'+leg('Aller','de l\'aller','start',t.start,sD,0)+leg('Retour','du retour','end',t.end,eD,1)+'</div>'+
      (vCal?rangeCal(sD,eD,vCalM,'vcal',t.id,vCalStep===1?'Et le retour, c\'est quand&nbsp;?':'Quel jour on part&nbsp;?'):'')+
      '</section>';
    /* Billet et agenda : replié par défaut, ça ne doit pas manger la page */
    var EV=tEvs(t);
    h+='<button class="vfold" data-act="tk-fold" aria-expanded="'+vTkOpen+'"><span>\ud83d\uddd3\ufe0f Dans l\'agenda</span><i>'+
      (EV.length?EV.length+' événement'+(EV.length>1?'s':''):'')+'</i><b>'+(vTkOpen?'▾':'▸')+'</b></button>'+
      (vTkOpen?('<div class="vtk">'+EV.map(tEvRow).join('')+
        '<button class="vtk-b" data-act="tev-add">\ud83d\uddd3\ufe0f Lier un événement</button>'+
        (EV.length?'<button class="vtk-b" data-act="tev-fill">✨ Remplir le voyage avec ces événements</button>':'')+'</div>'):'');
    var H=kids(t.id,'logement').sort(byStart);
    h+=vSecH('🛏️','Hébergement','logement')+(H.length?H.map(vStay).join(''):'<p class="vempty">Pas encore d\'hébergement.</p>');
    h+=vTodo(t);
    var P=packOf(t.id),pn=P?pcount(P.items):0,pd=P?P.items.filter(function(x){return !x.h&&x.done}).length:0;
    var pnu=nightsOf(t);
    h+='<button class="vfold" data-act="pack-fold" aria-expanded="'+vPackOpen+'"><span>🧳 Valise</span><i>'+(pnu?pnu+' nuit'+(pnu>1?'s':'')+' · ':'')+(pn?pd+'/'+pn:'vide')+'</i><b>'+(vPackOpen?'▾':'▸')+'</b></button>'+(vPackOpen?vPack(t):'');
    h+='<div class="vdel"><button class="lnk del" data-act="trip-del">'+(vDelConfirm?'Oui, supprimer « '+esc(t.title)+' » et tout son contenu':'Supprimer ce voyage')+'</button>'+(vNew===t.id?'<button class="btn valid vi-ok" data-act="trip-ok">Valider</button>':'')+'</div>';
    return h}
  function renderVView(){if(!vOpen)return;var B=$('vv-body');if(!B)return;
    var ae=document.activeElement,t=find('voyages',vOpen);
    /* un doigt est posé sur la page : la reconstruire maintenant avalerait l'appui */
    if(vPressed&&!vForce)return;
    /* Un champ qui a le focus n'est jamais remplacé, même vide : sur mobile, reconstruire la
       page sous un champ qu'on vient de toucher referme le clavier aussitôt (bug v110). */
    if(vSkip||(!vForce&&vTyping())){if(t)$('vv-title').textContent=tEmo(t)+' '+t.title;return}
    if(!t||t.type!=='voyage'){if(loaded.voyages&&!fromCache)vview(null,true);else B.innerHTML='<p class="empty">Chargement…</p>';return}
    var st=tripState(t);
    $('vv-title').textContent=tEmo(t)+' '+t.title;
    $('vv-sub').textContent=spanTxt(st.sp)+(st.k==='nodate'?'':' · '+tripBadge(st));
    var vi=$('vt-in'),keep=vi?vi.value:'';
    B.innerHTML=vMain(t);
    vi=$('vt-in');if(vi&&keep)vi.value=keep;if(vi&&vtFocus){vtFocus=false;try{vi.focus({preventScroll:true})}catch(e){vi.focus()}}
  }
  function tripDelete(id){var all=[find('voyages',id)].concat(kids(id)).filter(Boolean);if(!all.length)return;lastMulti=JSON.parse(JSON.stringify(all));
    vDelConfirm=false;if(vOpen===id)vview(null,true);
    all.forEach(function(o){delDoc('voyages',o.id)});
    var el=$('toast');el.innerHTML='<span>Voyage supprimé</span><button type="button" data-act="undo-multi">Annuler</button>';el.hidden=false;
    clearTimeout(toastT);toastT=setTimeout(function(){lastMulti=null;hideToast()},8000)}
  /* Champs du voyage : enregistrés sans redessiner la page, pour ne pas perdre le champ suivant en cours de saisie */
  function vTyping(){var ae=document.activeElement,V=$('vview');
    if(!ae||!V||!V.contains(ae))return false;
    if(ae.isContentEditable)return true;
    if(ae.tagName==='TEXTAREA'||ae.tagName==='SELECT')return true;
    return ae.tagName==='INPUT'&&!/^(button|submit|reset|checkbox|radio|file|image)$/i.test(ae.type||'text')}
  var vSkip=false;
  var vCal=false,vCalM=null,vCalStep=0;   /* 1 = on attend le jour du retour */
  var vForce=false;
  function vPaint(){vForce=true;try{renderVView()}finally{vForce=false}}
  function tripField(f,v){vSkip=true;try{tripField_(f,v)}finally{vSkip=false}}
  function tripField_(f,v){var t=vOpen&&find('voyages',vOpen);if(!t)return;
    if(f==='title'){var sp=splitEmoji(v);if(!sp.title){renderVView();return}var d={title:sp.title};if(sp.emoji)d.emoji=sp.emoji;upd('voyages',t.id,d);return}
    if(f==='link'){vBilEdit=false;upd('voyages',t.id,{link:safeUrl(v)});return}
    if(f==='startA'||f==='endA'){      /* l'arrivée vit dans la colonne technique, avec le billet */
      var side=f==='startA'?'go':'back',hv=/^\d{2}:\d{2}/.test(v)?v.slice(0,5):'';
      var tk=(t.tk&&typeof t.tk==='object')?JSON.parse(JSON.stringify(t.tk)):{};
      if(!tk[side])tk[side]={};
      if(hv)tk[side].arr=hv;else delete tk[side].arr;
      if(!Object.keys(tk[side]).length)delete tk[side];
      upd('voyages',t.id,{tk:Object.keys(tk).length?tk:null});return}
    var c={sD:dPart(t.start),sT:hPart(t.start),eD:dPart(t.end),eT:hPart(t.end)},k={startD:'sD',startT:'sT',endD:'eD',endT:'eT'}[f];if(!k)return;
    c[k]=k.charAt(1)==='D'?(nDate(v)||''):(/^\d{2}:\d{2}/.test(v)?v.slice(0,5):'');
    if(k==='sD'&&c.sD&&(!c.eD||c.eD<c.sD))c.eD=c.sD;if(k==='eD'&&c.eD&&c.sD&&c.eD<c.sD)c.sD=c.eD;
    var comb=function(D,T){return D?D+(T?' '+T:''):''};
    upd('voyages',t.id,{start:comb(c.sD,c.sT),end:comb(c.eD,c.eT)})}
  setInterval(function(){if(document.hidden)return;if(vOpen)renderVView();else if(TAB==='voyage')renderTrips()},60000);

  /* Fiches d'édition (pop-up) : hébergement, activité */
  function tOpen(type,id,trip){var o=id?find('voyages',id):null,d;
    d=o?JSON.parse(JSON.stringify(o)):{type:type,trip:trip||'',title:''};d.sD=dPart(d.start);
    tEdit={id:id||'new',type:type,d:d};iconOpen=false;projId=null;openId=null;wishOpen=null;evEdit=null;tplMgr=false;tplEdit=null;renderSheet();
    var f=document.querySelector('.sheet-card [data-tf="title"]');if(f&&!id)f.focus()}
  function tPanel(){var e=tEdit,d=e.d,ty=e.type,isNew=e.id==='new';
    var inp=function(f,lab,ph,max){return '<div><div class="lab">'+lab+'</div><input class="in" maxlength="'+(max||120)+'" data-tf="'+f+'" value="'+esc(d[f]==null?'':d[f])+'" placeholder="'+esc(ph||'')+'" aria-label="'+esc(lab)+'"></div>'};
    var notes=function(lab,ph){return '<div class="lab">'+lab+'</div><textarea class="in notes" maxlength="1000" data-tf="notes" rows="2" placeholder="'+esc(ph)+'" aria-label="'+esc(lab)+'">'+esc(d.notes||'')+'</textarea>'};
    var h='<div class="panel tform"><div class="pj-title">'+(ty==='logement'?(isNew?'Nouvel hébergement':'Hébergement'):(isNew?'Nouveau truc à faire':'Truc à faire'))+'</div>';
    if(ty==='logement'){var hk=d.hk==='ami'?'ami':'loc';
      h+='<div><div class="lab">On dort où ?</div><div class="vt-when">'+[['ami','🏡 Chez quelqu\'un'],['loc','🏨 Hôtel / location']].map(function(g){return '<button type="button" class="vtw'+(hk===g[0]?' on':'')+'" data-act="tf-set" data-f="hk" data-v="'+g[0]+'">'+g[1]+'</button>'}).join('')+'</div></div>'+
        (hk==='ami'?inp('title','Chez qui ?','Chez Mamie, chez Léa…')+inp('place','Adresse (facultatif)','',200):inp('title','Nom','Hôtel, location…')+inp('place','Adresse','',200))+
        notes('Infos utiles (facultatif)',hk==='ami'?'Code porte, étage, ce qu\'on apporte…':'Heure d\'arrivée, réservation…');}
    else{var wn=WHENL[d.when]?d.when:'place';h+=inp('title','Quoi','')+
      '<div><div class="lab">Quand</div><div class="vt-when">'+WHEN.map(function(g){return '<button type="button" class="vtw'+(wn===g[0]?' on':'')+'" data-act="tf-set" data-f="when" data-v="'+g[0]+'">'+g[1]+'</button>'}).join('')+'</div></div>'+
      '<div><div class="lab">Jour (facultatif)</div><input class="in" type="date" data-tf="sD" value="'+esc(d.sD||'')+'" aria-label="Jour"></div>'+notes('Note (facultatif)','')}
    h+='<div class="prow">'+(isNew?'':'<button class="lnk del" data-act="tf-del">Supprimer</button>')+'<button class="btn valid" data-act="tf-save">'+(isNew?'Ajouter':'Valider')+'</button></div></div>';
    return h}
  function tSave(){var e=tEdit;if(!e)return;var d=e.d,sp=splitEmoji(d.title||''),title=sp.title||(e.type==='logement'?(d.hk==='ami'?'Chez des amis':'Hébergement'):'');
    if(!title){var ti=document.querySelector('.sheet-card [data-tf="title"]');if(ti)ti.focus();return}
    var clip=function(v,n){return String(v==null?'':v).trim().slice(0,n)};
    var data={title:title,notes:clip(d.notes,1000)};
    if(e.type==='logement'){data.place=clip(d.place,200);data.hk=d.hk==='ami'?'ami':'loc'}
    else{data.title=(sp.emoji?sp.emoji+' ':'')+title;data.start=nDate(d.sD)||'';data.when=WHENL[d.when]?d.when:'place'}
    tEdit=null;
    if(e.id==='new'){data.type=e.type;data.trip=d.trip;data.done=false;addDoc('voyages',data)}else upd('voyages',e.id,data);
    renderSheet()}
  function tDel(){var e=tEdit;if(!e||e.id==='new')return;tEdit=null;renderSheet();delUndo('voyages',e.id,'Supprimé')}
  /* Gestion des listes types (pop-up) */
  var vNew=null;
  var tplMgr=false,tplEdit=null,vBilEdit=false,bilPop=null;
  /* Billets : pop-up de confirmation avant d'ouvrir un lien externe, ou pour le régler */
  function bilPanel(){var t=vOpen&&find('voyages',vOpen);if(!t)return '';var lk=safeUrl(t.link),dom=lk.replace(/^https?:\/\/(www\.)?/,'').split('/')[0];
    var form='<div class="lab">Lien vers les billets</div><input class="in" type="url" inputmode="url" maxlength="500" data-bil value="'+esc(t.link||'')+'" placeholder="https://…" aria-label="Lien vers les billets">';
    var pdf=impBtn(t.id,'\ud83d\udcc4 Importer un billet PDF');   /* lu sur l'appareil, puis oublié */
    if(lk&&!bilPop.edit)return '<div class="panel bil"><div class="pj-title">🎟️ Billets</div><div class="bil-warn">⚠️ Attention, cela va ouvrir un lien externe :<b>'+esc(dom)+'</b></div>'+pdf+
      '<div class="prow bil-row"><button class="btn ghost" data-act="bil-edit">Modifier le lien</button><a class="btn valid" href="'+esc(lk)+'" target="_blank" rel="noopener noreferrer" data-close>Valider</a></div></div>';
    return '<div class="panel bil"><div class="pj-title">🎟️ Billets</div>'+(lk?'':'<div class="bil-warn">⚠️ Attention, aucun lien programmé pour les billets.</div>')+form+pdf+
      '<div class="prow bil-row">'+(lk?'<button class="btn ghost" data-act="bil-cancel">Annuler</button>':'')+'<button class="btn valid" data-act="bil-save">Enregistrer</button></div></div>'}
  function bilSave(){var i=document.querySelector('.sheet-card [data-bil]'),v=i?i.value.trim():'';var u=v?safeUrl(v):'';
    if(v&&!u){i.focus();toastMsg('Lien invalide');return}
    if(vOpen)upd('voyages',vOpen,{link:u});bilPop=u?{edit:false}:{edit:true};renderSheet();if(u)toastMsg('Lien des billets enregistré')}
  function tplPanel(){
    if(tplEdit){var e=tplEdit;
      return '<div class="panel tform"><div class="pj-title">'+(e.id==='new'?'Nouvelle liste type':'Modifier la liste type')+'</div><div class="lab">Nom</div>'+
        iconField(e.emoji||'🧳','data-tpl="title"',e.title||'','','data-act="tpl-emo"',TPLEMO,e.emoji)+
        '<div class="lab">Objets ('+e.items.filter(function(x){return !/^#\s*/.test(x)}).length+')</div>'+(e.items.length?'<ul class="steps tpl-items">'+e.items.map(function(x,i){return /^#\s*/.test(x)?'<li class="vt-g pk-g">'+esc(x.replace(/^#\s*/,''))+'<button class="sx" data-act="tpl-rm" data-i="'+i+'" aria-label="Retirer la catégorie" title="Retirer">×</button></li>':'<li class="step"><span>'+esc(x)+'</span><button class="sx" data-act="tpl-rm" data-i="'+i+'" aria-label="Retirer : '+esc(x)+'" title="Retirer">×</button></li>'}).join('')+'</ul>':'<div class="sub">Pas encore d\'objet.</div>')+
        '<form class="stepform" data-form="tplitem"><input class="in" maxlength="80" data-tplinput required enterkeyhint="done" placeholder="Ajouter un objet" aria-label="Ajouter un objet"><button class="btn" type="submit">+</button><button class="btn ghost" type="button" data-act="tpl-cat" title="Ajouter comme titre de catégorie" aria-label="Ajouter comme titre de catégorie">🏷️</button></form>'+
        '<div class="prow"><button class="lnk" data-act="tpl-mgr">‹ Toutes les listes</button><button class="btn valid" data-act="tpl-save">Valider</button></div></div>'}
    var T=tpls();
    return '<div class="panel"><div class="pj-title">Listes types 🧳</div><div class="hint">Elles servent de modèle pour remplir la valise d\'un voyage.</div>'+
      (T.length?T.map(function(tp){return '<div class="trow"><button class="trow-m" data-act="tpl-edit" data-id="'+esc(tp.id)+'"><span>'+esc((tp.emoji||'🧳')+' '+tp.title)+'</span><small>'+pcount(tp.items)+' objets ›</small></button><button class="sx" data-act="tpl-del" data-id="'+esc(tp.id)+'" aria-label="Supprimer la liste '+esc(tp.title)+'" title="Supprimer">×</button></div>'}).join(''):'<p class="empty">Aucune liste type.</p>')+
      '<div class="prow"><button class="btn" data-act="tpl-new">+ Nouvelle liste type</button></div></div>'}
  function tplSave(){var e=tplEdit;if(!e)return;var sp=splitEmoji(e.title||''),title=sp.title.trim();
    if(!title){var ti=document.querySelector('.sheet-card [data-tpl="title"]');if(ti)ti.focus();return}
    var data={title:title,emoji:sp.emoji||e.emoji||'🧳',items:e.items.map(function(x){return /^#\s*/.test(x)?{h:x.replace(/^#\s*/,'')}:{t:x,done:false}})};
    if(e.id==='new'){data.trip='';data.type='valise';data.done=false;addDoc('voyages',data)}else upd('voyages',e.id,data);
    toastMsg('Liste type « '+title+' » enregistrée');tplEdit=null;tplMgr=true;renderSheet()}
  function toastMsg(m){var el=$('toast');if(!el)return;el.innerHTML='<span>'+esc(m)+'</span>';el.hidden=false;clearTimeout(toastT);toastT=setTimeout(hideToast,2200)}
  /* Gestion des clics de la partie Voyages. Renvoie true si le clic a été traité. */
  function vClick(a,b,id){var it,t;
    if(a==='trip-open'){if(id){vEmoOpen=false;vDelConfirm=false;vBilEdit=false;if(TAB!=='voyage')setTab('voyage');vview(id,true)}}
    else if(a==='tguess-skip'){var sk=(lsGet('maison-trip-skip')||'').split(',').filter(Boolean);sk.push(id);lsSet('maison-trip-skip',sk.slice(-40).join(','));renderTrips()}
    else if(a==='tguess-add'){var g=tripGuess();if(g&&g.id===id){
      var ni=addDoc('voyages',{trip:'',type:'voyage',title:g.dest,emoji:g.emoji,
        start:iso(g.start)+' '+pad(g.start.getHours())+':'+pad(g.start.getMinutes()),
        end:g.end?iso(g.end)+' '+pad(g.end.getHours())+':'+pad(g.end.getMinutes()):'',done:false,evs:g.ids});
      renderTrips();if(ni)vview(ni,true);toastMsg('Voyage créé depuis l\'agenda')}}
    else if(a==='trip-new'){if(V_OLD){toastMsg('Publie d\'abord la nouvelle version du script Google');return true}var nid=addDoc('voyages',{type:'voyage',trip:'',title:'Nouveau voyage',emoji:'🚆',start:'',end:'',done:false});
      vNew=nid;vEmoOpen=false;vDelConfirm=false;vBilEdit=false;setTab('voyage');vview(nid,true);
      setTimeout(function(){var ti=document.querySelector('#vv-body [data-trip="title"]');if(ti){ti.focus();ti.select()}},60)}
    else if(a==='imp-create'){var ib=impOpen;if(!ib||ib.err)return true;
      if(V_OLD){toastMsg('Publie d\'abord la nouvelle version du script Google');return true}
      var g=ib.go||{},bk=ib.back||{};
      var mk=function(x){return x.date?x.date+(x.dep?' '+x.dep:''):''};
      var tk={};if(impTk(g))tk.go=impTk(g);if(bk.date&&impTk(bk))tk.back=impTk(bk);
      tk=Object.keys(tk).length?tk:null;
      var ft=ib.fill&&find('voyages',ib.fill);
      if(ft){ /* compléter un voyage existant : on ne vide rien que le billet ne dise */
        var ch={};if(ib.dest&&ib.dest!==ft.title)ch.title=ib.dest;
        if(mk(g))ch.start=mk(g);if(mk(bk))ch.end=mk(bk);if(tk)ch.tk=tk;
        upd('voyages',ft.id,ch);impOpen=null;renderVView();toastMsg('Voyage complété depuis le billet');return true}
      var ni=addDoc('voyages',{type:'voyage',trip:'',title:ib.dest||'Voyage',emoji:'\ud83d\ude86',
        start:mk(g),end:mk(bk),done:false,tk:tk});
      impOpen=null;renderTrips();if(ni)vview(ni,true);toastMsg('Voyage créé depuis le billet')}
    else if(a==='tev-add'){if(vOpen){evPick=vOpen;evEdit=null;renderSheet()}}
    else if(a==='evpick-done'||a==='tev-fill'){var pvt=find('voyages',a==='tev-fill'?vOpen:evPick);
      evPick=null;var pb=evFill(pvt);
      if(pb){impOpen=pb;renderSheet()}else{renderSheet();renderVView();
        if(a==='tev-fill')toastMsg('Rien à lire dans ces événements')}}
    else if(a==='tev-tog'){var pt=evPick&&find('voyages',evPick);if(pt){
      var pl=tEvIds(pt),pi=pl.indexOf(id);if(pi>=0)pl.splice(pi,1);else pl.push(id);
      tEvSet(pt,pl);renderSheet();renderVView()}}
    else if(a==='tev-off'){var ot=vOpen&&find('voyages',vOpen);if(ot){
      var ol=tEvIds(ot),oi=ol.indexOf(id);if(oi>=0){ol.splice(oi,1);tEvSet(ot,ol);renderVView()}}}
    else if(a==='trips-past'){showPast=!showPast;renderTrips()}
    else if(a==='vview-close'){vCal=false;vCalStep=0;vview(null,true)}
    else if(a==='trip-ok'){var tt=vOpen&&find('voyages',vOpen);if(tt){
        [].forEach.call(document.querySelectorAll('#vv-body [data-trip]'),function(inp){var f=inp.getAttribute('data-trip'),cur=f==='title'?tt.title:f==='startD'?dPart(tt.start):f==='startT'?hPart(tt.start):f==='endD'?dPart(tt.end):f==='endT'?hPart(tt.end):null;
          if(cur!==null&&inp.value!==cur){tt=find('voyages',vOpen);tripField(f,inp.value)}});
        vNew=null;toastMsg('Voyage « '+find('voyages',vOpen).title+' » créé');vview(null,true)}}
    else if(a==='bil-open'){if(vOpen){bilPop={edit:false};tEdit=null;tplMgr=false;tplEdit=null;renderSheet();var bi=document.querySelector('.sheet-card [data-bil]');if(bi)bi.focus()}}
    else if(a==='bil-edit'){if(bilPop){bilPop.edit=true;renderSheet();var bi2=document.querySelector('.sheet-card [data-bil]');if(bi2){bi2.focus();bi2.select()}}}
    else if(a==='bil-cancel'){if(bilPop){bilPop.edit=false;renderSheet()}}
    else if(a==='bil-save'){bilSave()}
    else if(a==='tpl-use'){applyTpl(id)}
    else if(a==='tpl-mgr'){seedTpls();upgradeTpls();tplMgr=true;tplEdit=null;iconOpen=false;tEdit=null;renderSheet()}
    else if(a==='tpl-cat'){if(tplEdit){var tci=document.querySelector('.sheet-card [data-tplinput]'),tcv=tci?tci.value.trim().slice(0,80):'';if(!tcv){if(tci)tci.focus();return}tplEdit.items.push('# '+tcv.replace(/^#\s*/,''));renderSheet();var tci2=document.querySelector('.sheet-card [data-tplinput]');if(tci2)tci2.focus()}}
    else if(a==='tpl-new'){tplEdit={id:'new',emoji:'🧳',title:'',items:[]};iconOpen=false;renderSheet()}
    else if(a==='tpl-edit'){it=find('voyages',id);if(it){tplEdit={id:id,emoji:it.emoji||'🧳',title:it.title,items:(it.items||[]).map(function(x){return x.h?'# '+x.h:x.t})};iconOpen=false;renderSheet()}}
    else if(a==='tpl-from-pack'){t=vOpen&&packOf(vOpen);if(t){tplEdit={id:'new',emoji:'🧳',title:'',items:t.items.map(function(x){return x.h?'# '+x.h:x.t})};tplMgr=true;iconOpen=false;renderSheet();var tt=document.querySelector('.sheet-card [data-tpl="title"]');if(tt)tt.focus()}}
    else if(a==='tpl-emo'){if(tplEdit){tplEdit.emoji=b.getAttribute('data-e');iconOpen=false;renderSheet()}}
    else if(a==='tpl-rm'){if(tplEdit){tplEdit.items.splice(Number(b.getAttribute('data-i')),1);renderSheet()}}
    else if(a==='tpl-save'){tplSave()}
    else if(a==='tpl-del'){it=find('voyages',id);if(it){delUndo('voyages',id,'Liste « '+it.title+' » supprimée');renderSheet()}}
    else if(a==='trip-emo-tog'){vEmoOpen=!vEmoOpen;renderVView()}
    else if(a==='trip-emo'){vEmoOpen=false;if(vOpen)upd('voyages',vOpen,{emoji:b.getAttribute('data-e')})}
    else if(a==='pack-fold'){vPackOpen=!vPackOpen;lsSet(LS_PACK,vPackOpen?'1':'0');if(vPackOpen){seedTpls();upgradeTpls();upgradeQ()}renderVView()}
    else if(a==='trip-del'){if(!vOpen)return true;if(!vDelConfirm){vDelConfirm=true;renderVView()}else tripDelete(vOpen)}
    else if(a==='v-add'){if(V_OLD){toastMsg('Publie d\'abord la nouvelle version du script Google');return true}if(vOpen)tOpen(b.getAttribute('data-v'),null,vOpen)}
    else if(a==='v-item'){it=find('voyages',id);if(it&&(it.type==='logement'||it.type==='activite'))tOpen(it.type,id)}
    else if(a==='v-done'){it=find('voyages',id);if(it)updUndo('voyages',id,{done:!it.done},it.done?'Remis à faire':'Fait ✓')}
    else if(a==='vt-when'){vtWhen=b.getAttribute('data-v');vtFocus=!!$('vt-in')&&document.activeElement===$('vt-in');renderVView()}
    else if(a==='copy'){var v=b.getAttribute('data-v')||'';try{navigator.clipboard.writeText(v).then(function(){toastMsg('Référence copiée : '+v)},function(){toastMsg(v)})}catch(err){toastMsg(v)}}
    else if(a==='tf-set'){if(tEdit){var f=b.getAttribute('data-f'),val=b.getAttribute('data-v');if(f==='emoji'){tEdit.d[f]=val;if(f==='emoji')iconOpen=false;renderSheet()}else if(f==='when'){tEdit.d.when=val;renderSheet()}else{tEdit.d[f]=val;renderSheet()}}}
    else if(a==='tf-save'){tSave()}
    else if(a==='tf-del'){tDel()}
    else if(a==='undo-multi'){if(lastMulti){var l=lastMulti;lastMulti=null;hideToast();l.forEach(function(o){if(!find('voyages',o.id)){S.voyages.push(o);shWrite('voyages',o)}});render()}}
    else if(a==='pack-tog'||a==='pack-del'){t=vOpen&&packOf(vOpen);if(t){var items=pitems(t.items),i=Number(b.getAttribute('data-i'));
      if(items[i]){if(a==='pack-tog')items[i].done=!items[i].done;else items.splice(i,1);setPack(vOpen,items)}}}
    else if(a==='tk-fold'){vTkOpen=!vTkOpen;lsSet(LS_TK,vTkOpen?'1':'0');vPaint()}
    else if(a==='pk-who'){pkWho=b.getAttribute('data-v')||'';lsSet(LS_WHO,pkWho);vPaint()}
    else if(a==='pack-ren'){packRen(b)}
    else if(a==='pack-reset'){t=vOpen&&packOf(vOpen);if(t)updUndo('voyages',t.id,{items:t.items.map(function(x){return x.h?{h:x.h}:pcopy(x,false)})},'Valise décochée')}
    else return false;
    return true}

  /* À venir : événements Google Agenda (lus par le script, en lecture seule) */
  function evInfo(e){
    var s=e.start||{},d,allDay=false;
    if(s.dateTime){d=new Date(s.dateTime)}else if(s.date){d=parse(s.date);allDay=true}else return null;
    if(isNaN(d.getTime()))return null;
    var day=new Date(d);day.setHours(0,0,0,0);
    return {d:d,allDay:allDay,n:Math.round((day-t0())/864e5)};
  }
  function renderCal(){
    var el=$('l-cal'),st=cal.status,crr=$('cal-r');if(crr&&st!=='ok')crr.hidden=true;
    if(st==='ok'){
      var nHid=cal.events.filter(function(e){return e&&HID.indexOf(e.id)>=0}).length;
      var all=cal.events.filter(function(e){return e&&e.status!=='cancelled'&&((HID.indexOf(e.id)>=0)===showHid)}).map(function(e){return {e:e,i:evInfo(e)}}).filter(function(x){return x.i&&x.i.n>=0});
      var toSun=(7-new Date().getDay())%7,lim={week:toSun,weeks:toSun+14,month:Math.max(30,toSun)}[calRange];if(lim==null)lim=toSun;
      var wk=all.filter(function(x){return x.i.n<=toSun}),later=all.filter(function(x){return x.i.n>toSun&&x.i.n<=lim}).slice(0,30);
      var tfmt=function(i){return i.allDay?'Toute la journée':i.d.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})};
      var wdn=function(d){return cap(d.toLocaleDateString('fr-FR',{weekday:'short'}).replace('.',''))};
      var big=wk.map(function(x){
        var i=x.i,d=i.d,day=i.n<=0?"Aujourd'hui":i.n===1?'Demain':cap(d.toLocaleDateString('fr-FR',{weekday:'long'}));
        return '<div class="row evrow"'+(showHid?'':' role="button" tabindex="0" data-act="ev-edit" data-id="'+esc(x.e.id)+'" title="Renommer"')+'><div class="date-badge"><b>'+d.getDate()+'</b><span>'+esc(d.toLocaleDateString('fr-FR',{month:'short'}).replace('.',''))+'</span></div>'+
          '<div class="main"><span class="t">'+esc((EVN[x.e.id]||x.e.summary||'Sans titre'))+'</span><span class="sub"><strong>'+esc(day)+'</strong> · '+esc(tfmt(i))+'</span></div>'+hideBtn(x.e.id,showHid)+'</div>';
      }).join('');
      var small=later.map(function(x){
        var i=x.i;
        return '<div class="mini-ev evrow"'+(showHid?'':' role="button" tabindex="0" data-act="ev-edit" data-id="'+esc(x.e.id)+'" title="Renommer"')+'><b>'+esc(wdn(i.d)+' '+i.d.getDate()+' '+i.d.toLocaleDateString('fr-FR',{month:'short'}).replace('.',''))+'</b><span>'+esc((EVN[x.e.id]||x.e.summary||'Sans titre'))+'</span><i>'+(i.allDay?'':esc(tfmt(i)))+'</i>'+hideBtn(x.e.id,showHid)+'</div>';
      }).join('');
      el.innerHTML=(big||'<p class="empty">'+(showHid?'Aucun événement masqué.':'Rien de prévu cette semaine.')+'</p>')+(small?'<div class="sec-label">'+(calRange==='month'?'Plus tard ce mois-ci':'Semaines suivantes')+'</div>'+small:'')+((nHid||showHid)?'<button class="lnk" data-act="ev-toggle">'+(showHid?'← Retour':'Masqués ('+nHid+')')+'</button>':'');
      var cr=$('cal-r');if(cr){cr.hidden=showHid;cr.innerHTML=[['week','En cours'],['weeks','3 semaines'],['month','1 mois']].map(function(o){return '<button type="button" class="'+(calRange===o[0]?'on':'')+'" data-act="cal-range" data-v="'+o[0]+'" aria-pressed="'+(calRange===o[0])+'">'+o[1]+'</button>'}).join('')}
      el.scrollTop=0;
    }else if(st==='loading'){el.innerHTML='<p class="empty">Chargement…</p>'}
    else{el.innerHTML='<p class="empty">L\'agenda ne répond pas pour le moment.<br><button class="btn" data-act="cal-go">Réessayer</button></p>'}
  }
  var calRange=lsGet('maison-cal-range')||'week',HID=[],showHid=false,EVN={},evEdit=null;
  function hideBtn(id,on){return '<button class="evx" data-act="ev-hide" data-id="'+esc(id)+'" aria-label="'+(on?'Réafficher':'Masquer')+'" title="'+(on?'Réafficher':'Masquer')+'">'+(on?UNDO:'×')+'</button>'}
  function hm(d){return(d.getHours()<10?'0':'')+d.getHours()+':'+(d.getMinutes()<10?'0':'')+d.getMinutes()}
  /* Tout ce qu'on sait de l'événement. Les lignes absentes ne s'affichent pas : le script
     n'envoie le lieu, la fin et les notes que depuis sa v4. */
  function evPanel(){var ee=evEdit,e=ee.ev||{},i=evInfo(e),hid=HID.indexOf(ee.id)>=0,L=[];
    if(i){
      L.push(['\ud83d\udcc5',cap(fmtDay(iso(i.d),{weekday:'long',day:'numeric',month:'long'}))]);
      var ht;
      if(i.allDay)ht='Toute la journée';
      else{ht=hm(i.d);
        var f=e.end&&e.end.dateTime?new Date(e.end.dateTime):null;
        if(f&&!isNaN(f.getTime())&&f>i.d){var du=runTxt(hm(i.d),hm(f));ht+=' \u2192 '+hm(f)+(du?' \u00b7 '+du:'')}}
      L.push(['\ud83d\udd52',ht]);
      L.push(['\u23f3',i.n===0?'Aujourd\'hui':i.n===1?'Demain':i.n>1?('Dans '+i.n+' jours'):(i.n===-1?'Hier':'Il y a '+(-i.n)+' jours')]);
    }
    if(e.location)L.push(['\ud83d\udccd',e.location]);
    if(e.cal)L.push(['\ud83d\uddd3\ufe0f',e.cal]);
    if(e.desc)L.push(['\ud83d\udcdd',e.desc]);
    return '<div class="panel"><div class="pj-title">'+esc(EVN[ee.id]||ee.orig)+'</div>'+
      (L.length?'<div class="evd">'+L.map(function(r){return '<div class="evd-r"><span aria-hidden="true">'+r[0]+'</span><b>'+esc(r[1])+'</b></div>'}).join('')+'</div>':'')+
      '<div class="lab">Nom affiché</div><input class="in" maxlength="80" data-evn value="'+esc(ee.v)+'" aria-label="Nom affiché">'+
      '<div class="hint">Nom d\'origine : '+esc(ee.orig)+'<br>Renommer ne change rien dans Google Agenda.</div>'+
      '<div class="prow"><button class="lnk" data-act="ev-reset">Nom d\'origine</button><button class="btn valid" data-act="ev-save">Valider</button></div>'+
      '<button class="evd-hide" data-act="ev-hide" data-id="'+esc(ee.id)+'">'+(hid?'Réafficher cet événement':'Masquer cet événement')+'</button></div>'}
  function evSave(reset){if(!evEdit)return;var v=String(evEdit.v||'').trim().slice(0,80);if(reset||!v||v===evEdit.orig)delete EVN[evEdit.id];else EVN[evEdit.id]=v;saveSetting('eventNames',EVN);evEdit=null;renderSheet();renderCal();renderAgenda();renderHub()}
  function setHid(list){HID=list;saveSetting('hiddenEvents',list);renderCal();renderAgenda();renderHub()}

  var W=null;
  function wIcon(c,day){
    var cloud='<path d="M15 35a7 7 0 0 1-.6-13.97A11 11 0 0 1 35.3 19.4 7.8 7.8 0 0 1 34 35z" fill="#F3F0FF" stroke="#B9AEF5" stroke-width="2" stroke-linejoin="round"/>';
    var sun='<g stroke="#FFB84D" stroke-width="3" stroke-linecap="round"><path d="M24 5v4M24 39v4M5 24h4M39 24h4M10.6 10.6l2.8 2.8M34.6 34.6l2.8 2.8M10.6 37.4l2.8-2.8M34.6 13.4l2.8-2.8"/></g><circle cx="24" cy="24" r="9" fill="#FFC857"/>';
    var moon='<path d="M31 8a15 15 0 1 0 9 26A13 13 0 0 1 31 8z" fill="#FFD76A"/>';
    var g;
    if(c==='sunny'||c==='clear')g=day===false?moon:sun;
    else if(c==='partly')g=(day===false?'<g transform="translate(-6 -6) scale(.7)">'+moon+'</g>':'<g transform="translate(-6 -6) scale(.7)">'+sun+'</g>')+'<g transform="translate(2 4)">'+cloud+'</g>';
    else if(c==='rain')g='<g transform="translate(0 -3)">'+cloud+'</g><g stroke="#6FB1FF" stroke-width="3" stroke-linecap="round"><path d="M17 38l-2 5M25 38l-2 5M33 38l-2 5"/></g>';
    else if(c==='snow')g='<g transform="translate(0 -3)">'+cloud+'</g><g fill="#9CCBFF"><circle cx="16" cy="40" r="2.2"/><circle cx="24" cy="42" r="2.2"/><circle cx="32" cy="40" r="2.2"/></g>';
    else if(c==='storm')g='<g transform="translate(0 -3)">'+cloud+'</g><path d="M25 32l-5 8h5l-2 6 8-10h-5l2-4z" fill="#FFC857"/>';
    else if(c==='fog')g='<g transform="translate(0 -4)">'+cloud+'</g><g stroke="#C9C2EE" stroke-width="3" stroke-linecap="round"><path d="M12 39h24M16 44h18"/></g>';
    else g=cloud;
    return '<svg viewBox="0 0 48 48" aria-hidden="true">'+g+'</svg>';
  }
  function renderWeather(){
    var el=$('weather');
    if(!W||typeof W.temp!=='number'){el.hidden=true;return}
    var t=function(n){return Math.round(n)+'°'};
    el.innerHTML='<span class="w-ic">'+wIcon(W.cond,W.isDay)+'</span><span class="w-temp">'+t(W.temp)+'</span><span class="w-main"><span class="w-lab">'+esc(W.label||'')+'</span><span class="w-sub">'+esc(W.city||'')+(typeof W.low==='number'&&typeof W.high==='number'?' · min '+t(W.low)+' · max '+t(W.high):'')+'</span></span>';
    el.hidden=false;
  }

  /* Bloc « Aujourd'hui » de l'accueil : la quête principale (prochaine étape) + les routines à faire */
  function renderMain(){
    var el=$('l-main');if(!el)return;
    var ae=document.activeElement;if(ae&&el.contains(ae)&&ae.tagName==='INPUT'&&ae.value)return;
    var MQ=mains3(),h='';
    MQ.forEach(function(m){var ss=m.steps||[],nx=-1,id=esc(m.id),nm=esc((m.emoji?m.emoji+' ':'')+m.title);ss.some(function(x,i){if(!x.done){nx=i;return true}});var dn=ss.filter(function(x){return x.done}).length;
      /* Toutes les étapes de la quête principale : le rond coche, le texte ouvre la quête */
      var steps=ss.map(function(x,i){return '<li class="tq-step'+(x.done?' done':'')+'"><button class="chk" data-act="ps" data-id="'+id+'" data-i="'+i+'" aria-label="'+(x.done?'Décocher : ':'Terminer : ')+esc(x.t)+'">'+CHECK+'</button><button class="tq-st" data-act="proj-open" data-id="'+id+'">'+esc(x.t)+'</button></li>'}).join('');
      h+='<div class="tq"><div class="tq-k">📌 Quête principale'+(ss.length?' · '+dn+'/'+ss.length:'')+'</div><button class="tq-t" data-act="proj-open" data-id="'+id+'"><b>'+nm+'</b></button>'+
        (ss.length?'<div class="bar tq-bar"><i style="width:'+Math.round(dn/ss.length*100)+'%"></i></div><ul class="tq-steps">'+steps+'</ul>':'<button class="tq-st tq-add" data-act="proj-open" data-id="'+id+'">+ Ajoute une première étape</button>')+
        (ss.length&&nx<0?'<div class="tq-row"><span class="tq-win">Quête accomplie 🎉</span><button class="btn tq-next" data-act="main-finish" data-id="'+id+'">Choisir la suivante</button></div>':'')+'</div>'});
    if(!MQ.length)h+='<button class="tq tq-none" data-act="qview-open"><span class="tq-k">📌 Pas de quête principale</span><span class="tq-t"><span>Ouvre les quêtes et épingles-en une</span></span></button>';
    var R={r:0,o:1},due=S.routines.map(function(r){return {r:r,st:careState(r)}}).filter(isDue).sort(function(a,b){return R[a.st.c]-R[b.st.c]});
    h+='<div class="tsec">À faire'+(due.length?' <i>'+due.length+'</i>':'')+'</div>'+(due.length?due.map(function(x){var r=x.r;return '<div class="tarow '+x.st.c+'">'+careChk(r)+'<div class="main" role="button" tabindex="0" data-act="care-open" data-id="'+esc(r.id)+'"><span class="t">'+(r.emoji?esc(r.emoji)+' ':'')+esc(r.title)+'</span><span class="sub">'+esc((r.group||'Maison')+(x.st.txt?' · '+x.st.txt:''))+'</span></div></div>'}).join(''):'<p class="tempty">'+(loaded.routines?'Tout est à jour ✨':'Chargement…')+'</p>');
    el.innerHTML=h;
  }


  /* Mémoire locale : dernières données connues, affichées si le réseau manque */
  var cacheT=null,fromCache=false;
  function cacheNow(){if(fromCache||!KEY)return;clearTimeout(cacheT);lsSet(CK,JSON.stringify({t:Date.now(),S:S,P:PEOPLE,W:W,HID:HID,EVN:EVN,cal:(cal&&cal.status==='ok')?cal.events:null}))}
  window.addEventListener('pagehide',cacheNow);document.addEventListener('visibilitychange',function(){if(document.hidden)cacheNow()});
  function cacheSave(){
    if(fromCache||!KEY)return;clearTimeout(cacheT);
    cacheT=setTimeout(function(){lsSet(CK,JSON.stringify({t:Date.now(),S:S,P:PEOPLE,W:W,HID:HID,EVN:EVN,cal:(cal&&cal.status==='ok')?cal.events:null}))},600);
  }
  function cacheLoad(){
    try{
      var c=JSON.parse(lsGet(CK)||'null');if(!c||!c.S)return false;
      ['projects','routines','shop','courses','voyages'].forEach(function(k){S[k]=Array.isArray(c.S[k])?c.S[k]:[];loaded[k]=true});
      setPeople(c.P);W=c.W||null;HID=Array.isArray(c.HID)?c.HID:[];EVN=c.EVN||{};
      overlayOutbox(); /* modifs faites hors ligne et pas encore envoyées */
      if(Array.isArray(c.cal))cal={status:'ok',events:c.cal};
      fromCache=c.t;return true;
    }catch(e){return false}
  }
  function cacheNote(){
    var b=$('banner');if(!b)return;
    if(fromCache){var d=new Date(fromCache);b.innerHTML='<div class="note">Dernières données · '+esc(d.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}))+'</div>'}
  }
  function render(){var ae0=document.activeElement;if(ae0&&ae0.hasAttribute&&ae0.hasAttribute('data-stepedit'))return;renderCare();renderTodoAll();renderHub();renderQTab();renderAgenda();renderTodo();renderMain();renderShop();renderCourses();renderTrips();renderTripNext();renderVView();renderSheet(true);cacheSave()}

  function clock(){var n=new Date();$('hello').textContent=n.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});$('today').textContent=n.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'})}
  clock();setInterval(clock,15000);

  document.addEventListener('mousedown',function(e){if(e.target.closest&&e.target.closest('[data-act="trip-ok"]'))e.preventDefault()});
  document.addEventListener('click',function(e){
    var ca=e.target.closest&&e.target.closest('a[data-close]');if(ca){setTimeout(function(){bilPop=null;renderSheet()},0);return}
    if(e.target.closest&&(e.target.closest('select.pr')||e.target.closest('a[href]')))return;
    var b=e.target.closest('[data-act]'),pm=$('prm');
    if(pm&&!(b&&b.getAttribute('data-act')==='prio-menu'&&pm.getAttribute('data-for')===b.getAttribute('data-id')))pm.remove();else if(pm){pm.remove();return}
    if(!b)return;
    var a=b.getAttribute('data-act'),id=b.getAttribute('data-id'),it;
    if(a==='prio-menu'){it=find('projects',id);if(!it)return;var cur=PRIO[it.prio]?it.prio:'med',m=document.createElement('div');m.id='prm';m.className='prm';m.setAttribute('role','menu');m.setAttribute('data-for',id);m.setAttribute('data-t',Date.now());
      m.innerHTML=['high','med','low'].map(function(k){return '<button type="button" role="menuitemradio" aria-checked="'+(k===cur)+'" class="'+(k===cur?'on':'')+'" data-act="pset" data-f="prio" data-id="'+esc(id)+'" data-v="'+k+'"><span aria-hidden="true">'+PEMO[k]+'</span>'+PRIO[k]+'</button>'}).join('');
      document.body.appendChild(m);var r=b.getBoundingClientRect(),w=m.offsetWidth,h=m.offsetHeight,x=Math.min(window.innerWidth-w-8,Math.max(8,r.right-w)),y=r.bottom+6;if(y+h>window.innerHeight-8)y=r.top-h-6;
      m.style.left=x+'px';m.style.top=y+'px';var f0=m.querySelector('.on');if(f0)f0.focus({preventScroll:true});return}
    if(a==='pset'){var f=b.getAttribute('data-f'),v=b.getAttribute('data-v');if((f==='prio'&&PRIO[v])||(f==='status'&&NEXT[v])||(f==='cat'&&QCATL[v])){var o2={};o2[f]=v;if(f==='status'&&v==='done')updUndo('projects',id,o2,'Quête terminée');else upd('projects',id,o2)}}
    else if(a==='vcal'){var vt=vOpen&&find('voyages',vOpen),vst=b.getAttribute('data-step')==='1'?1:0,vs0=vt?dPart(vt.start):'';
      if(!vs0)vst=0;                                       /* sans aller, le retour n'a pas de sens */
      if(vCal&&vCalStep===vst)vCal=false;                   /* le même champ : on referme */
      else{vCal=true;vCalStep=vst;var vb=(vst===1?(vt&&dPart(vt.end))||vs0:vs0);vb=vb?parse(vb):new Date();vCalM=new Date(vb.getFullYear(),vb.getMonth(),1)}
      vPaint()}
    else if(a==='vcal-prev'){vCalM=new Date(vCalM.getFullYear(),vCalM.getMonth()-1,1);vPaint()}
    else if(a==='vcal-next'){vCalM=new Date(vCalM.getFullYear(),vCalM.getMonth()+1,1);vPaint()}
    else if(a==='vcal-pick'){var vd=b.getAttribute('data-date'),vtr=vOpen&&find('voyages',vOpen);if(vtr){
      var vs=dPart(vtr.start);
      /* enregistrer le départ cale aussi le retour sur ce jour : on suit donc l'étape nous-mêmes */
      if(vCalStep===1&&vs&&vd>=vs){vCal=false;vCalStep=0;tripField('endD',vd)}   /* second jour : le retour */
      else{var ve=dPart(vtr.end),keep=ve&&ve>vd;                                  /* premier jour : l'aller */
        tripField('startD',vd);
        if(keep){vCal=false;vCalStep=0}else vCalStep=1}                           /* retour déjà posé : on s'arrête là */
      vPaint()}}
    else if(a==='qcal'){if(qCal===id)qCal=null;else{qCal=id;var qo=find('projects',id),qb=qo&&qo.qfrom?parse(qo.qfrom):new Date();qCalM=new Date(qb.getFullYear(),qb.getMonth(),1)}renderSheet()}
    else if(a==='qcal-prev'){qCalM=new Date(qCalM.getFullYear(),qCalM.getMonth()-1,1);renderSheet()}
    else if(a==='qcal-next'){qCalM=new Date(qCalM.getFullYear(),qCalM.getMonth()+1,1);renderSheet()}
    else if(a==='qcal-pick'){var qd=b.getAttribute('data-date'),qp=find('projects',id);if(qp){
      if(!qp.qfrom||qp.quntil||qd<qp.qfrom)upd('projects',id,{qfrom:qd,quntil:null});           /* premier jour : le début */
      else if(qd===qp.qfrom){qCal=null;upd('projects',id,{quntil:null})}                        /* le même jour : une seule date */
      else{qCal=null;upd('projects',id,{quntil:qd})}                                            /* un jour plus tard : la fin */
      renderSheet()}}
    else if(a==='qdclear'){qCal=null;upd('projects',id,{qfrom:null,quntil:null});renderSheet()}
    else if(a==='step-ren'){stepRen(b)}
    else if(a==='ps'){it=find('projects',id);if(it){var st=steps(it);var i=Number(b.getAttribute('data-i'));if(st[i]){st[i].done=!st[i].done;updUndo('projects',id,{steps:st},st[i].done?'Mini-quête validée ✓':'Mini-quête décochée')}}}
    else if(a==='proj-open'){iconOpen=false;projId=id;openId=null;confirmDel=null;qCal=null;renderSheet()}
    else if(a==='pmain'){it=find('projects',id);if(it){if(it.main)upd('projects',id,{main:false});
      else if(S.projects.filter(function(q){return q.main&&q.status!=='done'&&!qIdle(q)}).length>=3){toastMsg('Déjà 3 quêtes principales 📌 — retire-en une pour en épingler une autre');return}
      else upd('projects',id,{main:true});renderSheet()}}
    else if(a==='ppause'){it=find('projects',id);if(it){upd('projects',id,{paused:it.paused?null:true});renderSheet()}}
    else if(a==='main-finish'){updUndo('projects',id,{main:false,status:'done'},'Quête accomplie 🎉')}
    else if(a==='ppick'){iconOpen=false;upd('projects',id,{emoji:b.getAttribute('data-e'),autoIcon:false});renderSheet()}
    else if(a==='icon-toggle'){iconOpen=!iconOpen;renderSheet()}
    else if(a==='pdel'){projId=null;confirmDel=null;renderSheet();delUndo('projects',id,'Quête supprimée')}
    else if(a==='undo-del'){restoreDel()}
    else if(a==='undo-upd'){undoUpd()}
    else if(a==='pick-emoji'){iconOpen=false;upd('routines',id,{emoji:b.getAttribute('data-e'),autoIcon:false});renderSheet()}
    else if(a==='care-open'){iconOpen=false;projId=null;openId=id;histFor=null;confirmDel=null;snzOther=false;grpEdit=null;renderSheet()}
    else if(a==='grp-new'||a==='grp-edit'){iconOpen=false;projId=null;openId=null;tEdit=null;wishOpen=null;evEdit=null;tplMgr=false;tplEdit=null;bilPop=null;agOpen=false;
      grpEdit=a==='grp-new'?{id:'new',name:'',emoji:'📦'}:{id:b.getAttribute('data-id'),name:b.getAttribute('data-name')||'',emoji:b.getAttribute('data-e')||'📦',oldName:b.getAttribute('data-name')||''};renderSheet()}
    else if(a==='grp-emo'){if(grpEdit){grpEdit.emoji=b.getAttribute('data-e');iconOpen=false;renderSheet()}}
    else if(a==='grp-save'){if(grpEdit){var gin=document.querySelector('.sheet-card [data-grp]'),gsp=splitEmoji(gin?gin.value:grpEdit.name),gname=(gsp.title||'').trim().slice(0,24),gemo=gsp.emoji||grpEdit.emoji||'📦',gk=nrm(gname);
      if(!gname){if(gin)gin.focus();return}
      if(gk.indexOf('plant')===0||gk.indexOf('kim')===0||gk.indexOf('chien')===0||gk==='maison'||gk==='menage'||gk==='entretien'){toastMsg('Ce nom est réservé');return}
      if(customGroups().some(function(g){return nrm(g.name)===gk&&g.id!==grpEdit.id})){toastMsg('Cette routine existe déjà');return}
      if(grpEdit.id==='new'){addDoc('routines',{group:gname,emoji:gemo,title:'',grp:1,lastDone:null})}
      else{var gold=grpEdit.oldName;
        if(String(grpEdit.id).indexOf('orph-')===0)addDoc('routines',{group:gname,emoji:gemo,title:'',grp:1,lastDone:null});
        else upd('routines',grpEdit.id,{group:gname,emoji:gemo});
        if(gold&&nrm(gold)!==gk)S.routines.forEach(function(r){if(!r.grp&&nrm(r.group)===nrm(gold))upd('routines',r.id,{group:gname})})}
      grpEdit=null;renderSheet();render()}}
    else if(a==='grp-del'){if(grpEdit){if(groupTasks(grpEdit.name).length){toastMsg('Supprime ou déplace d\'abord ses tâches');return}
      var gid=grpEdit.id;grpEdit=null;renderSheet();if(String(gid).indexOf('orph-')!==0)delUndo('routines',gid,'Routine supprimée');else render()}}
    else if(a==='proj-save'){var si2=document.querySelector('.sheet-card [data-stepinput]'),pv=si2&&si2.value.trim().slice(0,120),pq=find('projects',id);
      if(pv&&pq){upd('projects',id,{steps:steps(pq).concat([{t:pv,done:false}])})}
      projId=null;confirmDel=null;renderSheet()}
    else if(vClick(a,b,id)){}
    else if(a==='sheet-close'){iconOpen=false;impOpen=null;evPick=null;tEdit=null;tplMgr=false;tplEdit=null;bilPop=null;grpEdit=null;qCal=null;if(evEdit){evEdit=null;renderSheet();return}agOpen=false;evEdit=null;wishOpen=null;projId=null;openId=null;histFor=null;confirmDel=null;renderSheet()}
    else if(a==='care-add'){var csec2=b.closest('section'),cf=csec2&&csec2.querySelector('form.care-add');if(cf){cf.hidden=!cf.hidden;if(!cf.hidden)cf.querySelector('input').focus()}}
    else if(a==='care-chk'){careToggle(id)}
    else if(a==='hub-go'){hubGo(b.getAttribute('data-v'))}
    else if(a==='view-set'){setView(b.getAttribute('data-v'))}
    else if(a==='view-toggle'){setView(VIEW==='simple'?'detail':'simple')}
    else if(a==='home-reset'){lsSet(LS_HORD,null);renderHub3();toastMsg('Ordre d\'origine remis')}
    else if(a==='ag-detail'){agOpen=false;renderSheet();setView('detail');setTimeout(function(){var c=document.querySelector('.s-cal');if(c)c.scrollIntoView({block:'start'})},60)}
    else if(a==='ta-done'){var pv2=snap('routines',id,['hist','lastDone','hasPrev','prevDone','prevForce','prevCustom','forceColor','customText','snoozeUntil']);setDate(id,iso(new Date()));offerUndo('routines',id,pv2,'Marqué comme fait ✓')}
    else if(a==='done-today'){var pv=snap('routines',id,['hist','lastDone','hasPrev','prevDone','prevForce','prevCustom','forceColor','customText','snoozeUntil']);openId=null;histFor=null;setDate(id,iso(new Date()));renderSheet();offerUndo('routines',id,pv,'Marqué comme fait ✓')}
    else if(a==='snooze'){var n=parseInt(b.getAttribute('data-n')||(function(){var i=document.querySelector('[data-snzn]');return i?i.value:''})(),10);
      if(!(n>0&&n<=365)){toastMsg('Entre un nombre de jours');return}
      var pvs=snap('routines',id,['snoozeUntil']),dd=new Date();dd.setDate(dd.getDate()+n);openId=null;histFor=null;upd('routines',id,{snoozeUntil:iso(dd)});renderSheet();offerUndo('routines',id,pvs,'En pause pour '+n+' jour'+(n>1?'s':'')+' 💤')}
    else if(a==='snooze-clear'){var pvc=snap('routines',id,['snoozeUntil']);openId=null;histFor=null;upd('routines',id,{snoozeUntil:null});renderSheet();offerUndo('routines',id,pvc,'La tâche est de retour ✓')}
    else if(a==='snz-other'){snzOther=!snzOther;renderSheet();if(snzOther){var sni=document.querySelector('.sheet-card [data-snzn]');if(sni){sni.focus();sni.select()}}}
    else if(a==='undo'){openId=null;histFor=null;undoDate(id);renderSheet()}
    else if(a==='del'){var rg=(find('routines',id)||{}).group;openId=null;histFor=null;confirmDel=null;renderSheet();delUndo('routines',id,rg==='Plantes'?'Plante supprimée':rg==='Kimchi'?'Tâche de Kimchi supprimée':'Tâche maison supprimée')}
    else if(a==='wishq-toggle'){var fw=$('f-wish');fw.hidden=!fw.hidden;if(!fw.hidden)$('w-title').focus()}
    else if(a==='add-detail'){
      var fm=b.closest('form'),inp=fm&&fm.querySelector('input'),val=inp?inp.value:'',sq=splitEmoji(val),nid=null;
      iconOpen=false;confirmDel=null;histFor=null;openId=null;projId=null;
      if(fm.id==='f-wish'){wishOpen='new';wd={title:val.trim().slice(0,80),emoji:sq.emoji||'',budget:'',urgency:'med',who:'couple',link:'',note:''};inp.value='';fm.hidden=true;renderSheet()}
      else if(!sq.title&&!sq.emoji){inp.focus()}
      else if(fm.id==='f-add'){nid=addDoc('projects',newProj(sq));inp.value='';fm.hidden=true;projId=nid;renderSheet()}
      else{nid=addDoc('routines',newCare(fm.getAttribute('data-group'),sq));inp.value='';fm.hidden=true;openId=nid;renderSheet()}
    }
    else if(a==='hist-open'){histFor=id;var rr=find('routines',id),bd=rr&&rr.lastDone?parse(rr.lastDone):new Date();histM=new Date(bd.getFullYear(),bd.getMonth(),1);
      renderSheet()}
    else if(a==='hist-close'){histFor=null;renderSheet()}
    else if(a==='hist-prev'){histM=new Date(histM.getFullYear(),histM.getMonth()-1,1);renderSheet()}
    else if(a==='hist-next'){histM=new Date(histM.getFullYear(),histM.getMonth()+1,1);renderSheet()}
    else if(a==='hist-pick'){var hd=b.getAttribute('data-date'),hr2=find('routines',id);if(hr2){
      var hh=histOf(hr2),was=hh.indexOf(hd)>=0;
      hh=was?hh.filter(function(d){return d!==hd}):hh.concat([hd]).sort().reverse();
      upd('routines',id,{hist:hh.slice(0,HIST_MAX),lastDone:hh[0]||null,hasPrev:false});
      renderSheet();toastMsg(was?'Retiré de l\'historique':'Ajouté à l\'historique')}}
    else if(a==='wish-open'){it=find('shop',id);if(it){wishOpen=id;wd=Object.assign({budget:'',urgency:'med',who:'couple',link:'',note:''},it);projId=null;openId=null;renderSheet()}}
    else if(a==='wf-set'){var wf=b.getAttribute('data-f');if(wf==='who'||wf==='urgency'||wf==='emoji'){wd[wf]=b.getAttribute('data-v');if(wf==='emoji'){wd.manual=true;iconOpen=false}renderSheet()}}
    else if(a==='wf-save'){wishSave()}
    else if(a==='wf-got'){upd('shop',wishOpen,{done:!wd.done});wishOpen=null;renderSheet()}
    else if(a==='wf-del'){var wid=wishOpen;wishOpen=null;renderSheet();delUndo('shop',wid,'Envie supprimée')}
    else if(a==='tab'){setTab(b.getAttribute('data-tab'))}
    else if(a==='course-toggle'){var cf2=$('f-course');cf2.hidden=!cf2.hidden;if(!cf2.hidden)$('c-title').focus()}
    else if(a==='cfil'){cFil=b.getAttribute('data-v');if(['all','std','exc'].indexOf(cFil)<0)cFil='all';lsSet('maison-cfil',cFil);render()}
    else if(a==='c-toggle'){it=find('courses',id);if(it)updUndo('courses',id,{done:!it.done},it.done?'Remis dans la liste':'Dans le panier ✓')}
    else if(a==='c-del'){delUndo('courses',id,'Article supprimé')}
    else if(a==='c-clear'){clearCart()}
    else if(a==='c-unclear'){unclearCart()}
    else if(a==='cview-open'){cview(true,true)}
    else if(a==='cview-close'){cview(false,true)}
    else if(a==='qview-open'){setTab('quetes')}
    else if(a==='ag-hid'){setHid([]);renderAgenda()}
    else if(a==='ag-day'){agSel=b.getAttribute('data-v')||'';var sd=parse(agSel);
      if(sd)agM=new Date(sd.getFullYear(),sd.getMonth(),1);renderAgenda()}
    else if(a==='ag-prev'||a==='ag-next'){var kk=a==='ag-next'?1:-1;
      if(agView==='semaine'){var s7=parse(agSel||iso(new Date()))||new Date();s7.setDate(s7.getDate()+7*kk);
        agSel=iso(s7);agM=new Date(s7.getFullYear(),s7.getMonth(),1)}
      else{var bm=agM?new Date(agM):(parse(agSel||iso(new Date()))||new Date());
        agM=new Date(bm.getFullYear(),bm.getMonth()+kk,1)}
      renderAgenda()}
    else if(a==='ag-view'){agView=b.getAttribute('data-v')==='semaine'?'semaine':'mois';
      lsSet('maison-ag-view',agView);renderAgenda()}
    else if(a==='qt-done'){qtDone=!qtDone;renderQTab()}
    else if(a==='qt-cat'){qtCat=b.getAttribute('data-v');if(qtCat!=='all'&&!QCATL[qtCat])qtCat='all';try{localStorage.setItem('maison-qcat',qtCat)}catch(e){}renderQTab()}
    else if(a==='qadd3-toggle'){var q3=$('f-qadd3');q3.hidden=!q3.hidden;if(!q3.hidden)$('q-title3').focus()}
    else if(a==='add-toggle'){var fa=$('f-add');fa.hidden=!fa.hidden;if(!fa.hidden)$('a-title').focus()}
    else if(a==='sd'){it=find('projects',id);if(it){var i2=Number(b.getAttribute('data-i'));var st2=steps(it);st2.splice(i2,1);upd('projects',id,{steps:st2})}}
    else if(a==='cal-go'){load()}
    else if(a==='ev-edit'){var ee=cal.events.filter(function(q){return q.id===id})[0];if(ee){evEdit={id:id,orig:ee.summary||'Sans titre',v:EVN[id]||ee.summary||'',ev:ee};projId=null;openId=null;wishOpen=null;renderSheet()}}
    else if(a==='ev-save'){evSave(false)}
    else if(a==='ev-reset'){evSave(true)}
    else if(a==='ev-hide'){var hl=HID.slice(),hi=hl.indexOf(id);if(hi>=0)hl.splice(hi,1);else hl.push(id);setHid(hl);
      if(evEdit&&evEdit.id===id){evEdit=null;renderSheet()}}   /* masqué depuis sa fiche : on referme */
    else if(a==='done-tog'){showDone=!showDone;lsSet('maison-show-done',showDone?'1':'0');renderTodo()}
    else if(a==='cal-range'){calRange=b.getAttribute('data-v');lsSet('maison-cal-range',calRange);renderCal()}
    else if(a==='ev-toggle'){showHid=!showHid;renderCal()}
    else if(a==='logout'){if(confirm('Déconnecter cet appareil ? Le code d\'accès sera redemandé.'))logout('')}
  });

  /* Les boutons + deviennent − quand leur formulaire est ouvert */
  function syncPlus(){
    var pairs=[['[data-act="qadd3-toggle"]','#f-qadd3'],['[data-act="add-toggle"]','#f-add'],['[data-act="wishq-toggle"]','#f-wish'],['[data-act="course-toggle"]','#f-course'],['[data-act="qadd-toggle"]','#f-qadd']];
    pairs.forEach(function(p){var b=document.querySelector(p[0]),f=document.querySelector(p[1]);if(!b||!f)return;var open=!f.hidden;
      b.setAttribute('aria-expanded',open);b.textContent=p[0].indexOf('qadd')>=0||p[0].indexOf('qadd3')>=0?(open?'− Fermer':'+ Nouvelle'):(open?'−':'+')});
    [].forEach.call(document.querySelectorAll('form.care-add'),function(f){var sec=f.closest('section'),b=sec&&sec.querySelector('[data-act="care-add"]');if(!b)return;var open=!f.hidden;b.setAttribute('aria-expanded',open);b.textContent=open?'−':'+'});
  }
  document.addEventListener('click',function(){setTimeout(syncPlus,0)});
  window.addEventListener('scroll',function(){var pm=$('prm');if(pm&&Date.now()-(+pm.getAttribute('data-t')||0)>400)pm.remove()},true);
  document.addEventListener('keydown',function(e){var pm=$('prm');if(pm&&e.key==='Escape')pm.remove()});
  document.addEventListener('submit',function(){setTimeout(syncPlus,0)});
  document.addEventListener('submit',function(e){
    var f=e.target;if(f.id==='login-form')return;e.preventDefault();
    if(f.classList&&f.classList.contains('care-add')){
      var ci=f.querySelector('input'),sp=splitEmoji(ci.value);
      if(!sp.title&&!sp.emoji)return;
      addDoc('routines',newCare(f.getAttribute('data-group'),sp));
      ci.value='';f.hidden=true;return;
    }
    if(f.id==='f-vtodo'){var vi=$('vt-in'),vt=vOpen&&find('voyages',vOpen),vs=splitEmoji(vi.value);if(!vt||(!vs.title&&!vs.emoji))return;
      if(V_OLD){toastMsg('Publie d\'abord la nouvelle version du script Google');return}
      var ttl=((vs.emoji?vs.emoji+' ':'')+vs.title).trim().slice(0,120);vi.value='';vtFocus=true;
      addDoc('voyages',{type:'activite',trip:vt.id,title:ttl,start:'',notes:'',done:false,when:vtWhen||defWhen(vt)});
      vPaint();return}
    if(f.id==='f-course'||f.id==='f-course2'){
      var ci2=f.querySelector('input'),pc=parseCourse(ci2.value);if(!pc.title)return;
      var dup=S.courses.filter(function(c){return nrm(c.title)===nrm(pc.title)})[0];
      /* Le filtre affiché dit dans quelle catégorie on range : sur « Tout », c'est Quotidien.
         Un article déjà dans la liste garde la sienne, on ne le déplace pas sous le doigt. */
      if(!dup&&cFil!=='all')pc.cat=cFil==='exc'?'exc':null;
      /* Un nouvel article (ou un article remis dans la liste) arrive en haut de sa catégorie */
      var xc=dup?cExc(dup):(pc.cat==='exc');
      var ks=S.courses.filter(function(c){return !c.done&&c!==dup&&cExc(c)===xc}).map(cKey),top=ks.length?Math.min.apply(null,ks)-1000:null;
      if(dup){var dch={done:false,qty:pc.qty||dup.qty};if(top!==null)dch.ord=top;upd('courses',dup.id,dch)}else{if(top!==null)pc.ord=top;addDoc('courses',pc)}
      ci2.value='';ci2.focus();return;
    }
    if(f.getAttribute('data-form')==='tplitem'){var ti2=f.querySelector('input'),tv2=ti2.value.trim().slice(0,80);if(!tv2||!tplEdit)return;
      tplEdit.items.push(tv2);renderSheet();var ti3=document.querySelector('.sheet-card [data-tplinput]');if(ti3)ti3.focus();return}
    if(f.getAttribute('data-form')==='pack'){
      var pi=f.querySelector('input'),pv=pi.value.trim().slice(0,80),pt=vOpen&&find('voyages',vOpen);if(!pv||!pt)return;
      var cur=pitems((packOf(pt.id)||{items:[]}).items);   /* pitems garde les titres de catégorie */
      var at=cur.length,fh=-1;cur.some(function(x,n){if(x.h){fh=n;return true}});
      if(fh>=0)at=fh;                                      /* un objet neuf se range avant la première catégorie */
      var nw={t:pv,done:false};if(pkWho)nw.w=pkWho;   /* l'onglet affiché dit à qui c'est */
      cur.splice(at,0,nw);
      pi.value='';setPack(pt.id,cur);vPaint();
      var pi2=document.querySelector('#vv-body [data-packinput]');if(pi2)pi2.focus();return;
    }
    if(f.id==='f-qadd3'){var q3t=$('q-title3'),q3s=splitEmoji(q3t.value);if(!q3s.title&&!q3s.emoji)return;var np=newProj(q3s);if(QCATL[qtCat])np.cat=qtCat;addDoc('projects',np);q3t.value='';f.hidden=true;return}
    if(f.id==='f-add'){
      var ti=$('a-title'),sp0=splitEmoji(ti.value);if(!sp0.title&&!sp0.emoji)return;
      addDoc('projects',newProj(sp0));
      ti.value='';f.hidden=true;
    }else if(f.id==='f-wish'){
      var wi=$('w-title'),sw=splitEmoji(wi.value);if(!sw.title&&!sw.emoji)return;
      addDoc('shop',{title:sw.title||sw.emoji,emoji:sw.emoji||autoEmoji(sw.title),urgency:'med',who:'couple',done:false});wi.value='';f.hidden=true;
    }else if(f.getAttribute('data-form')==='step'){
      var inp=f.querySelector('input'),v2=inp.value.trim().slice(0,120),pr=find('projects',f.getAttribute('data-id'));
      inp.value='';
      if(v2&&pr){upd('projects',pr.id,{steps:steps(pr).concat([{t:v2,done:false}])})}else renderTodo();
      renderSheet();
    }
  });
  document.addEventListener('input',function(e){
    var imf0=e.target.getAttribute&&e.target.getAttribute('data-imp');if(imf0&&impOpen){impSet(imf0,e.target.value);return}
    if(grpEdit&&e.target.getAttribute&&e.target.getAttribute('data-grp')==='name'){grpEdit.name=e.target.value;return}
    if(evEdit&&e.target.hasAttribute&&e.target.hasAttribute('data-evn')){evEdit.v=e.target.value;return}
    if(tplEdit&&e.target.getAttribute&&e.target.getAttribute('data-tpl')==='title'){tplEdit.title=e.target.value;return}
    var tf=e.target.getAttribute&&e.target.getAttribute('data-tf');if(tf&&tEdit){tEdit.d[tf]=e.target.value;return}
    var t=e.target,f=t.getAttribute&&t.getAttribute('data-wf');if(!f||!wishOpen)return;
    wd[f]=t.value;
    if(f==='title'){var a=$('wf-amz');if(a)a.href='https://www.amazon.fr/s?k='+encodeURIComponent(t.value)}
  });
  document.addEventListener('keydown',function(e){var t=e.target;if(e.key==='Enter'&&bilPop&&t&&t.hasAttribute&&t.hasAttribute('data-bil')){e.preventDefault();bilSave();return}if(e.key==='Enter'&&tEdit&&t&&t.tagName==='INPUT'&&t.hasAttribute('data-tf')){e.preventDefault();tEdit.d[t.getAttribute('data-tf')]=t.value;tSave();return}if(e.key==='Enter'&&evEdit&&t&&t.hasAttribute&&t.hasAttribute('data-evn')){e.preventDefault();evSave(false);return}if(e.key==='Enter'&&wishOpen&&t&&t.getAttribute&&t.getAttribute('data-wf')){e.preventDefault();wishSave()}});
  document.addEventListener('change',function(e){
    var t=e.target;
    if(t.hasAttribute&&t.hasAttribute('data-billet')){var f=t.files&&t.files[0],fl=t.getAttribute('data-fill');t.value='';impRead(f,fl);return}
    var imf=t.getAttribute&&t.getAttribute('data-imp');if(imf&&impOpen){impSet(imf,t.value);return}
    var pq=t.getAttribute&&t.getAttribute('data-packq');
    if(pq!==null&&pq!==undefined&&pq!==''&&vOpen){var pqt=find('voyages',vOpen);
      if(pqt){var pqi=pitems((packOf(pqt.id)||{items:[]}).items),pqx=pqi[+pq];
        if(pqx&&!pqx.h){if(t.value)pqx.q=t.value;else delete pqx.q;setPack(pqt.id,pqi);vPaint()}}
      return}
    var trf=t.getAttribute&&t.getAttribute('data-trip');if(trf){tripField(trf,t.value);return}
    if(t.hasAttribute&&t.hasAttribute('data-pack-copy')){var pcv=t.value;t.blur();packCopy(pcv);return}
    var tf2=t.getAttribute&&t.getAttribute('data-tf');if(tf2&&tEdit){tEdit.d[tf2]=t.value;return}
    if(t.hasAttribute&&t.hasAttribute('data-prio')){var pid=t.getAttribute('data-prio');t.blur();if(PRIO[t.value])upd('projects',pid,{prio:t.value});return}
    var fld=t.getAttribute&&t.getAttribute('data-field');if(!fld)return;
    var pn=t.closest('.panel');if(!pn)return;
    var id=pn.getAttribute('data-id');
    if(fld==='pname'){var sq=splitEmoji(t.value),pp=find('projects',id)||{};if(sq.title){var pe=sq.emoji||((pp.emoji&&!pp.autoIcon)?pp.emoji:autoEmoji(sq.title));upd('projects',id,{title:sq.title,emoji:pe,autoIcon:!sq.emoji&&!(pp.emoji&&!pp.autoIcon)})}}
    else if(fld==='pnotes'){upd('projects',id,{notes:t.value.trim().slice(0,2000)})}
    else if(fld==='pstatus'||fld==='pprio'||fld==='pcat'){var pf=fld.slice(1),pv=t.value;
      if((pf==='prio'&&PRIO[pv])||(pf==='status'&&NEXT[pv])||(pf==='cat'&&QCATL[pv])){var po={};po[pf]=pv;if(pf==='status'&&pv==='done')updUndo('projects',id,po,'Quête terminée');else upd('projects',id,po)}}
    else if(fld==='name'){var sp=splitEmoji(t.value),rr=find('routines',id)||{};if(sp.title){var re_=sp.emoji||((rr.emoji&&!rr.autoIcon)?rr.emoji:autoEmoji(sp.title));upd('routines',id,{title:sp.title,emoji:re_,autoIcon:!sp.emoji&&!(rr.emoji&&!rr.autoIcon)})}}
    else if(fld==='everyUnit'){upd('routines',id,{everyUnit:t.value==='sem'?'sem':'j'})}
    else if(fld==='everyN'){var n=parseInt(t.value,10);upd('routines',id,{everyN:n>0&&n<1000?n:null})}
  });
  document.addEventListener('keydown',function(e){
    var t=e.target;if(!(t&&t.hasAttribute&&t.hasAttribute('data-stepedit')))return;
    if(e.key==='Enter'){e.preventDefault();e.stopPropagation();stepRenEnd(t,true,false)}
    else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();stepRenEnd(t,false,false)}
  },true);
  document.addEventListener('focusout',function(e){var t=e.target;if(t&&t.hasAttribute&&t.hasAttribute('data-stepedit'))stepRenEnd(t,true,true)});
  /* Quand on quitte un champ de la fiche, on la redessine — sauf si le doigt vient d'appuyer
     sur un bouton de cette fiche : sinon le redessin avale le tout premier appui (croix, Valider…). */
  document.addEventListener('pointerdown',function(e){var t=e.target;if(!t||!t.closest)return;if(t.closest('.sheet-card'))sheetPressed=true;if(t.closest('#vv-body'))vPressed=true},true);
  ['pointerup','pointercancel'].forEach(function(ev){document.addEventListener(ev,function(e){
    if(vPressed){vPressed=false;
      var vb=e&&e.target&&e.target.closest?e.target.closest('[data-act]'):null;
      /* bouton : on force le redessin — sauf s'il vient d'ouvrir un champ, qu'on ne remplace pas */
      setTimeout(function(){if(vb&&!vTyping())vPaint();else renderVView()},150)}if(!sheetPressed)return;sheetPressed=false;setTimeout(function(){renderSheet(true)},150)},true)});
  document.addEventListener('focusout',function(e){
    var t=e.target;if(t&&t.closest&&t.closest('.sheet-card'))setTimeout(function(){renderSheet(true)},80);
  });
  function tick(){renderCare();renderTodoAll();renderSheet(true)}
  setInterval(tick,600000);
  /* Tout est calculé en jours calendaires : une tâche faite à 19 h est à refaire dès minuit,
     pas 24 h plus tard. Encore faut-il redessiner quand le jour change, sinon l'écran garde
     l'état de la veille tant qu'on ne touche à rien. */
  var curDay=iso(new Date());
  function dayWatch(){var d=iso(new Date());if(d===curDay)return false;curDay=d;render();return true}
  setInterval(dayWatch,30000);
  document.addEventListener('visibilitychange',function(){if(!document.hidden){if(!dayWatch())tick();load()}});
  document.addEventListener('keydown',function(e){
    var t=e.target;
    if(e.key==='Escape'&&(openId||projId||wishOpen||evEdit||tEdit||tplMgr||tplEdit||bilPop||agOpen)){tEdit=null;tplMgr=false;tplEdit=null;bilPop=null;agOpen=false;evEdit=null;wishOpen=null;projId=null;openId=null;histFor=null;confirmDel=null;renderSheet();return}
    if(e.key==='Escape'&&cOpen){cview(false,true);return}
    if(e.key==='Escape'&&vOpen){vview(null,true);return}
    if((e.key==='Enter'||e.key===' ')&&t&&t.matches&&t.matches('[data-act="care-open"],[data-act="proj-open"],[data-act="ev-edit"],[data-act="v-item"]')){e.preventDefault();t.click()}
    else if(e.key==='Enter'&&t&&t.getAttribute&&(t.getAttribute('data-field')==='name'||t.getAttribute('data-trip')==='title')){t.blur()}
    else if(e.key==='Enter'&&t&&t.hasAttribute&&t.hasAttribute('data-snzn')){e.preventDefault();var gb=t.parentNode.querySelector('.snzgo');if(gb)gb.click()}
  });
  window.addEventListener('offline',syncNote);
  window.addEventListener('online',function(){retryMs=3000;syncNote();flush();load()});

  setTab(TAB);setView(VIEW);
  render();renderCal();
  if(location.hash==='#quetes'){try{history.replaceState(null,'',location.pathname+location.search)}catch(e){}setTab('quetes')}
  if(location.hash==='#courses')cview(true,false);
  if(location.hash==='#voyage'){var lv=lsGet('maison-trip');if(lv){setTab('voyage');vview(lv,false)}else{try{history.replaceState(null,'',location.pathname+location.search)}catch(e){}}}
  if(!API||!KEY){showLogin('')}
  else{
    if(cacheLoad()){renderWeather();renderCal();render();cacheNote()}
    load();flush();startPolling();
  }
  if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('sw.js').catch(function(){})})}
})();
