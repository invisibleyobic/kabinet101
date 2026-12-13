// A local, continuously rotating programme. No audio is loaded before selection.
const programmes = [
  [126,'Большая перемена','Звонок для тех, кто ещё на лестнице. Начинаем с глубокого грува.'],
  [134,'Вторая смена','Нижний, приём. За окном стемнело, на Почаинской прибавили бас.'],
  [142,'После звонка','Автобусы уже в парке. До первой электрички успеем ещё один круг.']
];
let current = 0;
const panel=$('#deck'), fm=$('#radio');
function expandFM(value) {
  panel.hidden=!value;
  $('#expand-fm').setAttribute('aria-expanded',String(value));
  fm.classList.toggle('open',value);
}
function selectTrack(index) {
  current=index;
  const [bpm,name,copy]=programmes[index];
  music.src='fm/'+bpm+'.mp3';
  $('#show').textContent=name;
  $('#fm-text').textContent=copy;
  $('#elapsed').textContent=bpm+' BPM';
  [...$('#stations').children].forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
}
programmes.forEach(([tempo,title],i)=>{
  const button=make('button','station');
  button.append(make('span','',title),make('span','mono',tempo+' BPM'));
  button.onclick=()=>{selectTrack(i);playRadio()};
  $('#stations').append(button);
});
selectTrack(0);
music.onended=()=>{selectTrack((current+1)%programmes.length);playRadio()};
music.ontimeupdate=()=>{
  const t=Math.floor(music.currentTime);
  $('#elapsed').textContent=Math.floor(t/60)+':'+String(t%60).padStart(2,'0')+' / '+programmes[current][0]+' BPM';
};
$('#gain').oninput=e=>music.volume=e.target.value/100;
$('#sound').onclick=()=>{
  if(!music.paused) return music.pause();
  expandFM(true);
  playRadio();
};
$('#expand-fm').onclick=()=>expandFM(panel.hidden);
$('#hide-fm').onclick=()=>expandFM(false);
document.addEventListener('keydown',e=>{if(e.key==='Escape')expandFM(false)});
document.addEventListener('click',e=>{if(!fm.contains(e.target))expandFM(false)});
const pin=()=>fm.classList.toggle('pin',window.scrollY>$('.hero').offsetHeight-70);
window.addEventListener('scroll',pin,{passive:true});
pin();

const gallery=[
 ['r10','Танцпол'],['y00','В толпе'],['r02','Пульт'],['r04','Бар'],['r06','Балкон'],
 ['r00','Над танцполом'],['r09','Вид сверху'],['y05','Первый ряд'],['y06','Красный свет']
];
let slide=0;
function renderPhoto(i){
  slide=(i+gallery.length)%gallery.length;
  const [file,name]=gallery[slide];
  $('#photo').src='venue/'+file+'.webp';
  $('#photo').alt=name+' · К101';
  $('#full').textContent='0'+(slide+1)+' / 0'+gallery.length+'  ·  '+name+'  ↗';
  if(dialog.classList.contains('lightbox')){
    const img=picture($('#photo').src);
    img.alt=$('#photo').alt;
    article.replaceChildren(img);
  }
}
renderPhoto(0);
$('#back').onclick=()=>renderPhoto(slide-1);
$('#next').onclick=()=>renderPhoto(slide+1);
$('#full').onclick=()=>{
  dialog.classList.add('lightbox');
  dialog.setAttribute('aria-label','Галерея К101');
  renderPhoto(slide);
  const prev=make('button','prev-photo','←'), next=make('button','next-photo','→');
  prev.setAttribute('aria-label','Предыдущее фото');
  next.setAttribute('aria-label','Следующее фото');
  prev.onclick=()=>renderPhoto(slide-1);
  next.onclick=()=>renderPhoto(slide+1);
  dialog.append(prev,next);
  dialog.addEventListener('close',()=>{prev.remove();next.remove();dialog.removeAttribute('aria-label')},{once:true});
  dialog.showModal();
};
dialog.addEventListener('keydown',e=>{
  if(!dialog.classList.contains('lightbox'))return;
  if(e.key==='ArrowRight')renderPhoto(slide+1);
  if(e.key==='ArrowLeft')renderPhoto(slide-1);
});
for(const el of [$('#inside'),article]){
  let from;
  el.addEventListener('touchstart',e=>from=e.touches[0],{passive:true});
  el.addEventListener('touchend',e=>{
    if(!from || (el===article && !dialog.classList.contains('lightbox')))return;
    const x=e.changedTouches[0].clientX-from.clientX;
    if(Math.abs(x)>55 && Math.abs(x)>Math.abs(e.changedTouches[0].clientY-from.clientY))renderPhoto(slide-Math.sign(x));
    from=null;
  });
}

function openArtist(name,shows){
  dialog.classList.add('profile');
  const body=make('div');
  const heading=make('h2','',name);
  heading.id='detail-name';
  body.append(make('span','mono','Выступления в К101'),heading);
  for(const event of shows){
    const row=make('button','slot');
    row.append(picture(event.photo || 'assets/logo.svg'),make('span','',event.name),make('span','mono',event.label+' '+event.day.slice(0,4)),arrow());
    row.onclick=()=>show(event);
    body.append(row);
  }
  article.replaceChildren(body);
  dialog.showModal();
  dialog.scrollTop=0;
}
function renderArtists(){
  const artists=new Map();
  for(const event of data.events){
    for(const name of (event.artists||'').split(',').map(x=>x.trim()).filter(Boolean)){
      if(!artists.has(name))artists.set(name,[]);
      artists.get(name).push(event);
    }
  }
  const list=[...artists].sort((a,b)=>b[1].length-a[1].length || a[0].localeCompare(b[0]));
  const names=$('#names'), all=$('#all-names');
  names.replaceChildren();
  const open=all.getAttribute('aria-expanded')==='true';
  for(const [name,shows] of list.slice(0,open?list.length:8)){
    const row=make('button','artist');
    row.append(make('span','',name),make('sup','mono',String(shows.length).padStart(2,'0')),arrow());
    row.onclick=()=>openArtist(name,shows);
    names.append(row);
  }
  all.textContent=open?'Свернуть ↑':'Все артисты ('+list.length+') ↓';
  all.hidden=list.length<=8;
  all.onclick=()=>{all.setAttribute('aria-expanded',String(!open));renderArtists()};
}

const tour=$('#tour');
let room;
$('#enter').onclick=async()=>{
  tour.showModal();
  try{
    if(!room) room=(await import('./tour.js')).buildTour($('#space'),$('#spots'));
    room.start();
  }catch(err){
    console.error(err);
    $('#loading').textContent='Для 3D нужен WebGL 2. Зал, бар и балкон можно посмотреть в галерее.';
    $('#spots').parentNode.hidden=true;
  }
};
$('#exit').onclick=()=>tour.close();
tour.onclose=()=>room?.stop();
