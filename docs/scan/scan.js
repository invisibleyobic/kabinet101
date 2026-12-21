'use strict';
const video=document.querySelector('video'),camera=document.querySelector('#camera');
const result=document.querySelector('output'),file=document.querySelector('input'),clear=document.querySelector('#clear');
const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
let run=0,timer;
function stop(){
  run++;
  clearTimeout(timer);
  video.srcObject?.getTracks().forEach(t=>t.stop());
  video.srcObject=null;video.hidden=true;
  camera.textContent='Открыть камеру';
  canvas.width=0;
}
function reset(){
  stop();
  file.value='';result.textContent='';result.hidden=clear.hidden=true;
}
function show(message,success=false){
  stop();
  result.hidden=clear.hidden=false;
  result.textContent=message;
  result.classList.toggle('success',success);
}
function decode(image,width,height){
  const scale=Math.min(1,1400/Math.max(width,height));
  canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const bytes=ctx.getImageData(0,0,canvas.width,canvas.height);
  const text=jsQR(bytes.data,bytes.width,bytes.height,{inversionAttempts:'dontInvert'})?.data;
  if(!text)return false;
  const guest=/^K101:G:([A-F0-9]{16})$/.exec(text);
  const wallet=/^[A-F0-9]{24}$/.test(text);
  if(!guest&&!wallet)show('Этот QR-код не похож на карту К101.');
  else show((guest?'Номер гостя':'Номер Wallet')+'\n'+(guest?guest[1]:text).match(/.{4}/g).join(' '),true);
  return true;
}
camera.onclick=async()=>{
  if(video.srcObject){reset();return}
  reset();
  const id=run;
  camera.textContent='Запрашиваем доступ…';
  try{
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
    if(run!==id){stream.getTracks().forEach(t=>t.stop());return}
    video.srcObject=stream;video.hidden=false;camera.textContent='Закрыть камеру';
    await video.play();
    function scan(){
      if(run!==id)return;
      if(video.readyState>=2&&decode(video,video.videoWidth,video.videoHeight))return;
      timer=setTimeout(scan,220);
    }
    scan();
  }catch{if(id===run)show('Нет доступа к камере. Проверь разрешения или выбери изображение.')}
};
file.onchange=async()=>{
  const selected=file.files[0];
  if(!selected)return;
  reset();
  const id=run;
  if(selected.size>12*1024*1024){show('Выбери файл до 12 МБ.');return}
  const image=new Image(),url=URL.createObjectURL(selected);
  try{
    image.src=url;await image.decode();
    if(run===id&&!decode(image,image.naturalWidth,image.naturalHeight))show('QR-код не найден. Попробуй более чёткий снимок.');
  }catch{if(run===id)show('Не удалось прочитать изображение.')}
  finally{URL.revokeObjectURL(url)}
};
clear.onclick=reset;
window.addEventListener('pagehide',reset);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
