const $ = selector => document.querySelector(selector);
const zone = 'Europe/Moscow';
const format = (date, options) => new Intl.DateTimeFormat('ru-RU', {timeZone: zone, ...options}).format(new Date(date));
const stamp = date => format(date,{day:'numeric',month:'short'}).replace(/\.$/,'')+' · '+format(date,{hour:'2-digit',minute:'2-digit'});
function clock() {
  $('#time').textContent = format(Date.now(),{hour:'2-digit',minute:'2-digit',second:'2-digit'});
}
clock();
setInterval(clock, 1000);
const make = (tag, name, text) => {
  const node = document.createElement(tag);
  node.className = name || '';
  if (text) node.textContent = text;
  return node;
};
const arrow = () => $('.out svg').cloneNode(true);
function picture(path) {
  const img = make('img');
  img.alt = '';
  img.src = path;
  img.loading = 'lazy';
  return img;
}
function link(title,url) {
  const a = make('a','source',title);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.append(arrow());
  return a;
}
const menu = $('#menu');
function setMenu(open) {
  menu.setAttribute('aria-expanded', String(open));
  $('#nav').classList.toggle('open', open);
}
menu.onclick = () => setMenu(!$('#nav').classList.contains('open'));
document.addEventListener('click',ev=>{if (!menu.contains(ev.target)) setMenu(false)});
document.addEventListener('keydown',ev=>{if(ev.key==='Escape') setMenu(false)});

const music = $('#music');
music.volume = .52;
[5,9,16,8,13,22,12,7,15,19,11,5,9,14,6].forEach(h=>{
  const line = make('span');
  line.style.setProperty('--h',h+'px');
  $('#wave').append(line);
});
let audioContext, analyser, spectrum, frame;
const bars = [...$('#wave').children];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
function drawSpectrum() {
  if (music.paused || reducedMotion.matches || !analyser) return;
  analyser.getByteFrequencyData(spectrum);
  bars.forEach((bar,i)=>{
    const amplitude=spectrum[Math.floor(1.42**i)]/255;
    bar.style.height=(3+22*amplitude**1.5)+'px';
  });
  frame = requestAnimationFrame(drawSpectrum);
}
function soundState() {
  $('#sound').setAttribute('aria-pressed', String(!music.paused));
  $('#sound').setAttribute('aria-label',music.paused ? 'Слушать 101 FM' : 'Пауза 101 FM');
  document.body.classList.toggle('playing',!music.paused);
  cancelAnimationFrame(frame);
  bars.forEach(bar=>bar.style.removeProperty('height'));
  drawSpectrum();
}
music.onplay = music.onpause = soundState;
reducedMotion.onchange = soundState;
async function playRadio() {
  document.body.classList.add('tuned');
  try {
    if(!audioContext && window.AudioContext) {
      audioContext = new AudioContext();
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = .72;
      spectrum = new Uint8Array(analyser.frequencyBinCount);
      audioContext.createMediaElementSource(music).connect(analyser).connect(audioContext.destination);
    }
    await audioContext?.resume();
    await music.play();
  } catch {
    $('#fm-text').textContent='Не удалось включить музыку. Нажмите ещё раз.';
  }
};

const dialog = $('#detail');
const article = $('article');
let resume = false;
dialog.onclick = e => {
  if(e.target===dialog) dialog.close();
};
dialog.onclose = () => {
  article.replaceChildren();
  dialog.classList.remove('lightbox','profile');
  if(resume) music.play().catch(soundState);
  resume = false;
};
const kinds = {round:'Кружок', video:'Видео с танцпола', note:'Из клуба', photo:'Фотографии'};
function show(post) {
  if(dialog.open) {
    article.replaceChildren();
    dialog.classList.remove('profile');
  }
  const event = !!post.day;
  const body = make('div');
  const title = event ? post.name : post.body && post.body.length<44 ? post.body : kinds[post.kind];
  const heading = make('h2','',title);
  heading.id = 'detail-name';
  const past = Date.parse(post.end)<=Date.now();
  const info = event ? [past ? 'Архив' : 'Афиша', post.label, post.day.slice(0,4), post.clock].filter(Boolean).join(' · ') : 'Telegram / '+stamp(post.date);
  body.append(make('span','meta',info),heading);
  if (post.artists) body.append(make('p','lineup',post.artists.split(', ').join('  /  ')));
  if (post.body && post.body!==title) body.append(make('p','',post.body));
  const seen = new Set();
  for (const source of post.sources || [post]) {
    const label = seen.has(source.source) ? 'Об артисте в '+source.source : 'Открыть в '+source.source;
    body.append(link(label,source.url));
    seen.add(source.source);
  }
  if (post.video) {
    const video = make('video');
    video.controls = video.playsInline = true;
    video.poster = post.photo || '';
    video.src = post.video;
    resume = !music.paused;
    music.pause();
    article.append(video);
    video.play().catch(()=>{});
  } else if(post.photo) article.append(picture(post.photo));
  article.append(body);
  if(!dialog.open) dialog.showModal();
  dialog.scrollTop=0;
}

let data, archive, limit=5, expandedEvents=false;
function renderEvents() {
  const target = $('#cards');
  target.replaceChildren();
  $('#past').setAttribute('aria-pressed',String(archive));
  $('#soon').setAttribute('aria-pressed',String(!archive));
  const items = data.events.filter(p=>(Date.parse(p.end)<=Date.now())===archive);
  if (!archive) items.reverse();
  for (const post of items.slice(0,archive && !expandedEvents ? 6 : items.length)) {
    const button = make('button','event');
    const art = make('span','art');
    art.append(picture(post.photo || 'assets/logo.svg'));
    const name = make('strong','',post.name);
    name.append(arrow());
    button.append(art,make('span','meta',[post.label,post.clock].filter(Boolean).join(' / ')),name);
    button.onclick = () => show(post);
    target.append(button);
  }
  if(archive && items.length>6){
    const more=make('button','more all-events',expandedEvents?'Свернуть архив ↑':'Весь архив ('+items.length+') ↓');
    more.onclick=()=>{expandedEvents=!expandedEvents;renderEvents()};
    target.append(more);
  }
  if(!items.length){
    const note = make('div','empty',archive ? 'Пока нет прошедших событий.' : 'Следующую дату ещё не объявили.');
    if(!archive) note.append(document.createElement('br'),link('Следить за анонсами в Telegram','https://t.me/KABINETlOl'));
    target.append(note);
  }
}
$('#past').onclick = ()=>{archive=true;renderEvents()};
$('#soon').onclick = ()=>{archive=false;renderEvents()};

function renderFeed() {
  const feed = $('#stream');
  feed.replaceChildren();
  for(const post of data.feed.slice(0,limit)){
    const direct = post.kind==='video' && !post.video;
    const row = make(direct?'a':'button','post');
    const thumb = make('span','thumb '+post.kind);
    if(post.photo) thumb.append(picture(post.photo));
    else thumb.append($('.social svg').cloneNode(true));
    if(['round','video'].includes(post.kind)) thumb.append(make('span'));
    const desc = make('span','desc');
    desc.append(make('span','meta',stamp(post.date)), make('strong','',post.body || kinds[post.kind]));
    row.append(thumb,desc,arrow());
    if(direct) {
      row.href=post.url;
      row.target='_blank';
      row.rel='noopener noreferrer';
      row.title='Смотреть видео в Telegram';
    } else row.onclick=()=>show(post);
    feed.append(row);
  }
  $('#more').hidden=data.feed.length<=limit;
  $('#status').textContent=data.unavailable.length ? 'Из сохранённых публикаций · '+data.unavailable.join(', ') :
    'Обновлено '+stamp(data.updated.Telegram);
}
$('#more').onclick=()=>{limit+=5;renderFeed()};
async function load(){
  try {
    const result = await fetch('feed.json',{cache:'no-cache'});
    if(!result.ok) throw Error(result.status);
    const next = await result.json();
    if(!data || JSON.stringify(next)!==JSON.stringify(data)){
      data=next;
      archive ??= !data.events.some(p=>Date.parse(p.end)>Date.now());
      renderEvents();
      renderFeed();
      renderArtists();
    }
  } catch(err) {
    if(!data){
      $('#cards').replaceChildren(link('Афиша в Telegram','https://t.me/KABINETlOl'));
      $('#status').textContent='Не удалось загрузить ленту. Попробуем снова через минуту.';
    }
    console.error(err);
  }
}
window.addEventListener('DOMContentLoaded',load);
setInterval(()=>{if(!document.hidden) load()},60000);
