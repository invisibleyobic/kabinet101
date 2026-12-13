// Approximate 8 x 16 m floor with two levels. Distances are in metres.
import * as T from './vendor/three.module.min.js';

export function buildTour(host,controls){
  const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(72,1,.035,42);
  const canvas=renderer.domElement;
  scene.background=new T.Color(0x08070e);
  scene.fog=new T.FogExp2(0x110b18,.051);
  const material=color=>new T.MeshStandardMaterial({color,roughness:.6,metalness:.28});
  const lit=color=>new T.MeshBasicMaterial({color});
  const dark=material(0x25252d),metal=material(0x77737a),black=material(0x101015),
    red=lit(0xff3026),white=lit(0xffebe1),blue=lit(0x7185ff),leaves=material(0x44843e);
  function texture(width,height,paint) {
    const c=document.createElement('canvas');
    c.width=width;c.height=height;
    paint(c.getContext('2d'),width,height);
    const t=new T.CanvasTexture(c);
    t.colorSpace=T.SRGBColorSpace;
    return t;
  }
  let seed=101;
  function rand(){seed=seed*16807%2147483647;return seed/2147483647}
  function concrete(color,repeat,brick){
    const map=texture(512,512,(c,w,h)=>{
      c.fillStyle='#aaa';c.fillRect(0,0,w,h);
      if(brick)for(let j=0;j<16;j++)for(let i=-1;i<6;i++){
        c.fillStyle='hsl(0 0% '+(48+rand()*29)+'%)';
        c.fillRect(i*128+(j%2)*64,j*32,125,30);
      }
      for(let i=0;i<42000;i++){
        const n=rand()**6*9+1;
        c.fillStyle=rand()>.52?'#0002':'#fff2';c.fillRect(rand()*w,rand()*h,n,n);
      }
    });
    map.wrapS=map.wrapT=T.RepeatWrapping;map.repeat.set(...repeat);
    return new T.MeshStandardMaterial({map,color,roughness:.76,bumpMap:map,bumpScale:.025});
  }
  const wall=concrete(0x6d6573,[8,3],true),floor=concrete(0xa7a3aa,[3,6],false);
  const boxGeo=new T.BoxGeometry(), cylinder=new T.CylinderGeometry(.5,.5,1,20);
  const batches=new Map();
  function shape(geo,mat,x,y,z,w,h,d,rx=0,ry=0,rz=0){
    if(!batches.has(geo))batches.set(geo,new Map());
    const group=batches.get(geo);
    if(!group.has(mat))group.set(mat,[]);
    group.get(mat).push(new T.Matrix4().compose(new T.Vector3(x,y,z),
      new T.Quaternion().setFromEuler(new T.Euler(rx,ry,rz)),new T.Vector3(w,h,d)));
  }
  const box=(...args)=>shape(boxGeo,...args);
  const pipe=(...args)=>shape(cylinder,...args);
  const pi=Math.PI;
  const light=(x,y,z,color,power,range)=>{
    const l=new T.PointLight(color,power,range,2);l.position.set(x,y,z);scene.add(l);
  };
  const glowMap=texture(128,128,c=>{
    const g=c.createRadialGradient(64,64,0,64,64,64);
    for(const [n,v] of [[0,1],[.07,.65],[.22,.2],[.45,.08],[1,0]])g.addColorStop(n,'rgba(255,255,255,'+v+')');
    c.fillStyle=g;c.fillRect(0,0,128,128);
  });
  function glow(x,y,z,color,w,h=w){
    const sprite=new T.Sprite(new T.SpriteMaterial({color,map:glowMap,blending:T.AdditiveBlending,depthWrite:false}));
    sprite.position.set(x,y,z);sprite.scale.set(w,h,1);scene.add(sprite);
  }
  scene.add(new T.HemisphereLight(0xdedfff,0x644953,1.05));
  box(floor,0,-.08,0,8,.16,16);
  box(dark,0,6,0,8,.15,16);
  for(const s of [-1,1]){
    box(wall,s*4.08,3,0,.16,6,16);
    box(wall,0,3,s*8.08,8,6,.16);
  }
  // Mezzanine around a central opening, including a gap for the stair.
  for(const [x,z,w,d] of [[0,-6.55,8,2.9],[0,4.55,8,6.9],[3.25,-2,1.5,6.2]]){
    box(dark,x,2.97,z,w,.19,d);
    for(let i=0;i<d;i+=1.24)box(black,x,2.8,z-d/2+i,w,.19,.1);
  }
  function railing(x,z,n,along=false){
    const w=along?.05:n,d=along?n:.05;
    for(let i=0;i<=Math.ceil(n/.73);i++){
      const delta=n*(i/Math.ceil(n/.73)-.5);
      box(metal,x+(along?0:delta),3.6,z+(along?delta:0),.035,1.09,.035);
    }
    box(metal,x,4.15,z,w,.055,d);
    box(dark,x,3.46,z,w,.04,d);
  }
  railing(.6,-5.09,6.8);railing(2.49,-2,6.2,true);railing(0,1.08,8);
  for(let i=0;i<17;i++){
    const y=3.06*(i+1)/17,z=-.15-i*.3;
    box(dark,-3.37,y-.046,z,1.24,.09,.33);
    box(red,-3.37,y-.025,z+.172,1,.034,.012);
    if(i%2===0){
      box(metal,-2.77,y+.51,z,.038,1.04,.038);
      glow(-3.37,y,z+.19,0xff2200,2,.4);
    }
  }
  box(metal,-2.77,2.66,-2.55,.06,.055,5.76,.54);
  light(-2.9,1.8,-2.25,0xff1006,14,5);
  // Ventilation, pipe couplings, suspended lighting and planted frames.
  for(const x of [-2.35,1.92]){
    pipe(metal,x,2.54,4.85,.31,6.3,.31,pi/2);
    pipe(dark,x,1.47,1.64,.29,2.94,.29);
    for(let z=2;z<8;z+=.8)pipe(dark,x,2.54,z,.335,.04,.335,pi/2);
  }
  for(const z of [-6,-3,0,3,6]){
    box(dark,0,5.65,z,8,.21,.15);
    box(white,0,5.51,z,3,.032,.045);
  }
  for(const x of [-1.4,.6]){
    box(dark,x,4.81,-1.6,1.27,.21,1.22);
    for(const a of [-.52,.52])for(const b of [-.52,.52])
      box(metal,x+a,5.4,-1.6+b,.016,1.06,.016);
    for(let k=0;k<38;k++){
      const xx=x+(rand()-.5)*1.45,zz=-1.6+(rand()-.5)*1.42;
      for(let j=0;j<7;j++)box(leaves,xx+.06*Math.sin(j),4.96-j*rand()*.15,zz,.12,.18,.019,rand(),rand()*4,rand()*2);
    }
  }
  // Rear projection with concentric contours and a luminous pixel grid.
  const visual=texture(1024,512,(c,w,h)=>{
    c.fillStyle='#22030b';c.fillRect(0,0,w,h);
    c.lineWidth=2;
    for(let j=1;j<160;j++){
      c.strokeStyle='hsl('+(345+j*.19)+' 100% '+(38+20*Math.cos(j*.16))+'%)';
      c.beginPath();
      for(let i=0;i<=160;i++){
        const a=pi*2*i/160, r=j*4+36*Math.cos(3*a+j/14)+26*Math.sin(6*a-j/17);
        c.lineTo(512+r*1.38*Math.cos(a),256+r*Math.sin(a));
      }
      c.stroke();
    }
    c.fillStyle='#fff';c.textAlign='center';c.font='italic 1000 166px Arial';c.fillText('K101',512,291);
    c.fillStyle='#0005';for(let i=0;i<h;i+=4)c.fillRect(0,i,w,1);
  });
  box(new T.MeshBasicMaterial({map:visual}),0,1.54,-7.94,4.3,2.33,.075);
  light(0,2.1,-6.85,0xff1a0c,31,7);
  for(const s of [-1,1]){
    const x=s*2.84;
    box(blue,s*3.93,1.5,-7.84,.05,2.86,.05);
    light(s*3.48,1.68,-7.16,0x354bff,15,5);
    box(black,x,1.36,-6.95,.82,2.7,.85);
    for(const y of [.48,1.31,2.16]){
      pipe(dark,x,y,-6.505,.68,.06,.68,pi/2);
      pipe(black,x,y,-6.466,.57,.03,.57,pi/2);
      pipe(metal,x,y,-6.432,.21,.03,.21,pi/2);
    }
    box(red,x,2.58,-6.51,.42,.035,.016);
    box(black,x,2.56,-5.04,.25,.38,.31);
    glow(x,2.4,-4.81,0xff1307,1.7);
  }
  // DJ mixer with fader strips, channel meters and transport pads.
  for(let i=-2;i<=2;i++){
    const x=.115*i;
    box(dark,x,1.396,-5.72,.104,.01,.58);
    box(black,x,1.404,-5.87,.015,.012,.18);
    box(metal,x,1.422,-5.89+rand()*.12,.072,.024,.025);
    for(let j=0;j<4;j++){
      pipe(j===2?metal:black,x,1.427,-5.74+j*.065,.041,.056,.041);
      box(j===3?red:blue,x+.032,1.41,-5.74+j*.065,.012,.01,.019);
    }
  }
  for(const side of [-1,1]){
    const x=side*.71;
    pipe(black,x,1.43,-5.8,.324,.019,.324);
    pipe(metal,x,1.44,-5.8,.15,.014,.15);
    pipe(blue,x,1.447,-5.8,.105,.005,.105);
    for(let i=0;i<8;i++){
      box(i%3===0?blue:red,x+(i-3.5)*.056,1.41,-6.017,.046,.014,.041);
    }
    box(dark,x,1.47,-5.41,.4,.15,.05,.38);
    for(let i=0;i<40;i++){
      const h=rand()*.07;
      box(i%5===0?red:blue,x-.172+i*.0087,1.48,-5.442,.006,h,.006,.38);
    }
  }
  // Entrance and details behind the booth.
  box(black,-.52,1.16,7.96,1.65,2.32,.15);
  for(const side of [-1,1]){
    box(dark,-.52+side*.405,1.13,7.87,.787,2.26,.04);
    box(metal,-.52+side*.12,1.13,7.815,.037,.38,.07);
  }
  box(red,-.52,2.4,7.88,.54,.1,.08);
  glow(-.52,2.4,7.79,0xff1008,2,.8);
  box(black,0,.59,-5.72,3,1.18,.94);
  box(dark,0,1.22,-5.72,3.17,.1,1.07);
  for(let i=-14;i<=14;i++)box(dark,i*.1,.6,-5.237,.032,1.08,.017);
  box(red,0,.1,-5.22,2.96,.018,.018);
  for(const x of [-.71,0,.71]){
    box(black,x,1.33,-5.72,.68,.12,.68);
    if(x)pipe(metal,x,1.41,-5.8,.36,.034,.36);
    for(let j=0;j<7;j++)box(j%2?red:blue,x-.23+j*.075,1.402,-5.46,.044,.015,.048);
  }
  // Bar, stools and backlit bottles along the right wall.
  box(dark,2.17,.56,4.99,.61,1.13,5.6);
  box(metal,2.17,1.15,4.99,.76,.07,5.78);
  box(red,1.851,1.08,4.99,.02,.02,5.5);
  for(let j=0;j<6;j++){
    const z=2.86+j*.84;
    box(black,1.31,.76,z,.45,.08,.45);
    for(const a of [-.18,.18])for(const b of [-.18,.18])box(metal,1.31+a,.36,z+b,.035,.72,.035);
    box(dark,1.31,.23,z,.4,.03,.4);
  }
  for(const y of [1,1.48,1.96]){
    box(metal,3.79,y,5.15,.4,.04,5.47);
    box(red,3.952,y+.1,5.15,.02,.14,5.47);
    for(let i=0;i<35;i++){
      const z=2.56+i*.15,h=.14+rand()*.14;
      pipe(black,3.76,y+h/2,z,.106,h,.106);
      pipe(dark,3.76,y+h,z,.046,.17,.046);
      pipe(metal,3.76,y+h/2,z,.11,.085,.11);
    }
  }
  for(const x of [-1.5,-.7,.1,1.5])box(white,x,2.56,5,.035,.03,4.2);
  light(2.97,2.4,5,0xff4936,22,7);
  light(0,2.29,3.47,0xffe1c7,10,7);
  light(-1.2,4.82,-.2,0x6677ff,26,9);
  for(const z of [-1,2,5]){
    box(dark,-3.63,.82,z,.73,1.64,1.36);
    box(metal,-3.63,1.67,z,.8,.05,1.42);
  }
  for(const x of [-2.8,-1,1,2.8]){
    box(dark,x,3.33,3.11,1.7,.55,.93);
    box(dark,x,3.67,3.52,1.7,.68,.17);
    box(metal,x,3.53,1.98,1.1,.05,.62);
    pipe(dark,x,3.28,1.98,.1,.52,.1);
  }
  for(const [geo,materials] of batches)for(const [mat,matrices] of materials){
    const group=new T.InstancedMesh(geo,mat,matrices.length);
    matrices.forEach((matrix,i)=>group.setMatrixAt(i,matrix));
    scene.add(group);
  }

  const views=[
    [0,1.62,.64,-.05,.015],[.12,1.67,-6.68,pi,-.21],
    [-.52,1.62,3.02,-2.08,-.08],[-.74,4.62,1.48,.07,-.53]
  ];
  let yaw=0,pitch=0,spot=0,drag,frame,active=false,last=0,path;
  const keys=new Set();
  const resize=()=>{
    const w=host.clientWidth,h=host.clientHeight;
    if(!w||!h)return;
    camera.aspect=w/h;camera.fov=w<h?88:70;camera.updateProjectionMatrix();
    renderer.setSize(w,h,false);draw();
  };
  const observer=new ResizeObserver(resize);
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const draw=()=>{
    camera.rotation.set(pitch,yaw,0,'YXZ');
    renderer.render(scene,camera);
  };
  function go(i,animate=true){
    spot=i;
    [...controls.children].forEach((b,n)=>b.setAttribute('aria-pressed',String(i===n)));
    const [x,y,z,angle,tilt]=views[i];
    const to=new T.Vector3(x,y,z);
    if(animate && !motion.matches && camera.position.distanceTo(to)<5.4 && i!==1 && camera.position.z>-5 && camera.position.y===y){
      path={t:performance.now(),from:camera.position.clone(),to,yaw,pitch,delta:Math.atan2(Math.sin(angle-yaw),Math.cos(angle-yaw)),tilt};
    }else{
      path=null;camera.position.copy(to);yaw=angle;pitch=tilt;
    }
    draw();
  }
  [...controls.children].forEach((b,i)=>b.onclick=()=>go(i));
  let touchOrigin;
  canvas.onpointerdown=e=>{touchOrigin=e.pointerType==='touch'?[e.clientX,e.clientY]:null;drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);path=null};
  canvas.onpointermove=e=>{
    if(!drag)return;
    yaw+=(e.clientX-drag[0])*.005;
    pitch=T.MathUtils.clamp(pitch+(e.clientY-drag[1])*.005,-1.42,1.42);
    drag=[e.clientX,e.clientY];draw();
  };
  let walkUntil=0;
  canvas.onpointerup=e=>{
    if(touchOrigin && Math.hypot(e.clientX-touchOrigin[0],e.clientY-touchOrigin[1])<9)walkUntil=performance.now()+320;
    touchOrigin=null;
  };
  canvas.onlostpointercapture=canvas.onpointercancel=()=>drag=null;
  const down=e=>{if(['KeyA','KeyD','KeyW','KeyS','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code)){
    keys.add(e.code);e.preventDefault();path=null;
  }};
  const up=e=>keys.delete(e.code);
  const blur=()=>keys.clear();
  function tick(now){
    if(!active)return;
    const dt=Math.min((now-last)/1000,.06);
    last=now;
    if(path){
      const a=Math.min((now-path.t)/760,1),k=a*a*(3-2*a);
      camera.position.lerpVectors(path.from,path.to,k);
      yaw=path.yaw+path.delta*k;pitch=path.pitch+(path.tilt-path.pitch)*k;
      if(a===1){path=null;draw()}
    }
    const v=c=>Number(keys.has(c));
    yaw+=(v('ArrowLeft')-v('ArrowRight'))*dt*1.6;
    const walk=Number(now<walkUntil)+v('KeyW')-v('KeyS')+v('ArrowUp')-v('ArrowDown'),side=v('KeyD')-v('KeyA');
    if(walk||side){
      const p=camera.position,step=dt*2.7/Math.hypot(walk,side);
      const nextX=p.x+step*(side*Math.cos(yaw)-walk*Math.sin(yaw));
      const nextZ=p.z-step*(side*Math.sin(yaw)+walk*Math.cos(yaw));
      const range=spot===1?[-2.12,2.12,-7.42,-6.35]:spot===3?[-3.44,3.44,1.32,1.61]:[-2.41,1.48,-4.74,7.41];
      const valid=(x,z)=>!(spot!==1&&spot!==3&&z>2.4&&x>.83) && Math.hypot(x+2.35,z-1.64)>.44;
      if(valid(nextX,p.z))p.x=T.MathUtils.clamp(nextX,range[0],range[1]);
      if(valid(p.x,nextZ))p.z=T.MathUtils.clamp(nextZ,range[2],range[3]);
    }
    if(keys.size||path||walk)draw();
    frame=requestAnimationFrame(tick);
  }
  host.replaceChildren(canvas);
  return {
    start(){
      if(!host.closest('dialog').open)return;
      active=true;resize();go(0,false);
      observer.observe(host);window.addEventListener('keydown',down);window.addEventListener('keyup',up);window.addEventListener('blur',blur);
      frame=requestAnimationFrame(tick);
    },
    stop(){
      active=false;keys.clear();observer.disconnect();cancelAnimationFrame(frame);
      window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',blur);
    }
  };
}
