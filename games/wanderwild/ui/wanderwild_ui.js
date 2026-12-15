/* ==========================================================================
   Wanderwild UI layer  (ui/wanderwild_ui.js)  -- 2026-12-08 UX pass
   Pure UI/DOM: it never touches game logic or save keys. It reads window.__WW__.state
   (read-only) and stores its own preferences under NEW localStorage keys
   ww_ui_prefs / ww_ui_binds (the published ww2_* save keys are untouched).
   Features: settings tabs (Game / Controls / Interface), key rebinding,
   UI scale + text size + high contrast + colour-blind bars + reduce motion + HUD toggles,
   keyboard + gamepad menu navigation with focus trap, tooltips, loading screen,
   save summary on Continue, clock chip, low-health vignette, fainted overlay.
   ========================================================================== */
(function(){
'use strict';
if(window.__WWUI__) return; window.__WWUI__={v:1};
const $=(s,r)=>(r||document).querySelector(s), $$=(s,r)=>Array.from((r||document).querySelectorAll(s));
const W=()=>window.__WW__&&window.__WW__.state;
const store={ get(k,d){ try{ const v=localStorage.getItem(k); return v?JSON.parse(v):d; }catch(e){ return d; } }, set(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} } };

/* ---------------------------------------------------------------- prefs */
const DEF={ui:1,text:1,hud:.94,hc:false,cb:false,reduce:false,nofps:false,nohelp:false};
let P=Object.assign({},DEF,store.get('ww_ui_prefs',{}));
const mqReduce=window.matchMedia?matchMedia('(prefers-reduced-motion: reduce)'):{matches:false};
function applyPrefs(){
  const r=document.documentElement.style;
  r.setProperty('--ww-ui',String(P.ui)); r.setProperty('--ww-ts',String(P.text)); r.setProperty('--ww-hud-op',String(P.hud));
  const b=document.body; if(!b) return;
  b.classList.toggle('ww-hc',!!P.hc); b.classList.toggle('ww-cb',!!P.cb); b.classList.toggle('ww-nofps',!!P.nofps); b.classList.toggle('ww-nohelp',!!P.nohelp);
  const st=W(); b.classList.toggle('ww-reduce',!!(P.reduce||mqReduce.matches||(st&&st.reduce)));
}
function savePrefs(){ store.set('ww_ui_prefs',P); applyPrefs(); }
const _css=document.createElement('style'); _css.textContent='body.ww-nofps #fps{display:none!important} body.ww-nohelp #help{display:none!important} body.touch .ww-navhint{display:none}'; document.head.appendChild(_css);

/* ---------------------------------------------------------------- key bindings */
const ACTIONS=[
  {id:'fwd',n:'Move forward',d:'KeyW'},{id:'back',n:'Move back',d:'KeyS'},{id:'left',n:'Move left',d:'KeyA'},{id:'right',n:'Move right',d:'KeyD'},
  {id:'run',n:'Run',d:'ShiftLeft'},{id:'jump',n:'Jump',d:'Space'},{id:'act',n:'Interact',d:'KeyE'},{id:'dig',n:'Dig / mine',d:'KeyG'},
  {id:'build',n:'Build mode',d:'KeyV'},{id:'craft',n:'Crafting',d:'KeyC'},{id:'inv',n:'Inventory',d:'KeyI'},{id:'map',n:'Map',d:'KeyM'},
  {id:'slam',n:'Shield slam',d:'KeyQ'},{id:'lore',n:'Lore book',d:'KeyL'},{id:'pets',n:'Pets menu',d:'KeyP'},{id:'lock',n:'Lock target',d:'Tab'}];
let B=store.get('ww_ui_binds',{}); if(!B||typeof B!=='object') B={};
const eff=a=>B[a.id]||a.d;
function label(code){ if(!code) return '?'; if(/^Key/.test(code)) return code.slice(3); if(/^Digit/.test(code)) return code.slice(5); const m={Space:'Space',ShiftLeft:'Shift',ShiftRight:'R-Shift',ControlLeft:'Ctrl',ControlRight:'R-Ctrl',AltLeft:'Alt',AltRight:'R-Alt',Tab:'Tab',Enter:'Enter',Backspace:'Bksp',Semicolon:';',Comma:',',Period:'.',Slash:'/',Quote:"'",BracketLeft:'[',BracketRight:']',Minus:'-',Equal:'=',Backslash:'\\',CapsLock:'Caps'}; return m[code]||code.replace(/^Numpad/,'Num'); }
let MAP={}, BLOCK=new Set();   // MAP: pressed code -> game's default code ; BLOCK: default codes to swallow
function rebuildMap(){ MAP={}; BLOCK=new Set(); const newCodes=new Set(); for(const a of ACTIONS){ const c=eff(a); newCodes.add(c); if(c!==a.d) MAP[c]=a.d; } for(const a of ACTIONS){ if(eff(a)!==a.d && !newCodes.has(a.d)) BLOCK.add(a.d); } }
rebuildMap();
const synth=new WeakSet();
function fire(type,code,orig){ const ev=new KeyboardEvent(type,{code:code,key:/^Key/.test(code)?code.slice(3).toLowerCase():(code==='Space'?' ':code),bubbles:true,cancelable:true,repeat:!!(orig&&orig.repeat),shiftKey:!!(orig&&orig.shiftKey)}); synth.add(ev); window.dispatchEvent(ev); }
const RESERVED=/^(Escape|Digit\d|F\d+|Backquote|Arrow(Up|Down|Left|Right)|Enter|Meta.*|ContextMenu)$/;
let listening=null;
function setBind(id,code){
  const a=ACTIONS.find(x=>x.id===id); if(!a) return; const old=eff(a);
  const other=ACTIONS.find(x=>x.id!==id && eff(x)===code);
  if(other){ if(old===other.d) delete B[other.id]; else B[other.id]=old; if(B[other.id]===other.d) delete B[other.id]; }
  if(code===a.d) delete B[id]; else B[id]=code;
  store.set('ww_ui_binds',B); rebuildMap(); syncKeyLabels();
}
function syncKeyLabels(){
  const g=$('#ctrlGrid'); const key={run:'run',act:'interact',dig:'dig',build:'build',craft:'craft',inv:'inventory',map:'map',slam:'slam',lore:'lore'};
  if(g){ $$('.k',g).forEach(k=>{ const nx=k.nextElementSibling; if(!nx) return; const t=nx.textContent.toLowerCase(); for(const id in key){ if(t.indexOf(key[id])>=0){ const a=ACTIONS.find(x=>x.id===id); k.textContent=label(eff(a)); break; } } }); }
  const pk=$('#prompt .key'); if(pk){ const a=ACTIONS.find(x=>x.id==='act'); if(pk.textContent!==label(eff(a))&&!document.body.classList.contains('touch')) pk.textContent=label(eff(a)); }
}

/* ---------------------------------------------------------------- layers + focus */
const LAYERS=['#confirm.show','#levelup:not(.hidden)','#pdpick:not(.hidden)','#trade:not(.hidden)','#dyer.show','#board.show','#classpick.show','#coop','#pause:not(.hidden)','#stash:not(.hidden)','#lore:not(.hidden)','#loot:not(.hidden)','#mapmodal:not(.hidden)','#shop:not(.hidden)','#craft:not(.hidden)','#inv:not(.hidden)','#winScreen:not(.hidden)','#title:not(.hidden)'];
function shown(el){ if(!el||!el.getClientRects().length) return false; const cs=getComputedStyle(el); return cs.display!=='none'&&cs.visibility!=='hidden'; }
function topLayer(){ for(const s of LAYERS){ const el=$(s); if(el&&shown(el)) return el; } return null; }
const CLICKY='.btn,.cpcls,.cpg,.invtile:not(.empty),.ctile,.recipe,.lootrow,.pdslot:not(.dis),.bptab,.pdpickrow,.dyeswatch,.x,.btake,.charTile,.cbtn,.taddtile,.mapzoom button,#gear,#coopHud,#qmin,#nmin,#ctrlHdr';
function makeFocusable(root){ $$(CLICKY,root||document).forEach(el=>{ if(!el.hasAttribute('tabindex')&&el.tagName!=='BUTTON'){ el.setAttribute('tabindex','0'); if(!el.getAttribute('role')) el.setAttribute('role','button'); } }); }
const FOCUSABLE='button:not([disabled]),[tabindex="0"],input:not([disabled]):not([type=hidden]),select:not([disabled]),a[href]';
function focusables(layer){ return $$(FOCUSABLE,layer).filter(el=>shown(el)&&el.getClientRects().length&&!el.closest('[hidden]')); }
function clearVis(){ $$('.ww-focus').forEach(e=>e.classList.remove('ww-focus')); }
function setFocus(el,vis){ if(!el) return; clearVis(); try{ el.focus({preventScroll:false}); }catch(e){} if(vis) el.classList.add('ww-focus'); }
function isEditable(el){ return el&&(el.tagName==='INPUT'&&/^(text|search|email|number|password|url)$/.test(el.type)||el.tagName==='TEXTAREA'||el.isContentEditable); }
function nav(layer,dir){
  const list=focusables(layer); if(!list.length) return; let cur=document.activeElement; if(!layer.contains(cur)||!list.includes(cur)) cur=null;
  if(!cur){ setFocus(pickStart(list),true); return; }
  const r=cur.getBoundingClientRect(), cx=r.left+r.width/2, cy=r.top+r.height/2; let best=null,bs=1e12;
  for(const el of list){ if(el===cur) continue; const q=el.getBoundingClientRect(), x=q.left+q.width/2, y=q.top+q.height/2, dx=x-cx, dy=y-cy; let ok,prim,perp;
    if(dir==='right'){ ok=dx>Math.max(2,(q.width+r.width)*.0); prim=dx; perp=Math.abs(dy);} else if(dir==='left'){ ok=dx<-2; prim=-dx; perp=Math.abs(dy);} else if(dir==='down'){ ok=dy>2; prim=dy; perp=Math.abs(dx);} else { ok=dy<-2; prim=-dy; perp=Math.abs(dx); }
    if(!ok) continue; const s=prim+perp*2.2; if(s<bs){ bs=s; best=el; } }
  if(!best){ const i=list.indexOf(cur); best=(dir==='down'||dir==='right')?list[Math.min(list.length-1,i+1)]:list[Math.max(0,i-1)]; }
  setFocus(best,true);
}
function pickStart(list){ return list.find(e=>e.matches('.on,.sel,[aria-selected=true],#continueBtn,#newGameBtn,.cpstart,.lootall,.cyes'))||list.find(e=>!/^(INPUT|SELECT)$/.test(e.tagName)&&!e.classList.contains('x'))||list[0]; }
function trapTab(layer,back){ const list=focusables(layer); if(!list.length) return; const i=list.indexOf(document.activeElement); let n=back?i-1:i+1; if(i<0) n=back?list.length-1:0; if(n<0) n=list.length-1; if(n>=list.length) n=0; setFocus(list[n],true); }
function stepRange(el,dir){ const step=(+el.step||1)*(((+el.max)-(+el.min))>60?5:1); el.value=Math.max(+el.min,Math.min(+el.max,(+el.value)+dir*step)); el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); }

/* ---------------------------------------------------------------- keyboard capture */
function onKeyDown(e){
  if(synth.has(e)) return;
  if(listening){ e.preventDefault(); e.stopImmediatePropagation(); const btn=listening.btn, id=listening.id; if(e.code==='Escape'){ stopListen(); return; }
    if(RESERVED.test(e.code)||/^(Shift|Control|Alt)Right$/.test(e.code)&&false){ toastUI('That key is reserved - pick another.'); return; }
    setBind(id,e.code); stopListen(); renderBinds(); return; }
  const ae=document.activeElement;
  if(isEditable(ae)) return;
  // 1) rebinding translation
  if(MAP[e.code]){ e.preventDefault(); e.stopImmediatePropagation(); fire('keydown',MAP[e.code],e); return; }
  if(BLOCK.has(e.code)){ e.preventDefault(); e.stopImmediatePropagation(); return; }
  // 2) menu navigation (only while a menu layer is open)
  const layer=topLayer(); if(!layer) return;
  const dirs={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down'};
  if(dirs[e.code]){
    if(ae&&ae.tagName==='INPUT'&&ae.type==='range'&&(e.code==='ArrowLeft'||e.code==='ArrowRight')){ e.stopImmediatePropagation(); return; }
    if(ae&&ae.tagName==='SELECT'){ e.stopImmediatePropagation(); return; }
    e.preventDefault(); e.stopImmediatePropagation(); nav(layer,dirs[e.code]); return; }
  if(e.code==='Tab'){ e.preventDefault(); e.stopImmediatePropagation(); trapTab(layer,e.shiftKey); return; }
  if(e.code==='Enter'||e.code==='Space'){
    if(ae&&layer.contains(ae)){
      if(ae.tagName==='INPUT'&&(ae.type==='checkbox'||ae.type==='range')||ae.tagName==='SELECT'){ e.stopImmediatePropagation(); return; }
      e.preventDefault(); e.stopImmediatePropagation(); if(!e.repeat) ae.click(); return; }
    if(e.code==='Space'){ e.stopImmediatePropagation(); e.preventDefault(); return; } }
  if(e.code==='Escape') return;
}
function onKeyUp(e){
  if(synth.has(e)) return;
  if(listening) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  if(MAP[e.code]){ e.preventDefault(); e.stopImmediatePropagation(); fire('keyup',MAP[e.code],e); return; }
  if(BLOCK.has(e.code)){ e.preventDefault(); e.stopImmediatePropagation(); return; }
}
addEventListener('keydown',onKeyDown,true); addEventListener('keyup',onKeyUp,true);
addEventListener('pointerdown',()=>clearVis(),true);

/* ---------------------------------------------------------------- tooltips */
const tip=document.createElement('div'); tip.id='ww-tip'; tip.setAttribute('role','tooltip');
let tipT=0, tipFor=null;
function tipText(el){
  if(!el) return null; if(el.dataset&&el.dataset.tip) return {t:el.dataset.tip};
  if(el.hasAttribute&&el.hasAttribute('title')&&el.getAttribute('title')){ el.dataset.tip=el.getAttribute('title'); el.removeAttribute('title'); return {t:el.dataset.tip}; }
  if(el.matches('.ctile')){ const n=$('.cn',el),c=$('.cc',el),note=$('.cnote',el); if(n) return {h:n.textContent,t:[c&&c.textContent,note&&note.textContent].filter(Boolean).join('\n')}; }
  if(el.matches('.invtile:not(.empty)')){ const n=$('.tn',el); if(n&&n.textContent) return {h:n.textContent,t:el.classList.contains('eatable')?'Click to eat':(el.classList.contains('gear')?'Drag onto a gear slot to equip':'')}; }
  if(el.matches('#invbar .slot:not(.empty)')){ const k=$('.sk',el); return {h:el.textContent.replace(/\s+/g,' ').trim().slice(0,28),t:k?'Hotkey '+k.textContent:''}; }
  if(el.matches('.pdslot')){ const l=$('.pdl',el); return {h:l?l.textContent:'Slot',t:el.classList.contains('dis')?'Locked by your other gear':'Click to change'}; }
  return null; }
function showTip(el){ const d=tipText(el); if(!d||!(d.h||d.t)){ hideTip(); return; } tip.innerHTML=''; if(d.h){ const b=document.createElement('b'); b.textContent=d.h; tip.appendChild(b); } if(d.t){ tip.appendChild(document.createTextNode(d.t)); }
  tip.classList.add('on'); const r=el.getBoundingClientRect(), tw=tip.offsetWidth, th=tip.offsetHeight; let x=r.left+r.width/2-tw/2, y=r.top-th-8; if(y<4) y=r.bottom+8; x=Math.max(6,Math.min(innerWidth-tw-6,x)); y=Math.max(4,Math.min(innerHeight-th-4,y)); tip.style.left=x+'px'; tip.style.top=y+'px'; tipFor=el; }
function hideTip(){ clearTimeout(tipT); tip.classList.remove('on'); tipFor=null; }
const TIPSEL='[title],[data-tip],.ctile,.invtile,#invbar .slot,.pdslot';
document.addEventListener('pointerover',e=>{ if(e.pointerType==='touch') return; const el=e.target.closest&&e.target.closest(TIPSEL); if(!el){ hideTip(); return; } if(el===tipFor) return; clearTimeout(tipT); tipT=setTimeout(()=>showTip(el),260); },true);
document.addEventListener('pointerout',e=>{ if(e.relatedTarget&&tipFor&&tipFor.contains(e.relatedTarget)) return; hideTip(); },true);
document.addEventListener('pointerdown',hideTip,true); document.addEventListener('wheel',hideTip,{passive:true,capture:true});
document.addEventListener('focusin',e=>{ const el=e.target.closest&&e.target.closest(TIPSEL); if(el&&el.classList.contains('ww-focus')) showTip(el); else if(!el) hideTip(); },true);

/* ---------------------------------------------------------------- settings: tabs, binds, interface */
function mk(tag,cls,html){ const e=document.createElement(tag); if(cls) e.className=cls; if(html!=null) e.innerHTML=html; return e; }
function toastUI(msg){ const box=$('#toasts'); if(!box) return; const t=mk('div','toast'); t.textContent=msg; box.appendChild(t); setTimeout(()=>t.remove(),2400); }
function valSpan(inp,fmt){ let s=inp.parentElement&&$('.ww-val',inp.parentElement); if(!s){ s=mk('span','ww-val'); inp.insertAdjacentElement('afterend',s); } const up=()=>{ s.textContent=fmt(+inp.value); }; inp.addEventListener('input',up); up(); }
function rowRange(id,text,min,max,val,fmt,onin){ const l=mk('label','prow'); l.innerHTML=`${text} <input id="${id}" type="range" min="${min}" max="${max}" value="${val}">`; const inp=$('input',l); valSpan(inp,fmt); inp.addEventListener('input',()=>onin(+inp.value)); return l; }
function rowCheck(id,text,on,onch){ const l=mk('label','prow'); l.innerHTML=`${text} <input id="${id}" type="checkbox" ${on?'checked':''}>`; $('input',l).addEventListener('change',e=>onch(e.target.checked)); return l; }
let bindBox=null;
function stopListen(){ if(listening){ listening.btn.classList.remove('listening'); listening=null; } }
function renderBinds(){ if(!bindBox||!bindBox.isConnected) return; bindBox.innerHTML='';
  for(const a of ACTIONS){ const row=mk('div','ww-bind'); const nm=mk('span','ww-bn'); nm.textContent=a.n; const kb=mk('button','ww-key'+(B[a.id]?' changed':'')); kb.type='button'; kb.textContent=label(eff(a)); kb.setAttribute('aria-label',a.n+' key: '+label(eff(a))+'. Press to change.');
    kb.onclick=()=>{ stopListen(); listening={id:a.id,btn:kb}; kb.classList.add('listening'); kb.textContent='press a key...'; };
    row.appendChild(nm); row.appendChild(kb); if(B[a.id]){ const rs=mk('button','ww-rs','&#8634;'); rs.type='button'; rs.title='Reset to '+label(a.d); rs.setAttribute('aria-label','Reset '+a.n); rs.onclick=()=>{ delete B[a.id]; store.set('ww_ui_binds',B); rebuildMap(); syncKeyLabels(); renderBinds(); }; row.appendChild(rs); } bindBox.appendChild(row); }
  const ra=mk('button','ww-resetall','Reset all keys to default'); ra.type='button'; ra.onclick=()=>{ B={}; store.set('ww_ui_binds',B); rebuildMap(); syncKeyLabels(); renderBinds(); toastUI('Keys reset to default.'); }; bindBox.appendChild(ra); }
function augmentSettings(card){
  if(!card||card.dataset.ww) return; card.dataset.ww='1';
  const h2=$('h2',card); const kids=Array.from(card.children); const startIx=kids.indexOf(h2)+1; let endIx=kids.findIndex((k,i)=>i>=startIx&&k.matches('.btn')); if(endIx<0) endIx=kids.length;
  const moved=kids.slice(startIx,endIx);
  const tabs=mk('div','ww-tabs'); tabs.setAttribute('role','tablist');
  const defs=[['game','Game'],['controls','Controls'],['ui','Interface']]; const panels={};
  for(const [id,name] of defs){ const t=mk('button','ww-tab'); t.type='button'; t.textContent=name; t.setAttribute('role','tab'); t.dataset.tab=id; tabs.appendChild(t); const p=mk('div','ww-panel'); p.setAttribute('role','tabpanel'); p.dataset.panel=id; panels[id]=p; }
  moved.forEach(n=>panels.game.appendChild(n));
  $$('input[type=range]',panels.game).forEach(inp=>{ const f=inp.id==='sensSlider'?(v=>(v/100).toFixed(2)+'x'):(v=>v+'%'); valSpan(inp,f); });
  // controls
  panels.controls.appendChild(mk('div','ww-note','Click a key, then press the new one. Swapping with another action is automatic. Esc cancels.'));
  panels.controls.appendChild(mk('div','ww-sect','Keyboard')); bindBox=mk('div'); panels.controls.appendChild(bindBox); renderBinds();
  panels.controls.appendChild(mk('div','ww-sect','Mouse'));
  panels.controls.appendChild(mk('div','ww-pad','<b>LMB</b> attack &nbsp; <b>RMB</b> block / drag camera &nbsp; <b>Wheel</b> zoom'));
  panels.controls.appendChild(mk('div','ww-sect','Gamepad'));
  panels.controls.appendChild(mk('div','ww-pad','<b>L-stick</b> move &nbsp; <b>R-stick</b> camera &nbsp; <b>A</b> interact &nbsp; <b>B</b> jump &nbsp; <b>X</b> craft &nbsp; <b>Y</b> shop &nbsp; <b>LB / RB</b> hotbar &nbsp; <b>Start</b> pause'));
  panels.controls.appendChild(mk('div','ww-pad','In menus: <b>D-pad</b> or <b>L-stick</b> move focus &nbsp; <b>A</b> select &nbsp; <b>B</b> back &nbsp; <b>LB / RB</b> switch tab'));
  panels.controls.appendChild(mk('div','ww-sect','Touch'));
  panels.controls.appendChild(mk('div','ww-pad','Left pad moves, right buttons run / jump / attack. Drag the screen to look.'));
  // interface
  const u=panels.ui;
  u.appendChild(mk('div','ww-sect','Size'));
  u.appendChild(rowRange('wwUiScale','UI scale',70,150,Math.round(P.ui*100),v=>v+'%',v=>{ P.ui=v/100; savePrefs(); }));
  u.appendChild(rowRange('wwTextScale','Text size',85,140,Math.round(P.text*100),v=>v+'%',v=>{ P.text=v/100; savePrefs(); }));
  u.appendChild(rowRange('wwHudOp','HUD opacity',50,100,Math.round(P.hud*100),v=>v+'%',v=>{ P.hud=v/100; savePrefs(); }));
  u.appendChild(mk('div','ww-sect','Accessibility'));
  u.appendChild(rowCheck('wwHc','High contrast panels',P.hc,v=>{ P.hc=v; savePrefs(); }));
  u.appendChild(rowCheck('wwCb','Colour-blind safe bars',P.cb,v=>{ P.cb=v; savePrefs(); }));
  u.appendChild(rowCheck('wwRm','Reduce UI motion',P.reduce||mqReduce.matches,v=>{ P.reduce=v; savePrefs(); }));
  u.appendChild(mk('div','ww-sect','HUD'));
  u.appendChild(rowCheck('wwFps','Show FPS counter',!P.nofps,v=>{ P.nofps=!v; savePrefs(); }));
  u.appendChild(rowCheck('wwHelp','Show controls card',!P.nohelp,v=>{ P.nohelp=!v; savePrefs(); }));
  const rst=mk('button','ww-resetall','Reset interface settings'); rst.type='button'; rst.onclick=()=>{ P=Object.assign({},DEF); savePrefs(); const set=(id,v)=>{ const i=$('#'+id,u); if(!i) return; if(i.type==='checkbox') i.checked=v; else i.value=v; i.dispatchEvent(new Event('input',{bubbles:true})); }; set('wwUiScale',100); set('wwTextScale',100); set('wwHudOp',94); set('wwHc',false); set('wwCb',false); set('wwRm',mqReduce.matches); set('wwFps',true); set('wwHelp',true); P=Object.assign({},DEF); savePrefs(); toastUI('Interface settings reset.'); }; u.appendChild(rst);
  card.insertBefore(tabs,card.children[startIx]); let ix=startIx+1; for(const [id] of defs){ card.insertBefore(panels[id],card.children[ix++]); }
  function sel(id){ for(const t of $$('.ww-tab',tabs)){ const on=t.dataset.tab===id; t.setAttribute('aria-selected',on?'true':'false'); t.tabIndex=on?0:-1; } for(const k in panels) panels[k].hidden=(k!==id); stopListen(); }
  tabs.addEventListener('click',e=>{ const t=e.target.closest('.ww-tab'); if(t) sel(t.dataset.tab); }); sel('game'); renderBinds();
}
new MutationObserver(()=>{ const c=$('#pause .pcard'); if(c) augmentSettings(c); }).observe($('#pause')||document.body,{childList:true,subtree:!$('#pause')});

/* ---------------------------------------------------------------- loading screen */
const TIPS=['Press E near anything glowing to interact: chop, mine, talk, open.','Press C to craft and I for your inventory. Drag gear onto your paper-doll to equip.','If you faint you lose 10% of the coin you carry. Bank coin in the home Stash to keep it safe.','Night brings monsters. Sleep in your bed, or stay close to the lantern light.','Press M to open the map and click the minimap to enlarge it.','Hold Shift to run, tap Space twice to flip. Right-click blocks with a shield.','Press G to dig, V to build. Your blocks are saved with your world.','Neighbours post requests. Fulfil three and they become friends.'];
function setupLoading(){ const L=$('#loading'); if(!L||L.dataset.ww) return; L.dataset.ww='1'; const bar=$('#lbar',L); const logo=mk('div','ww-logo'); logo.textContent='Wanderwild'; const msg=mk('div','ww-msg'); msg.textContent='Building the neighbourhood...'; const pct=mk('div','ww-pct'); pct.textContent='0%'; const tp=mk('div','ww-tip'); let i=Math.floor(Math.random()*TIPS.length);
  const showTip2=()=>{ tp.innerHTML='<b>TIP</b>'; tp.appendChild(document.createTextNode(TIPS[i%TIPS.length])); i++; };
  while(L.firstChild&&L.firstChild!==bar) L.removeChild(L.firstChild);
  L.insertBefore(logo,bar); L.insertBefore(msg,bar); L.appendChild(pct); L.appendChild(tp); L.setAttribute('role','status'); showTip2();
  const iv=setInterval(()=>{ if(L.classList.contains('hidden')||!L.isConnected){ clearInterval(iv); return; } showTip2(); },4200);
  const fill=$('#lfill',L); if(fill) new MutationObserver(()=>{ pct.textContent=(fill.style.width||'0%'); }).observe(fill,{attributes:true,attributeFilter:['style']}); }
setupLoading();

/* ---------------------------------------------------------------- title: continue summary, hints */
function ago(ts){ const s=Math.max(0,(Date.now()-ts)/1000); if(s<90) return 'just now'; if(s<5400) return Math.round(s/60)+' min ago'; if(s<129600) return Math.round(s/3600)+' h ago'; return Math.round(s/86400)+' days ago'; }
function titleMeta(){ const c=$('#continueBtn'); if(!c||c.style.display==='none') return; let m=$('.ww-savemeta',c); if(!m){ m=mk('span','ww-savemeta'); c.appendChild(m); }
  try{ const s=JSON.parse(localStorage.getItem('ww2_save')||'null'); if(s){ const bits=[]; if(s.day) bits.push('Day '+s.day); if(s.level) bits.push('Level '+s.level); if(s.savedAt) bits.push('saved '+ago(s.savedAt)); m.textContent=bits.join('  ·  '); } }catch(e){} }
function setupTitle(){ const card=$('#title .card'); if(!card||$('.ww-navhint',card)) return; card.appendChild(mk('div','ww-navhint','<kbd>&#8592;&#8593;&#8595;&#8594;</kbd> / D-pad move &nbsp; <kbd>Enter</kbd> / A select &nbsp; <kbd>Esc</kbd> / B back')); }
setupTitle();

/* ---------------------------------------------------------------- HUD extras */
const clock=mk('div'); clock.id='ww-clock'; clock.setAttribute('aria-hidden','true'); clock.innerHTML='<span class="ic"></span><span class="d"></span><span class="tm"></span>'; document.body.appendChild(clock);
const vig=mk('div'); vig.id='ww-vig'; document.body.appendChild(vig);
const faint=mk('div'); faint.id='ww-faint'; faint.setAttribute('role','alert'); faint.innerHTML='<h2>You fainted</h2><p></p><small>You wake safe at home.</small>'; document.body.appendChild(faint); document.body.appendChild(tip);
let faintT=0;
function showFaint(txt){ $('p',faint).textContent=txt.replace(/^[^A-Za-z]*You fainted[!\s—-]*/i,'').replace(/\s*\(You lose.*$/,'').replace(/\s*Only coin is lost.*$/,'')||'Your pack is safe.'; faint.classList.add('on'); clearTimeout(faintT); faintT=setTimeout(()=>faint.classList.remove('on'),3400); }
const tb=$('#toasts'); if(tb){ tb.setAttribute('role','status'); tb.setAttribute('aria-live','polite'); new MutationObserver(ms=>{ for(const m of ms) for(const n of m.addedNodes){ if(n.nodeType===1&&/You fainted/.test(n.textContent||'')) showFaint(n.textContent); } }).observe(tb,{childList:true}); }
function tickHud(){
  const st=W(); const body=document.body; applyPrefs();
  if(st){ const run=!!st.running; clock.style.display=run?'':'none';
    if(run){ const h=(((st.tod||0)%1)*24), hh=Math.floor(h), mm=Math.floor((h-hh)*60/10)*10; const day=Math.sin((st.tod||0)*Math.PI*2-Math.PI/2)>0; clock.classList.toggle('night',!day); $('.ic',clock).textContent=day?'☀️':'🌙'; $('.d',clock).textContent='Day '+(st.day||1); $('.tm',clock).textContent=String(hh).padStart(2,'0')+':'+String(mm).padStart(2,'0'); }
    const low=run&&st.hpMax>0&&st.hp>0&&st.hp/st.hpMax<0.3; body.classList.toggle('ww-lowhp',!!low); }
  syncKeyLabels(); titleMeta(); setupLoading();
  const L=topLayer(); body.classList.toggle('ww-menu-open',!!L);
  if(L!==curLayer){ if(!L&&curLayer){ const ae=document.activeElement; if(ae&&ae!==body&&!isEditable(ae)){ ae.blur(); } clearVis(); hideTip(); stopListen(); }
    curLayer=L; if(L){ makeFocusable(L); const list=focusables(L); if(list.length&&!L.contains(document.activeElement)){ try{ pickStart(list).focus({preventScroll:true}); }catch(e){} } } }
}
let curLayer=null;
setInterval(tickHud,350);
new MutationObserver(()=>{ clearTimeout(mo); mo=setTimeout(()=>makeFocusable(),120); }).observe(document.body,{childList:true,subtree:true}); let mo=0;
makeFocusable();

/* ---------------------------------------------------------------- gamepad (menus + hotbar cycling) */
const gpPrev={}, gpHeld={}; let gpActive=false;
function gpEdge(gp,i){ const p=!!(gp.buttons[i]&&gp.buttons[i].pressed), was=gpPrev[i]; gpPrev[i]=p; return p&&!was; }
function gpRepeat(key,on,now){ if(!on){ gpHeld[key]=0; return false; } if(!gpHeld[key]){ gpHeld[key]=now+380; return true; } if(now>=gpHeld[key]){ gpHeld[key]=now+140; return true; } return false; }
function hotbarStep(dir){ const slots=$$('#invbar .slot'); if(slots.length<3) return; let cur=slots.findIndex(s=>s.classList.contains('sel')); if(cur<1) cur=1; let n=cur+dir; if(n>=slots.length) n=1; if(n<1) n=slots.length-1; const d=(n+1)%10; fire('keydown','Digit'+d); fire('keyup','Digit'+d); }
setInterval(()=>{
  let pads; try{ pads=navigator.getGamepads&&navigator.getGamepads(); }catch(e){ return; } const gp=pads&&Array.from(pads).find(Boolean); if(!gp) return; const now=performance.now();
  const L=topLayer(); const ax=gp.axes[0]||0, ay=gp.axes[1]||0;
  const left=(gp.buttons[14]&&gp.buttons[14].pressed)||ax<-.6, right=(gp.buttons[15]&&gp.buttons[15].pressed)||ax>.6, up=(gp.buttons[12]&&gp.buttons[12].pressed)||ay<-.6, down=(gp.buttons[13]&&gp.buttons[13].pressed)||ay>.6;
  const a=gpEdge(gp,0), b=gpEdge(gp,1), lb=gpEdge(gp,4), rb=gpEdge(gp,5), st=gpEdge(gp,9);
  if(L){
    const ae=document.activeElement;
    for(const [k,on] of [['l',left],['r',right],['u',up],['d',down]]){ if(gpRepeat(k,on,now)){ const dir={l:'left',r:'right',u:'up',d:'down'}[k]; if(ae&&ae.tagName==='INPUT'&&ae.type==='range'&&(k==='l'||k==='r')) stepRange(ae,k==='l'?-1:1); else nav(L,dir); } }
    if(a){ const f=document.activeElement; if(f&&L.contains(f)&&f!==document.body){ if(f.type==='checkbox') f.click(); else f.click(); } }
    if(b||st){ fire('keydown','Escape'); fire('keyup','Escape'); }
    if(lb||rb){ const tabs=$$('.ww-tab,.bptab',L).filter(shown); if(tabs.length>1){ let i=tabs.findIndex(t=>t.getAttribute('aria-selected')==='true'||t.classList.contains('on')); if(i<0) i=0; const n=(i+(rb?1:-1)+tabs.length)%tabs.length; tabs[n].click(); setFocus(tabs[n],true); } }
  } else if(W()&&W().running){
    if(lb) hotbarStep(-1); if(rb) hotbarStep(1);
    if(st){ fire('keydown','Escape'); fire('keyup','Escape'); }
  }
},70);

/* ---------------------------------------------------------------- init */
function init(){ applyPrefs(); syncKeyLabels(); mqReduce.addEventListener&&mqReduce.addEventListener('change',applyPrefs); }
if(document.body) init(); else document.addEventListener('DOMContentLoaded',init);
window.__WWUI__.api={prefs:()=>P,binds:()=>B,setBind,layer:topLayer,focusables};
})();
