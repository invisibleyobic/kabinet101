'use strict';
const $ = (sel,root=document)=>root.querySelector(sel);
const all = (sel,root=document)=>[...root.querySelectorAll(sel)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const root=document.documentElement;
const themePicker=$('#theme');
function displayTheme(mode){
  root.dataset.theme=mode;
  $('meta[name="theme-color"]').content=mode==='light'?'#f6f4ef':'#0a0a0a';
  choice(themePicker,mode==='light'?0:1);
}
displayTheme(root.dataset.theme);
for(const btn of all('button',themePicker)){
  btn.onclick=()=>{
    const mode=btn.dataset.mode;
    try{localStorage.setItem('k101-theme',mode)}catch{}
    const url=new URL(location.href);
    if(url.searchParams.has('theme')){
      url.searchParams.delete('theme');
      history.replaceState(history.state,'',url);
    }
    if(mode===root.dataset.theme)return;
    if(!document.startViewTransition||reduced.matches){
      displayTheme(mode);
      return;
    }
    const r=btn.getBoundingClientRect();
    const x=r.left+r.width/2,y=r.top+r.height/2;
    const radius=Math.hypot(Math.max(innerWidth-x,x),Math.max(innerHeight-y,y));
    const transition=document.startViewTransition(()=>displayTheme(mode));
    transition.ready.then(()=>{
      root.animate({clipPath:[0,radius].map(rad=>'circle('+rad+'px at '+x+'px '+y+'px)')},
        {duration:560,easing:'cubic-bezier(.23,.7,.21,1)',pseudoElement:'::view-transition-new(root)'});
    }).catch(()=>{}); // A second click may skip the first transition.
  };
}
function el(tag,cls,text){
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(text)n.textContent=text;
  return n;
}
function img(src,alt=''){
  const i=el('img');i.src=src;i.alt=alt;return i;
}
function icon(id,cls=''){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use=document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href','#'+id);svg.append(use);
  if(cls)svg.setAttribute('class',cls);
  svg.setAttribute('aria-hidden','true');
  return svg;
}
function button(label,cls,fn){
  const b=el('button',cls,label);b.onclick=fn;return b;
}
function link(label,url,cls='source'){
  let dest;
  try{dest=new URL(url)}catch{return el('span','muted','Ссылка недоступна')}
  if(!['https://t.me','https://www.instagram.com','https://instagram.com'].includes(dest.origin)||dest.username||dest.password)
    return el('span','muted','Ссылка недоступна');
  const a=el('a',cls,label.replace(/Instagram(?!\*)/gi,'Instagram*'));
  a.target='_blank';a.rel='noopener noreferrer';a.href=url;a.append(icon('arrow'));return a;
}
function choice(parent,index){
  all('button',parent).forEach((b,i)=>b.setAttribute('aria-pressed',String(index===i)));
}
const format=(date,opts)=>new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',...opts}).format(new Date(date));
const nightDate=day=>format(day,{day:'numeric',month:'long'});
function clock(){$('#time').textContent=format(Date.now(),{hour:'2-digit',minute:'2-digit',second:'2-digit'})}
clock();setInterval(clock,1000);

function menu(open){
  $('#menu').setAttribute('aria-expanded',String(open));$('#nav').classList.toggle('open',open);
}
$('#menu').onclick=()=>menu(!$('#nav').classList.contains('open'));
document.addEventListener('click',e=>{if(!e.target.closest('#menu'))menu(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape')menu(false)});

function swipe(node,cb){
  let start;
  node.addEventListener('touchstart',e=>{start=e.touches.length===1?e.touches[0]:null},{passive:true});
  node.addEventListener('touchend',e=>{
    if(!start)return;
    const {clientX:x,clientY:y}=e.changedTouches[0];
    if(Math.abs(x-start.clientX)>55 && Math.abs(x-start.clientX)>1.5*Math.abs(y-start.clientY))cb(x<start.clientX?1:-1);
    start=null;
  });
}
const motion=()=>window.gsap&&!reduced.matches;
function reveal(node){
  if(motion()){
    gsap.fromTo(node,{y:6,opacity:.5},{y:0,opacity:1,duration:.23,ease:'power2.out',overwrite:true,clearProps:'opacity,transform'});
    return;
  }
  if(!reduced.matches)node.animate([{opacity:.1,transform:'translateY(9px)'},{opacity:1,transform:'translateY(0)'}],{duration:430,easing:'ease-out'});
}
function photograph(parent,file,name){
  const picture=el('img');
  picture.alt=name;
  parent.pending=picture;
  if($('img:last-child',parent).src.endsWith('/'+file))return;
  picture.onload=()=>{
    if(parent.pending!==picture)return;
    const previous=all('img',parent);
    if(motion()){
      gsap.killTweensOf(previous);
      previous.slice(0,-1).forEach(n=>n.remove());
      previous.at(-1).style.opacity=1;
      parent.append(picture);
      gsap.fromTo(picture,{opacity:0},{opacity:1,duration:.38,ease:'power2.out',
        onComplete:()=>previous.forEach(n=>n.remove())});
      return;
    }
    const removePrevious=()=>previous.forEach(n=>n.remove());
    parent.append(picture);
    if(reduced.matches){removePrevious();return}
    const fade=picture.animate([{opacity:0,filter:'blur(8px)'},{opacity:1,filter:'blur(0)'}],{duration:800,easing:'cubic-bezier(.2,.8,.25,1)'});
    fade.onfinish=removePrevious;
  };
  picture.src=file;
}
const slides=[['r10','Красная лестница и танцпол'],['y00','Ночь в К101'],['r09','Вид с балкона'],['y05','Первый ряд']];
let slide=0;
function changeSlide(dir){
  slide=(slide+dir+slides.length)%slides.length;
  photograph($('#cover'),'venue/'+slides[slide][0]+'.webp',slides[slide][1]);
  $('#slideNo').textContent='0'+(slide+1)+' / 04';
}
$('#back').onclick=()=>changeSlide(-1);
$('#forward').onclick=()=>changeSlide(1);
swipe($('.hero'),changeSlide);
document.addEventListener('pointermove',e=>{
  if(reduced.matches||e.pointerType!=='mouse')return;
  const glass=e.target.closest('.glass');
  if(glass){
    const r=glass.getBoundingClientRect();
    glass.style.setProperty('--px',e.clientX-r.x+'px');glass.style.setProperty('--py',e.clientY-r.y+'px');
  }
  if(e.target.closest('.hero')){
    const photo=$('#cover img:last-child');
    photo.style.translate=(.5-e.clientX/innerWidth)*1.7+'% '+(.5-e.clientY/innerHeight)*1.6+'%';
  }
});
const dialog=$('#detail'), article=$('article');
// Capture before showModal() transfers focus, including taps on mobile Safari.
let originBox;
document.addEventListener('click',event=>{
  originBox=event.target.closest('button,a')?.getBoundingClientRect();
  setTimeout(()=>{originBox=null},0);
},true);
function animateDialog(source,body){
  if(!motion())return;
  const r=dialog.getBoundingClientRect();
  const dx=source?source.x+source.width/2-r.x-r.width/2:0;
  const dy=source?source.y+source.height/2-r.y-r.height/2:20;
  gsap.fromTo(dialog,{x:dx*.12,y:dy*.12,opacity:.45,scale:.94},
    {x:0,y:0,scale:1,opacity:1,overwrite:true,duration:.29,ease:'power3.out',clearProps:'transform,opacity'});
  const parts=all(':scope > h2,:scope > .lineup,:scope > .pass-face,:scope > .btn',body);
  if(parts.length)gsap.from(parts,{y:9,opacity:.35,stagger:.042,duration:.26,ease:'power2.out',clearProps:'transform,opacity'});
}
function modal(cls,title,kicker){
  $('video',article)?.pause();
  article.replaceChildren();
  dialog.className=cls;
  const body=el('div'), h=el('h2','',title);
  h.id='dialog-title';
  if(kicker)body.append(el('span','mono',kicker));
  body.append(h);article.append(body);
  if(!dialog.open){
    const source=originBox;
    dialog.showModal();
    queueMicrotask(()=>{if(dialog.open&&body.isConnected)animateDialog(source,body)});
  }
  dialog.scrollTop=0;
  return body;
}
dialog.onclick=e=>{if(e.target===dialog)dialog.close()};
dialog.onclose=()=>{
  if(dialog.open)return;
  window.gsap?.killTweensOf(dialog);
  dialog.style.removeProperty('opacity');dialog.style.removeProperty('transform');
  $('video',article)?.pause();article.replaceChildren();
};
function explainSources(box){
  if($('a[href*="instagram.com"]',box))box.append(el('p','legal',$('#instagram-note').textContent));
}
let data, past, expanded=false, allNights=false, archived=0;
function showEvent(post){
  const ended=Date.parse(post.end)<=Date.now();
  const box=modal('event-info',post.name,[ended?'Архив':'Афиша',post.label,post.day.slice(0,4),post.clock].filter(Boolean).join(' · '));
  if(post.photo)article.prepend(img(post.photo,'Афиша '+post.name));
  if(post.artists)box.append(el('p','lineup',post.artists.split(', ').join(' / ')));
  const night=data.nights.findIndex(n=>n.event===post.key);
  if(night!==-1)box.append(button('▶  Смотреть видео с вечеринки','btn',()=>play(night)));
  if(post.body)box.append(el('p','',post.body));
  const seen=new Set();
  for(const s of post.sources){
    box.append(link((seen.has(s.source)?'Об артисте · ':'Оригинал · ')+s.source,s.url));seen.add(s.source);
  }
  explainSources(box);
}
function renderEvents(){
  const target=$('#cards');
  target.replaceChildren();choice($('#events .tabs'),past?1:0);
  const now=Date.now();
  archived=data.events.filter(e=>Date.parse(e.end)<=now).length;
  const list=data.events.filter(e=>(Date.parse(e.end)<=now)===past);
  if(!past)list.reverse();
  $('#more').hidden=!past||list.length<=6;
  $('#more').textContent=expanded?'Свернуть ↑':'Весь архив ('+list.length+') ↓';
  for(const [i,post] of list.slice(0,past&&!expanded?6:list.length).entries()){
    const b=button('','event',()=>showEvent(post));
    b.style.animationDelay=i*45+'ms';
    const art=el('span','art');
    art.append(img(post.photo||'assets/logo.svg'));
    const cue=el('span','poster-cue glass','Открыть');
    cue.setAttribute('aria-hidden','true');cue.append(icon('arrow'));
    art.append(cue);
    b.setAttribute('aria-haspopup','dialog');
    const name=el('strong','',post.name);name.append(icon('arrow'));
    b.append(art,el('span','meta',[post.label,post.clock].filter(Boolean).join('  /  ')),name);target.append(b);
  }
  if(!list.length){
    const box=el('div','empty');
    box.append(el('p','',past?'В архиве пока нет событий.':'Следующую дату ещё не объявили.'),link('Анонсы в Telegram','https://t.me/KABINETlOl','glass btn'));
    target.append(box);
  }
}
$('#soon').onclick=()=>{past=false;renderEvents()};
$('#past').onclick=()=>{past=true;renderEvents()};
$('#more').onclick=()=>{expanded=!expanded;renderEvents();if(!expanded)$('#events').scrollIntoView()};

const covers={'2026-12-12':'media/1122.webp','2026-12-11':'media/clip-1120.webp','2026-12-05':'media/clip-1110.webp','2026-12-04':'media/clip-1105.webp'};
function eventFor(n){return data.events.find(e=>e.key===n.event)}
function clipFor(id){return data.feed.find(p=>p.id===id)}
// Play one short, silent preview only when a pointer pauses on the card.
let stopPreview=()=>{};
function teaser(card,thumb,post){
  card.setAttribute('aria-haspopup','dialog');
  card.addEventListener('pointerenter',e=>{
    if(e.pointerType!=='mouse'||reduced.matches||navigator.connection?.saveData)return;
    stopPreview();
    const clip=el('video','preview '+post.kind);
    clip.muted=true;clip.playsInline=true;clip.setAttribute('aria-hidden','true');
    let timer=setTimeout(()=>{
      clip.src=post.video;
      thumb.prepend(clip);
      clip.onplaying=()=>{
        clip.classList.add('playing');
        timer=setTimeout(stop,3500);
      };
      clip.play().catch(stop);
    },350);
    function stop(){
      clearTimeout(timer);clip.onplaying=null;
      if(clip.isConnected){
        clip.pause();clip.remove();clip.removeAttribute('src');clip.load();
      }
    }
    stopPreview=stop;
  });
  card.addEventListener('pointerleave',()=>stopPreview());
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopPreview()});
$('#next-night').onclick=()=>{
  const stream=$('#stream'),cards=all('.night',stream);
  const atEnd=stream.scrollLeft+stream.clientWidth>=stream.scrollWidth-2;
  const next=atEnd?cards[0]:cards.find(c=>c.getBoundingClientRect().left>stream.getBoundingClientRect().left+10);
  if(next)stream.scrollBy({left:next.getBoundingClientRect().left-stream.getBoundingClientRect().left,behavior:reduced.matches?'instant':'smooth'});
};
function renderNights(){
  stopPreview();
  const stream=$('#stream');stream.replaceChildren();
  const count=data.nights.reduce((n,night)=>n+night.clips.length,0);
  $('#total').textContent=count+' видео';
  $('#next-night').hidden=data.nights.length<2;
  $('#watch').hidden=!count;
  $('#all-nights').hidden=data.nights.length<=4;
  $('#all-nights').textContent=allNights?'Свернуть ↑':'Все ночи ↓';
  for(const [i,night] of data.nights.slice(0,allNights?data.nights.length:4).entries()){
    const b=button('','night',()=>play(i));
    const thumb=el('span','still'), playButton=el('span','circle glass');
    playButton.append(icon('play'));
    const cover=img(covers[night.day]||clipFor(night.clips[0]).photo||'venue/r10.webp');
    thumb.append(cover,playButton,el('span','mono',night.clips.length+' видео'));
    const name=eventFor(night)?.name||'Ночь в К101';
    b.append(thumb,el('strong','',name),el('span','meta','Ночь на '+nightDate(new Date(Date.parse(night.day)+86400000))));
    teaser(b,thumb,clipFor(night.clips[0]));
    stream.append(b);
  }
  if(!count)stream.append(el('p','muted','Пока нет видео с вечеринок.'));
}
$('#all-nights').onclick=()=>{allNights=!allNights;renderNights()};
$('#watch').onclick=()=>{
  // Open on a wide shot of the dance floor until the next video report.
  const featured=data.nights.findIndex(n=>n.clips[0]==='1110');
  play(featured>=0 && data.nights[0].clips[0]==='1122'?featured:0);
};
let moveClip;
function play(index,start=0){
  stopPreview();
  if(!data?.nights.length)return;
  const list=data.nights.flatMap(n=>n.clips.map(id=>({night:n,post:clipFor(id)})));
  let pos=list.findIndex(x=>x.night===data.nights[index])+start;
  function render(){
    const {night,post}=list[pos];
    const artist=post.body?.trim();
    const label=artist && eventFor(night)?.artists?.toUpperCase().includes(artist.toUpperCase()) ? artist : 'С танцпола';
    const box=modal('player',eventFor(night)?.name||'К101');
    const video=el('video',post.kind);
    video.controls=true;video.playsInline=true;video.preload='metadata';
    video.onloadedmetadata=()=>{
      video.classList.toggle('wide',video.videoWidth>video.videoHeight);
    };
    video.src=post.video;if(post.photo)video.poster=post.photo;
    video.setAttribute('aria-label',label);
    const controls=el('div','controls'), info=el('div'), nav=el('div','slides');
    info.append($('#dialog-title'),el('span','meta',label+' · '+format(post.date,{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})));
    const line=el('div','progress');
    list.forEach((_,i)=>{
      const b=button('',i===pos?'active':i<pos?'seen':'',()=>{pos=i;render()});
      b.setAttribute('aria-label','Видео '+(i+1));line.append(b);
    });
    for(const dir of [-1,1]){
      const b=button('','circle glass',()=>moveClip(dir));
      b.setAttribute('aria-label',dir<0?'Предыдущее видео':'Следующее видео');b.append(icon('next',dir<0?'rev':''));nav.append(b);
    }
    controls.append(info,nav);box.append(line,controls);article.prepend(video);
    video.onended=()=>{if(pos<list.length-1)moveClip(1)};
    video.onerror=()=>{if(video.isConnected)box.append(link('Видео недоступно · Оригинал в Telegram',post.url))};
    video.play().catch(()=>{});
  }
  moveClip=dir=>{pos=(pos+dir+list.length)%list.length;render()};
  render();
}
dialog.addEventListener('keydown',e=>{
  if(!dialog.classList.contains('player')||e.target.tagName==='VIDEO')return;
  if(e.key==='ArrowRight')moveClip(1);
  if(e.key==='ArrowLeft')moveClip(-1);
});
swipe(article,dir=>{if(dialog.classList.contains('player'))moveClip(dir)});
function renderArtists(){
  const artists=new Map();
  for(const event of data.events){
    for(const name of (event.artists||'').split(',').map(x=>x.trim()).filter(Boolean)){
      if(!artists.has(name))artists.set(name,[]);
      artists.get(name).push(event);
    }
  }
  const list=[...artists].sort((a,b)=>b[1].length-a[1].length || a[0].localeCompare(b[0]));
  $('#artist-count').textContent=list.length;
  artistList=list;
  if(!directory.hidden)filterArtists();
}
const directory=$('#directory'),artistToggle=$('#all-names'),search=$('#find-artist');
let artistList=[];
function filterArtists(){
  const names=$('#names');
  const query=search.value.trim().toLowerCase();
  names.replaceChildren();
  for(const [name,shows] of artistList){
    if(!name.toLowerCase().includes(query))continue;
    const row=el('button','artist');
    row.append(el('span','',name),el('sup','mono',String(shows.length).padStart(2,'0')),icon("arrow"));
    row.onclick=()=>openArtist(name,shows);
    names.append(row);
  }
  names.scrollTop=0;
  $('#no-match').hidden=!!names.childElementCount;
}
function showDirectory(open){
  artistToggle.setAttribute('aria-expanded',String(open));
  directory.hidden=!open;
  search.value='';
  if(open){filterArtists();reveal(directory)}
  else $('#names').replaceChildren();
}
search.oninput=filterArtists;
artistToggle.onclick=()=>showDirectory(directory.hidden);
$('#nav a[href="#artists"]').onclick=()=>showDirectory(true);
window.addEventListener('hashchange',()=>{
  if(location.hash==='#artists'&&directory.hidden)showDirectory(true);
});
if(location.hash==='#artists')showDirectory(true);
function openArtist(name,shows){
  const box=modal('profile',name,'Выступления в К101');
  for(const e of shows){
    const row=button('','slot',()=>showEvent(e));
    row.append(img(e.photo||'assets/logo.svg'),el('span','',e.name),el('span','mono',e.label+' '+e.day.slice(0,4)),icon('arrow'));
    box.append(row);
  }
}
async function refresh(){
  if(dialog.open)return;
  try{
    const response=await fetch('feed.json?v=4',{cache:'no-cache'});
    if(!response.ok)throw Error('feed');
    const next=await response.json();
    if(data&&JSON.stringify(data)===JSON.stringify(next)){
      renderNotices();
      if(data.events.filter(e=>Date.parse(e.end)<=Date.now()).length!==archived)renderEvents();
      return;
    }
    data=next;
    past??=!data.events.some(e=>Date.parse(e.end)>Date.now());
    renderEvents();renderArtists();renderNights();renderNotices();
    if(!bulletinReady){bulletinReady=true;openBulletinLink()}
  }catch(e){
    console.error(e);
    if(!data)$('#cards').replaceChildren(link('Афиша в Telegram','https://t.me/KABINETlOl'));
  }
}
$('#watch').hidden=true;
refresh().then(()=>{
  // The feed above the tour may finish loading after native fragment navigation.
  if(location.hash==='#booth'&&roomIndex===1){
    $('#inside').scrollIntoView({block:'start',behavior:'instant'});
  }
});
setInterval(()=>{if(!document.hidden)refresh()},60000);

// Each stop pairs a view of the venue with a scene from a club night.
const rooms=[
  ['Танцпол','r02.webp','r10.webp',[[1,51,53],[2,80,64],[3,24,40]]],
  ['Пульт','dj.webp','y05.webp',[[0,79,60],[3,20,43]]],
  ['Бар','r04.webp','entry.jpg',[[0,29,58],[3,70,43]]],
  ['Балкон','r06.webp','r09.webp',[[0,47,59],[1,74,43],[2,24,46]]]
];
const points=$('#points'),roomTabs=$('#rooms');
const nightScenes=['Танцпол','Первый ряд','Вход','Балкон'];
const stopName=i=>nightMode?nightScenes[i]:rooms[i][0];
let roomIndex=0,nightMode=false,visited=new Set(),serial=Math.floor(100000+Math.random()*899999);
try{
  const progress=JSON.parse(localStorage.getItem('k101-tour-v3'));
  if(progress){visited=new Set(progress.views.filter(n=>rooms[n]));serial=Number(progress.serial)||serial}
}catch{}
function collect(mark=true){
  const wasComplete=visited.size===rooms.length;
  if(mark)visited.add(roomIndex);
  try{localStorage.setItem('k101-tour-v3',JSON.stringify({views:[...visited],serial}))}catch{}
  const marks=$('#marks');marks.replaceChildren();
  rooms.forEach((_,i)=>marks.append(el('b',visited.has(i)?'on':'')));
  if(motion()&&!wasComplete&&visited.size===rooms.length){
    gsap.from(marks.children,{scaleY:.2,stagger:.055,duration:.38,ease:'back.out(2)'});
    gsap.fromTo($('#reward'),{scale:.95},{scale:1,duration:.44,ease:'back.out(2)',clearProps:'transform'});
  }
  $('#passport-count').textContent=visited.size+'/4';
  $('#count').textContent=visited.size===4?'Забрать открытку ↗':'Открытка · '+visited.size+'/4';
}
function gotoRoom(i,mark=true){
  roomIndex=(i+rooms.length)%rooms.length;
  const [,day,night,links]=rooms[roomIndex];
  const src='venue/'+(nightMode?night:day);
  const atBooth=roomIndex===1&&!nightMode;
  photograph($('.room'),src,atBooth?'Диджей за пультом К101 в красном свете':stopName(roomIndex));
  all('button',roomTabs).forEach((tab,j)=>tab.textContent=stopName(j));
  choice(roomTabs,roomIndex);points.replaceChildren();
  for(const [next,x,y] of links){
    const b=button(stopName(next),'glass',()=>gotoRoom(next));
    b.prepend(icon('plus'));b.style.setProperty('--x',x+'%');b.style.setProperty('--y',y+'%');
    points.append(b);
  }
  const backLabel=roomIndex===1?'Показать пульт':'Показать пустой зал';
  $('#lights').textContent=nightMode?backLabel:'Показать вечеринку';
  $('#lights').setAttribute('aria-pressed',String(nightMode));
  collect(mark);
}
rooms.forEach(([name],i)=>roomTabs.append(button(name,'',()=>gotoRoom(i))));
$('#lights').onclick=()=>{nightMode=!nightMode;gotoRoom(roomIndex)};
swipe($('#inside'),dir=>gotoRoom(roomIndex+dir));
$('#inside').onpointermove=e=>{
  if(reduced.matches||e.pointerType!=='mouse')return;
  const r=e.currentTarget.getBoundingClientRect();
  const x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;
  $('.room img:last-child').style.transform='rotateX('+(-y*2)+'deg) rotateY('+(x*2)+'deg) translate('+(-x*3)+'%,'+(-y*3)+'%)';
};
function openBoothLink(){
  if(location.hash==='#booth'){
    nightMode=false;
    gotoRoom(1);
  }
}
window.addEventListener('hashchange',openBoothLink);
gotoRoom(location.hash==='#booth'?1:0,false);
if('IntersectionObserver' in window){
  const arrival=new IntersectionObserver(entries=>{
    if(entries.some(entry=>entry.isIntersecting)){
      collect();arrival.disconnect();
    }
  },{threshold:.35});
  arrival.observe($('#inside'));
}else collect();
$('#reward').onclick=async()=>{
  if(visited.size<4){
    const box=modal('small','Открытка К101','Фотопрогулка · '+visited.size+'/4');
    box.append(el('p','','Откройте четыре точки прогулки, чтобы получить цифровую открытку со своим номером.'));
    rooms.forEach(([name],i)=>{
      const b=button(stopName(i)+(visited.has(i)?'  ✓':''),'slot',()=>{dialog.close();gotoRoom(i)});
      box.append(b);
    });
    return;
  }
  const box=modal('small','Ваша открытка','Коллекция К101');
  const card=el('canvas');
  card.width=1080;card.height=1350;card.setAttribute('aria-label','Открытка К101 № '+serial);
  const c=card.getContext('2d'),title=$('h1 img');
  c.fillStyle='#0a0909';c.fillRect(0,0,1080,1350);
  c.fillStyle='white';c.font='32px monospace';
  c.fillText('НИЖНИЙ НОВГОРОД',54,82);c.fillText('№ '+serial,852,82);
  c.drawImage(title,50,148,980,174);
  c.lineWidth=2;
  for(let j=0;j<108;j++){
    c.beginPath();
    for(let k=0;k<=420;k++){
      const a=k*Math.PI/210;
      const t=serial*.0001+j/65;
      const r=205+1.95*j+Math.sin(3*a+t)*83+Math.cos(7*a-t)*17;
      c.lineTo(540+r*Math.cos(a+t*.48),788+r*.91*Math.sin(a+t*.48));
    }
    c.closePath();c.strokeStyle='hsl('+(350+j*.21)+' 100% '+(33+j*.27)+'%)';c.stroke();
  }
  c.fillText(passName()||'ПОЧАИНСКАЯ, 17С',54,1290,760);c.fillText('04 / 04',884,1290);
  const save=el('a','btn','Сохранить PNG ↓');
  save.href=card.toDataURL();save.download='K101-'+serial+'.png';
  box.append(card,save);
};

// The club can publish confirmed rows in menu.json without editing the page.
async function loadMenu(){
  const target=$('#bar-list');
  try{
    const response=await fetch('menu.json?v=5');
    if(!response.ok)throw Error();
    const sections=await response.json();
    for(const [i,entry] of sections.entries()){
      const group=el('details'), title=el('summary','',entry.title);
      title.append(icon('plus'));group.append(title);
      if(entry.text)group.append(el('p','',entry.text));
      for(const item of entry.items){
        const row=el('p','price');
        row.append(el('span','',item.name),el('span','',item.price));group.append(row);
      }
      group.open=i===0;target.append(group);
    }
  }catch{target.textContent='Актуальное меню можно запросить у клуба.'}
}
loadMenu();
const rates=[['1 час','3 000'],['6 часов','15 000'],['12 часов','25 000']];
let rate=0;
function selectRate(index){
  rate=index;choice($('#rates'),index);$('#price').textContent='от '+rates[index][1]+' ₽';
  reveal($('#price'));
}
all('#rates button').forEach((b,i)=>b.onclick=()=>selectRate(i));
selectRate(0);
function moscowMinute(){
  return new Date(Date.now()+10800000).toISOString().slice(0,16);
}
function requestHall(daytime){
  const box=modal('small booking',daytime?'Дневная аренда':'Аренда К101','Весь зал · Почаинская, 17с');
  const form=el('form'),day=el('input'),start=el('input'),duration=el('input'),format=el('select'),guests=el('input');
  day.type='date';day.min=moscowMinute().slice(0,10);
  start.type='time';start.value=daytime?'12:00':'';
  day.required=start.required=daytime;
  duration.type='number';duration.min=1;duration.required=true;
  duration.value=daytime?'3':rates[rate][0].split(' ')[0];
  guests.type='number';guests.min=1;guests.max=150;guests.placeholder='До 150';
  const options=['Вечеринка','Концерт','Банкет','Корпоратив','Съёмка','Мастер-класс','Репетиция','Встреча','Другой формат'];
  for(const name of options)format.append(el('option','',name));
  if(daytime)format.value='Съёмка';
  function field(name,input){
    const l=el('label','',name);l.append(input);return l;
  }
  const fields=el('div','booking-grid');
  fields.append(field('Дата',day),field('Начало в НН',start),field('Часов',duration),field('Гостей',guests));
  const price=el('strong','estimate');
  function quote(){
    const match=rates.find(r=>parseInt(r[0])===Number(duration.value));
    price.textContent=match?'Ориентир от '+match[1]+' ₽':'Стоимость по запросу';
  }
  duration.oninput=quote;quote();
  form.append(field('Формат',format),fields,price);
  format.onchange=()=>{guests.max=format.value==='Банкет'?50:150;guests.placeholder='До '+guests.max};
  const hint=el('p','','Отправьте запрос в Telegram. Команда клуба подтвердит время и стоимость. Предоплата на сайте не нужна.');
  hint.id='hint';form.append(hint,el('button','btn','Продолжить в Telegram ↗'));box.append(form);
  function validate(){
    start.setCustomValidity(day.value&&start.value&&day.value+'T'+start.value<=moscowMinute()?'Выберите будущее время.':'');
  }
  day.oninput=start.oninput=validate;
  form.onsubmit=e=>{
    e.preventDefault();validate();
    if(!form.reportValidity())return;
    const h=Number(duration.value),unit=h%10===1&&h%100!==11?'час':h%10>=2&&h%10<=4&&!(h%100>=12&&h%100<=14)?'часа':'часов';
    const text=['Здравствуйте! Хочу арендовать весь зал К101.',format.value+' на '+h+' '+unit+'.',
      day.value?'Дата — '+day.value.split('-').reverse().join('.')+'.':'',
      start.value?'Начало в '+start.value+'.':'',guests.value?'Гостей — '+guests.value+'.':'',
      'Свободен ли зал и сколько будет стоить аренда?'].filter(Boolean).join(' ');
    window.open('https://t.me/gniloy_bazar?text='+encodeURIComponent(text),'_blank','noopener,noreferrer');
  };
}
$('#book').onclick=()=>requestHall(false);
$('#day').onclick=()=>requestHall(true);

function passName(){
  try{return localStorage.getItem('k101-alias')||''}catch{return ''}
}
function openPass(){
  const box=modal('small membership','Карта К101','Карта гостя · Фотопрогулка');
  const card=el('div','pass-face');
  const owner=el('strong','',passName()||'Гость');
  card.append(img('assets/logo.svg','К101'),owner,el('span','mono','№ '+serial+'   /   '+visited.size+' из 4'));
  const name=el('input'),label=el('label','','Псевдоним на карте');
  name.placeholder='Гость';name.maxLength=24;name.value=passName();label.append(name);
  const note=el('p','','Карта и отметки хранятся в этом браузере. Откройте четыре точки клуба, чтобы скачать именную открытку.');
  name.oninput=()=>{
    owner.textContent=name.value.trim()||'Гость';
    try{localStorage.setItem('k101-alias',name.value.trim())}catch{note.textContent='Хранилище браузера недоступно. Имя не сохранится.'}
  };
  const stamps=el('div','stamps');
  rooms.forEach(([locationName],i)=>{
    const stamp=button(locationName+(visited.has(i)?' ✓':' ↗'),visited.has(i)?'collected':'',()=>{
      dialog.close();nightMode=false;gotoRoom(i);
      $('#inside').scrollIntoView({block:'center'});
    });
    stamps.append(stamp);
  });
  const save=button('Сохранить карту на телефон ↓','save-guest',async()=>{
    try{await saveGuestCard(name.value.trim())}
    catch{note.textContent='Не удалось сохранить карту. Попробуйте ещё раз.'}
  });
  box.append(card,label,stamps,save,note);
  const account=$('meta[name="k101-account"]')?.content;
  if(account&&account.startsWith('https://')){
    const access=el('a','btn','Войти или зарегистрироваться');
    access.href=account;box.append(access);
  }
  if(visited.size===4)box.append(button('Получить открытку','btn',()=>$('#reward').click()));
}
$('#pass').onclick=openPass;

function currentNotices(){
  return (data?.notices||[]).filter(n=>Date.parse(n.end)>Date.now());
}
function openNotice(n){
  if(Date.parse(n.end)<=Date.now()){renderNotices();return}
  const call=n.type==='open-call';
  const box=modal('event-info announcement',n.title,(call?'Open Call':'К101')+' · до '+nightDate(n.until)+' включительно');
  if(n.photo)article.prepend(img(n.photo,n.title));
  box.append(el('p','lineup',n.summary));
  if(call){
    const to=new URL($('#artist-contact').href);
    to.searchParams.set('text',['Дима, привет! Хочу сыграть на '+n.title+' в К101.','Мой псевдоним и возраст — ','Микс или треки — ','Где играл и в каких проектах участвовал — '].join('\n'));
    box.append(link('Написать Диме в Telegram',to.href,'btn'));
  }
  box.append(el('p','',n.details));
  for(const source of n.sources)box.append(link('Пост в '+source.source,source.url));
  explainSources(box);
}
let renderedNotices,bulletinReady=false;
function renderNotices(){
  const target=$('#notices'),items=currentNotices(),version=JSON.stringify(items);
  if(version===renderedNotices)return;
  renderedNotices=version;target.replaceChildren();
  for(const n of items){
    const call=n.type==='open-call';
    const tile=button('','offer notice',()=>openNotice(n));
    tile.setAttribute('aria-haspopup','dialog');
    const action=el('span','offer-action',call?'Как подать заявку':'Подробнее');
    action.append(icon('arrow'));
    tile.append(el('span','mono',(call?'Open Call':'К101')+' · до '+nightDate(n.until)),
      el('strong','',n.headline||n.title),action);
    target.append(tile);
  }
}
function openBulletinLink(){
  if(!data||dialog.open)return;
  if(location.hash==='#day'){requestHall(true);return}
  if(location.hash==='#pass'){openPass();return}
  if(location.hash==='#open-call'){
    const call=currentNotices().find(n=>n.type==='open-call');
    if(call)openNotice(call);
    else modal('small','Приём завершён','Open Call').append(el('p','','Следующий набор появится на сайте клуба.'));
  }
}
window.addEventListener('hashchange',openBulletinLink);

if(!reduced.matches && 'IntersectionObserver' in window){
  const enter=new IntersectionObserver(items=>{
    for(const item of items)if(item.isIntersecting){
      if(motion()){
        const group=item.target;
        const parts=group.matches('.split')?all('.venue-frame,.copy',group):group.matches('#bulletin')?all('.offer',group):[group];
        gsap.from(parts,{y:18,opacity:.45,stagger:.07,duration:.52,ease:'power3.out',clearProps:'opacity,transform'});
      }
      enter.unobserve(item.target);
    }
  },{threshold:.15});
  all('#bulletin,.split,.tour-top,#all-names,footer img').forEach(n=>enter.observe(n));
}

// Panorama links are positions in degrees (destination, yaw, pitch).
const views=[
  ['floor',-17,1,[[1,-3,-7],[3,-59,17],[2,128,-5]]],
  ['booth',0,-43,[[0,0,-19],[2,-91,-6],[3,62,10]]],
  ['bar',0,-8,[[0,-125,-18],[3,-150,9]]],
  ['balcony',-12,-21,[[0,-8,-41],[1,-48,-23],[2,48,-24]]]
];
const tour=$('#tour'),stops=$('#stops'),hint=$('#tour-hint');
let viewer,tourSession=0,hintTimer;
function switchView(i){
  if(!viewer?.isLoaded())return;
  if(viewer.getScene()!==views[i][0])viewer.loadScene(views[i][0]);
  else viewer.lookAt(views[i][2],views[i][1],viewAngle(),reduced.matches?false:480);
}
rooms.forEach(([name],i)=>stops.append(button(name,'',()=>switchView(i))));
function viewAngle(){
  // Cap vertical projection on narrow screens.
  return Math.max(53,Math.min(111,2*Math.atan(innerWidth/innerHeight*1.1)*180/Math.PI));
}
function sceneConfig(){
  const scenes={};
  for(const [file,yaw,pitch,links] of views){
    scenes[file]={
      panorama:'pano/'+file+'.webp',yaw,pitch,hfov:viewAngle(),
      hotSpots:links.map(([next,x,y])=>({
        pitch:y,yaw:x,cssClass:'passage',
        createTooltipFunc(node){
          const step=button(rooms[next][0],'glass',()=>switchView(next));
          step.tabIndex=-1; // The same destinations are keyboard-accessible in #stops.
          step.prepend(icon('plus'));
          node.append(step);
        }
      }))
    };
  }
  return scenes;
}
function tourError(){
  clearTimeout(hintTimer);
  hint.classList.add('failed');
  hint.textContent='Панорама недоступна. Вернитесь к фотографиям клуба.';
  hint.hidden=false;
}
for(const launch of all('[data-room]')){
  launch.onclick=()=>openTour(Number(launch.dataset.room));
}
$('#enter-tour').onclick=()=>openTour(roomIndex);
async function openTour(start){
  if(tour.open)return;
  const session=++tourSession;
  const sphere=$('#sphere');
  hint.classList.remove('failed');
  hint.textContent='Загружаем панораму…';
  hint.hidden=false;
  $('#stop').textContent=rooms[start][0];
  choice(stops,start);
  tour.showModal();
  try{
    await import('./pano/pannellum.js');
    if(session!==tourSession||!tour.open)return;
    const player=window.pannellum.viewer(sphere,{
      default:{
        firstScene:views[start][0],autoLoad:true,showControls:false,
        minHfov:36,maxHfov:118,sceneFadeDuration:reduced.matches?0:350,
        capturedKeyNumbers:[37,38,39,40,107,109,187,189]
      },
      scenes:sceneConfig()
    });
    viewer=player;
    player.on('error',()=>{if(viewer===player)tourError()});
    player.on('load',()=>{
      if(viewer!==player)return;
      const i=views.findIndex(v=>v[0]===player.getScene());
      choice(stops,i);
      $('#stop').textContent=rooms[i][0];
      gotoRoom(i);
      if(!hintTimer){
        hint.textContent='Вращайте панораму пальцем или мышью';
        hintTimer=setTimeout(()=>hint.hidden=true,3600);
      }
    });
    sphere.focus({preventScroll:true});
  }catch{tourError()}
}
for(const [id,delta] of [['zoom-in',-12],['zoom-out',12]]){
  $('#'+id).onclick=()=>{
    if(viewer?.isLoaded())viewer.setHfov(viewer.getHfov()+delta,reduced.matches?false:240);
  };
}
$('#show-photo').onclick=()=>{
  nightMode=false;gotoRoom(roomIndex);
  tour.close();
  $('#inside').scrollIntoView({block:'center'});
};
$('#leave-tour').onclick=()=>tour.close();
tour.onclose=()=>{
  if(location.hash==='#tour'){
    history.replaceState(null,'','#inside');
    $('#inside').scrollIntoView({block:'center',behavior:'instant'});
  }
  tourSession++;
  clearTimeout(hintTimer);hintTimer=null;
  viewer?.destroy();viewer=null;
  // Pannellum attaches input handlers to its host. Give each visit a fresh host.
  const old=$('#sphere');
  old.replaceWith(old.cloneNode(false));
};

function openTourLink(){
  if(location.hash==='#tour')openTour(0);
}
window.addEventListener('hashchange',openTourLink);
openTourLink();

// One set of actual venue photos, sequenced by the visitor's starting point.
const photos=[
  ['r02.webp','Танцпол','Вид от лестницы'],
  ['r03.jpg','Сцена','Свет и проекция'],
  ['r05.jpg','Пульт','Вид со стороны зала'],
  ['dj.webp','За пультом','Пульт и акустика К101'],
  ['r04.webp','Бар','Стойка и высокие стулья'],
  ['r01.jpg','Бар','Вид со стороны танцпола'],
  ['r00.webp','Лестница','Между двумя уровнями'],
  ['r06.webp','Балкон','Зона с диванами'],
  ['r09.webp','Вечеринка','Вид с балкона'],
  ['r10.webp','Танцпол','Ночь в К101'],
  ['y06.webp','Сет','Красный свет'],
  ['y05.webp','Первый ряд','У диджейского пульта'],
  ['entry.jpg','Вход','Вечер в клубе']
];
function openAlbum(start){
  const box=modal('album','К101');
  const title=$('#dialog-title'),counter=el('span','mono'),caption=el('span','muted');
  const stage=el('div','album-stage'),meta=el('div','album-caption'),rail=el('div','filmstrip');
  const frame=img('venue/'+photos[start][0]);stage.append(frame);
  meta.setAttribute('aria-live','polite');meta.append(title,caption,counter);
  box.append(stage,meta,rail);
  let current=start;
  function show(index){
    current=(index+photos.length)%photos.length;
    const [file,name,detail]=photos[current];
    title.textContent=name;caption.textContent=detail;
    counter.textContent=String(current+1).padStart(2,'0')+' / '+photos.length;
    choice(rail,current);
    const chosen=rail.children[current];
    rail.scrollTo({left:chosen.offsetLeft-(rail.clientWidth-chosen.offsetWidth)/2,behavior:reduced.matches?'instant':'smooth'});
    photograph(stage,'venue/'+file,name+' · '+detail);
  }
  for(const [i,[file,name,detail]] of photos.entries()){
    const pick=button('','',()=>show(i));
    pick.append(img('venue/'+file,name+' · '+detail));rail.append(pick);
  }
  for(const dir of [-1,1]){
    const b=button('','glass circle',()=>show(current+dir));
    b.setAttribute('aria-label',dir<0?'Предыдущий кадр':'Следующий кадр');
    b.append(icon('next',dir<0?'rev':''));box.append(b);
  }
  swipe(stage,dir=>show(current+dir));
  // Keyboard events also arrive when the dialog close button has focus.
  const key=e=>{
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
      e.preventDefault();show(current+(e.key==='ArrowRight'?1:-1));
    }
  };
  dialog.addEventListener('keydown',key);
  dialog.addEventListener('close',()=>dialog.removeEventListener('keydown',key),{once:true});
  frame.alt=photos[start].slice(1).join(' · ');
  show(start);
}
for(const btn of all('[data-gallery]')){
  btn.onclick=()=>{
    const active=rooms[roomIndex][nightMode?2:1];
    const start=photos.findIndex(([file])=>file===active);
    openAlbum(({bar:4,rent:7,inside:Math.max(0,start)})[btn.dataset.gallery]);
  };
}

// A souvenir only. Never send local stamps or a browser-generated number to the till.
async function saveGuestCard(alias){
  await document.fonts.ready;
  const logo=$('header .logo');
  await logo.decode();
  const canvas=el('canvas');canvas.width=1080;canvas.height=666;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#100f12';ctx.fillRect(0,0,1080,666);
  const glow=ctx.createRadialGradient(1040,-50,20,1040,-50,750);
  glow.addColorStop(0,'#ff432e');glow.addColorStop(1,'#ff321100');
  ctx.fillStyle=glow;ctx.fillRect(0,0,1080,666);
  ctx.save();ctx.transform(1,0,-.45,1,0,0);
  for(let i=0;i<6;i++){
    ctx.fillStyle='rgba(255,255,255,'+(.055+i*.06)+')';
    ctx.fillRect(757+i*103,0,52,666);
  }
  ctx.restore();ctx.drawImage(logo,58,56,266,85);
  ctx.fillStyle='white';ctx.font='28px monospace';ctx.fillText('ФОТОПРОГУЛКА    /    НИЖНИЙ НОВГОРОД',58,218);
  ctx.font='600 74px Golos';ctx.fillText(alias||'Гость',54,386,930);
  ctx.font='30px monospace';ctx.fillText('№ '+serial+'    ·    '+visited.size+' / 4',58,450);
  rooms.forEach(([name],i)=>{
    const x=58+i*245;
    ctx.fillStyle=visited.has(i)?'#ff4733':'#ffffff42';ctx.fillRect(x,523,221,9);
    ctx.fillStyle='white';ctx.font='500 30px Golos';ctx.fillText(name,x,588);
  });
  const a=el('a');a.download='K101-guest-'+serial+'.png';a.href=canvas.toDataURL();a.click();
}
