
(function(){
"use strict";
const SAVE_KEY="ecr-chaos-v2";
const VERSION="1.20";
const OFFLINE_MAX=4*3600; // höchstens 4 Stunden Offline-Fortschritt

/* ---------- Spieldaten ---------- */
const AREAS={
  labor:{name:"Labor",sub:"Pasten mischen · Folien laminieren",unlock:0},
  pruef:{name:"Prüffeld",sub:"Stacks zusammenbauen · Stacks prüfen",unlock:300},
  funk:{name:"Funktionslabor",sub:"Messungen · IT-Abteilung (Hörleins Reich)",unlock:1500}
};
const GOODS={
  paste:{name:"Paste",price:5,src:"mischer"},
  folie:{name:"Folie",price:3,src:"laminator"},
  stack:{name:"Stack",price:22,src:"montage"},
  gepr:{name:"Geprüft",price:45,src:"pruefstand"},
  verm:{name:"Vermessen",price:110,src:"messplatz"}
};
const TYPES={
  mischer:{name:"Pastenmischer",desc:"Rührt Pulver, Binder und Lösemittel zu einer glatten Paste.",area:"labor",time:4,inp:{},out:{paste:1},faults:{mech:.6,elek:.3,it:.1},cost:120},
  laminator:{name:"Laminator",desc:"Laminiert dünne Folien – heiß, unter Druck und mit viel Gefühl.",area:"labor",time:3.5,inp:{},out:{folie:1},faults:{mech:.45,elek:.4,it:.15},cost:150},
  montage:{name:"Stack-Montage",desc:"Stapelt Folie und Paste Schicht für Schicht zu einem Stack.",area:"pruef",time:6,inp:{paste:1,folie:2},out:{stack:1},faults:{mech:.6,elek:.25,it:.15},cost:400},
  pruefstand:{name:"Prüfstand",desc:"Prüft jeden Stack auf Dichtheit, Spannung und Kurzschluss.",area:"pruef",time:5,inp:{stack:1},out:{gepr:1},faults:{mech:.15,elek:.5,it:.35},cost:500},
  messplatz:{name:"Messplatz",desc:"Vermisst geprüfte Stacks ganz genau – das bringt den Höchstpreis.",area:"funk",time:7,inp:{gepr:1},out:{verm:1},faults:{mech:.1,elek:.4,it:.5},cost:900},
  server:{name:"IT-Server",desc:"Hält Netzwerk, Messdaten und Anlagensteuerung am Laufen. Fällt er aus, läuft alles halb so schnell.",area:"funk",time:12,inp:{},out:{},faults:{mech:0,elek:.3,it:.7},cost:1200,unique:true}
};
const SKILLS={prod:"Bediener",mech:"Mechanik",elek:"Elektrik",it:"IT",admin:"Sachbearbeitung",gl:"Gruppenleitung",al:"Abteilungsleitung"};
const FAULTTEXT={
  mech:["Schraube hat sich selbstständig gemacht","Rührwerk rührt nur noch sich selbst","Irgendwas klappert. Laut.","Keilriemen hat gekündigt","Jemand hat ein Pausenbrot in die Walze gelegt","Lager quietscht wie ein Meerschweinchen"],
  elek:["Sicherung fliegt bei jedem Blick","Es riecht nach verbranntem Kabel… und Frikadelle","Stecker steckt, aber nur emotional","Not-Aus mit dem Ellbogen erwischt","Motor brummt beleidigt","Sensor sieht Gespenster"],
  it:["SPS zeigt nur noch Smileys","Windows will JETZT updaten","Der Drucker hat das Netzwerk übernommen","Passwort abgelaufen – das neue darf keins der letzten 400 sein","Messsoftware fragt „Sind Sie sicher?“ in Endlosschleife","Excel-Tabelle hat sich selbst gelöscht"]
};
const QUOTES={
  mech:["Mit genug Gewalt passt alles.","Hab noch drei Schrauben übrig. Läuft trotzdem.","Kabelbinder und Panzertape. Hält ewig.","Das war nur ein bisschen festgerostet. Und ein bisschen kaputt."],
  elek:["Rot an Rot, dann gibt's kein Tod.","Hat nur kurz gebritzelt.","Die Haare stehen wieder normal. Fast.","Wer hat da bitte eine Mehrfachsteckdose an die Mehrfachsteckdose gesteckt?"],
  it:["Aus- und wieder eingeschaltet. Bitte, gern geschehen.","Das Problem saß vor dem Bildschirm.","Hab das Passwort auf „Passwort1“ gesetzt. Sicher ist sicher.","Bei mir hat's funktioniert."],
  prod:["Läuft wieder. Fragt nicht wie.","Ich hab einfach alle Knöpfe gedrückt.","Keine Ahnung, was ich gemacht hab, aber es geht."]
};
const CUSTOMERS=["Fa. Wackelkontakt GmbH","Dr. Kurzschluss","Stadtwerke Hintertupfing","Oma Hildes Akku-Laden","Raketen-Rüdiger e.K.","Institut für angewandtes Rumprobieren","Bäckerei Knusper & Söhne","Spannungs-Sepp","Volt & Söhne KG","Elektro-Elfriede"];
const ASKS=["Brauch ich bis Schichtende. Am besten gestern.","Ist für einen ganz wichtigen Kunden. Also mich.","Bitte nicht wieder mit Kaffeeflecken liefern.","Wenn's schneller geht, gibt's Kekse.","Meine Oma wartet schon."];
const EVENTS=[
  {txt:"Kaffeemaschine kaputt! Alle arbeiten im Energiesparmodus – und im Pausenraum erholt sich keiner richtig.",mult:.7,dur:40,coffee:true},
  {txt:"Limmer hat Geburtstag – es gibt Kuchen!",mult:1.3,dur:40,good:true},
  {txt:"Freitag, 13 Uhr. Gedanklich sind alle schon im Wochenende.",mult:.8,dur:30},
  {txt:"Der Chef kommt durch die Halle. Alle tun SEHR beschäftigt.",mult:1.5,dur:20,good:true},
  {txt:"Feueralarm-Probe. Alle stehen draußen und frieren.",mult:.15,dur:15},
  {txt:"Jemand hat Brezeln mitgebracht.",mult:1.2,dur:35,good:true},
  {txt:"Hörlein hat das WLAN-Passwort geändert und es niemandem gesagt.",mult:.75,dur:30}
];
const ICONS={
  mischer:'<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 10h18l-2 16H9z"/><path d="M16 3v15M11 18l5-3 5 3"/></svg>',
  laminator:'<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="5"/><circle cx="21" cy="21" r="5"/><path d="M2 16h28" stroke-dasharray="3 2"/></svg>',
  montage:'<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="20" width="20" height="5"/><rect x="6" y="13" width="20" height="5"/><rect x="6" y="6" width="20" height="5"/></svg>',
  pruefstand:'<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="6" width="24" height="16" rx="2"/><path d="M8 17l4-5 3 3 5-6 4 4M12 26h8"/></svg>',
  messplatz:'<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 22a12 12 0 0 1 24 0"/><path d="M16 22l6-8"/><circle cx="16" cy="22" r="2"/></svg>',
  server:'<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="4" width="20" height="7" rx="1"/><rect x="6" y="13" width="20" height="7" rx="1"/><rect x="6" y="22" width="20" height="6" rx="1"/><path d="M10 7.5h.1M10 16.5h.1M10 25h.1" stroke-width="3"/></svg>'
};
const NAVICONS={
  labor:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 3h6M10 3v6l-5 10a1.5 1.5 0 0 0 1.3 2h11.4a1.5 1.5 0 0 0 1.3-2l-5-10V3"/></svg>',
  pruef:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="15" width="16" height="4"/><rect x="4" y="9" width="16" height="4"/><path d="M8 5l2 2 4-4"/></svg>',
  funk:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 17a9 9 0 0 1 18 0"/><path d="M12 17l4-6"/></svg>',
  karriere:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 21h8"/></svg>',
  team:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.5a5 5 0 0 1 6 5"/></svg>'
};
// Bewerber, die man freischalten und einstellen kann
const RECRUITS=[
  {name:"Flick",skill:"prod",area:"labor",cost:200,req:()=>true,reqTxt:"",
   bio:"Mischt Paste nach Gefühl. Das Gefühl stimmt meistens.",hi:"Flick ist da und hat schon die Rührstäbe nach Farben sortiert."},
  {name:"Schleckes",skill:"prod",area:"labor",cost:350,req:()=>S.unlocked.pruef,reqTxt:"ab Prüffeld",
   bio:"Probiert jede neue Paste. Wirklich jede. Schmeckt angeblich nach Batterie.",hi:"Schleckes ist da. Die erste Paste wurde schon „verkostet“."},
  {name:"Gelbhardt",skill:"mech",area:"pruef",cost:450,req:()=>S.unlocked.pruef,reqTxt:"ab Prüffeld",
   bio:"Hat für jede Lebenslage einen Schraubenschlüssel. Und für den Rest einen Hammer.",hi:"Gelbhardt ist da und hat Miller direkt den besten Werkzeugwagen geklaut."},
  {name:"Köpfler",skill:"elek",area:"labor",cost:350,req:()=>true,reqTxt:"",
   bio:"Prüft Spannung mit dem Finger. Sagt, so spürt man's besser.",hi:"Köpfler ist da. Die Neonröhre über ihm flackert seitdem im Takt."},
  {name:"Gottschmolk",skill:"admin",area:"labor",cost:300,req:()=>true,reqTxt:"",
   bio:"Hat für jede Paste ein Formular. Und für jedes Formular eine Paste.",hi:"Gottschmolk hat sein Büro bezogen. Erste Amtshandlung: ein Ordner für die Ordner."},
  {name:"Kerner",skill:"admin",area:"pruef",cost:500,req:()=>S.unlocked.pruef,reqTxt:"ab Prüffeld",
   bio:"Kennt jeden Lieferanten persönlich. Die meisten haben ihn blockiert.",hi:"Kerner ist da und telefoniert schon mit drei Lieferanten gleichzeitig."},
  {name:"Schmier",skill:"admin",area:"pruef",cost:600,req:()=>S.unlocked.pruef,reqTxt:"ab Prüffeld",
   bio:"Führt die Prüfprotokolle. Handschriftlich. Niemand kann sie lesen, aber sie sind vollständig.",hi:"Schmier ist da und hat das Prüffeld einmal komplett durchnummeriert."},
  {name:"Willig",skill:"admin",area:"funk",cost:1200,req:()=>S.unlocked.funk,reqTxt:"ab Funktionslabor",
   bio:"Sagt zu allem Ja. Macht dann aber trotzdem, was er für richtig hält.",hi:"Willig ist da. Er hat zu allem Ja gesagt, sogar zum Kaffee aus dem Automaten."},
  {name:"Brillhelm",skill:"admin",area:"funk",cost:1400,req:()=>S.unlocked.funk,reqTxt:"ab Funktionslabor",
   bio:"Plant alles drei Wochen im Voraus. Auch die spontanen Sachen.",hi:"Brillhelm ist da und hat schon die Weihnachtsfeier für 2031 geplant."},
  // Gruppenleiter: je einer pro Bereich
  {name:"Limmer",skill:"gl",area:"labor",cost:400,req:()=>true,reqTxt:"",
   bio:"Leitet das Labor mit Klemmbrett und Trillerpfeife. Die Pfeife benutzt er öfter.",hi:"Limmer übernimmt das Labor. Erste Ansage: „Wer rührt, der führt!“"},
  {name:"Krimmer",skill:"gl",area:"pruef",cost:800,req:()=>S.unlocked.pruef,reqTxt:"ab Prüffeld",
   bio:"Hat einen Schichtplan, einen Notfallplan und einen Plan für den Fall, dass beide Pläne nicht klappen.",hi:"Krimmer übernimmt das Prüffeld und hat schon drei Whiteboards vollgeschrieben."},
  {name:"Fromme",skill:"gl",area:"funk",cost:1800,req:()=>S.unlocked.funk,reqTxt:"ab Funktionslabor",
   bio:"Bleibt immer ruhig. Selbst als der Server gebrannt hat. Vor allem da.",hi:"Fromme übernimmt das Funktionslabor. Es ist sofort spürbar ruhiger geworden."},
  // Abteilungsleiter: über den Gruppenleitern, für alle Bereiche
  {name:"Pütz",skill:"al",area:"labor",cost:2500,req:()=>S.unlocked.pruef,reqTxt:"ab Prüffeld",
   bio:"Hat für jedes Problem ein Meeting. Und für jedes Meeting ein Problem. Kann aber Chefs überzeugen wie kein Zweiter.",hi:"Pütz ist da und hat direkt eine Kennenlern-Runde einberufen. Geplante Dauer: 90 Minuten."}
];
const GL_SAY=["Hab das schon mal geregelt.","Keine Panik, ich mach das.","Steht doch auf dem Whiteboard!","Ich hab da jemanden.","Das hätte man kommen sehen können. Hab ich."];
const pick=a=>a[Math.floor(Math.random()*a.length)];
const shuffle=a=>{a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};

/* ---------- Zustand ---------- */
let S, uid=1, offline=null;
function newGame(){
  return {
    v:2, money:150, t:0, tab:"labor", earned:[],
    stock:{paste:0,folie:0,stack:0,gepr:0,verm:0},
    auto:{paste:false,folie:false,stack:false,gepr:true,verm:true},
    unlocked:{labor:true,pruef:false,funk:false},
    machines:[mk("mischer"),mk("laminator")],
    boss:"",
    workers:[wk("Miller","mech","labor"),wk("Priegel","elek","labor"),wk("Hörlein","it","labor")],
    order:null, orderCd:25, ordersDone:0, ordersFailed:0,
    ev:null, evCd:70,
    log:["Morgen, Schichtleitung! Die Anlagen laufen, die Kaffeemaschine nicht. Du entscheidest, wer was repariert."],
    savedAt:Date.now(), nextId:uid
  };
}
function mk(type){return {id:uid++,type,level:1,prog:0,cond:1,fault:null,state:"run"};}
function wk(name,skill,area){return {id:uid++,name,skill,area,level:1,job:null,en:1,rest:false};}

function load(){
  try{const raw=localStorage.getItem(SAVE_KEY); if(raw){const s=JSON.parse(raw); if(s.v===2){uid=s.nextId||999; return s;}}}catch(e){}
  return null;
}
let canSave=true;
function save(){S.nextId=uid; S.savedAt=Date.now(); try{localStorage.setItem(SAVE_KEY,JSON.stringify(S)); canSave=true;}catch(e){ canSave=false; }}
function storageWorks(){ try{ localStorage.setItem("ecr-test","1"); const ok=localStorage.getItem("ecr-test")==="1"; localStorage.removeItem("ecr-test"); return ok; }catch(e){ return false; } }

/* ---------- Formeln ---------- */
const fmt=n=>Math.floor(n).toLocaleString("de-DE")+" €";
// Feste Preisstaffel: der Preis hängt nur von der Stufe ab und ändert sich nicht von allein

// ab Stufe 10 wird jede Stufe etwas teurer als die vorige (+2,5 und zusätzlich +0,2 je Stufe)
// Jede Stufe kostet spürbar mehr als die vorige – gleichmäßig steigend, ohne Explosion
const staffel=l=>{ const n=l-1; return 1+0.5*n+0.15*n*n; };
const price=x=>Math.max(5,Math.round(x/5)*5);
const upCostAt=(m,l)=>price(TYPES[m.type].cost*0.6*staffel(l)*(1-adminDiscount(TYPES[m.type].area)));
const upCost=m=>upCostAt(m,m.level);
// Verschleiß und Wartung
const WEAR=0.0006;            // Zustand −0,06 %/s im Betrieb → von 100 % auf 50 % in ca. 14 Min.
const condSpeed=m=>0.7+0.3*m.cond;   // bei 0 % Zustand läuft die Anlage 30 % langsamer
const faultRate=m=>(0.0006+Math.pow(1-m.cond,2)*0.012)*genFault(m); // Störungen pro Sekunde
const maintCost=m=>Math.max(3,Math.round((10+TYPES[m.type].cost*0.06*m.level)*(1-m.cond)));
const extCost=m=>Math.round(40+TYPES[m.type].cost*0.12*m.level);
const hireCost=()=>Math.round(120*Math.pow(1.45,Math.max(0,S.workers.length-3)));
const trainCost=w=>price((w.skill==="al"?200:w.skill==="gl"?140:90)*staffel(w.level));
// Pro Bereich nur 2 Anlagen – statt mehr Anlagen kauft man neue Modelle (Generationen)
const MODELS=["Classic","Plus","Turbo","Pro","X-3000","Quantum"];
const MODELTXT=["Original von 1987. Läuft, wenn man nett zu ihr ist.","Mit Getränkehalter und deutlich schneller.","Macht Geräusche wie ein Düsenjet. Und ist auch fast so schnell.","Mit Touchscreen. Den keiner bedienen kann. Läuft trotzdem super.","Aus dem Katalog mit den glänzenden Seiten. Störungen? Kennt sie kaum.","Niemand versteht genau, wie sie funktioniert. Auch der Hersteller nicht."];
const gen=m=>m.gen||1;
const genSpeed=m=>1+0.7*(gen(m)-1);              // jedes neue Modell +70 % Grundtempo
const genFault=m=>Math.pow(0.8,gen(m)-1);         // und 20 % weniger Störungen
const modelName=m=>`${TYPES[m.type].name} ${MODELS[gen(m)-1]}`;
const MODELSTAFFEL=[2.5,5,9,15,24];
const modelCost=m=>price(TYPES[m.type].cost*MODELSTAFFEL[Math.min(gen(m),MODELSTAFFEL.length)-1]*(1-adminDiscount(TYPES[m.type].area)));
// Gruppenleiter eines Bereichs
const glOf=a=>S.workers.find(w=>w.skill==="gl"&&w.area===a);
// Abteilungsleiter Pütz: macht die Gruppenleiter besser (+15 % Wirkung je Stufe, max. +75 %)
const alOf=()=>S.workers.find(w=>w.skill==="al");
const glMult=()=>{ const p=alOf(); return p&&!p.rest?1+Math.min(0.75,0.15*p.level):1; };
const glDelay=w=>Math.max(1,(8-1.5*(w.level-1))/glMult());            // so lange wartet er, bevor er selbst jemanden schickt
const glCalm=a=>{const g=glOf(a); return g?1-Math.min(0.75,0.2*g.level*Math.max(0.5,eff(g))*glMult()):1;}; // Team im Bereich ermüdet langsamer
function serverDown(){return S.machines.some(m=>m.type==="server"&&m.fault);}
function serverLvl(){const s=S.machines.find(m=>m.type==="server");return s?s.level:0;}
// Sachbearbeiter: Stufen-Summe der Sachbearbeiter eines Bereichs
const admins=a=>S.workers.filter(w=>w.skill==="admin"&&w.area===a);
const adminLvl=a=>admins(a).reduce((n,w)=>n+w.level*eff(w),0);
const adminDiscount=a=>Math.min(0.4,0.1*admins(a).reduce((n,w)=>n+w.level,0)); // nur nach Stufe – Müdigkeit ändert keine Preise     // −10 % je Stufe auf Anlagen und Upgrades, max. −40 %
const adminWear=a=>1-Math.min(0.5,0.15*adminLvl(a));      // −15 % Verschleiß je Stufe, max. −50 %
// Mechanik, Elektrik und IT sind für alle Bereiche zuständig – kein fester Bereich
const ROAM=k=>k==="mech"||k==="elek"||k==="it";
function areaBoost(area){
  let b=1;
  for(const w of S.workers){
    if(w.skill==="al"){ b+=0.05*w.level*eff(w); continue; } // Pütz: überall +5 % je Stufe
    if(ROAM(w.skill)){ if(!w.job) b+=0.03*w.level*eff(w); continue; } // Fachleute helfen überall ein bisschen mit
    if(w.area!==area||w.job) continue;
    b+=(w.skill==="prod"?0.15:w.skill==="admin"?0.10:w.skill==="gl"?0.08*glMult():0.05)*w.level*eff(w);
  }
  return b;
}
const FAULT_SPEED=0.4; // gestörte Anlagen laufen mit 40 %
function cycleTime(m){
  const T=TYPES[m.type];
  let t=T.time/(1+0.3*(m.level-1))/genSpeed(m)/areaBoost(T.area)/globalBoost();
  if(serverDown()&&m.type!=="server") t*=2;
  if(m.fault) t/=FAULT_SPEED;
  t/=condSpeed(m);
  if(S.ev) t/=S.ev.mult;
  return t;
}
// ---- Energie & Pausenraum ----
// Je mehr gearbeitet wird, desto schneller sinkt die Energie. Erholung gibt's nur im Pausenraum.
const DRAIN={prod:0.0014,admin:0.0008,gl:0.0008,al:0.0008,mech:0.0004,elek:0.0004,it:0.0004}; // pro Sekunde im Dienst (Bediener: 100 % → 0 in ca. 12 Min.)
const DRAIN_REPAIR=0.004;   // Reparieren ist Knochenarbeit: 10× so anstrengend wie Bereitschaft
const BREAK_ITEMS=["Kaffeemaschine (meistens kaputt)","Durchgesessenes Sofa","Kicker","Massagesessel","Eismaschine","Hängematte"];
const roomSeats=()=>1+S.room;                                   // Stufe 1: 2 Plätze
const roomRegen=()=>0.006*(1+0.3*(S.room-1))*(S.ev&&S.ev.coffee?0.5:1); // pro Sekunde (Stufe 1: 0 → 100 % in ca. 3 Min.)
const roomCost=()=>Math.round(250*Math.pow(1.8,S.room-1));
const resting=()=>S.workers.filter(w=>w.rest&&!w.vac);
const eff=w=>w.rest?0:(w.en<0.2?0.3:0.4+0.6*w.en);              // wie viel der Bonus gerade bringt
const repairRate=(w,kind)=>(w.skill===kind?14:4)*(1+0.35*(w.level-1))*(0.5+0.5*w.en);
function workerStep(dt){
  for(const w of S.workers){
    if(w.en===undefined){ w.en=1; w.rest=false; }
    if(w.vac){ if(S.t>=w.vac){ w.vac=0; w.rest=false; w.en=1; w.tired=false; w.level++; log(`🏖 ${w.name} ist braungebrannt aus dem Urlaub zurück: 100 % Energie und +1 Stufe!`); } continue; }
    if(offline){ w.en=Math.min(1,w.en+0.002*dt); w.rest=false; continue; } // App zu = Feierabend, alle erholen sich
    if(w.rest){
      w.en=Math.min(1,w.en+roomRegen()*dt);
      if(w.en>=1){ w.rest=false; w.tired=false; log(`☕ ${w.name} ist ausgeruht und geht zurück an die Arbeit.`); }
      continue;
    }
    const calm=(w.skill==="prod"||w.skill==="admin")?glCalm(w.area):1;
    w.en=Math.max(0,w.en-(w.job?DRAIN_REPAIR:(DRAIN[w.skill]||0.0008)*calm)*dt);
    if(w.en<0.2&&!w.tired){ w.tired=true; log(`😮‍💨 ${w.name} ist fix und fertig und schafft nur noch ein Drittel. Ab in den Pausenraum!`); }
  }
}

/* ---------- Simulation ---------- */
function log(msg){ if(offline) return; S.log.unshift(msg); S.log.length=Math.min(S.log.length,6); dirty=true; }
function hasInputs(m){const inp=TYPES[m.type].inp; for(const k in inp) if(S.stock[k]<inp[k]) return false; return true;}
function earn(v){S.money+=v; if(S.stats) S.stats.earned+=v; if(!offline) S.earned.push([S.t,v]);}

// Rücklage: so viel bleibt für nachgelagerte Anlagen liegen (3 Zyklen je Anlage, die das Material braucht)
function reserve(k){ let n=0; for(const m of S.machines){ const need=TYPES[m.type].inp[k]; if(need) n+=need*3; } return n; }
const surplus=k=>Math.max(0,S.stock[k]-reserve(k));
function step(dt){
  S.t+=dt;
  workerStep(dt);
  for(const m of S.machines){
    const T=TYPES[m.type];
    if(m.fault){
      const f=m.fault;
      if(!f.worker) glDispatch(m);
      if(f.worker){
        const w=S.workers.find(x=>x.id===f.worker);
        if(w) f.prog+=repairRate(w,f.kind)*dt;
        if(f.prog>=100) finishRepair(m);
      }
    }
    if(!isFinite(m.prog)) m.prog=0;
    if(!isFinite(m.cond)) m.cond=1;
    if(m.prog===0){
      if(!hasInputs(m)){ if(m.state!=="wait"){m.state="wait";dirty=true;} continue; }
      for(const k in T.inp) S.stock[k]-=T.inp[k];
      if(m.state!=="run"){m.state="run";dirty=true;}
    }
    m.prog+=dt/cycleTime(m);
    // Verschleiß läuft nach Betriebszeit, nicht nach Stückzahl – schnellere Anlagen nutzen sich nicht schneller ab
    m.cond=Math.max(0,m.cond-WEAR*dt*(offline?0.25:1)*adminWear(T.area));
    maybeFault(m,dt);
    if(m.prog>=1){
      // Schnelle Anlagen schaffen mehrere Zyklen pro Takt: alle zählen (vorher nur einer → max. 600/min)
      const n=Math.floor(m.prog);                 // fertige Zyklen; der erste war schon bezahlt
      let pay=n;                                  // n−1 weitere fertige + 1 neuer laufender Zyklus
      for(const k in T.inp) pay=Math.min(pay,Math.floor(S.stock[k]/T.inp[k]));
      for(const k in T.inp) S.stock[k]-=T.inp[k]*pay;
      const made=Math.min(n,1+pay);
      for(const k in T.out){ S.stock[k]+=T.out[k]*made; S.stats.made[k]=(S.stats.made[k]||0)+T.out[k]*made; }
      m.prog=pay>=n?m.prog-n:0;                   // reicht das Material nicht, wartet die Anlage
    }
  }
  if(!offline){ orderStep(dt); eventStep(dt); photoStep(dt); glBreaks(); choiceStep(dt); quirkStep(dt); alMaint(); }
  // Auto-Verkauf nimmt nur den Überschuss – die Rücklage für die nächste Anlage bleibt im Lager
  for(const k in S.auto){ const n=surplus(k); if(S.auto[k]&&n>0){ earn(n*GOODS[k].price); S.stock[k]-=n; } }
  while(S.earned.length&&S.earned[0][0]<S.t-60) S.earned.shift();
}

function maybeFault(m,dt){
  const T=TYPES[m.type];
  if(m.fault||S.t<(m.safe||0)) return;
  if(Math.random()>faultRate(m)*dt) return;
  const fw={...T.faults};
  const sl=serverLvl(); if(sl&&m.type!=="server") fw.it/=(1+0.5*sl);
  let r=Math.random()*(fw.mech+fw.elek+fw.it), kind;
  if(r<fw.mech) kind="mech"; else if(r<fw.mech+fw.elek) kind="elek"; else kind="it";
  m.fault={kind,txt:pick(FAULTTEXT[kind]),prog:0,worker:null,t0:S.t};
  m.state="fault";
  if(offline) offline.faults++;
  log(`⚠ ${T.name}: ${m.fault.txt}`);
  if(m.type==="server") log(`IT-Server ist down! Alles läuft nur noch halb so schnell. ${who("it")}!!!`);
  dirty=true;
}
function assign(m,w){ w.job=m.id; m.fault.worker=w.id; dirty=true; }
// Gruppenleiter verteilt Störungen in seinem Bereich – nur wenn du es ihm erlaubst
function glDispatch(m){
  const g=glOf(TYPES[m.type].area); if(!g||!g.auto||g.rest||S.t-m.fault.t0<glDelay(g)) return;
  const w=bestWorker(m.fault.kind,null,true); if(!w) return;
  assign(m,w); if(offline) offline.dispatched++;
  log(`📋 ${g.name}: ${w.name}, ${TYPES[m.type].name}! ${pick(GL_SAY)}`);
}
// Gruppenleiter schickt Erschöpfte aus seinem Bereich in die Pause
// Pütz beauftragt Wartung, wenn eine Anlage unter 50 % fällt – nur wenn du es erlaubst
function alMaint(){
  const p=alOf(); if(!p||!p.maint||p.rest) return;
  for(const m of S.machines){ if(m.fault||m.cond>=0.5) continue; const c=maintCost(m); if(S.money<c*2) continue;
    S.money-=c; m.cond=1; log(`📋 Pütz hat Wartung für den ${TYPES[m.type].name} beauftragt (${fmt(c)}). Mit Formular in dreifacher Ausfertigung.`); }
}
function glBreaks(){
  for(const g of S.workers){ if(g.skill!=="gl"||!g.breaks||g.rest) continue;
    for(const w of S.workers){ if(w.area!==g.area||ROAM(w.skill)||w.skill==="al"||w.job||w.rest||w.en>=0.2||resting().length>=roomSeats()) continue;
      w.rest=true; w.tired=false; log(`📋 ${g.name}: ${w.name}, ab in die Pause. Das ist eine Anweisung.`); }
    if(g.en<0.2&&resting().length<roomSeats()){ g.rest=true; g.tired=false; log(`📋 ${g.name} geht selbst kurz in die Pause. Vorbildlich.`); }
  }
}
function finishRepair(m,how){
  const f=m.fault;
  const w=f&&S.workers.find(x=>x.id===f.worker);
  if(w){ w.job=null; if(!how) log(`✔ ${w.name}: ${pick(QUOTES[w.skill]||QUOTES.prod)}`); }
  S.stats.fixed++; if(how==="self") S.stats.self++;
  m.fault=null; m.state="run"; m.safe=S.t+90; m.cond=Math.max(m.cond,how==="self"?0.75:0.55);
  dirty=true;
}

/* ---------- Aufträge ---------- */
function newOrder(){
  const goods=["paste","folie"].concat(S.unlocked.pruef?["stack","gepr","gepr"]:[]).concat(S.unlocked.funk?["verm","verm"]:[]);
  const g=pick(goods);
  const producers=S.machines.filter(m=>m.type===GOODS[g].src);
  const time=150+Math.floor(Math.random()*4)*30;
  const rate=producers.reduce((a,m)=>a+1/cycleTime(m),0);
  const need=Math.max(3,Math.round(rate*time*0.5));
  const reward=Math.round(need*GOODS[g].price*2.5/10)*10;
  S.order={cust:pick(CUSTOMERS),ask:pick(ASKS),good:g,need,got:0,time,left:time,reward,state:"offer",offerLeft:45};
  S.orderPopup=true;
  log(`📞 Neuer Auftrag von ${S.order.cust}!`);
}
function orderStep(dt){
  const o=S.order;
  if(!o){ S.orderCd-=dt; if(S.orderCd<=0) newOrder(); return; }
  if(o.state==="offer"){
    o.offerLeft-=dt;
    if(o.offerLeft<=0){ log(`${o.cust} hat aufgelegt. War wohl nicht so dringend.`); S.order=null; S.orderCd=30; }
    return;
  }
  const k=o.good, give=Math.min(surplus(k),o.need-o.got);
  if(give>0){ S.stock[k]-=give; o.got+=give; }
  o.left-=dt;
  if(o.got>=o.need){
    earn(o.reward); S.ordersDone++;
    log(`🎉 Auftrag erledigt! ${o.cust} zahlt ${fmt(o.reward)} und schickt Kekse.`);
    S.order=null; S.orderCd=40;
  } else if(o.left<=0){
    S.ordersFailed++;
    log(`😤 Zu spät! ${o.cust} hat angerufen. Zweimal. ${S.boss} hat aufgelegt. Dreimal.`);
    S.order=null; S.orderCd=45;
  }
}
function eventStep(dt){
  if(S.ev&&S.t>S.ev.until){ log(S.ev.good?"Die gute Stimmung ist wieder vorbei.":"Alles wieder normal. Also so normal wie hier eben."); S.ev=null; dirty=true; }
  if(!S.ev){ S.evCd-=dt; if(S.evCd<=0){ const e=pick(EVENTS); S.ev={...e,until:S.t+e.dur}; S.evCd=90+Math.random()*90; log((e.good?"🎈 ":"🙈 ")+e.txt); } }
}

/* ---------- Aktionen ---------- */
function bestWorker(kind,taken,fit){
  const free=S.workers.filter(w=>!w.job&&!w.rest&&w.skill!=="gl"&&w.skill!=="al"&&w.skill!=="admin"&&!(taken&&taken.has(w.id))&&(!fit||(w.skill===kind&&w.en>=0.2)));
  free.sort((a,b)=>repairRate(b,kind)-repairRate(a,kind));
  return free[0]||null;
}
const ACT={
  tab(v){S.tab=v; dirty=true; window.scrollTo(0,0);},
  sell(k){ const n=surplus(k); if(n>0){ const v=n*GOODS[k].price; earn(v); S.stock[k]-=n; toast(`${n}× ${GOODS[k].name} verkauft: +${fmt(v)}`+(reserve(k)?` · ${reserve(k)} bleiben als Rücklage`:""));} },
  unlock(a){ const c=AREAS[a].unlock; if(S.money<c) return; S.money-=c; S.unlocked[a]=true;
    if(a==="pruef"){S.machines.push(mk("montage"),mk("pruefstand"));}
    if(a==="funk"){S.machines.push(mk("messplatz"),mk("server")); S.auto.gepr=false;}
    log(a==="funk"?`🏗 Funktionslabor steht! ${who("it")} zieht mit drei Monitoren und einem Kaktus um. Willig und Brillhelm haben sich beworben.`:(a==="pruef"?"🏗 Prüffeld aufgebaut! Schleckes, Gelbhardt, Kerner und Schmier haben sich beworben – schau im Team-Tab.":`🏗 ${AREAS[a].name} aufgebaut!`)); },
  up(id){ const m=byId(id); const c=upCost(m); if(S.money<c) return; S.money-=c; m.level++; toast(`${TYPES[m.type].name} auf Stufe ${m.level}`); },
  maint(id){ const m=byId(id); const c=maintCost(m); if(S.money<c||m.fault||m.cond>0.99) return; const before=Math.round(m.cond*100); S.money-=c; m.cond=1;
    toast(`Gewartet, geölt und gut zugeredet: ${before} % → 100 %`); },
  model(id){ const m=byId(id); if(!m||gen(m)>=MODELS.length) return; const a=TYPES[m.type].area, ad=admins(a), c=modelCost(m); if(S.money<c||!ad.length) return;
    S.money-=c; const w=m.fault&&m.fault.worker&&wById(m.fault.worker); if(w) w.job=null;
    m.gen=gen(m)+1; m.cond=1; m.fault=null; m.state="run"; m.safe=S.t+90;
    log(`🚚 ${pick(ad).name} hat geliefert: ${modelName(m)}! Die alte kommt in den Keller. Die Folie ist noch drauf.`); },
  send(id){ const [mid,wid]=String(id).split(":"); const m=byId(mid), w=wById(wid); if(!m||!m.fault||m.fault.worker||!w||w.job||w.rest) return;
    assign(m,w); log(`${S.boss}: ${w.name.toUpperCase()}! Ab zum ${TYPES[m.type].name}, aber zackig!`); },
  rest(id){ const w=wById(id); if(!w||w.job||w.rest||resting().length>=roomSeats()) return; w.rest=true; log(`☕ ${w.name} geht in den Pausenraum. ${pick(["Mit Zeitung.","Mit drei Keksen.","Ohne sich abzumelden.","Und nimmt das gute Kissen."])}`); },
  work(id){ const w=wById(id); if(!w||!w.rest||w.vac) return; w.rest=false; w.tired=w.en<0.2; log(`${S.boss}: ${w.name}, Pause ist vorbei!`); },
  room(){ const c=roomCost(); if(S.money<c||S.room>=BREAK_ITEMS.length) return; S.money-=c; S.room++; log(`🛋 Pausenraum ausgebaut: ${BREAK_ITEMS[S.room-1]}. Jetzt ${roomSeats()} Plätze.`); },
  photo(){ if(S.photo) openPhoto(); },
  photoNo(){ if(mini&&mini.kind==="offer") closeModal(); if(S.photo){ log(`Schleckes packt die Kamera wieder weg. ${STAR} atmet auf.`); S.photo=null; S.photoCd=240; } },
  goto(a){ S.tab=a; window.scrollTo(0,0); },
  ext(id){ const m=byId(id); if(!m.fault) return; const c=extCost(m); if(S.money<c) return; S.money-=c; S.stats.ext++;
    const w=m.fault.worker&&S.workers.find(x=>x.id===m.fault.worker); if(w) w.job=null;
    m.fault=null; m.state="run"; m.safe=S.t+90; m.cond=Math.max(m.cond,0.7); log(`Fremdfirma kam, guckte, schrieb eine Rechnung über ${fmt(c)}. Läuft.`); },
  tap(id){ const m=byId(id); if(m.fault){ m.fault.prog+=7; if(m.fault.prog>=100) finishRepair(m);} },
  mini(id){ openMini(+id); },
  accept(){ if(mini&&mini.kind==="orderOffer") closeModal(); if(S.order&&S.order.state==="offer"){ S.order.state="active"; const g=S.order.good; if(S.auto[g]) toast("Auto-Verkauf läuft weiter – Lieferungen gehen aber zuerst an den Auftrag"); log(`${S.boss}: Auftrag angenommen. Leute, Tempo!`);} },
  decline(){ if(mini&&mini.kind==="orderOffer") closeModal(); if(S.order){ log(`${S.boss} murmelt: „Dann halt nicht.“`); S.order=null; S.orderCd=30; } },
  recruit(name){ const R=RECRUITS.find(x=>x.name===name); if(!R||S.hired.includes(name)||!R.req()||S.money<R.cost) return;
    S.money-=R.cost; S.hired.push(name); S.workers.push(wk(R.name,R.skill,S.unlocked[R.area]?R.area:"labor")); log(`👋 ${R.hi}`); },
  hire(){ const c=hireCost(); if(S.money<c) return; const n=document.getElementById("hname"); const sk=document.getElementById("hskill").value; const ar=document.getElementById("harea").value;
    const name=(n.value||"").trim()||`${SKILLS[sk]} ${S.workers.length+1}`; S.money-=c; S.workers.push(wk(name,sk,ar)); n.value=""; log(`👋 ${name} (${SKILLS[sk]}) ist neu. Hat schon nach dem Kaffee gefragt.`); },
  train(id){ const w=wById(id); const c=trainCost(w); if(S.money<c) return; S.money-=c; w.level++; toast(`${w.name}: Schulung bestanden (Stufe ${w.level})`); },
  // Vorher wurde der Knopf nach dem ersten Tippen neu gezeichnet und vergaß die Rückfrage – jetzt als Fenster
  reset(){ mini={kind:"reset",over:true}; showModal(`<h2>Spiel zurücksetzen?</h2><p>Geld, Anlagen, Leute und Fortschritt sind dann weg. Das lässt sich nicht rückgängig machen.</p>
    <button class="btn danger bigbtn" data-act="resetyes" data-id="">Ja, alles neu anfangen</button><button class="btn" data-act="close" data-id="">Abbrechen</button>`); },
  resetyes(){ S=newGame(); fixState(); closeModal(); dirty=true; window.scrollTo(0,0); toast("Neues Spiel gestartet"); },
  close(){ closeModal(); },
  claim(i){ const g=S.goals[+i]; if(!g||!g.ready) return; const pb=alOf()?1:0; earn(g.money); addRep(g.rep+pb); if(pb) log(`📋 Pütz hat deinen Erfolg nach oben gemeldet. In einer Präsentation. +1 Ruf extra.`); log(`🏅 Ziel geschafft: ${goalTxt(g)} (+${fmt(g.money)}, +${g.rep} Ruf)`); toast(`+${fmt(g.money)} · +${g.rep} Ruf`);
    S.goals.splice(+i,1); fillGoals(); },
  choose(i){ const d=S.choice; if(!d) return; const C=CHOICES[d.id], o=C&&C.opts(d)[+i]; if(!o) return; if(o.cost&&S.money<o.cost){ toast("Dafür reicht das Geld nicht"); return; }
    if(o.cost) S.money-=o.cost; S.choice=null; S.choiceCd=180+Math.random()*120; const res=o.run(); log(`${C.title.split(" ")[0]} ${res}`);
    mini={kind:"choiceRes",over:true}; showModal(`<h2>${C.title}</h2><p class="says">${esc(res)}</p><button class="btn primary bigbtn" data-act="close" data-id="">Weiter</button>`); },
  sellwerk(){ if(!canSell()) return; const g=saleXp(); mini={kind:"sell",over:true};
    showModal(`<h2>🏭 Werk verkaufen?</h2><p>Die Mega-Konzern AG bietet dir einen Haufen Aktien. Du fängst mit einem neuen, kleinen Werk von vorn an.</p>
      <p>Du bekommst <b>+${g} Chaos-Erfahrung</b>. Danach läuft alles <b>+${Math.round((S.meta.xp+g)*XP_PER*100)} % schneller</b> – für immer. Startgeld: <b>${fmt(150+100*(S.meta.sales+1))}</b>.</p>
      <p>Geld, Anlagen, Leute, Rang und Ziele fangen neu an. Dein Name bleibt.</p>
      <button class="btn danger bigbtn" data-act="sellyes" data-id="">Verkaufen und neu anfangen</button><button class="btn" data-act="close" data-id="">Doch nicht</button>`); },
  sellyes(){ if(!canSell()) return; const meta={xp:S.meta.xp+saleXp(),sales:S.meta.sales+1}; const keep={boss:S.boss,pid:S.pid,helped:S.helped,thx:S.thx,thxDay:S.thxDay};
    S=newGame(); Object.assign(S,keep); S.meta=meta; S.money=150+100*meta.sales; fixState();
    S.log.unshift(`🏭 Werk verkauft! Neues Werk, neues Chaos. Chaos-Erfahrung: ${meta.xp} (+${Math.round(meta.xp*XP_PER*100)} % Tempo).`);
    closeModal(); dirty=true; window.scrollTo(0,0); },
  showwerk(){ showLink("🏭 Werk zeigen","Schick diesen Link an andere Spieler. Sie sehen dein Werk, wie es jetzt gerade ist, und können dir einmal am Tag helfen.",linkBase()+"#besuch="+b64e(snapshot())); },
  visitopen(){ const i=document.getElementById("visitin"); if(!openLink(i&&i.value)) toast("Das ist kein Besuchs- oder Dankeschön-Link."); else if(i) i.value=""; },
  help(k){ if(!visit||!HELPS[k]||visit.p===S.pid) return; const gn=document.getElementById("guestname"); if(gn){ const v=gn.value.trim(); if(!v){ gn.focus(); toast("Bitte erst deinen Namen eintragen"); return; } S.boss=v; } S.helped=S.helped||{}; S.helped[visit.p]=today();
    const x=Array.from(crypto.getRandomValues(new Uint8Array(6)),b=>b.toString(16).padStart(2,"0")).join("");
    const url=linkBase()+"#dank="+b64e({k:"d",v:1,p:S.pid,n:S.boss||"Jemand",to:visit.p,h:k,d:today(),x});
    log(`🤝 Du warst bei ${visit.n} zu Besuch.`);
    showLink("🤝 Dankeschön-Link",`Schick diesen Link an <b>${esc(visit.n)}</b>. Öffnet ${esc(visit.n)} ihn (oder fügt ihn im Team-Tab ein), wirkt deine Hilfe: ${HELPS[k].d}.`,url); },
  sharego(){ navigator.share({title:"ECR – Experten für Chaos und Rambazamba",url:shareTxt}).catch(()=>{}); },
  copylink(){ const done=()=>toast("Link kopiert"); const fb=()=>{ const t=document.getElementById("linkbox"); if(t){ t.focus(); t.select(); try{ document.execCommand("copy"); done(); }catch(e){ toast("Bitte den Link markieren und kopieren"); } } };
    if(navigator.clipboard) navigator.clipboard.writeText(shareTxt).then(done,fb); else fb(); },
  bossok(){ const i=document.getElementById("bossin"); const v=(i&&i.value||"").trim(); if(!v){ if(i) i.focus(); return; }
    S.boss=v; closeModal(); log(`Morgen, ${v}! Die Anlagen laufen, die Kaffeemaschine nicht. Du entscheidest, wer was repariert.`); }
};
const byId=id=>S.machines.find(m=>m.id===+id);
const wById=id=>S.workers.find(w=>w.id===+id);

/* ---------- Minispiele ---------- */
const $modal=document.getElementById("modal"), $mbox=document.getElementById("mbox");
let mini=null, raf=0;
function showModal(html){ $mbox.innerHTML=html; $modal.hidden=false; }
function closeModal(){ $modal.hidden=true; $mbox.innerHTML=""; mini=null; cancelAnimationFrame(raf); }
function stat(txt,cls=""){ const s=$mbox.querySelector(".stat"); if(s){ s.textContent=txt; s.className="stat "+cls; } }
function zap(){ $mbox.classList.remove("zap"); void $mbox.offsetWidth; $mbox.classList.add("zap"); }
function who(kind){ const w=S.workers.find(x=>x.skill===kind); return w?w.name:SKILLS[kind]; }
function miniEnd(ok,msg){
  const m=mini&&byId(mini.mid);
  if(m&&m.fault){
    if(ok){ finishRepair(m,"self"); log(`✔ Selbst repariert: ${TYPES[m.type].name}. ${msg}`); }
    else { m.fault.prog=0; m.cond=Math.max(0,m.cond-0.1); log(`💥 ${msg}`); }
  }
  if(mini&&mini.kind==="photo") log(ok?`📸 Foto im Kasten! ${STAR} ist auf der Titelseite.`:`📸 Kein Foto. ${STAR} hat gewonnen.`);
  cancelAnimationFrame(raf);
  mini.over=true;
  $mbox.innerHTML=`<h2>${mini.kind==="photo"?(ok?"Titelseite!":"Daneben."):(ok?"Läuft wieder!":"Ups.")}</h2><p class="says">${esc(msg)}</p><button class="btn primary bigbtn" data-act="close" data-id="">Weiter</button>`;
  dirty=true;
}
function openMini(mid){
  const m=byId(mid); if(!m||!m.fault) return;
  mini={mid,kind:m.fault.kind,err:0};
  const T=TYPES[m.type];
  const head=`<h2>${T.name}: ${esc(m.fault.txt)}</h2>`;
  if(mini.kind==="elek") return miniWires(head);
  if(mini.kind==="it") return miniReboot(head);
  return miniHammer(head);
}
function miniWires(head){
  const C=[["Rot","#d6362b"],["Blau","#2a6fdb"],["Gelb","#e3b100"],["Grün","#2f9a4e"],["Braun","#8a5a2b"]].slice(0,4);
  const L=shuffle(C.map((c,i)=>i)), R=shuffle(C.map((c,i)=>i));
  showModal(`${head}<p class="says">${esc(who("elek"))}: „Gleiche Farbe an gleiche Farbe. Und nicht an den Draht fassen. Also… schon, aber nicht so.“</p>
    <div class="wires" id="wires"><svg id="wsvg"></svg>
      <div class="wcol">${L.map(i=>`<button class="wbtn" data-wl="${i}"><i style="background:${C[i][1]}"></i>${C[i][0]}</button>`).join("")}</div>
      <div class="wcol r">${R.map(i=>`<button class="wbtn" data-wr="${i}"><i style="background:${C[i][1]}"></i>${C[i][0]}</button>`).join("")}</div>
    </div><div class="stat">Linkes Kabel antippen, dann die passende Klemme rechts.</div>
    <button class="btn" data-act="close" data-id="">Abbrechen</button>`);
  mini.sel=null; mini.done=0; mini.C=C;
}
function wireClick(b){
  if(b.dataset.wl!==undefined){ if(b.classList.contains("done")) return; $mbox.querySelectorAll("[data-wl]").forEach(x=>x.classList.remove("sel")); b.classList.add("sel"); mini.sel=+b.dataset.wl; return; }
  if(b.dataset.wr===undefined||mini.sel===null||b.classList.contains("done")) return;
  const r=+b.dataset.wr;
  if(r===mini.sel){
    const lb=$mbox.querySelector(`[data-wl="${r}"]`), box=document.getElementById("wires").getBoundingClientRect();
    const a=lb.getBoundingClientRect(), c=b.getBoundingClientRect();
    const svg=document.getElementById("wsvg");
    svg.insertAdjacentHTML("beforeend",`<path d="M${a.right-box.left} ${a.top+a.height/2-box.top} C ${a.right-box.left+40} ${a.top+a.height/2-box.top}, ${c.left-box.left-40} ${c.top+c.height/2-box.top}, ${c.left-box.left} ${c.top+c.height/2-box.top}" stroke="${mini.C[r][1]}" stroke-width="5" fill="none" stroke-linecap="round"/>`);
    lb.classList.add("done"); lb.classList.remove("sel"); b.classList.add("done"); mini.sel=null; mini.done++;
    stat(`${mini.done}/4 verbunden`,"good");
    if(mini.done===4) setTimeout(()=>miniEnd(true,`${who("elek")}: „Sauber verdrahtet. Fast so gut wie ich.“`),350);
  } else {
    mini.err++; zap();
    if(mini.err>=2) return miniEnd(false,`BZZZT! Deine Frisur ist jetzt sehr modern. ${who("elek")} lacht immer noch.`);
    stat(`Bzzzt! Falsche Klemme. Noch ein Fehler und es knallt.`,"bad");
  }
}
function miniHammer(head){
  showModal(`${head}<p class="says">${esc(who("mech"))}: „Mit Gefühl draufhauen. Also genau dann, wenn der Zeiger im grünen Bereich ist.“</p>
    <div class="hitbar"><div class="zone" id="zone"></div><div class="needle" id="needle"></div></div>
    <div class="stat">Treffer: 0/3</div>
    <button class="btn danger bigbtn" id="hit">🔨 Draufhauen!</button>
    <button class="btn" data-act="close" data-id="">Abbrechen</button>`);
  mini.hits=0; mini.speed=0.9; newZone();
  let p=0, dir=1, last=performance.now();
  const needle=document.getElementById("needle");
  const loop=now=>{ const dt=(now-last)/1000; last=now; p+=dir*mini.speed*dt; if(p>1){p=1;dir=-1;} if(p<0){p=0;dir=1;} mini.pos=p; needle.style.left=(p*100)+"%"; raf=requestAnimationFrame(loop); };
  raf=requestAnimationFrame(loop);
}
function newZone(){ const w=0.2-0.03*mini.hits; mini.z0=0.08+Math.random()*(0.84-w); mini.z1=mini.z0+w; const z=document.getElementById("zone"); z.style.left=(mini.z0*100)+"%"; z.style.width=(w*100)+"%"; }
function hammerHit(){
  if(mini.pos>=mini.z0&&mini.pos<=mini.z1){
    mini.hits++; mini.speed+=0.35; stat(`Treffer: ${mini.hits}/3 – KLONK!`,"good");
    if(mini.hits>=3) return miniEnd(true,`${who("mech")}: „Siehste. Mit Gefühl. Und Gewalt.“`);
    newZone();
  } else {
    mini.err++; zap();
    if(mini.err>=2) return miniEnd(false,`Daneben gehauen. Jetzt ist die Anlage zusätzlich verbeult. ${who("mech")} hat's fotografiert.`);
    stat(`Daneben! Das gab eine Delle. Noch ein Fehlschlag und es wird teuer.`,"bad");
  }
}
function miniReboot(head){
  mini.stage=0;
  showModal(`${head}<p class="says">${esc(who("it"))}: „Habt ihr's schon mal aus- und wieder eingeschaltet? Nein? Dann los.“</p>
    <div id="rstage"></div><div class="stat"></div>
    <button class="btn" data-act="close" data-id="">Abbrechen</button>`);
  rebootStage();
}
function rebootStage(){
  const el=document.getElementById("rstage"); if(!el) return;
  const opts=(arr)=>`<div class="mopts">${shuffle(arr).map(([t,ok])=>`<button class="btn bigbtn" data-rb="${ok?1:0}">${t}</button>`).join("")}</div>`;
  if(mini.stage===0) el.innerHTML=`<p>Schritt 1: Was machst du zuerst?</p>`+opts([["⏻ Ausschalten",1],["🔨 Draufhauen",0],["🧽 Monitor abstauben",0]]);
  if(mini.stage===1){ el.innerHTML=`<p>Schritt 2: Strom weg lassen, bis ${esc(who("it"))} bis 10 gezählt hat.</p><button class="btn bigbtn" id="hold">Gedrückt halten…</button><div class="boot"><i id="holdbar" style="transition:none"></i></div>`; }
  if(mini.stage===2) el.innerHTML=`<p>Schritt 3:</p>`+opts([["⏻ Einschalten",1],["Nochmal ausschalten",0],["Kaffee holen",0]]);
  if(mini.stage===3){ el.innerHTML=`<p>Fährt hoch…</p><div class="boot"><i id="bootbar"></i></div>`; requestAnimationFrame(()=>{const b=document.getElementById("bootbar"); if(b) b.style.width="100%";}); setTimeout(()=>{ if(mini&&!mini.over){ mini.stage=4; rebootStage(); } },1300); }
  if(mini.stage===4) el.innerHTML=`<p><b>Es sind 47 Updates verfügbar.</b> Jetzt installieren?</p>`+opts([["Jetzt installieren",0],["Später erinnern",1],["Ja, alle!",0]]);
}
function rebootPick(ok){
  if(ok){ mini.stage++; stat(""); if(mini.stage>4) return miniEnd(true,`${who("it")}: „Und schon läuft's. Ich nehm das als IT-Ticket auf. Mit Priorität ‚Hab ich doch gesagt‘.“`); rebootStage(); }
  else rebootFail(mini.stage===4?"Update 1 von 47… Herzlichen Glückwunsch, das dauert jetzt.":"Das war nicht der richtige Schritt.");
}
function rebootFail(msg){
  mini.err++; zap();
  if(mini.err>=2) return miniEnd(false,`${msg} ${who("it")} seufzt tief und macht ein Ticket auf: „Benutzerfehler“.`);
  stat(msg+` Noch ein Fehler und ${who("it")} übernimmt.`,"bad");
}
/* ---------- Minispiel: Foto für die Firmenzeitung ---------- */
// Frau Hastig ist Mitarbeiterin des Monats und weiß vom Foto – sie hasst Fotos aber und flitzt davon.
const STAR="Frau Hastig";
function photoStep(dt){
  if(!S.hired.includes("Schleckes")) return;
  if(S.photo){ S.photo.left-=dt; if(S.photo.left<=0){ log(`${STAR} hat sich im Archiv versteckt. Die Firmenzeitung erscheint ohne Foto.`); S.photo=null; S.photoCd=240; } return; }
  S.photoCd=(S.photoCd??90)-dt;
  if(S.photoCd<=0){ S.photo={left:60}; S.photoPopup=true; log(`📸 Die Firmenzeitung braucht ein Foto von ${STAR}, Mitarbeiterin des Monats. Sie hasst Fotos!`); }
}
function photoCard(){
  if(!S.photo) return "";
  return `<div class="order offer"><div class="ohead"><b>📸 Foto für die Firmenzeitung</b><span class="sub">noch <span class="num">${mmss(S.photo.left)}</span></span></div>
    <div class="sub">${STAR} ist Mitarbeiterin des Monats und soll in die Firmenzeitung. Sie hasst Fotos und rennt weg, sobald jemand mit Kamera kommt. Schleckes soll es versuchen. Gelingt's, gibt's Honorar – und alle lachen sich im Pausenraum wieder fit.</div>
    <div class="actions"><button class="btn primary" data-act="photo" data-id="">Los, Schleckes!</button><button class="btn" data-act="photoNo" data-id="">Keine Zeit</button></div></div>`;
}
// Beim ersten Start: Wie heißt du?
function nameAsk(){
  if(S.boss||!$modal.hidden) return;
  mini={kind:"name",over:false};
  showModal(`<h2>Willkommen bei ECR!</h2>
    <p>Experten für Chaos und Rambazamba. Du übernimmst ab heute die Schichtleitung: Du entscheidest, wer welche Störung repariert, wen du einstellst und was gebaut wird.</p>
    <p><label for="bossin"><b>Wie heißt du?</b></label></p>
    <div class="fr"><input type="text" id="bossin" maxlength="24" placeholder="Dein Name" aria-label="Dein Name"></div>
    <button class="btn primary bigbtn" data-act="bossok" data-id="">Schicht anfangen</button>`);
  setTimeout(()=>{ const i=document.getElementById("bossin"); if(i) i.focus(); },50);
}
// Kundenauftrag als Pop-up
function orderOffer(){
  const o=S.order;
  if(!o||o.state!=="offer"||!S.orderPopup||!$modal.hidden) return;
  S.orderPopup=false;
  mini={kind:"orderOffer",over:true};
  showModal(`<h2>📞 ${esc(o.cust)} ist dran!</h2>
    <p class="says">„${esc(o.ask)}“</p>
    <div class="prow"><span>Bestellung</span><b class="num" style="grid-column:2/-1">${o.need}× ${GOODS[o.good].name}</b></div>
    <div class="prow"><span>Lieferzeit</span><b class="num" style="grid-column:2/-1">${mmss(o.time)} Min.</b></div>
    <div class="prow"><span>Lohn</span><b class="num" style="grid-column:2/-1">${fmt(o.reward)}</b></div>
    <p class="sub">Neue Ware geht zuerst an den Auftrag, die Rücklage für die eigenen Anlagen bleibt liegen. Zu spät geliefert gibt's nichts – nur Ärger am Telefon. Der Kunde wartet ${mmss(o.offerLeft)} Min. auf Antwort.</p>
    <button class="btn primary bigbtn" data-act="accept" data-id="">Annehmen</button>
    <button class="btn" data-act="decline" data-id="">Ablehnen</button>
    <button class="btn" data-act="close" data-id="">Später (Angebot bleibt oben stehen)</button>`);
}
// Angebot als Pop-up – wartet, falls gerade ein anderes Fenster offen ist
function photoOffer(){
  if(!S.photo||!S.photoPopup||!$modal.hidden) return;
  S.photoPopup=false;
  mini={kind:"offer",over:true};
  showModal(`<h2>📸 Foto für die Firmenzeitung!</h2>
    <p>${STAR} ist Mitarbeiterin des Monats und soll auf die Titelseite. Sie hasst Fotos und rennt weg, sobald jemand mit Kamera kommt.</p>
    <p class="says">Schleckes: „Gib mir die Kamera, Chef. Die krieg ich!“</p>
    <p>Gelingt's, gibt's <b class="num">${fmt(photoReward())}</b> Honorar und <b>+25 % Energie für alle</b>. Das Angebot gilt <b class="num">${mmss(S.photo.left)}</b> Min.</p>
    <button class="btn primary bigbtn" data-act="photo" data-id="">Los, Schleckes!</button>
    <button class="btn" data-act="photoNo" data-id="">Keine Zeit</button>
    <button class="btn" data-act="close" data-id="">Später (Angebot bleibt oben stehen)</button>`);
}
const photoReward=()=>100+150*Object.values(S.unlocked).filter(Boolean).length;
function openPhoto(){
  S.photo=null; S.photoCd=240+Math.random()*120;
  mini={kind:"photo",over:false};
  showModal(`<h2>📸 Schnappschuss!</h2>
    <p class="says">Schleckes: „Nur ein Foto, Frau Hastig! Für die Zeitung! Bitte lächeln!“</p>
    <div class="photohud"><span>Zeit: <span class="num" id="ptime">25</span> s</span><span>Film: <span class="num" id="pfilm">5</span> Bilder</span></div>
    <div class="photo"><canvas id="pcv" width="720" height="520"></canvas></div>
    <div class="stat">Pfeiltasten oder WASD zum Laufen, Leertaste zum Knipsen. Nah ran, und nicht knipsen, wenn sie den Ordner vors Gesicht hält!</div>
    <div class="photoctl">
      <div class="pad"><span></span><button data-dir="up" aria-label="hoch">▲</button><span></span><button data-dir="left" aria-label="links">◀</button><button data-dir="down" aria-label="runter">▼</button><button data-dir="right" aria-label="rechts">▶</button></div>
      <button class="shoot" id="pshoot" aria-label="Foto machen">📷</button>
    </div>
    <button class="btn" data-act="close" data-id="">Aufgeben</button>`);
  const W=360,H=260;
  const P=mini.p={W,H,keys:{},me:{x:40,y:H-40},her:{x:W-60,y:60,vx:-60,vy:40},time:25,film:5,cool:0,cover:0,coverCd:2.5,flash:0,
    walls:[{x:110,y:70,w:60,h:40},{x:220,y:150,w:70,h:40},{x:60,y:170,w:40,h:50},{x:250,y:40,w:40,h:40}]};
  const cv=document.getElementById("pcv"), ctx=cv.getContext("2d");
  const hit=(x,y,r)=>x<r||y<r||x>W-r||y>H-r||P.walls.some(o=>x>o.x-r&&x<o.x+o.w+r&&y>o.y-r&&y<o.y+o.h+r);
  const move=(o,dx,dy,r)=>{ if(!hit(o.x+dx,o.y,r)) o.x+=dx; else if(o.vx!==undefined) o.vx*=-1; if(!hit(o.x,o.y+dy,r)) o.y+=dy; else if(o.vy!==undefined) o.vy*=-1; };
  let last=performance.now();
  const css=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const loop=now=>{
    if(!mini||mini.over) return;
    const dt=Math.min(.05,(now-last)/1000); last=now;
    P.time-=dt; P.cool-=dt; P.flash=Math.max(0,P.flash-dt);
    // Schleckes laufen lassen
    const k=P.keys; let dx=(k.right?1:0)-(k.left?1:0), dy=(k.down?1:0)-(k.up?1:0);
    if(dx&&dy){dx*=.707;dy*=.707;}
    move(P.me,dx*125*dt,dy*125*dt,10);
    // Frau Hastig: flieht, wenn er nah ist, sonst schlendert sie
    const h=P.her, ddx=h.x-P.me.x, ddy=h.y-P.me.y, d=Math.hypot(ddx,ddy)||1;
    if(d<120){ h.vx+=(ddx/d)*260*dt+(Math.random()-.5)*120*dt; h.vy+=(ddy/d)*260*dt+(Math.random()-.5)*120*dt; }
    else { h.vx+=(Math.random()-.5)*80*dt; h.vy+=(Math.random()-.5)*80*dt; }
    const sp=Math.hypot(h.vx,h.vy), max=d<120?112:55; if(sp>max){h.vx*=max/sp;h.vy*=max/sp;}
    move(h,h.vx*dt,h.vy*dt,11);
    // Ordner vors Gesicht
    if(P.cover>0) P.cover-=dt; else { P.coverCd-=dt; if(P.coverCd<=0&&d<140){ P.cover=1.1; P.coverCd=2+Math.random()*2.5; } }
    // Zeichnen
    ctx.setTransform(cv.width/W,0,0,cv.height/H,0,0);
    ctx.fillStyle=css("--bg"); ctx.fillRect(0,0,W,H);
    ctx.strokeStyle=css("--line"); ctx.lineWidth=1; for(let x=0;x<W;x+=20){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}
    ctx.fillStyle=css("--line"); for(const o of P.walls) ctx.fillRect(o.x,o.y,o.w,o.h);
    ctx.font="22px system-ui, sans-serif"; ctx.textAlign="center"; ctx.textBaseline="middle";
    ctx.fillStyle=css("--muted"); ctx.font="9px system-ui, sans-serif";
    ctx.fillText("Laminator",140,90); ctx.fillText("Prüfstand",255,170); ctx.fillText("Regal",80,195); ctx.fillText("Server",270,60);
    ctx.globalAlpha=.18; ctx.fillStyle=css("--ok"); ctx.beginPath(); ctx.arc(P.me.x,P.me.y,70,0,7); ctx.fill(); ctx.globalAlpha=1;
    ctx.font="22px system-ui, sans-serif";
    ctx.fillText("🏃‍♀️",h.x,h.y); if(P.cover>0) ctx.fillText("📁",h.x+8,h.y-6);
    ctx.fillText("🧑‍🔧",P.me.x,P.me.y); ctx.font="12px system-ui, sans-serif"; ctx.fillText("📷",P.me.x+12,P.me.y-10);
    if(P.flash>0){ ctx.globalAlpha=P.flash*2; ctx.fillStyle="#fff"; ctx.fillRect(0,0,W,H); ctx.globalAlpha=1; }
    const te=document.getElementById("ptime"); if(te) te.textContent=Math.max(0,Math.ceil(P.time));
    if(P.time<=0) return miniEnd(false,`Zeit um. ${STAR} ist in der Kantine verschwunden. Schleckes hat nur ein Foto vom Kaffeeautomaten.`);
    raf=requestAnimationFrame(loop);
  };
  raf=requestAnimationFrame(loop);
}
function photoShoot(){
  const P=mini&&mini.p; if(!P||mini.over||P.cool>0||P.film<=0) return;
  P.cool=.6; P.film--; P.flash=.25;
  const d=Math.hypot(P.her.x-P.me.x,P.her.y-P.me.y);
  document.getElementById("pfilm").textContent=P.film;
  if(d<70&&P.cover<=0){
    const v=photoReward(); earn(v); for(const w of S.workers) w.en=Math.min(1,w.en+0.25);
    return miniEnd(true,`KLICK! Perfekt getroffen. ${STAR} schaut genervt, aber das Foto ist super. Honorar: ${fmt(v)} – und im Pausenraum lachen alle (+25 % Energie für alle).`);
  }
  if(d<70) stat("Klick… nur der Ordner ist drauf. Abwarten, bis sie ihn runternimmt!","bad");
  else stat("Klick… zu weit weg, sie ist nur ein Punkt im Hintergrund. Näher ran (grüner Kreis)!","bad");
  if(P.film<=0) miniEnd(false,`Film voll, aber kein brauchbares Foto. Die Firmenzeitung druckt stattdessen ein Bild vom Kaffeeautomaten.`);
}
const DIRKEY={ArrowUp:"up",ArrowDown:"down",ArrowLeft:"left",ArrowRight:"right",w:"up",s:"down",a:"left",d:"right",W:"up",S:"down",A:"left",D:"right"};
document.addEventListener("keydown",e=>{ if(!mini||mini.kind!=="photo"||mini.over) return;
  if(DIRKEY[e.key]){ mini.p.keys[DIRKEY[e.key]]=true; e.preventDefault(); }
  if(e.key===" "||e.key==="Enter"){ photoShoot(); e.preventDefault(); } });
document.addEventListener("keyup",e=>{ if(mini&&mini.kind==="photo"&&DIRKEY[e.key]) mini.p.keys[DIRKEY[e.key]]=false; });
$mbox.addEventListener("pointerdown",e=>{ if(!mini||mini.kind!=="photo") return;
  const b=e.target.closest("[data-dir]"); if(b){ e.preventDefault(); mini.p.keys[b.dataset.dir]=true; try{ b.setPointerCapture(e.pointerId); }catch(_){} }
  if(e.target.closest("#pshoot")){ e.preventDefault(); photoShoot(); } });
const padUp=e=>{ if(!mini||mini.kind!=="photo") return; const b=e.target.closest&&e.target.closest("[data-dir]"); if(b) mini.p.keys[b.dataset.dir]=false; };
$mbox.addEventListener("pointerup",padUp); $mbox.addEventListener("pointercancel",padUp);
let holdT=0, holdRaf=0;
$mbox.addEventListener("pointerdown",e=>{
  if(e.target.id!=="hold"||!mini) return;
  e.preventDefault(); holdT=performance.now(); const bar=document.getElementById("holdbar");
  const loop=now=>{ const p=Math.min(1,(now-holdT)/1800); if(bar) bar.style.width=(p*100)+"%"; if(p>=1){ holdT=0; mini.stage=2; stat(`${who("it")}: „…9, 10. Gut.“`,"good"); rebootStage(); return;} holdRaf=requestAnimationFrame(loop); };
  holdRaf=requestAnimationFrame(loop);
});
const holdStop=()=>{ if(!holdT||!mini) return; cancelAnimationFrame(holdRaf); const n=Math.floor((performance.now()-holdT)/180); holdT=0; const b=document.getElementById("holdbar"); if(b) b.style.width="0"; rebootFail(`Zu früh losgelassen! ${who("it")} war erst bei ${Math.max(1,n)}.`); };
$mbox.addEventListener("pointerup",holdStop); $mbox.addEventListener("pointerleave",holdStop); $mbox.addEventListener("pointercancel",holdStop);
$mbox.addEventListener("click",e=>{
  if(!mini||mini.over) return;
  const w=e.target.closest(".wbtn"); if(w) return wireClick(w);
  if(e.target.closest("#hit")) return hammerHit();
  const r=e.target.closest("[data-rb]"); if(r) return rebootPick(r.dataset.rb==="1");
});

/* ---------- Darstellung ---------- */
let dirty=true;
const $main=document.getElementById("main");
function esc(s){return String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));}
function costBtn(label,cost,act,id,cls=""){return `<button class="btn ${cls}" data-act="${act}" data-id="${id}" data-cost="${cost}">${label} <span class="num">${fmt(cost)}</span></button>`;}
const mmss=s=>{s=Math.max(0,Math.ceil(s));return Math.floor(s/60)+":"+String(s%60).padStart(2,"0");};

function machineCard(m){
  const T=TYPES[m.type];
  const io=Object.keys(T.inp).length? Object.entries(T.inp).map(([k,v])=>`${v}× ${GOODS[k].name}`).join(" + ")+" → " : "";
  const out=Object.keys(T.out).length? Object.entries(T.out).map(([k,v])=>`${v}× ${GOODS[k].name}`).join(", ") : "Netzwerk & Daten für alle Anlagen";
  let chip;
  if(m.fault) chip=`<span class="chip bad">Störung – läuft nur mit ${Math.round(FAULT_SPEED*100)} %</span>`;
  else if(m.state==="wait") chip=`<span class="chip wait">Wartet auf ${Object.entries(T.inp).filter(([k,v])=>S.stock[k]<v).map(([k,v])=>`${v}× ${GOODS[k].name}`).join(" + ")||"Material"}</span>`;
  else chip=`<span class="chip run">Läuft</span>`;
  let fault="";
  if(m.fault){
    const f=m.fault, w=f.worker&&S.workers.find(x=>x.id===f.worker);
    const free=w?[]:S.workers.filter(x=>!x.job&&!x.rest&&x.skill!=="admin"&&x.skill!=="gl"&&x.skill!=="al").sort((a,b)=>repairRate(b,f.kind)-repairRate(a,f.kind));
    const miniLabel={mech:"🔨 Selbst ran",elek:"🔌 Selbst verkabeln",it:"⏻ Selbst neu starten"}[f.kind];
    fault=`<div class="faultbox">
      <div class="ft"><span class="tag ${f.kind}">${SKILLS[f.kind]}</span> ${esc(f.txt)}</div>
      ${w?`<div class="barrow"><span>${esc(w.name)}</span><div class="bar rep"><i data-rep="${m.id}"></i></div><span class="num" data-repn="${m.id}"></span></div>`
         :`<div class="sub">Wen schickst du, ${esc(S.boss)}?</div>`}
      <div class="actions">
        ${w?`<button class="btn danger" data-act="tap" data-id="${m.id}">Mit anpacken!</button>`
           :free.length?free.map(x=>`<button class="btn ${x.skill===f.kind?"danger":""}" data-act="send" data-id="${m.id}:${x.id}">${esc(x.name)} <span class="num">${Math.round(x.en*100)}%</span>${x.skill===f.kind?" ✔":" (fachfremd)"}</button>`).join("")
           :`<button class="btn" disabled>Alle beschäftigt</button>`}
        ${w?"":`<button class="btn" data-act="mini" data-id="${m.id}">${miniLabel}</button>`}
        ${costBtn("Fremdfirma",extCost(m),"ext",m.id)}
      </div></div>`;
  }
  return `<div class="card ${m.fault?"fault":""}">
    <div class="mhead"><div class="icon">${ICONS[m.type]}</div>
      <div class="mtitle"><b>${esc(modelName(m))}</b><span>Modell ${gen(m)} von ${MODELS.length}</span></div>
      <span class="lvl">St. ${m.level}</span></div>
    <div class="flowbox">
      <div class="flow">${Object.keys(T.inp).length?Object.entries(T.inp).map(([k,v])=>`<span class="gchip">${v}× ${GOODS[k].name}</span>`).join('<span class="arrow">+</span>')+'<span class="arrow">→</span>':""}${Object.keys(T.out).length?Object.entries(T.out).map(([k,v])=>`<span class="gchip out">${v}× ${GOODS[k].name}</span>`).join(""):'<span class="gchip out">Netzwerk & Daten</span>'}</div>
      <div class="desc">${T.desc}</div>
      ${Object.keys(T.out).length?`<div class="rate">Ausstoß: <b class="num" data-rate="${m.id}"></b></div>`:""}
    </div>
    <div>${chip}</div>
    <div class="bars">
      <div class="barrow"><span>Zyklus</span><div class="bar"><i data-prog="${m.id}"></i></div><span class="num" data-ct="${m.id}"></span></div>
      <div class="barrow"><span>Zustand</span><div class="bar cond"><i data-cond="${m.id}"></i></div><span class="num" data-condn="${m.id}"></span></div>
    </div>
    <div class="sub" data-eff="${m.id}"></div>
    <div class="sub">Upgrade-Staffel: ${[0,1,2,3].map(i=>`St. ${m.level+i+1}: <span class="num">${fmt(upCostAt(m,m.level+i))}</span>`).join(" · ")}</div>
    ${fault}
    <div class="actions">
      ${costBtn("Upgrade",upCost(m),"up",m.id,"primary")}
      ${gen(m)>=MODELS.length?"":admins(T.area).length?costBtn(`Neues Modell: ${MODELS[gen(m)]}`,modelCost(m),"model",m.id):`<button class="btn" disabled>🔒 Neues Modell: Sachbearbeiter nötig</button>`}
      ${m.fault?"":`<button class="btn" data-act="maint" data-id="${m.id}" data-maint="${m.id}" data-cost="${maintCost(m)}"></button>`}
    </div>
  </div>`;
}

function pendingCard(){
  const ps=S.machines.filter(m=>m.fault&&!m.fault.worker&&(S.tab==="team"||TYPES[m.type].area!==S.tab)); if(!ps.length) return "";
  return `<div class="order offer"><div class="ohead"><b>🚨 Störung woanders – niemand ist unterwegs</b></div>
    <div class="actions">${ps.map(m=>`<button class="btn" data-act="goto" data-id="${TYPES[m.type].area}">${TYPES[m.type].name} (${AREAS[TYPES[m.type].area].name}) →</button>`).join("")}</div></div>`;
}
// Produktionsübersicht eines Bereichs: was wird gemacht, wie viel, reicht es für die nächste Station?
function rates(){
  const out={}, need={};
  for(const m of S.machines){ const T=TYPES[m.type], pm=60/cycleTime(m);
    for(const k in T.out) out[k]=(out[k]||0)+T.out[k]*pm;
    for(const k in T.inp) need[k]=(need[k]||0)+T.inp[k]*pm; }
  return {out,need};
}
const n1=x=>x.toFixed(1).replace(".",",");
function prodPanel(a){
  const {out,need}=rates();
  const made=[...new Set(S.machines.filter(m=>TYPES[m.type].area===a).flatMap(m=>Object.keys(TYPES[m.type].out)))];
  const used=[...new Set(S.machines.filter(m=>TYPES[m.type].area===a).flatMap(m=>Object.keys(TYPES[m.type].inp)))].filter(k=>!made.includes(k));
  const consumer=k=>[...new Set(S.machines.filter(m=>TYPES[m.type].inp[k]).map(m=>TYPES[m.type].name))].join(", ");
  const row=(k,isIn)=>{
    const o=out[k]||0, n=need[k]||0;
    let st;
    if(!n) st=`<span class="st sale">→ Verkauf, ${GOODS[k].price} € je Stück</span>`;
    else if(o>=n*0.98) st=`<span class="st ok">✔ reicht für ${esc(consumer(k))}</span>`;
    else st=`<span class="st low">✖ zu wenig für ${esc(consumer(k))} (−${n1(n-o)}/min)</span>`;
    return `<div class="prow"><span><b>${GOODS[k].name}</b>${isIn?' <span class="sub">(kommt von vorne)</span>':""}</span><span class="num">${n1(o)}/min</span><span class="num">${n?n1(n)+"/min":"–"}</span><span class="num">${S.stock[k]}</span></div><div class="prow" style="border-top:0;padding-top:0">${st}</div>`;
  };
  // Engpass für den Bericht des Sachbearbeiters
  let worst=null;
  for(const k of made.concat(used)){ const o=out[k]||0, n=need[k]||0; if(n&&o<n*0.98&&(!worst||(n-o)/n>worst.gap)) worst={k,gap:(n-o)/n,o,n}; }
  const ad=admins(a), who=ad[0];
  const src=k=>TYPES[GOODS[k].src].name;
  let advice;
  if(!who) advice=`Kein Sachbearbeiter im ${AREAS[a].name} – niemand behält hier den Überblick. Im Team-Tab unter „Bewerber“ einstellen.`;
  else if(worst) advice=`<b>${esc(who.name)}:</b> „${GOODS[worst.k].name} wird knapp: gebraucht ${n1(worst.n)}/min, gemacht ${n1(worst.o)}/min. ${src(worst.k)} upgraden oder einen zweiten kaufen!“`;
  else if(S.machines.some(m=>TYPES[m.type].area===a&&m.fault)) advice=`<b>${esc(who.name)}:</b> „Eine Anlage ist gestört und läuft nur mit 40 %. Bitte jemanden hinschicken, ich hab das schon dreifach notiert.“`;
  else if(S.machines.some(m=>TYPES[m.type].area===a&&m.cond<0.5)) advice=`<b>${esc(who.name)}:</b> „Der Zustand ist unter 50 %. Eine Wartung wäre jetzt billiger als die Störung nachher.“`;
  else advice=`<b>${esc(who.name)}:</b> „Läuft alles nach Plan. Ich hab den Plan aber auch selbst geschrieben.“`;
  return `<div class="prod"><h2>Was hier produziert wird</h2>
    <div class="lead">${{labor:"Das Labor macht die Grundstoffe: Paste und Folie. Daraus baut das Prüffeld die Stacks.",pruef:"Das Prüffeld baut aus Paste und Folie Stacks und prüft sie. Geprüfte Stacks gehen ins Funktionslabor oder in den Verkauf.",funk:"Das Funktionslabor vermisst geprüfte Stacks. Vermessene Stacks bringen den höchsten Preis."}[a]}</div>
    <div class="prow h"><span>Ware</span><span>gemacht</span><span>gebraucht</span><span>im Lager</span></div>
    ${made.map(k=>row(k,false)).join("")}${used.map(k=>row(k,true)).join("")}
    <div class="advice">${advice}</div></div>`;
}
function condInfo(m){
  if(S.t<(m.safe||0)&&!m.fault) return `Frisch repariert: noch ${Math.ceil(m.safe-S.t)} s garantiert störungsfrei`;
  const loss=Math.round((1-condSpeed(m))*100), rate=faultRate(m), min=1/rate/60;
  const lvl=rate<0.001?["niedrig","var(--ok)"]:rate<0.004?["mittel","var(--warn)"]:["hoch","var(--bad)"];
  return `Verschleiß: Tempo ${loss?`−${loss} %`:"voll"} · Störungsrisiko <b style="color:${lvl[1]}">${lvl[0]}</b> (≈ alle ${min>=10?Math.round(min):min.toFixed(1)} Min.)`;
}
function orderCard(){
  const o=S.order; if(!o) return "";
  if(o.state==="offer") return `<div class="order offer"><div class="ohead"><b>📞 ${esc(o.cust)}</b><span class="sub">legt auf in <span class="num" data-offer>${mmss(o.offerLeft)}</span></span></div>
    <div><b class="num">${o.need}× ${GOODS[o.good].name}</b> in <span class="num">${mmss(o.time)}</span> · Lohn <b class="num">${fmt(o.reward)}</b></div>
    <q>${esc(o.ask)}</q>
    <div class="actions"><button class="btn primary" data-act="accept" data-id="">Annehmen</button><button class="btn" data-act="decline" data-id="">Ablehnen</button></div></div>`;
  return `<div class="order"><div class="ohead"><b>Auftrag: ${esc(o.cust)}</b><span class="sub">noch <span class="num" data-oleft>${mmss(o.left)}</span></span></div>
    <div class="barrow" style="grid-template-columns:90px 1fr 60px"><span>${GOODS[o.good].name}</span><div class="bar"><i data-ogot></i></div><span class="num" data-ogotn></span></div>
    <div class="sub">Lohn ${fmt(o.reward)} · Neue Ware geht zuerst an diesen Auftrag – die Rücklage für die eigenen Anlagen bleibt aber liegen.</div></div>`;
}

function areaView(a){
  const A=AREAS[a];
  if(!S.unlocked[a]){
    return `<div class="locked"><div class="icon" style="width:56px;height:56px">${NAVICONS[a]}</div>
      <h2>${A.name} aufbauen</h2><p>${a==="pruef"?"Hier werden aus Paste und Folie Stacks zusammengebaut und geprüft. Geprüfte Stacks bringen deutlich mehr Geld – und deutlich mehr Chaos.":"Messplätze vermessen geprüfte Stacks für Höchstpreise. Hier zieht auch die IT ein: Der Server senkt IT-Störungen in der ganzen Firma. Fällt er aus, läuft alles halb so schnell und alle rufen nach Hörlein."}</p>
      ${costBtn("Bauen",A.unlock,"unlock",a,"primary")}</div>`;
  }
  const ms=S.machines.filter(m=>TYPES[m.type].area===a);
  const staff=S.workers.filter(w=>w.area===a&&w.skill!=="gl"&&w.skill!=="al"&&!ROAM(w.skill));
  const g=glOf(a), glR=RECRUITS.find(R=>R.skill==="gl"&&R.area===a);
  const roam=S.workers.filter(w=>ROAM(w.skill));
  const ad=admins(a);
  return `<div id="prodpanel">${prodPanel(a)}</div>
    <div class="grid">${ms.map(machineCard).join("")}</div>
    <div class="section-t">Neue Anlagen-Modelle</div>
    <div class="sub">Hier stehen nur zwei Anlagen. Mehr passt nicht in die Halle. Dafür kann man sie gegen ein neueres Modell tauschen: jedes Modell läuft <b>+70 % schneller</b>, hat <b>20 % weniger Störungen</b> und kommt mit 100 % Zustand. Die Upgrade-Stufe bleibt erhalten.
    ${ad.length?`${esc(ad.map(w=>w.name).join(" und "))} ${ad.length>1?"besorgen":"besorgt"} die neuen Modelle${adminDiscount(a)?` und ${ad.length>1?"handeln":"handelt"} <b>${Math.round(adminDiscount(a)*100)} % Rabatt</b> raus (auch auf Upgrades)`:""}.`
    :`🔒 Neue Modelle besorgt der Sachbearbeiter dieses Bereichs. Stell ihn im Team-Tab unter „Bewerber“ ein.`}</div>
    <div class="modelrow">${ms.filter(m=>gen(m)<MODELS.length).map(m=>`<div class="sub">Nächstes Modell <b>${esc(TYPES[m.type].name)} ${MODELS[gen(m)]}</b>: ${MODELTXT[gen(m)]}</div>`).join("")}</div>
    <div class="section-t">Gruppenleitung</div>
    ${alOf()?`<div class="sub">Abteilungsleitung: <b>${esc(alOf().name)}</b> <span class="tag al">Abteilungsleitung</span> – Gruppenleiter wirken hier +${Math.round((glMult()-1)*100)} % stärker.</div>`:""}
    <div class="sub">${g?`<b>${esc(g.name)}</b> <span class="tag gl">Gruppenleitung</span> leitet diesen Bereich: +${8*g.level} % Ausstoß, Team hier ermüdet ${Math.round((1-glCalm(a))*100)} % langsamer.
      ${g.auto?"Verteilt Störungen selbst.":"Störungen verteilst du."} ${g.breaks?"Schickt Erschöpfte in die Pause.":""} Einstellen im Team-Tab.`
      :`Noch niemand. ${glR?`${esc(glR.name)} kann diesen Bereich leiten – im Team-Tab unter „Bewerber“.`:""}`}</div>
    <div class="section-t">Personal hier (${staff.length})</div>
    <div class="sub">${staff.length?staff.map(w=>`${esc(w.name)} <span class="tag ${w.skill}">${SKILLS[w.skill]}</span>`).join(" &nbsp; "):"Niemand. Im Team-Tab kannst du Leute hierher versetzen."}
    ${roam.length?`<br>Für alle Bereiche da: ${roam.map(w=>`${esc(w.name)} <span class="tag ${w.skill}">${SKILLS[w.skill]}</span>`).join(" &nbsp; ")}`:""}
    <br>Tempo-Bonus durch Personal: <b class="num">+${Math.round((areaBoost(a)-1)*100)} %</b></div>`;
}

function teamView(){
  const opts=(o,sel)=>Object.entries(o).map(([k,v])=>`<option value="${k}" ${k===sel?"selected":""}>${typeof v==="string"?v:v.name}</option>`).join("");
  const areasOpen=Object.fromEntries(Object.entries(AREAS).filter(([k])=>S.unlocked[k]));
  const hireSkills={prod:"Bediener",mech:"Mechanik",elek:"Elektrik",it:"IT"};
  const cards=S.workers.map(w=>{
    const job=w.job&&byId(w.job);
    const isLead=w.skill==="gl", isAl=w.skill==="al";
    const fg=w.skill==="elek"?"#231a00":(isLead?"var(--accent-fg)":"#fff");
    const bg=isLead?"var(--accent)":`var(--${w.skill})`;
    return `<div class="card worker"><div class="mhead">
      <div class="icon" style="background:${bg};color:${fg}">${esc(initials(w.name))}</div>
      <div class="mtitle"><input class="wname" id="wn${w.id}" data-wname="${w.id}" value="${esc(w.name)}" aria-label="Name" maxlength="24"><span><span class="tag ${w.skill}">${SKILLS[w.skill]}</span> · ${isAl?(w.rest?"☕ im Pausenraum":"leitet die Abteilung"):isLead?(w.rest?"☕ im Pausenraum":`leitet ${AREAS[w.area].name}`):job?`repariert ${TYPES[job.type].name}`:w.vac?"🏖 im Urlaub":w.rest?"☕ im Pausenraum":w.en<0.2?"erschöpft":"bereit"}</span></div>
      <span class="lvl">St. ${w.level}</span></div>
      ${isAl?`<div class="wrow">Leitet <b>die ganze Abteilung</b> · +${5*w.level} % Ausstoß überall · Gruppenleiter wirken +${Math.round(Math.min(0.75,0.15*w.level)*100)} % stärker · +1 Ruf pro erfülltem Ziel</div>
        <div class="swrap"><label><input type="checkbox" id="alm${w.id}" data-almaint="${w.id}" ${w.maint?"checked":""}> Darf Wartung beauftragen</label><span>lässt Anlagen unter 50 % Zustand automatisch warten (nur wenn genug Geld da ist)</span></div>`
        :isLead?`<div class="wrow">Leitet <b>${AREAS[w.area].name}</b> · +${8*w.level} % Ausstoß · Team dort ermüdet bis zu ${Math.round(Math.min(0.6,0.2*w.level)*100)} % langsamer</div>
        <div class="swrap"><label><input type="checkbox" id="gla${w.id}" data-glauto="${w.id}" ${w.auto?"checked":""}> Darf Störungen selbst verteilen</label><span>schickt nach <b class="num">${glDelay(w).toFixed(1).replace(".",",")} s</b> die passende Fachkraft (nur wenn sie frei und fit ist)</span></div>
        <div class="swrap"><label><input type="checkbox" id="glb${w.id}" data-glbreak="${w.id}" ${w.breaks?"checked":""}> Darf Pausen einteilen</label><span>schickt Erschöpfte (unter 20 %) aus seinem Bereich in den Pausenraum</span></div>`
        :ROAM(w.skill)?`<div class="wrow">Einsatz: <b>alle Bereiche</b> · repariert überall · +${3*w.level} % Tempo überall</div>`
        :`<div class="wrow">Bereich <select id="wa${w.id}" data-warea="${w.id}">${opts(areasOpen,w.area)}</select></div>`}
      <div class="barrow"><span>Energie</span><div class="bar"><i data-en="${w.id}"></i></div><span class="num" data-enn="${w.id}"></span></div>
      <div class="actions">${costBtn("Schulung",trainCost(w),"train",w.id,"primary")}
        ${w.vac?`<button class="btn" disabled>🏖 noch ${Math.max(0,Math.ceil(w.vac-S.t))} s Urlaub</button>`:w.rest?`<button class="btn" data-act="work" data-id="${w.id}">Zurück an die Arbeit</button>`
          :`<button class="btn" data-act="rest" data-id="${w.id}" ${w.job||resting().length>=roomSeats()?"disabled":""}>☕ In die Pause</button>`}</div></div>`;
  }).join("");
  const besuch=`<div class="section-t">Besuch</div>
    <div class="card form">
      <div class="sub">Zeig anderen Spielern dein Werk oder besuch ihres. Wer zu Besuch kommt, kann einmal am Tag helfen und schickt dir einen Dankeschön-Link zurück.</div>
      <div class="fr">${`<button class="btn primary" data-act="showwerk" data-id="">🏭 Mein Werk zeigen (Link)</button>`}</div>
      <div class="fr"><input type="text" id="visitin" placeholder="Besuchs- oder Dankeschön-Link einfügen" aria-label="Link einfügen"><button class="btn" data-act="visitopen" data-id="">Öffnen</button></div>
    </div>`;
  return `${roomCard()}${besuch}<div class="section-t">Leute</div><div class="grid">${cards}</div>
    ${recruitView()}
    <div class="section-t">Sonst noch jemand einstellen</div>
    <div class="card form">
      <div class="fr"><input type="text" id="hname" placeholder="Name eingeben" maxlength="24" aria-label="Name"></div>
      <div class="fr"><select id="hskill" aria-label="Fachrichtung">${opts(hireSkills,"prod")}</select><select id="harea" aria-label="Bereich">${opts(areasOpen,"labor")}</select>
      ${costBtn("Einstellen",hireCost(),"hire","","primary")}</div>
      <div class="sub">Bediener machen ihren Bereich schneller (+15 % je Stufe). Mechaniker, Elektriker und IT-ler sind für alle Bereiche zuständig: Sie reparieren ihre Störungen überall 3,5× schneller als Fachfremde und machen jeden Bereich etwas schneller (+3 % je Stufe).</div>
    </div>
    <div class="help">
      <b>So läuft's</b>
      <span>Labor: Mischer → Paste, Laminator → Folie. Prüffeld: 1 Paste + 2 Folien → Stack → Prüfstand. Funktionslabor: geprüfte Stacks vermessen bringt am meisten.</span>
      <span>Pausenraum (Team-Tab): Arbeit kostet Energie, müde Leute bringen weniger. Schick sie in die Pause – Plätze und Erholungstempo steigen mit dem Ausbau. Ist die App zu, haben alle Feierabend und erholen sich.</span>
      <span>Preise sind fest gestaffelt und ändern sich nicht von allein: Upgrade und Schulung werden mit jeder Stufe teurer, und jeder Schritt ist größer als der vorige (Stufe 5: 5-fach, Stufe 10: 18-fach, Stufe 20: 64-fach, Stufe 50: 385-fach des Grundpreises). Auf jeder Anlage stehen die nächsten Preise. Günstiger wird's nur durch Rabatt der Sachbearbeiter.</span>
      <span>Jeder Bereich hat genau zwei Anlagen. Schneller wird's durch Upgrades (+30 % je Stufe) und neue Modelle (Classic → Plus → Turbo → Pro → X-3000 → Quantum, je +70 % Tempo und −20 % Störungen).</span>
      <span>Sachbearbeiter (Gottschmolk, Kerner, Schmier, Willig, Brillhelm) managen ihren Bereich: Nur mit ihnen kann man neue Modelle kaufen. Je Stufe −10 % auf Anlagen und Upgrades, −15 % Verschleiß, +10 % Ausstoß. Oben in jedem Bereich melden sie Engpässe.</span>
      <span>Verkaufen (auch „auto“) nimmt nur den Überschuss: Für jede Anlage, die das Material braucht, bleiben 3 Zyklen als Rücklage im Lager liegen.</span>
      <span>Anlagen verschleißen mit der Zeit (100 % → 50 % in ca. 14 Min.). Schlechter Zustand macht sie bis zu 30 % langsamer und Störungen viel häufiger: bei 100 % etwa alle 28 Min., bei 50 % alle 5 Min., bei 0 % jede Minute. Wartung bringt den Zustand auf 100 % und kostet nur, was fehlt. Während die App zu ist, verschleißen die Anlagen nur ein Viertel so schnell.</span>
      <span>Bei Störungen: Fachkraft schicken, selbst ran (Minispiel) oder teuer die Fremdfirma rufen. Gestörte Anlagen laufen langsamer weiter. Du bist die Schichtleitung und entscheidest, wer welche Störung behebt.</span>
      <span>Karriere-Tab: Erfülle Ziele für Geld und Ruf. Mit Ruf steigst du auf (Bereichsleitung, Werkleitung, Geschäftsführung, Vorstand) – jeder Rang macht alles schneller. Ab Werkleitung kannst du das Werk verkaufen: Neustart mit Chaos-Erfahrung, je +5 % Tempo für immer.</span>
      <span>Zwischendurch musst du Entscheidungen treffen (Audit, Großkunde, Wünsche der Leute …). Und deine Leute haben so ihre Macken – Schleckes verkostet Paste, Miller haut gegen Anlagen, Willig sagt Aufträge einfach zu.</span>
      <span>Besuch: Im Team-Tab „Mein Werk zeigen“ erzeugt einen Link mit einer Momentaufnahme deines Werks. Wer ihn öffnet, sieht dein Werk und kann einmal am Tag helfen (Kuchen, mit anpacken oder Kunden empfehlen). Den Dankeschön-Link, den du zurückbekommst, öffnest du oder fügst ihn im Team-Tab ein. Es geht nichts an einen Server.</span>
      <span>Abteilungsleiter Pütz (ab Prüffeld) steht über den Gruppenleitern: +5 % Ausstoß überall je Stufe, Gruppenleiter wirken stärker, jedes erfüllte Ziel bringt +1 Ruf extra, und auf Wunsch beauftragt er die Wartung. Dafür liebt er Meetings.</span>
      <span>Gruppenleiter (Limmer im Labor, Krimmer im Prüffeld, Fromme im Funktionslabor) leiten je einen Bereich: +8 % Ausstoß je Stufe, das Team dort ermüdet langsamer. Wenn du willst, verteilen sie Störungen in ihrem Bereich selbst und schicken Erschöpfte in die Pause – das schaltest du an ihrer Karte im Team-Tab ein oder aus.</span>
      <span>Aufträge: Kunden rufen an. Annehmen, liefern, kassieren. Bisher <b class="num">${S.ordersDone}</b> erledigt, <b class="num">${S.ordersFailed}</b> vergeigt.</span>
      <span>Version ${VERSION}</span>
      <div style="margin-top:8px"><button class="btn" id="resetbtn" data-act="reset" data-id="">Spiel zurücksetzen</button></div>
    </div>`;
}
function roomCard(){
  const rs=resting(), next=BREAK_ITEMS[S.room];
  return `<div class="prod"><h2>☕ Pausenraum</h2>
    <div class="lead">Wer arbeitet, wird müde: Bediener nach ca. 12 Min., Sachbearbeiter nach ca. 20 Min., Fachleute in Bereitschaft nach ca. 40 Min. – Reparieren schlaucht 10× so sehr. Müde Leute bringen weniger, unter 20 % nur noch ein Drittel. Erholen geht nur hier. Wer voll ist, geht von selbst zurück.</div>
    <div class="prow"><span>Ausstattung</span><span style="grid-column:2/-1">${BREAK_ITEMS.slice(0,S.room).join(", ")}</span></div>
    <div class="prow"><span>Plätze</span><span class="num" style="grid-column:2/-1">${rs.length} / ${roomSeats()} belegt</span></div>
    <div class="prow"><span>Erholung</span><span class="num" style="grid-column:2/-1">${n1(roomRegen()*6000)} % pro Minute${S.ev&&S.ev.coffee?" (Kaffeemaschine kaputt!)":""}</span></div>
    ${rs.length?`<div class="sub">Gerade in der Pause: ${rs.map(w=>`${esc(w.name)} (<span data-enn="${w.id}"></span>)`).join(", ")}</div>`:""}
    <div class="actions" style="margin-top:6px">${next?costBtn(`Ausbauen: ${next}`,roomCost(),"room","","primary"):`<span class="sub">Voll ausgebaut. Luxus pur.</span>`}</div></div>`;
}
function recruitView(){
  const open=RECRUITS.filter(R=>!S.hired.includes(R.name)); if(!open.length) return "";
  const effect=R=>R.skill==="al"?`leitet alle Bereiche: +5 % Ausstoß überall · Gruppenleiter wirken stärker · +1 Ruf pro Ziel · beauftragt auf Wunsch Wartung`:R.skill==="gl"?`leitet ${AREAS[R.area].name}: +8 % Ausstoß · Team ermüdet langsamer · verteilt auf Wunsch Störungen und Pausen`:R.skill==="prod"?`+15 % Ausstoß im ${AREAS[R.area].name}`:R.skill==="admin"?`besorgt neue Anlagen · −10 % Preise · −15 % Verschleiß · +10 % Ausstoß · meldet Engpässe`:`repariert ${SKILLS[R.skill]} in allen Bereichen 3,5× schneller · +3 % Ausstoß überall`;
  return `<div class="section-t">Bewerber</div><div class="grid">${open.map(R=>{
    const ok=R.req();
    return `<div class="card worker" style="${ok?"":"opacity:.6"}"><div class="mhead">
      <div class="icon" style="background:var(--${R.skill});color:${R.skill==="elek"?"#231a00":"#fff"}">${ok?esc(initials(R.name)):"?"}</div>
      <div class="mtitle"><b>${esc(R.name)}</b><span><span class="tag ${R.skill}">${SKILLS[R.skill]}</span> · ${ROAM(R.skill)||R.skill==="al"?"alle Bereiche":AREAS[R.area].name}</span></div></div>
      <div class="sub">${esc(R.bio)}</div>
      <div class="sub"><b>${effect(R)}</b></div>
      <div class="actions">${ok?costBtn("Einstellen",R.cost,"recruit",R.name,"primary"):`<button class="btn" disabled>🔒 ${esc(R.reqTxt)}</button>`}</div></div>`;}).join("")}</div>`;
}
const initials=n=>n.split(/\s+/).filter(Boolean).slice(0,2).map(s=>s[0].toUpperCase()).join("")||"?";

function render(){
  const ae=document.activeElement;
  if(ae&&(ae.tagName==="INPUT"&&ae.type==="text"||ae.tagName==="SELECT")&&$main.contains(ae)){ update(); return; }
  dirty=false;
  const t=S.tab;
  const head= t==="team"
    ? `<div class="areahead"><div><h1>Team</h1><div class="sub">Schichtleitung: <input class="wname" style="display:inline;width:9em" id="bossname" data-boss="1" value="${esc(S.boss)}" aria-label="Dein Name" maxlength="24"> (du) · ${S.workers.length} Leute · Namen antippen zum Ändern</div></div></div>`
    : t==="karriere"?`<div class="areahead"><div><h1>Karriere</h1><div class="sub">Ziele erfüllen, Ruf sammeln, aufsteigen</div></div></div>`
    : `<div class="areahead"><div><h1>${AREAS[t].name}</h1><div class="sub">${AREAS[t].sub}</div></div></div>`;
  const tick=(canSave?"":`<div class="order offer"><b>⚠ Hier kann der Spielstand nicht gespeichert werden.</b><div class="sub">Dieser Browser oder diese Ansicht blockiert den Speicher (z. B. privates Fenster oder App-Vorschau). Öffne das Spiel unter exilrainer-a11y.github.io/ecr-chaos in Safari oder Chrome.</div></div>`)
    +`<div class="ticker" id="ticker">${esc(S.log[0]||"")}</div>`;
  $main.innerHTML=head+tick+goalBanner()+pendingCard()+photoCard()+orderCard()+(t==="team"?teamView():t==="karriere"?careerView():areaView(t));
  renderNav(); renderStock(); renderEvent(); update();
}
function renderEvent(){
  document.getElementById("eventbar").innerHTML=S.ev?`<div class="event ${S.ev.good?"good":""}">${esc(S.ev.txt)} <span class="num">${S.ev.mult>1?"+":"−"}${Math.round(Math.abs(S.ev.mult-1)*100)} % · <span data-evleft></span></span></div>`:"";
}
function renderNav(){
  const tabs=[["labor","Labor"],["pruef","Prüffeld"],["funk","Funktion"],["team","Team"],["karriere","Karriere"]];
  document.getElementById("nav").innerHTML=tabs.map(([k,l])=>{
    const alarm=k==="karriere"?S.goals.some(g=>g.ready):k==="team"?S.workers.some(w=>!w.rest&&w.en<0.2):S.machines.some(m=>m.fault&&TYPES[m.type].area===k);
    return `<button data-act="tab" data-id="${k}" aria-current="${S.tab===k}">${alarm?'<span class="dot"></span>':""}${NAVICONS[k]}${l}</button>`;
  }).join("");
}
function renderStock(){
  const keys=["paste","folie"].concat(S.unlocked.pruef?["stack","gepr"]:[]).concat(S.unlocked.funk?["verm"]:[]);
  document.getElementById("stock").innerHTML=keys.map(k=>`<div class="sitem">${GOODS[k].name} <b data-stock="${k}">0</b>
    <button class="sell" data-act="sell" data-id="${k}" data-sell="${k}">${GOODS[k].price} €</button>
    <label><input type="checkbox" data-auto="${k}" ${S.auto[k]?"checked":""}>auto</label></div>`).join("");
}
function update(){
  document.getElementById("money").textContent=fmt(S.money);
  document.querySelectorAll("[data-gp]").forEach(el=>{ const g=S.goals[+el.dataset.gp]; if(!g) return; const pr=Math.min(g.n,goalProg(g)); el.style.width=(pr/g.n*100)+"%";
    const t=document.querySelector(`[data-gpn="${el.dataset.gp}"]`); if(t) t.textContent=`${Math.floor(pr).toLocaleString("de-DE")}/${g.n.toLocaleString("de-DE")}`; });
  const per=S.earned.reduce((a,b)=>a+b[1],0)*(60/Math.max(20,Math.min(60,S.t)));
  document.getElementById("rate").textContent=`+${fmt(per)}/min`;
  document.querySelectorAll("[data-stock]").forEach(el=>el.textContent=S.stock[el.dataset.stock]);
  document.querySelectorAll("[data-sell]").forEach(el=>el.disabled=surplus(el.dataset.sell)<=0);
  document.querySelectorAll("[data-maint]").forEach(el=>{ const m=byId(el.dataset.maint); if(!m) return; const c=maintCost(m), gain=Math.round((1-m.cond)*100);
    el.dataset.cost=c; el.innerHTML=gain<1?"Top gewartet":`Wartung +${gain} % <span class="num">${fmt(c)}</span>`; });
  document.querySelectorAll("[data-cost]").forEach(el=>el.disabled=S.money<+el.dataset.cost||(el.dataset.maint&&byId(el.dataset.maint).cond>0.99));
  document.querySelectorAll("[data-rate]").forEach(el=>{ const m=byId(el.dataset.rate); if(!m) return; const [k,v]=Object.entries(TYPES[m.type].out)[0]; const pm=v*60/cycleTime(m);
    el.textContent=`${pm.toFixed(1).replace(".",",")} ${GOODS[k].name}/min · Warenwert ${fmt(pm*GOODS[k].price)}/min`; });
  document.querySelectorAll("[data-en]").forEach(el=>{ const w=wById(el.dataset.en); if(!w) return; el.style.width=(w.en*100)+"%"; el.style.background=w.en>.5?"var(--ok)":w.en>.2?"var(--warn)":"var(--bad)"; });
  document.querySelectorAll("[data-enn]").forEach(el=>{ const w=wById(el.dataset.enn); if(w) el.textContent=Math.round(w.en*100)+"%"; });
  document.querySelectorAll("[data-eff]").forEach(el=>{ const m=byId(el.dataset.eff); if(m) el.innerHTML=condInfo(m); });
  for(const m of S.machines){
    const p=document.querySelector(`[data-prog="${m.id}"]`); if(!p) continue;
    p.style.width=(m.prog*100)+"%";
    document.querySelector(`[data-ct="${m.id}"]`).textContent=(c=>c<0.1?Math.round(1/c).toLocaleString("de-DE")+"/s":c.toFixed(1)+"s")(cycleTime(m));
    const c=document.querySelector(`[data-cond="${m.id}"]`);
    c.style.width=(m.cond*100)+"%";
    c.style.background=m.cond>.6?"var(--ok)":m.cond>.3?"var(--warn)":"var(--bad)";
    document.querySelector(`[data-condn="${m.id}"]`).textContent=Math.round(m.cond*100)+"%";
    const r=document.querySelector(`[data-rep="${m.id}"]`);
    if(r&&m.fault){ r.style.width=Math.min(100,m.fault.prog)+"%"; document.querySelector(`[data-repn="${m.id}"]`).textContent=Math.floor(m.fault.prog)+"%"; }
  }
  const o=S.order;
  if(o){
    const q=s=>document.querySelector(s);
    if(q("[data-offer]")) q("[data-offer]").textContent=mmss(o.offerLeft);
    if(q("[data-oleft]")) q("[data-oleft]").textContent=mmss(o.left);
    if(q("[data-ogot]")){ q("[data-ogot]").style.width=(o.got/o.need*100)+"%"; q("[data-ogotn]").textContent=`${o.got}/${o.need}`; }
  }
  const ev=document.querySelector("[data-evleft]"); if(ev&&S.ev) ev.textContent=mmss(S.ev.until-S.t);
  const tk=document.getElementById("ticker"); if(tk) tk.textContent=S.log[0]||"";
}

/* ---------- Eingaben ---------- */
document.addEventListener("click",e=>{
  const b=e.target.closest("[data-act]"); if(!b||b.disabled) return;
  const f=ACT[b.dataset.act]; if(!f) return;
  f(b.dataset.id); if(b.dataset.act!=="tap"){ dirty=true; save(); } update();
});
document.addEventListener("change",e=>{
  const t=e.target;
  if(t.dataset.auto){ S.auto[t.dataset.auto]=t.checked; }
  if(t.dataset.glauto){ const g=wById(t.dataset.glauto); g.auto=t.checked; toast(t.checked?`${g.name} verteilt jetzt Störungen im ${AREAS[g.area].name}`:`Du verteilst die Störungen im ${AREAS[g.area].name} wieder selbst`); setTimeout(save,0); }
  if(t.dataset.almaint){ const p=wById(t.dataset.almaint); p.maint=t.checked; toast(t.checked?"Pütz beauftragt jetzt die Wartung":"Du wartest wieder selbst"); setTimeout(save,0); }
  if(t.dataset.glbreak){ const g=wById(t.dataset.glbreak); g.breaks=t.checked; setTimeout(save,0); }
  if(t.dataset.boss){ const v=t.value.trim(); if(v){ S.boss=v; toast(`Hallo, ${v}!`); } t.blur(); dirty=true; setTimeout(save,0); }
  if(t.dataset.wname){ const w=wById(t.dataset.wname); const v=t.value.trim(); if(v){w.name=v; toast(`Umbenannt in ${v}`);} else t.value=w.name; t.blur(); dirty=true; }
  if(t.dataset.auto||t.dataset.wname||t.dataset.warea) setTimeout(save,0);
  if(t.dataset.warea){ const w=wById(t.dataset.warea); w.area=t.value; toast(`${w.name} → ${AREAS[t.value].name}`); t.blur(); dirty=true; }
});
document.addEventListener("keydown",e=>{ if(e.key==="Enter"&&e.target.dataset&&(e.target.dataset.wname||e.target.dataset.boss)) e.target.blur(); if(e.key==="Enter"&&e.target.id==="bossin"){ ACT.bossok(); save(); dirty=true; } if(e.key==="Escape"&&!$modal.hidden&&(!mini||mini.over)) closeModal(); });

let toastT;
function toast(msg){const t=document.getElementById("toast"); t.textContent=msg; t.classList.add("on"); clearTimeout(toastT); toastT=setTimeout(()=>t.classList.remove("on"),1800);}

/* ---------- Offline-Fortschritt ---------- */
function catchUp(sec){
  sec=Math.min(sec,OFFLINE_MAX);
  if(sec<30) return;
  offline={faults:0,dispatched:0,money0:S.money};
  let left=sec; while(left>0){ const d=Math.min(.25,left); step(d); left-=d; }
  const res=offline; offline=null;
  const h=Math.floor(sec/3600), mi=Math.floor(sec%3600/60);
  const dur=(h?`${h} Std. `:"")+`${mi} Min.`;
  const stuck=S.machines.filter(m=>m.fault).length;
  showModal(`<h2>Willkommen zurück, ${esc(S.boss)}!</h2>
    <p>Du warst ${dur} weg${sec>=OFFLINE_MAX?" (mehr als 4 Std. zählen nicht – auch die Schichtleitung braucht mal Schlaf)":""}.</p>
    <p>Verdient: <b class="num">${fmt(S.money-res.money0)}</b><br>Störungen: <b class="num">${res.faults}</b>${res.dispatched?` (davon ${res.dispatched} von den Gruppenleitern verteilt)`:""}<br>${stuck?`Gestört und wartet auf deine Entscheidung: <b class="num">${stuck}</b> Anlage(n)`:"Alles läuft."}</p>
    <p class="says">${esc(S.workers[0]?S.workers[0].name:"Team")}: „${res.faults>3?`War 'ne wilde Schicht. Wo warst du, ${S.boss}?`:"Ruhige Schicht. Fast schon verdächtig."}“</p>
    <button class="btn primary bigbtn" data-act="close" data-id="">Weiter</button>`);
  mini=null;
  S.log.unshift(`Willkommen zurück! In ${dur} wurden ${fmt(S.money-res.money0)} verdient.`);
}

/* ---------- Karriere: Ruf, Ränge, Ziele, Werk verkaufen ---------- */
const RANKS=[
  {name:"Schichtleitung",rep:0,boost:0,txt:""},
  {name:"Bereichsleitung",rep:12,boost:0.05,txt:"Eigener Parkplatz! Direkt neben dem Altpapier-Container."},
  {name:"Werkleitung",rep:35,boost:0.10,txt:"Du darfst jetzt das Werk verkaufen. Und den Kaffee umsonst trinken."},
  {name:"Geschäftsführung",rep:80,boost:0.18,txt:"Eigenes Büro mit Fenster. Das Fenster geht nicht auf."},
  {name:"Vorstand",rep:160,boost:0.30,txt:"Ganz oben. Niemand weiß genau, was du jetzt eigentlich machst. Du auch nicht."}];
const rankIdx=()=>{ let i=0; RANKS.forEach((x,k)=>{ if(S.rep>=x.rep) i=k; }); return i; };
const XP_PER=0.05;                                         // jede Chaos-Erfahrung: +5 % Tempo für immer
const globalBoost=()=>(1+RANKS[rankIdx()].boost)*(1+XP_PER*(S.meta?S.meta.xp:0));
const saleXp=()=>Math.floor(Math.sqrt((S.stats?S.stats.earned:0)/20000));
const canSell=()=>rankIdx()>=2&&saleXp()>=1;
const incomePM=()=>S.earned.reduce((a,b)=>a+b[1],0);
function niceNum(x){ x=Math.max(1,x); if(x<100) return Math.round(x); const q=Math.pow(10,Math.floor(Math.log10(x))-1); return Math.round(x/q)*q; }
function addRep(n){ S.rep=Math.max(0,(S.rep||0)+n); if(rankIdx()>(S.rankSeen||0)){ S.rankSeen=rankIdx(); S.rankPopup=true; } dirty=true; }
function addFault(m,kind){ if(!m||m.fault) return; m.fault={kind,txt:pick(FAULTTEXT[kind]),prog:0,worker:null,t0:S.t}; m.state="fault"; dirty=true; }
const areasOpen=()=>Object.values(S.unlocked).filter(Boolean).length;

// Ziele: immer drei gleichzeitig, passend zum Spielstand
const GOALREP={make:2,earn:2,fix:2,noext:3,self:3,orders:3,level:2,model:4,hire:2,unlock:4,room:2};
function goalPool(){
  const P=[], lv=rankIdx();
  for(const k in GOODS){ const m=S.machines.find(x=>x.type===GOODS[k].src); if(!m) continue;
    P.push({type:"make",k,n:niceNum(Math.max(20,60/cycleTime(m)*(4+lv)))}); }
  P.push({type:"earn",n:niceNum(Math.max(500,incomePM()*(5+lv)))});
  P.push({type:"fix",n:3+lv});
  P.push({type:"noext",n:4+lv});
  P.push({type:"self",n:2+Math.floor(lv/2)});
  P.push({type:"orders",n:2+Math.floor(lv/2)});
  for(const m of S.machines){ P.push({type:"level",id:m.id,n:m.level+2+lv});
    if(gen(m)<MODELS.length) P.push({type:"model",id:m.id,n:gen(m)+1}); }
  const R=RECRUITS.find(x=>!S.hired.includes(x.name)&&x.req()); if(R) P.push({type:"hire",k:R.name,n:1});
  const A=["pruef","funk"].find(a=>!S.unlocked[a]); if(A) P.push({type:"unlock",k:A,n:1});
  if(S.room<BREAK_ITEMS.length) P.push({type:"room",n:S.room+1});
  return P;
}
function goalTxt(g){ const m=g.id&&byId(g.id);
  return {make:`Produziere ${g.n.toLocaleString("de-DE")}× ${GOODS[g.k]?GOODS[g.k].name:""}`,earn:`Verdiene ${fmt(g.n)}`,fix:`Lass ${g.n} Störungen reparieren`,
    noext:`Lass ${g.n} Störungen reparieren, ohne die Fremdfirma zu rufen`,self:`Repariere ${g.n} Störungen selbst (Minispiel)`,orders:`Erledige ${g.n} Kundenaufträge`,
    level:m?`Bring den ${TYPES[m.type].name} auf Stufe ${g.n}`:"Anlage ausbauen",model:m?`Hol den ${TYPES[m.type].name} ${MODELS[g.n-1]}`:"Neues Modell kaufen",
    hire:`Stell ${g.k} ein`,unlock:`Bau das ${AREAS[g.k]?AREAS[g.k].name:""} auf`,room:`Bau den Pausenraum aus (${BREAK_ITEMS[g.n-1]||""})`}[g.type]||"?"; }
function goalCounter(g){ const st=S.stats;
  return {make:()=>st.made[g.k]||0,earn:()=>st.earned,fix:()=>st.fixed,noext:()=>st.fixed,self:()=>st.self,orders:()=>S.ordersDone}[g.type]; }
function goalProg(g){
  const c=goalCounter(g); if(c) return Math.max(0,c()-g.base);
  const m=g.id&&byId(g.id);
  if(g.type==="level") return m?m.level:0;
  if(g.type==="model") return m?gen(m):0;
  if(g.type==="hire") return S.hired.includes(g.k)?1:0;
  if(g.type==="unlock") return S.unlocked[g.k]?1:0;
  if(g.type==="room") return S.room;
  return 0;
}
const goalKey=g=>g.type+":"+(g.k||"")+":"+(g.id||"");
function newGoal(){
  const have=new Set(S.goals.map(goalKey)), types=new Set(S.goals.map(g=>g.type));
  let pool=goalPool().filter(g=>!have.has(goalKey(g)));
  const fresh=pool.filter(g=>!types.has(g.type)); if(fresh.length) pool=fresh;
  const g=pick(pool); if(!g) return null;
  const c=goalCounter(g); g.base=c?c():0; g.ext0=S.stats.ext;
  g.money=niceNum(Math.max(100*(1+areasOpen()),incomePM()*2.5)); g.rep=GOALREP[g.type]||2;
  return g;
}
function fillGoals(){ S.goals=(S.goals||[]).filter(g=>g.type!=="level"&&g.type!=="model"||byId(g.id)); while(S.goals.length<3){ const g=newGoal(); if(!g) break; S.goals.push(g); } }
// läuft jede Sekunde: fertige Ziele melden, „ohne Fremdfirma“ bei Fremdfirma neu starten
function goalsCheck(){
  for(const g of S.goals){
    if(g.type==="noext"&&S.stats.ext!==g.ext0){ g.ext0=S.stats.ext; g.base=S.stats.fixed; g.ready=false; log("🎯 Fremdfirma gerufen – das Ziel „ohne Fremdfirma“ fängt von vorn an."); }
    if(!g.ready&&goalProg(g)>=g.n){ g.ready=true; log(`🎯 Ziel erreicht: ${goalTxt(g)}! Belohnung im Karriere-Tab abholen.`); dirty=true; }
  }
}
function careerView(){
  const ri=rankIdx(), R=RANKS[ri], N=RANKS[ri+1];
  const repBar=N?Math.min(100,(S.rep-R.rep)/(N.rep-R.rep)*100):100;
  const goals=S.goals.map((g,i)=>{ const pr=Math.min(g.n,goalProg(g));
    return `<div class="order ${g.ready?"offer":""}"><div class="ohead"><b>${g.ready?"✅ ":"🎯 "}${esc(goalTxt(g))}</b><span class="num">${fmt(g.money)} · +${g.rep} Ruf</span></div>
      <div class="barrow"><span>Stand</span><div class="bar"><i data-gp="${i}" style="width:${pr/g.n*100}%"></i></div><span class="num" data-gpn="${i}">${pr.toLocaleString("de-DE")}/${g.n.toLocaleString("de-DE")}</span></div>
      ${g.ready?`<button class="btn primary bigbtn" data-act="claim" data-id="${i}">Belohnung abholen</button>`:""}</div>`; }).join("");
  const xp=S.meta.xp, gain=saleXp();
  return `<div class="prod"><h2>🏆 ${R.name}</h2>
      <div class="lead">${esc(S.boss||"Du")} · Ruf <b class="num">${S.rep}</b>${N?` · nächster Rang: <b>${N.name}</b> ab ${N.rep} Ruf`:" · höchster Rang erreicht"}</div>
      <div class="barrow"><span>Ruf</span><div class="bar"><i style="width:${repBar}%"></i></div><span class="num">${N?`${S.rep}/${N.rep}`:"max"}</span></div>
      <div class="prow"><span>Rang-Bonus</span><span class="num" style="grid-column:2/-1">+${Math.round(R.boost*100)} % Tempo überall</span></div>
      ${xp?`<div class="prow"><span>Chaos-Erfahrung</span><span class="num" style="grid-column:2/-1">${xp} → +${Math.round(xp*XP_PER*100)} % Tempo für immer (${S.meta.sales}× Werk verkauft)</span></div>`:""}
    </div>
    <div class="section-t">Ziele</div>${goals||`<div class="sub">Gerade keine Ziele. Komisch.</div>`}
    <div class="section-t">Ränge</div>
    <div class="card">${RANKS.map((x,k)=>`<div class="prow"><span>${k<=ri?"✅":"🔒"} ${x.name}</span><span class="num" style="grid-column:2/-1">ab ${x.rep} Ruf · +${Math.round(x.boost*100)} % Tempo${k===2?" · Werk verkaufen":""}</span></div>`).join("")}
      <div class="sub">Ruf gibt's für Ziele und manche Entscheidungen. Schlechte Entscheidungen kosten Ruf.</div></div>
    <div class="section-t">Werk verkaufen</div>
    <div class="card"><div class="sub">Ein Konzern kauft dein Werk. Du fängst mit neuem Werk von vorn an, behältst aber deinen Namen und sammelst <b>Chaos-Erfahrung</b>: jede bringt <b>+${Math.round(XP_PER*100)} % Tempo für immer</b>. Je mehr du in dieser Runde verdient hast, desto mehr Erfahrung gibt's.</div>
      <div class="prow"><span>Verdient in dieser Runde</span><span class="num" style="grid-column:2/-1">${fmt(S.stats.earned)}</span></div>
      <div class="prow"><span>Erfahrung beim Verkauf</span><span class="num" style="grid-column:2/-1">+${gain} (dann +${Math.round((xp+gain)*XP_PER*100)} % Tempo)</span></div>
      <div class="actions">${canSell()?`<button class="btn danger" data-act="sellwerk" data-id="">Werk verkaufen…</button>`:`<button class="btn" disabled>🔒 ${rankIdx()<2?"ab Rang Werkleitung":"erst mehr verdienen"}</button>`}</div></div>
    <div class="section-t">Statistik</div>
    <div class="card"><div class="prow"><span>Störungen repariert</span><span class="num" style="grid-column:2/-1">${S.stats.fixed} (selbst: ${S.stats.self}, Fremdfirma: ${S.stats.ext})</span></div>
      <div class="prow"><span>Aufträge</span><span class="num" style="grid-column:2/-1">${S.ordersDone} erledigt, ${S.ordersFailed} vergeigt</span></div>
      <div class="prow"><span>Produziert</span><span class="num" style="grid-column:2/-1">${Object.keys(GOODS).filter(k=>S.stats.made[k]).map(k=>`${Math.floor(S.stats.made[k]).toLocaleString("de-DE")}× ${GOODS[k].name}`).join(", ")||"noch nichts"}</span></div></div>`;
}
function goalBanner(){
  if(S.tab==="karriere"||!S.goals.some(g=>g.ready)) return "";
  return `<div class="order offer"><div class="ohead"><b>🎯 Ziel erreicht!</b><button class="btn primary" data-act="goto" data-id="karriere">Belohnung abholen →</button></div></div>`;
}
function rankOffer(){
  if(!S.rankPopup||!$modal.hidden) return; S.rankPopup=false;
  const R=RANKS[rankIdx()]; mini={kind:"rank",over:true};
  showModal(`<h2>🎉 Beförderung!</h2><p>Du bist jetzt <b>${R.name}</b>.</p><p class="says">${esc(R.txt)}</p><p>Bonus: <b>+${Math.round(R.boost*100)} % Tempo</b> in allen Bereichen.</p><button class="btn primary bigbtn" data-act="close" data-id="">Weiter</button>`);
}

/* ---------- Entscheidungen ---------- */
const wName=n=>S.workers.find(w=>w.name===n);
const someone=(name,skill,fb)=>(wName(name)||S.workers.find(w=>w.skill===skill)||{name:fb}).name;
function setEv(txt,mult,dur){ S.ev={txt,mult,dur,until:S.t+dur,good:mult>1}; dirty=true; }
const energyAll=x=>{ for(const w of S.workers) if(!w.vac) w.en=Math.max(0,Math.min(1,w.en+x)); };
const chance=p=>Math.random()<p;
const CHOICES={
  audit:{ok:()=>true,title:"📋 Morgen kommt das Audit!",txt:d=>`Der Prüfer will alle Protokolle sehen. Die liegen teilweise unter der Kaffeemaschine.`,
    opts:d=>[
      {t:"Gründlich aufräumen",d:"1 Min. halbe Produktion · +3 Ruf",run:()=>{ setEv("Alle räumen auf. Wer hat den Kühlschrank zuletzt geputzt? Niemand. Nie.",.5,60); addRep(3); return "Das Audit lief super. Der Prüfer hat fast gelächelt."; }},
      {t:`${d.n} frisiert die Protokolle`,d:"Glücksspiel: +1 Ruf oder Strafe",run:()=>{ if(chance(.6)){ addRep(1); return `Keiner hat's gemerkt. ${d.n} pfeift unschuldig vor sich hin.`; } S.money=Math.max(0,S.money-d.cost); addRep(-2); return `Aufgeflogen! Der Prüfer konnte die Handschrift lesen. Strafe: ${fmt(d.cost)}, −2 Ruf.`; }},
      {t:"Alle melden sich krank",d:"30 s fast Stillstand · −1 Ruf",run:()=>{ setEv("Grippewelle. Ganz plötzlich. Bei allen gleichzeitig.",.25,30); addRep(-1); return "Der Prüfer kommt nächste Woche wieder. Mit Kollegen."; }}],
    make:d=>{ d.n=someone("Schmier","admin","Jemand aus dem Büro"); }},
  gross:{ok:()=>!S.order&&S.unlocked.pruef,title:"📞 Großkunde am Telefon!",txt:d=>`Ein Konzern will eine riesige Lieferung – dreimal so viel wie sonst, aber viermal so gut bezahlt. Schafft ihr das?`,
    opts:d=>[
      {t:"Zusagen!",d:"Großauftrag mit 4-fachem Lohn",run:()=>{ newOrder(); const o=S.order; o.need*=3; o.time=Math.round(o.time*1.5); o.left=o.time; o.reward*=4; o.state="active"; o.cust="Mega-Konzern AG"; S.orderPopup=false; return "Zugesagt! Jetzt aber Tempo. Der Auftrag steht oben."; }},
      {t:"Lieber nicht",d:"nichts passiert",run:()=>"Der Kunde ruft jetzt bei der Konkurrenz an. Die lacht gerade sehr laut."}]},
  notebook:{ok:()=>S.workers.some(w=>w.skill==="it"),title:"💻 Neues Notebook?",txt:d=>`${d.n} möchte ein neues Notebook. Mit RGB-Tastatur. „Für die Arbeit“, sagt ${d.n}.`,
    opts:d=>[
      {t:"Kaufen",d:`+1 Stufe für ${d.n}`,cost:d.cost,run:()=>{ const w=wName(d.n); if(w) w.level++; return `${d.n} ist glücklich und arbeitet schneller. Angeblich hat das Notebook auch Spiele. Angeblich.`; }},
      {t:"Ablehnen",d:`${d.n} schmollt (−40 % Energie)`,run:()=>{ const w=wName(d.n); if(w) w.en=Math.max(0,w.en-0.4); return `${d.n} schmollt und tippt jetzt sehr, sehr laut.`; }},
      {t:"Das alte aus dem Keller",d:"Glücksspiel: +1 Stufe oder IT-Störung",run:()=>{ const w=wName(d.n); if(chance(.5)){ if(w) w.level++; return `Läuft! Mit Windows 98, aber läuft. ${d.n} ist begeistert.`; } addFault(S.machines.find(m=>m.type==="server")||pick(S.machines),"it"); return "Das Notebook hat beim Hochfahren das Netzwerk mitgerissen. IT-Störung!"; }}],
    make:d=>{ d.n=S.workers.find(w=>w.skill==="it").name; }},
  ausflug:{ok:()=>true,title:"🚌 Betriebsausflug?",txt:d=>`Das Team fragt, ob es dieses Jahr einen Betriebsausflug gibt. Letztes Mal gab's nur einen Gutschein für die Kantine.`,
    opts:d=>[
      {t:"Ab in den Freizeitpark!",d:"alle 100 % Energie · 30 s Stillstand",cost:d.cost*2,run:()=>{ for(const w of S.workers) if(!w.vac) w.en=1; setEv("Alle sind beim Betriebsausflug. Miller ist dreimal Achterbahn gefahren.",.15,30); return "Bester Ausflug ever. Alle kommen erholt zurück, Priegel mit Sonnenbrand."; }},
      {t:"Nur Kuchen",d:"+20 % Energie für alle",cost:Math.round(d.cost/3),run:()=>{ energyAll(0.2); return "Es gibt Kuchen. Alle sind zufrieden. Fast alle."; }},
      {t:"Kein Geld da",d:"−10 % Energie für alle · −1 Ruf",run:()=>{ energyAll(-0.1); addRep(-1); return "Die Stimmung ist im Keller. Jemand hat „Geizhals“ ans Whiteboard geschrieben."; }}]},
  oel:{ok:()=>true,title:"🛢 Vertreter an der Tür",txt:d=>`Ein Vertreter verkauft „Wunder-Öl 3000“. Damit laufen angeblich alle Anlagen wie neu.`,
    opts:d=>[
      {t:"Kaufen",d:"Glücksspiel: Anlagen +40 % Zustand – oder auch nicht",cost:d.cost,run:()=>{ if(chance(.65)){ for(const m of S.machines) m.cond=Math.min(1,m.cond+0.4); return "Wahnsinn, es wirkt wirklich! Alle Anlagen +40 % Zustand."; } for(const m of S.machines) m.cond=Math.max(0,m.cond-0.15); return "Es war Sonnenblumenöl. Die Halle riecht jetzt nach Pommes. Alle Anlagen −15 % Zustand."; }},
      {t:"Rauswerfen",d:"nichts passiert",run:()=>"Er hinterlässt eine Visitenkarte. Und einen Fettfleck auf dem Teppich."}]},
  praktikant:{ok:()=>true,title:"🧑‍🎓 Ein Praktikant!",txt:d=>`Ein Schülerpraktikant möchte einen Tag mithelfen. Er hat sehr viel Energie und sehr wenig Ahnung.`,
    opts:d=>[
      {t:"Klar, mitmachen!",d:"Glücksspiel: Tempo-Schub oder Störung",run:()=>{ if(chance(.6)){ setEv("Der Praktikant hilft überall mit. Alle sind motiviert.",1.3,60); return "Der Praktikant räumt auf, holt Kaffee und hat das WLAN-Passwort gefunden. +30 % Tempo!"; } addFault(pick(S.machines.filter(m=>!m.fault))||S.machines[0],"mech"); return "Er hat den großen roten Knopf gedrückt. „Was macht der?“ – Jetzt wissen wir's. Störung!"; }},
      {t:"Lieber nicht",d:"nichts passiert",run:()=>"Der Praktikant geht stattdessen zur Bank. Die Bank tut uns jetzt schon leid."}]},
  praesi:{ok:()=>S.workers.some(w=>w.skill==="admin"),title:"📊 Präsentation beim Chef",txt:d=>`Der Konzernchef will wissen, wie's läuft. ${d.n} könnte eine Präsentation vorbereiten.`,
    opts:d=>[
      {t:"Mit 80 Animationen!",d:"+2 Ruf · Büro −30 % Energie",run:()=>{ addRep(2); for(const w of S.workers) if(w.skill==="admin") w.en=Math.max(0,w.en-0.3); return `${d.n} hat die ganze Nacht Folien gebaut. Jede Folie dreht sich beim Erscheinen. Der Chef ist beeindruckt.`; }},
      {t:"Einfach ehrlich sein",d:"Glücksspiel: +3 Ruf oder −1 Ruf",run:()=>{ if(chance(.5)){ addRep(3); return "„Endlich mal jemand Ehrliches!“ Der Chef ist begeistert. +3 Ruf."; } addRep(-1); return "„Chaos? Rambazamba?“ Der Chef schaut sehr ernst. −1 Ruf."; }}],
    make:d=>{ d.n=S.workers.find(w=>w.skill==="admin").name; }},
  gehalt:{ok:()=>S.workers.some(w=>w.skill!=="gl"),title:"💶 Gehaltserhöhung?",txt:d=>`${d.n} steht in der Tür: „Chef, wir müssen reden. Über Geld.“`,
    opts:d=>[
      {t:"Na gut",d:`+1 Stufe und volle Energie für ${d.n}`,cost:d.cost,run:()=>{ const w=wName(d.n); if(w){ w.level++; w.en=1; } return `${d.n} strahlt und arbeitet ab sofort deutlich motivierter.`; }},
      {t:"Leider nein",d:`${d.n}: −40 % Energie`,run:()=>{ const w=wName(d.n); if(w) w.en=Math.max(0,w.en-0.4); return `${d.n} macht jetzt Dienst nach Vorschrift. Sehr genau nach Vorschrift.`; }}],
    make:d=>{ d.n=pick(S.workers.filter(w=>w.skill!=="gl")).name; d.cost=niceNum(d.cost*1.5); }},
  urlaub:{ok:()=>S.workers.some(w=>!w.job&&!w.rest),title:"🏖 Urlaubsantrag",txt:d=>`${d.n} möchte spontan zwei Wochen nach Mallorca. Also zwei Minuten bei uns.`,
    opts:d=>[
      {t:"Gute Erholung!",d:`${d.n} ist 2 Min. weg, kommt mit 100 % und +1 Stufe zurück`,run:()=>{ const w=wName(d.n); if(w&&!w.job){ w.vac=S.t+120; w.rest=true; } return `${d.n} packt die Badehose ein. Bis bald!`; }},
      {t:"Gerade ungünstig",d:`${d.n}: −30 % Energie · −1 Ruf`,run:()=>{ const w=wName(d.n); if(w) w.en=Math.max(0,w.en-0.3); addRep(-1); return `${d.n} hat jetzt ein Mallorca-Poster neben der Anlage aufgehängt. Als stillen Protest.`; }}],
    make:d=>{ d.n=pick(S.workers.filter(w=>!w.job&&!w.rest)).name; }}
};
function choiceStep(dt){
  if(S.choice) return;
  S.choiceCd-=dt; if(S.choiceCd>0) return;
  const ids=Object.keys(CHOICES).filter(k=>CHOICES[k].ok()&&k!==S.lastChoice); const id=pick(ids); if(!id) return;
  const d={id,cost:niceNum(Math.max(150,incomePM()*2))}; if(CHOICES[id].make) CHOICES[id].make(d);
  S.choice=d; S.lastChoice=id;
}
function choiceOffer(){
  const d=S.choice; if(!d||!$modal.hidden) return;
  const C=CHOICES[d.id]; if(!C){ S.choice=null; return; }
  mini={kind:"choice",over:false};
  showModal(`<h2>${C.title}</h2><p>${esc(C.txt(d))}</p>
    ${C.opts(d).map((o,i)=>`<button class="btn bigbtn" style="flex-direction:column;gap:2px" data-act="choose" data-id="${i}" ${o.cost?`data-cost="${o.cost}"`:""}>${esc(o.t)}${o.cost?` · ${fmt(o.cost)}`:""}<small>${esc(o.d)}</small></button>`).join("")}
    <p class="sub">Du musst dich entscheiden – Schichtleitung halt.</p>`);
}

/* ---------- Macken der Mitarbeiter ---------- */
function workingMachine(area){ const ms=S.machines.filter(m=>!m.fault&&(!area||TYPES[m.type].area===area)); return ms.length?pick(ms):null; }
const QUIRKS={
  Schleckes:w=>{ const n=Math.min(S.stock.paste,5+Math.floor(Math.random()*15)); S.stock.paste-=n; return n?`😋 Schleckes hat ${n} Paste „verkostet“. Schmeckt heute nach Erdbeere, sagt er.`:"😋 Schleckes wollte Paste verkosten, aber das Lager ist leer. Er leckt jetzt am Rührstab."; },
  Willig:w=>{ const o=S.order; if(o&&o.state==="offer"){ o.state="active"; if(mini&&mini.kind==="orderOffer") closeModal(); return `🙋 Willig hat den Auftrag von ${o.cust} einfach zugesagt. „Ja, machen wir!“`; } return "🙋 Willig hat einem Lieferanten zugesagt, nächste Woche mehr zu bestellen. Was genau, weiß er nicht."; },
  Flick:w=>{ const n=10*areasOpen(); S.stock.paste+=n; return `🎨 Flick hat nach Gefühl gemischt und ${n} Paste extra rausgeholt.`; },
  Miller:w=>{ const m=workingMachine(); if(!m) return "🔨 Miller sucht etwas zum Draufhauen. Findet nichts. Ist enttäuscht."; if(chance(.7)){ m.cond=Math.min(1,m.cond+0.15); return `🔨 Miller hat vorsorglich gegen den ${TYPES[m.type].name} gehauen. Läuft besser (+15 % Zustand).`; } addFault(m,"mech"); return `🔨 Miller hat vorsorglich gegen den ${TYPES[m.type].name} gehauen. Jetzt klappert er.`; },
  Priegel:w=>{ if(chance(.25)){ const m=workingMachine(); if(m){ addFault(m,"elek"); return `🔌 Priegel hat eine Mehrfachsteckdose an die Mehrfachsteckdose gesteckt. Am ${TYPES[m.type].name} knallt's.`; } } const v=niceNum(50*areasOpen()); earn(v); return `🔌 Priegel hat den Stromtarif gewechselt. Ersparnis: ${fmt(v)}.`; },
  Hörlein:w=>{ const sv=S.machines.find(m=>m.type==="server"); if(sv&&chance(.5)){ sv.cond=Math.min(1,sv.cond+0.2); return "💾 Hörlein hat Updates eingespielt. Der Server läuft besser (+20 % Zustand)."; } if(!S.ev){ setEv("Hörlein startet alle PCs neu. Alle trinken solange Kaffee.",.8,20); return "💾 Hörlein: „Kurzer Neustart, dauert nur eine Minute.“"; } return "💾 Hörlein hat das Druckerproblem gelöst. Glaubt er."; },
  Köpfler:w=>{ w.en=Math.max(0,w.en-0.2); return "⚡ Köpfler hat mit dem Finger geprüft, ob Strom drauf ist. Es war Strom drauf. (−20 % Energie)"; },
  Gelbhardt:w=>{ const m=wName("Miller"); if(m) m.en=Math.max(0,m.en-0.1); w.en=Math.min(1,w.en+0.1); return "🧰 Gelbhardt hat Miller wieder den Werkzeugwagen geklaut. Miller sucht jetzt (−10 % Energie)."; },
  Gottschmolk:w=>{ const v=niceNum(30*areasOpen()); S.money=Math.max(0,S.money-v); addRep(1); return `📁 Gottschmolk hat ein Formular für Formulare drucken lassen (−${fmt(v)}). Die Chefetage liebt es: +1 Ruf.`; },
  Kerner:w=>{ const v=niceNum(80*areasOpen()); earn(v); return `☎ Kerner hat einen Lieferanten runtergehandelt. Der Lieferant weint, wir sparen ${fmt(v)}.`; },
  Schmier:w=>{ addRep(1); return "📝 Schmiers Protokolle sind so ordentlich, die Chefetage hat sie eingerahmt. +1 Ruf."; },
  Brillhelm:w=>{ energyAll(0.1); return "🎄 Brillhelm hat die Weihnachtsfeier vorgestellt. Im Juni. Alle freuen sich trotzdem (+10 % Energie)."; },
  Limmer:w=>{ if(!S.ev){ setEv("Limmer pfeift mit der Trillerpfeife. Alle arbeiten schneller – vor allem weg von Limmer.",1.15,25); return "📣 Limmer hat die Trillerpfeife ausgepackt."; } return "📣 Limmer sucht seine Trillerpfeife. Alle anderen hoffen, dass sie weg bleibt."; },
  Krimmer:w=>{ for(const m of S.machines) if(TYPES[m.type].area==="pruef") m.cond=Math.min(1,m.cond+0.1); return "🗂 Krimmer hat einen Wartungsplan aufs Whiteboard gemalt. Prüffeld-Anlagen +10 % Zustand."; },
  Pütz:w=>{ if(!S.ev&&chance(.5)){ setEv("Pütz hat ein spontanes Meeting einberufen. Thema: Warum wir so viele Meetings haben.",.6,20); return "📋 Pütz: „Hat jemand kurz Zeit? Dauert nur fünf Minuten.“"; } addRep(1); return "📊 Pütz hat der Chefetage ein Kreisdiagramm gezeigt. Niemand hat es verstanden, alle waren beeindruckt. +1 Ruf."; },
  Fromme:w=>{ energyAll(0.05); return "🧘 Fromme bleibt ruhig. Alle atmen kurz durch (+5 % Energie)."; }
};
// Für selbst benannte Leute: Macke nach Fachrichtung
const SKILLQUIRK={mech:"Miller",elek:"Priegel",it:"Hörlein",admin:"Kerner",gl:"Fromme",al:"Pütz",
  prod:w=>{ if(chance(.5)){ const n=5*areasOpen(); const k=TYPES[S.machines[0].type]?Object.keys(TYPES[S.machines[0].type].out)[0]:"paste"; S.stock[k]+=n; return `🎵 ${w.name} summt bei der Arbeit. Laut und falsch – aber es hilft: +${n} ${GOODS[k].name}.`; } return `🎵 ${w.name} hat das Radio auf Schlager gestellt. Die halbe Halle singt mit.`; }};
function quirkStep(dt){
  S.quirkCd-=dt; if(S.quirkCd>0) return; S.quirkCd=90+Math.random()*90;
  const ws=S.workers.filter(w=>!w.rest&&!w.vac); if(!ws.length) return;
  const w=pick(ws); let q=QUIRKS[w.name];
  if(!q){ const f=SKILLQUIRK[w.skill]; q=typeof f==="function"?f:null; if(typeof f==="string") q=x=>QUIRKS[f](x).replace(new RegExp(f,"g"),w.name); }
  if(!q) return;
  const txt=q(w); if(txt) log(txt);
}

/* ---------- Besuch per Link ---------- */
// Kein Server: Ein Link enthält eine Momentaufnahme des Werks (im #-Teil, der nie an einen Server geht).
const SITE="https://exilrainer-a11y.github.io/ecr-chaos/";
const linkBase=()=>/github\.io$|^localhost$|^127\./.test(location.hostname)?location.origin+location.pathname:SITE;
const today=()=>new Date().toISOString().slice(0,10);
function b64e(obj){ const b=new TextEncoder().encode(JSON.stringify(obj)); let s=""; for(const c of b) s+=String.fromCharCode(c); return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,""); }
function b64d(str){ try{ const s=atob(str.replace(/-/g,"+").replace(/_/g,"/")); const b=new Uint8Array(s.length); for(let i=0;i<s.length;i++) b[i]=s.charCodeAt(i); return JSON.parse(new TextDecoder().decode(b)); }catch(e){ return null; } }
const txt=(v,n=24)=>String(v==null?"":v).slice(0,n);
const num=(v,lo,hi)=>{ v=+v; return isFinite(v)?Math.max(lo,Math.min(hi,Math.round(v))):lo; };
function snapshot(){
  return {k:"b",v:1,p:S.pid,n:S.boss||"Unbekannt",t:Date.now(),u:Object.keys(AREAS).filter(a=>S.unlocked[a]),
    m:S.machines.map(m=>[m.type,gen(m),m.level,Math.round(m.cond*100),m.fault?m.fault.kind:""]),
    w:S.workers.map(w=>[w.name,w.skill,w.area,w.level,Math.round(w.en*100),w.rest?1:0]),r:S.room,o:S.ordersDone,rk:rankIdx(),sl:S.meta.sales};
}
// Alles aus fremden Links wird geprüft und zurechtgestutzt
function cleanVisit(d){
  if(!d||d.k!=="b"||!Array.isArray(d.m)||!Array.isArray(d.w)) return null;
  return {p:txt(d.p,16),n:txt(d.n)||"Unbekannt",t:num(d.t,0,8.64e15),u:(Array.isArray(d.u)?d.u:[]).filter(a=>AREAS[a]),
    m:d.m.slice(0,12).filter(x=>Array.isArray(x)&&TYPES[x[0]]).map(x=>({type:x[0],gen:num(x[1],1,MODELS.length),level:num(x[2],1,999),cond:num(x[3],0,100),fault:SKILLS[x[4]]?x[4]:""})),
    w:d.w.slice(0,60).filter(x=>Array.isArray(x)&&SKILLS[x[1]]&&AREAS[x[2]]).map(x=>({name:txt(x[0])||"?",skill:x[1],area:x[2],level:num(x[3],1,999),en:num(x[4],0,100),rest:!!x[5]})),
    r:num(d.r,1,BREAK_ITEMS.length),o:num(d.o,0,1e6),rk:num(d.rk,0,RANKS.length-1),sl:num(d.sl,0,1e6)};
}
const HELPS={
  kuchen:{t:"🍰 Kuchen mitbringen",d:"+25 % Energie für das ganze Team"},
  technik:{t:"🔧 Mit anpacken",d:"behebt eine Störung und bringt alle Anlagen +15 % Zustand"},
  kunde:{t:"📞 Kunden empfehlen",d:"bringt einen Auftrag mit – Geld sofort"}
};
let visit=null, shareTxt="";
const ago=t=>{ const m=Math.max(0,Math.round((Date.now()-t)/60000)); return m<1?"gerade eben":m<60?`vor ${m} Min.`:m<1440?`vor ${Math.round(m/60)} Std.`:`vor ${Math.round(m/1440)} Tagen`; };
function showVisit(d){
  visit=d; mini={kind:"visit",over:true};
  const own=d.p===S.pid, done=(S.helped||{})[d.p]===today();
  const sec=a=>{
    const ms=d.m.filter(m=>TYPES[m.type].area===a), ws=d.w.filter(w=>w.area===a&&!ROAM(w.skill)&&w.skill!=="al"), g=ws.find(w=>w.skill==="gl");
    return `<div class="vsec"><div><b>${AREAS[a].name}</b>${g?` · Gruppenleitung: ${esc(g.name)} (St. ${g.level})`:""}</div>
      ${ms.map(m=>`<div class="vrow"><span>${esc(TYPES[m.type].name)} ${MODELS[m.gen-1]}</span><span class="num">St. ${m.level} · ${m.cond} %${m.fault?` · <span class="tag ${m.fault}">Störung</span>`:""}</span></div>`).join("")}
      <div class="vteam">${ws.filter(w=>w.skill!=="gl").map(w=>`${esc(w.name)} <span class="tag ${w.skill}">${SKILLS[w.skill]}</span> ${w.level}`).join(" &nbsp; ")||"Kein eigenes Personal"}</div></div>`;
  };
  const roam=d.w.filter(w=>ROAM(w.skill)||w.skill==="al");
  showModal(`<h2>🏭 Werk von ${esc(d.n)}</h2>
    <p><b>${RANKS[d.rk].name}</b>${d.sl?` · ${d.sl}× Werk verkauft`:""}</p>
    <p>Stand: ${ago(d.t)} · ${d.w.length} Leute · ${d.o} Aufträge erledigt · Pausenraum Stufe ${d.r}</p>
    ${d.u.map(sec).join("")}
    ${roam.length?`<div class="vsec"><b>Für alle Bereiche</b><div class="vteam">${roam.map(w=>`${esc(w.name)} <span class="tag ${w.skill}">${SKILLS[w.skill]}</span> ${w.level}`).join(" &nbsp; ")}</div></div>`:""}
    ${own?`<p class="says">Das ist dein eigenes Werk. Schick den Link an andere, damit sie dich besuchen.</p>`
      :done?`<p class="says">Du hast ${esc(d.n)} heute schon geholfen. Morgen wieder!</p>`
      :`<p><b>Helfen?</b> Einmal am Tag. Du bekommst einen Dankeschön-Link, den schickst du ${esc(d.n)} zurück.</p>
        ${S.boss?"":`<div class="form"><div class="fr"><input type="text" id="guestname" maxlength="24" placeholder="Dein Name (damit ${esc(d.n)} weiß, wer hilft)" aria-label="Dein Name"></div></div>`}
        ${Object.entries(HELPS).map(([k,h])=>`<button class="btn bigbtn" style="flex-direction:column;gap:2px" data-act="help" data-id="${k}">${h.t}<small>${h.d}</small></button>`).join("")}`}
    <button class="btn ${own||done?"primary bigbtn":""}" data-act="close" data-id="">Zurück ins eigene Werk</button>`);
}
function showLink(title,intro,url){
  shareTxt=url; mini={kind:"link",over:true};
  showModal(`<h2>${title}</h2><p>${intro}</p>
    <textarea id="linkbox" readonly rows="4" style="width:100%;font:12px var(--f-mono);border-radius:7px;border:1px solid var(--line);background:var(--bg);color:var(--fg);padding:8px;word-break:break-all">${esc(url)}</textarea>
    ${navigator.share?`<button class="btn primary bigbtn" data-act="sharego" data-id="">Teilen…</button>`:""}
    <button class="btn ${navigator.share?"":"primary bigbtn"}" data-act="copylink" data-id="">Link kopieren</button>
    <button class="btn" data-act="close" data-id="">Schließen</button>`);
}
function redeem(d){
  if(!d||d.k!=="d"||!HELPS[d.h]) return toast("Der Link ist kaputt oder unvollständig.");
  const from=txt(d.n)||"Jemand", fid=txt(d.p,16);
  if(txt(d.to,16)!==S.pid) return toast("Dieses Dankeschön ist für ein anderes Werk.");
  if(fid===S.pid) return toast("Selbst helfen zählt nicht. Netter Versuch.");
  S.thx=S.thx||[]; S.thxDay=S.thxDay||{};
  if(S.thx.includes(txt(d.x,16))) return toast("Dieses Dankeschön wurde schon eingelöst.");
  if(S.thxDay[fid]===today()) return toast(`${from} hat dir heute schon geholfen.`);
  S.thx.push(txt(d.x,16)); S.thx=S.thx.slice(-200); S.thxDay[fid]=today();
  let what;
  if(d.h==="kuchen"){ for(const w of S.workers) w.en=Math.min(1,w.en+0.25); what="hat Kuchen mitgebracht. +25 % Energie für alle!"; }
  else if(d.h==="technik"){ const m=S.machines.find(x=>x.fault);
    if(m){ const w=m.fault.worker&&wById(m.fault.worker); if(w) w.job=null; m.fault=null; m.state="run"; m.safe=S.t+90; }
    for(const x of S.machines) x.cond=Math.min(1,x.cond+0.15);
    what=`hat mit angepackt${m?` und den ${TYPES[m.type].name} repariert`:""}. Alle Anlagen +15 % Zustand!`; }
  else { const v=100+150*Object.values(S.unlocked).filter(Boolean).length; earn(v); what=`hat einen Kunden empfohlen: +${fmt(v)}!`; }
  log(`🤝 ${from} war zu Besuch und ${what}`); dirty=true; save();
  mini={kind:"thx",over:true};
  showModal(`<h2>🤝 Besuch von ${esc(from)}</h2><p class="says">${esc(from)} ${esc(what)}</p><button class="btn primary bigbtn" data-act="close" data-id="">Danke!</button>`);
}
// Link aus Adresse oder Einfügefeld auswerten
function openLink(str){
  const mt=String(str||"").match(/(besuch|dank)=([A-Za-z0-9_-]+)/); if(!mt) return false;
  const d=b64d(mt[2]);
  if(mt[1]==="besuch"){ const v=cleanVisit(d); if(!v){ toast("Der Besuchslink ist kaputt oder unvollständig."); return true; } showVisit(v); }
  else redeem(d);
  return true;
}
function linkFromAddress(){
  if(!openLink(location.hash)) return;
  try{ history.replaceState(null,"",location.pathname+location.search); }catch(e){}
}
window.addEventListener("hashchange",()=>{ if(S) linkFromAddress(); });

/* ---------- Start ---------- */
function start(data){
  let fromStore=false;
  if(data&&data.S&&data.S.v===2){ S=data.S; uid=data.uid||uid; }
  else { S=load(); if(S) fromStore=true; else S=newGame(); }
  fixState();
  document.getElementById("ver").textContent="v"+VERSION;
  canSave=storageWorks();
  window.claude?.hot?.snapshot?.(()=>({S,uid}));
  if(fromStore&&S.savedAt) catchUp((Date.now()-S.savedAt)/1000);
  gameLoop();
}
// Spielstand vervollständigen und alte Spielstände umbauen (auch nach „Spiel zurücksetzen“)
function fixState(){
  S.room=S.room||1; for(const w of S.workers){ if(w.en===undefined) w.en=1; if(w.rest===undefined) w.rest=false; }
  S.hired=S.hired||[];
  // Mohnkalb wurde durch Brillhelm ersetzt
  S.hired=S.hired.map(n=>n==="Mohnkalb"?"Brillhelm":n); for(const w of S.workers) if(w.name==="Mohnkalb") w.name="Brillhelm"; for(const w of S.workers) if(w.name==="Möhre") w.name="Hörlein";
  // Früher war der Spieler fest „Lümmer“ – jetzt gibt jeder seinen eigenen Namen ein, Limmer ist Gruppenleiter
  if(!S.boss||S.boss==="Lümmer") S.boss=""; S.workers=S.workers.filter(w=>w.skill!=="lead"); delete S.autoDispatch;
  for(const m of S.machines) if(m.fault) delete m.fault.prop;
  // Früher konnte man Anlagen mehrfach kaufen: Doppelte werden zu einem neueren Modell zusammengelegt
  { const keep={}, gone=new Set();
    for(const m of S.machines){ const k=keep[m.type]; if(!k){ keep[m.type]=m; continue; }
      k.gen=Math.min(MODELS.length,gen(k)+1); k.level=Math.max(k.level,m.level); gone.add(m.id); }
    if(gone.size){ S.machines=S.machines.filter(m=>!gone.has(m.id)); for(const w of S.workers) if(gone.has(w.job)) w.job=null;
      S.log.unshift(`🚚 Umbau: Doppelte Anlagen wurden gegen neuere Modelle getauscht. Jetzt 2 Anlagen pro Bereich – dafür schneller.`); } }
  if(!S.pid) S.pid=Array.from(crypto.getRandomValues(new Uint8Array(6)),b=>b.toString(16).padStart(2,"0")).join("");
  S.helped=S.helped||{};
  S.stats=S.stats||{made:{},fixed:0,ext:0,earned:0,self:0};
  S.meta=S.meta||{xp:0,sales:0};
  if(S.rep===undefined){ S.rep=0; } if(S.rankSeen===undefined) S.rankSeen=rankIdx();
  if(S.choiceCd===undefined) S.choiceCd=120; if(S.quirkCd===undefined) S.quirkCd=60;
  if(S.choice&&!CHOICES[S.choice.id]) S.choice=null;
  fillGoals();
}
function gameLoop(){
  let last=performance.now(), saveT=0, n=0;
  setInterval(()=>{
    const now=performance.now(); let dt=(now-last)/1000; last=now; if(dt>30) dt=0; // lange Pausen übernimmt der Offline-Fortschritt
    while(dt>0){const d=Math.min(.1,dt); step(d); dt-=d;}
    if(dirty) render(); else update();
    nameAsk(); rankOffer(); choiceOffer(); photoOffer(); orderOffer();
    if(++n%10===0){ goalsCheck(); renderNav(); const pp=document.getElementById("prodpanel"); if(pp&&AREAS[S.tab]) pp.innerHTML=prodPanel(S.tab); }
    saveT+=.1; if(saveT>5){saveT=0; save();}
  },100);
  render();
  linkFromAddress();
}
document.addEventListener("visibilitychange",()=>{ if(!S) return; if(document.hidden) save(); else if(S.savedAt){ const gap=(Date.now()-S.savedAt)/1000; if(gap>60){ catchUp(gap); save(); dirty=true; } } });
window.addEventListener("pagehide",()=>{ if(S) save(); });
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
})();

if("serviceWorker" in navigator){navigator.serviceWorker.register("sw.js").catch(()=>{});}
