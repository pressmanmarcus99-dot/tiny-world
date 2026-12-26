/**
 * Lightweight real-time 3D cinema stage. All geometry is generated locally;
 * no external models, textures, or long offline renders are required.
 * This is a stylized 3D trailer-stage renderer, not a finished feature-film renderer.
 */
type V3 = [number, number, number];
type Obj = { shape: 'cube'|'sphere'|'cone'|'cylinder'; p: V3; s: V3; c: [number,number,number]; r?: V3 };
type FilmScene = { title: string; objects: (t:number,shot:number)=>Obj[]; };

const C = (hex:number):[number,number,number]=>[((hex>>16)&255)/255,((hex>>8)&255)/255,(hex&255)/255];
const cubeData = ():number[] => {
 const faces:[V3,V3,V3,V3,V3,V3][] = [
 [[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1],[0,0,1],[0,0,1]],
 [[-1,1,-1],[1,1,-1],[1,-1,-1],[-1,-1,-1],[0,0,-1],[0,0,-1]],
 [[-1,-1,-1],[-1,-1,1],[-1,1,1],[-1,1,-1],[-1,0,0],[-1,0,0]],
 [[1,-1,1],[1,-1,-1],[1,1,-1],[1,1,1],[1,0,0],[1,0,0]],
 [[-1,1,1],[1,1,1],[1,1,-1],[-1,1,-1],[0,1,0],[0,1,0]],
 [[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1],[0,-1,0],[0,-1,0]]
 ];
 const out:number[]=[];
 for(const f of faces){const n=f[4];for(const k of [0,1,2,0,2,3]){const v=f[k];out.push(...v,...n);}}
 return out;
};
const sphereData = ():number[] => {
 const out:number[]=[];const rings=12,segs=18;
 for(let y=0;y<rings;y++){const a0=Math.PI*y/rings,a1=Math.PI*(y+1)/rings;
  for(let x=0;x<segs;x++){const b0=2*Math.PI*x/segs,b1=2*Math.PI*(x+1)/segs;
   const pt=(a:number,b:number):V3=>[Math.sin(a)*Math.cos(b),Math.cos(a),Math.sin(a)*Math.sin(b)];
   const q=[pt(a0,b0),pt(a1,b0),pt(a1,b1),pt(a0,b0),pt(a1,b1),pt(a0,b1)];
   for(const v of q)out.push(...v,...v);
  }
 }return out;
};
const tubeData=(cone:boolean):number[]=>{
 const out:number[]=[];const n=20;
 for(let i=0;i<n;i++){const a=i*2*Math.PI/n,b=(i+1)*2*Math.PI/n;
  const p=(ang:number,z:number):V3=>[(cone?(1-z*.82):1)*Math.cos(ang),(cone?(1-z*.82):1)*Math.sin(ang),z*2-1];
  const nrm=(ang:number):V3=>[Math.cos(ang),Math.sin(ang),cone ? 0.5 : 0.8];
  const q=[p(a,0),p(b,0),p(b,1),p(a,0),p(b,1),p(a,1)];
  for(let j=0;j<6;j++){const v=q[j],nn=nrm(j===1||j===2||j===4?b:a);out.push(...v,...nn);}
 }return out;
};
const mul=(a:number[],b:number[]):number[]=>{const o=new Array(16).fill(0);for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)o[c*4+r]+=a[k*4+r]*b[c*4+k];return o;};
const model=(p:V3,s:V3,r:V3=[0,0,0])=>{
 const [x,y,z]=r,[sx,sy,sz]=s;const cx=Math.cos(x),xx=Math.sin(x),cy=Math.cos(y),xy=Math.sin(y),cz=Math.cos(z),xz=Math.sin(z);
 const T=[1,0,0,0,0,1,0,0,0,0,1,0,p[0],p[1],p[2],1];
 const Rz=[cz,xz,0,0,-xz,cz,0,0,0,0,1,0,0,0,0,1];
 const Ry=[cy,0,-xy,0,0,1,0,0,xy,0,cy,0,0,0,0,1];
 const Rx=[1,0,0,0,0,cx,xx,0,0,-xx,cx,0,0,0,0,1];
 const S=[sx,0,0,0,0,sy,0,0,0,0,sz,0,0,0,0,1];
 return mul(T,mul(Rz,mul(Ry,mul(Rx,S))));
};
const perspective=(f:number,a:number,n:number,far:number)=>{
 const q=1/Math.tan(f/2),nf=1/(n-far);
 return [q/a,0,0,0,0,q,0,0,0,0,(far+n)*nf,-1,0,0,2*far*n*nf,0];
};
const lookAt=(eye:V3,center:V3)=>{
 const norm=(v:V3):V3=>{const l=Math.hypot(...v)||1;return [v[0]/l,v[1]/l,v[2]/l];};
 const cross=(a:V3,b:V3):V3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
 const sub=(a:V3,b:V3):V3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
 const z=norm(sub(eye,center)),x=norm(cross([0,0,1],z)),y=cross(z,x);
 return [x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-(x[0]*eye[0]+x[1]*eye[1]+x[2]*eye[2]),-(y[0]*eye[0]+y[1]*eye[1]+y[2]*eye[2]),-(z[0]*eye[0]+z[1]*eye[1]+z[2]*eye[2]),1];
};
const add=(a:Obj[],shape:Obj['shape'],p:V3,s:V3,color:number,r?:V3)=>{a.push({shape,p,s,c:C(color),r});};
const person=(a:Obj[],x:number,y:number,z:number,shirt:number,pants:number,skin:number,pose=0)=>{
 const phase=performance.now()/230+pose;
 const swing=Math.sin(phase)*.38;
 const stride=Math.cos(phase)*.15;
 const travel=Math.sin(phase*.34)*.78;
 const lean=Math.sin(phase*.55)*.1;
 const px=x+travel;
 add(a,'cylinder',[px,y,z+1.12],[.27,.22,.43],shirt,[0,0,pose*.08+lean]);
 add(a,'sphere',[px,y,z+1.72],[.23,.23,.25],skin,[0,0,lean*.5]);
 add(a,'sphere',[px,y,z+1.91],[.22,.22,.12],pants);
 add(a,'cylinder',[px-.14,y,z+.48+stride],[.11,.11,.48],pants,[0,0,-.04+swing]);
 add(a,'cylinder',[px+.14,y,z+.48-stride],[.11,.11,.48],pants,[0,0,.04-swing]);
 add(a,'cylinder',[px-.31,y,z+1.12],[.095,.095,.39],shirt,[0,Math.PI/2,-.18+pose*.12+swing]);
 add(a,'cylinder',[px+.31,y,z+1.12],[.095,.095,.39],shirt,[0,Math.PI/2,.18-pose*.12-swing]);
 add(a,'sphere',[px-.48,y,z+1.12+swing*.2],[.105,.105,.11],skin);
 add(a,'sphere',[px+.48,y,z+1.12-swing*.2],[.105,.105,.11],skin);
};

function sceneFor(id:string):FilmScene{
 const title=id;
 const objects=(t:number,shot:number):Obj[]=>{
  const a:Obj[]=[];const ground=0x18202b;
  add(a,'cube',[0,0,-.35],[9,9,.3],ground);
  const skyline=(col:number)=>{for(let i=0;i<9;i++)add(a,'cube',[-7+i*1.7,4,1+(i%3)*.45],[.7,.7,1+(i%3)*.45],col);}
  if(id==='claws'){
   person(a,-3,-1,.12,0x287c92,0x263d50,0xd7a77e,.5);person(a,3,-1.4,.12,0xd0a34b,0x51453b,0xe0b58e,-.3);
   add(a,'cube',[0,2,.15],[8,5,.18],0x287b9c);for(let i=0;i<5;i++)add(a,'cube',[-6+i*3,-1,.3],[1.1,.7,.55],0xd4b78a);
   add(a,'sphere',[Math.sin(t*1.1)*1.5,0,1.1],[1.35,.8,.65],0xb83e2f,[0,0,t*.3]);
   for(let k=-1;k<=1;k++){add(a,'cylinder',[k*.75,-.1,.48],[.12,.75,.12],0x7c3027,[Math.PI/2,0,k*.35]);}
   for(const x of [-1.65,1.65]){add(a,'sphere',[x,-.05,1.45],[.65,.55,.55],0xc84a35);add(a,'sphere',[x*1.25,-.25,1.9],[.22,.22,.22],0xf2dfb6);}
   add(a,'cone',[Math.sin(t)*2.2,1.5,1],[.3,.3,1.2],0x66d4ed,[Math.PI/2,0,0]);
  }else if(id==='crustaceous-park'){
   person(a,-3,-1,.12,0x527cbd,0x394b3d,0xe0b28b,.2);person(a,3,-1.2,.12,0xc58c45,0x554a39,0xc98f6c,-.2);
   skyline(0x315c43);for(let i=0;i<5;i++){add(a,'cylinder',[-6+i*3,2,.7],[.22,.22,1.1],0x5b4630);add(a,'sphere',[-6+i*3,2,2],[1,1,1],0x3d8b50);}
   const x=Math.sin(t*.55)*1.8;add(a,'sphere',[x,0,1.15],[1.1,.48,.65],0x5b9b48);add(a,'sphere',[x+1,0,1.55],[.62,.42,.55],0x6cad54);add(a,'cone',[x+1.4,-.03,1.25],[.18,.18,.7],0x426c39,[0,Math.PI/2,0]);
   for(let i=0;i<4;i++)add(a,'cylinder',[x-.65+i*.4,-.1,.35],[.12,.12,.65],0x426c39,[0,0,Math.PI/2]);
   add(a,'cube',[0,-2,.7],[4,.12,.8],0xc7a76c);
  }else if(id==='lord-of-the-things'){
   person(a,0,-2,.12,0x527dba,0x333b4c,0xd6a77f,.4);
   for(let x=-6;x<=6;x+=3){add(a,'cube',[x,2,1.4],[.12,3,.12],0x8a6847);for(let z=.7;z<3;z+=1)add(a,'cube',[x,2,z],[1.3,.5,.08],0x9c744e);}
   add(a,'sphere',[Math.sin(t)*2,0,1],[.65,.65,.65],0xd3a64d);add(a,'cube',[Math.sin(t)*2,-.3,1.8],[.18,.18,.8],0xe4c66e,[0,0,t]);
   add(a,'cone',[-2,0,1],[.35,.35,.8],0x527dba,[0,0,t]);add(a,'cube',[2,0,.8],[.9,.12,.15],0x9d5542,[0,0,t*2]);
  }else if(id==='spaceballs-lost-lunch'){
   person(a,-3,-2,.12,0x687db5,0x31364c,0xd8b18b,.2);person(a,3,-2,.12,0xb9a0d7,0x463d57,0xe7c4a0,-.2);
   add(a,'sphere',[0,4,0],[3,3,3],0x4b4c8f);for(let i=0;i<12;i++){const ang=i*Math.PI/6;add(a,'sphere',[Math.cos(ang)*5,3+Math.sin(ang)*2,1],[.18,.18,.18],0xeee0a0);}
   add(a,'cone',[Math.sin(t)*2,-1,1],[.7,.55,1.9],0x8c9fc9,[Math.PI/2,0,Math.PI/2]);add(a,'cube',[Math.sin(t)*2,-1,2.5],[.65,.22,.2],0xd9e2f2);
   add(a,'cylinder',[0,-.8,1.15],[.65,.65,.16],0x6c9b42);add(a,'cylinder',[0,-.8,1.38],[.65,.65,.1],0x9b4c38);add(a,'cylinder',[0,-.8,1.55],[.65,.65,.12],0xe5d3a0);
  }else if(id==='revengers'){
   person(a,-5,-1,.12,0x3d7eb5,0x303b51,0xd5a17f,.2);person(a,-2.5,-1,.12,0xb44b42,0x343a4b,0xc58d6d,-.2);person(a,0,-1,.12,0x8d6cb2,0x303b51,0xd9b18d,.5);person(a,2.5,-1,.12,0x4c9a9a,0x343a4b,0xb97f61,-.3);
   for(let i=0;i<5;i++){const x=-4+i*2;add(a,'cylinder',[x,0,1.05],[.25,.25,.72],i%2?0x3d7eb5:0xa8463e);add(a,'sphere',[x,0,2],[.42,.42,.42],0xd9b18d);add(a,'cube',[x,-.05,.55],[.65,.28,.2],0x303b51);}
   add(a,'sphere',[0,2,2],[.22,.22,.22],0xd8a84b);
   add(a,'cube',[Math.sin(t)*.7,0,1.4],[.7,.7,.7],0xb24b46,[t*.5,t,0]);
  }else if(id==='christmas-star'){
   person(a,-2,-2,.12,0x9b4241,0x35445b,0xd9ae8b,.3);person(a,1,-2,.12,0x426b9b,0x38455c,0xc58f70,-.2);person(a,4,-2,.12,0x657d55,0x4a493f,0xd9b28e,.1);
   for(let i=0;i<8;i++){const x=-7+i*2;add(a,'cone',[x,2,.95],[.8,.8,1.8],0x1e633c);}
   add(a,'cone',[0,1,1.3],[3,2,1.4],0x73839b);add(a,'sphere',[Math.sin(t)*.3,0,3.2],[.55,.55,.55],0xffdf73);add(a,'sphere',[Math.sin(t)*.3,0,3.2],[.9,.9,.9],0xf4d477);
   add(a,'cube',[0,-2,.5],[2,.2,.5],0x916a45);
  }else if(id==='santas-last-delivery'){
   person(a,-3,-1,.12,0x4b9a58,0x354536,0xd6a77f,.2);person(a,3,-1,.12,0x456b9d,0x343d4a,0xc58f70,-.2);person(a,0,-2,.12,0xb5413c,0x6a3030,0xe2b995,.1);
   skyline(0x253c65);add(a,'cube',[Math.sin(t)*1.2,0,2],[1.4,.35,.35],0xb83e3e);add(a,'sphere',[Math.sin(t)*1.2-.7,0,2],[.4,.4,.4],0x9a342f);
   for(let i=0;i<3;i++){add(a,'sphere',[Math.sin(t)*1.2-1.8+i*.65,-.2,2.3],[.32,.3,.35],0x8b6347);add(a,'cone',[Math.sin(t)*1.2-1.8+i*.65,-.2,2.8],[.16,.16,.3],0x65472e);}
   add(a,'cube',[Math.sin(t)*1.2,0,2.65],[.6,.45,.35],0x36a36a);
  }else if(id==='operation-nightfall'){
   person(a,-2,-1,.12,0x344a67,0x202b3d,0xc99c7a,.5);person(a,3,-1,.12,0x554f67,0x242b3a,0xd4aa89,-.2);
   skyline(0x263a59);add(a,'cube',[0,1,1.8],[.8,.8,2.2],0x53677f);add(a,'sphere',[Math.sin(t)*1.8,-.2,1.5],[.35,.28,.65],0x182331);add(a,'sphere',[Math.sin(t)*1.8,-.2,2.3],[.27,.25,.27],0xd6bda0);
   add(a,'cylinder',[3,2,3],[.12,.12,2.8],0x8ea2bb,[0,0,.2]);add(a,'cube',[0,2.5,4],[3,.08,.08],0x4b86b7);
  }else if(id==='voltage'){
   person(a,-2,-1,.12,0x2d8db9,0x263c54,0xc98f6d,.5);person(a,2,-1,.12,0x9b6cbd,0x30384c,0xd6a77f,-.2);person(a,4,1,.12,0x424b67,0x222b3b,0xb88668,.2);
   skyline(0x2b4661);add(a,'cylinder',[0,2,2],[.08,.08,3],0x7d8794);add(a,'sphere',[Math.sin(t*1.5)*1.5,0,1.2],[.42,.32,.62],0x2d8db9);add(a,'sphere',[Math.sin(t*1.5)*1.5,0,2],[.3,.3,.3],0xd9b18d);
   for(let i=0;i<5;i++)add(a,'cone',[Math.sin(t*3+i)*1.8,0,1.5+i*.15],[.08,.08,.6],0x79dcff,[0,0,t*3+i]);
   for(let x=-4;x<=4;x+=2)add(a,'cube',[x,2,.5],[.1,.1,1.5],0x8b98a6);
  }else if(id==='shadowkeeper'){
   person(a,-2,-1,.12,0x56517d,0x29283c,0xc99778,.4);person(a,2,-1,.12,0x7a6b9e,0x333047,0xd9b18d,-.2);
   for(let i=0;i<7;i++){add(a,'cylinder',[-6+i*2,2,1.7],[.32,.32,1.7],0x4e4a66);add(a,'cone',[-6+i*2,2,3.6],[.5,.5,.5],0x68617d);}
   add(a,'sphere',[Math.sin(t*.7)*1.4,0,1.6],[.85,.45,1.1],0x171622);add(a,'sphere',[Math.sin(t*.7)*1.4,0,2.65],[.4,.38,.42],0x26213b);add(a,'sphere',[0,-.2,3.5],[.35,.35,.35],0xd6bb6b);
  }
  const act=shot%4;
  // Distinct set pieces change as the story advances, rather than leaving one static stage behind.
  if(id==='claws'){
   if(act===0){add(a,'cylinder',[-6,1,1.4],[.16,.16,1.5],0xe1d4b2);add(a,'cone',[-6,1,3],[.35,.35,.5],0xd6b98b);}
   if(act===1){add(a,'cylinder',[5,1,1.8],[.35,.35,1.8],0x637b89);add(a,'cone',[5,1,3.7],[.55,.55,.35],0x8ad5e4);}
   if(act===2){for(let i=0;i<4;i++)add(a,'sphere',[-5+i*3,2,1+Math.sin(t*2+i)*.25],[1.3,.35,.4],0x3d9dbb);}
   if(act===3){for(let i=0;i<5;i++)add(a,'cone',[-5+i*2,-3,.45],[.35,.35,.9],0x3d9b77);}
  }else if(id==='crustaceous-park'){
   if(act===0){add(a,'cube',[0,-3,1.1],[3,.18,1.1],0xb78b4f);add(a,'cube',[0,-3,2.4],[2.8,.16,.2],0x3f7548);}
   if(act===1){for(let x=-3;x<=3;x+=1.5)add(a,'cylinder',[x,-3,1],[.09,.09,1],0x9b805c);}
   if(act===2){add(a,'cube',[4,1,1.4],[.15,2,.15],0x795b3a,[0,0,.7]);}
   if(act===3){for(let x=-6;x<=6;x+=3)add(a,'sphere',[x,3,.8],[1.3,1.3,.8],0x4b9957);}
  }else if(id==='lord-of-the-things'){
   if(act===0){add(a,'cube',[0,4,2],[2.2,.12,.8],0x9b744b);}
   if(act===1){add(a,'cylinder',[0,2,1.6],[1.1,1.1,.12],0x8b62ba);add(a,'sphere',[0,2,1.7],[.8,.8,.8],0xc7a8ee);}
   if(act===2){for(let i=0;i<8;i++)add(a,'cube',[-5+i*1.4,0,2+Math.sin(t*3+i)*.7],[.3,.3,.3],i%2?0x8b6cbe:0xc18a54,[t+i,0,t*2]);}
   if(act===3){add(a,'cube',[0,-4,1],[2.2,.2,1.1],0x5b8c65);add(a,'sphere',[0,-4,2.4],[.6,.6,.6],0xd4bb76);}
  }else if(id==='spaceballs-lost-lunch'){
   if(act===0){add(a,'sphere',[-5,4,1],[2,2,2],0x5a4e99);}
   if(act===1){for(let i=0;i<7;i++)add(a,'sphere',[-6+i*2,3+Math.sin(i)*1.5,1],[.3,.3,.3],0x8d91a7);}
   if(act===2){for(let i=0;i<4;i++)add(a,'cone',[4+i*.8,2+i*.25,1],[.35,.35,.9],0x777d9c,[0,0,t*.2]);}
   if(act===3){add(a,'cube',[0,3,1],[3,.18,1.2],0x8c7caa);add(a,'sphere',[0,3,2.4],[.4,.4,.4],0xe7d6a2);}
  }else if(id==='revengers'){
   if(act===0){add(a,'cube',[0,3,1.7],[1.2,1.2,1.7],0x9d4644);add(a,'sphere',[0,3,3.7],[.45,.45,.45],0xe1b75e);}
   if(act===1){for(let i=0;i<5;i++)add(a,'cylinder',[-4+i*2,3,1.6],[.08,.08,1.6],0x9b71b5,[0,0,t+i]);}
   if(act===2){add(a,'sphere',[0,3,2],[1.2,1.2,1.2],0x4f9ac2);}
   if(act===3){for(let x=-6;x<=6;x+=3)add(a,'cube',[x,4,.7],[1,.3,.7],0x3f7d61);}
  }else if(id==='christmas-star'){
   if(act===0){add(a,'cone',[0,4,2],[2.2,2.2,2.5],0x6d7f9a);}
   if(act===1){for(let i=0;i<24;i++)add(a,'sphere',[-7+(i%8)*2,-2+Math.floor(i/8)*2,2+Math.sin(t*4+i)*.5],[.07,.07,.07],0xd9e7f2);}
   if(act===2){add(a,'cube',[0,1,1],[3,.15,.2],0x9fb8d1,[0,0,.15]);}
   if(act===3){add(a,'cylinder',[0,1,1.2],[.65,.65,.18],0xc6a34f);add(a,'cone',[0,1,2],[.5,.5,.65],0xffe08b);}
  }else if(id==='santas-last-delivery'){
   if(act===0){add(a,'cube',[0,3,1],[2.4,.4,.3],0x9d3436);add(a,'sphere',[-1,3,1.6],[.4,.4,.4],0x8b6347);}
   if(act===1){for(let i=0;i<6;i++)add(a,'cube',[-6+i*2,4,1],[.8,.8,1.8],0x293e65);}
   if(act===2){for(let i=0;i<18;i++)add(a,'sphere',[-7+(i%6)*2,-2+Math.floor(i/6)*2,3+Math.sin(t*3+i)*.3],[.08,.08,.08],0xe1e8f3);}
   if(act===3){add(a,'cube',[0,-4,1.1],[1.8,.15,1.1],0x7c4b38);add(a,'cube',[0,-4,2.3],[.35,.15,.2],0xd7b36d);}
  }else if(id==='operation-nightfall'){
   if(act===0){add(a,'cube',[0,4,2],[1.1,1.1,2.2],0x526987);add(a,'cylinder',[0,4,4.5],[.12,.12,.5],0x9cb9d6);}
   if(act===1){add(a,'cube',[0,2,.3],[5,.3,.3],0x43546c);for(let x=-4;x<=4;x+=2)add(a,'cylinder',[x,2,.7],[.08,.08,.7],0x6b8199);}
   if(act===2){add(a,'sphere',[0,3,2],[1.2,1.2,1.2],0x4e9cc4);add(a,'cylinder',[0,3,2],[.18,.18,2],0x9ab9d0,[Math.PI/2,0,0]);}
   if(act===3){add(a,'cone',[0,3,4],[.25,.25,2],0x69c8ec,[Math.PI/2,0,0]);}
  }else if(id==='voltage'){
   if(act===0){add(a,'cube',[0,4,1.5],[2,.8,1.5],0x556b83);add(a,'cylinder',[0,4,3.2],[.12,.12,.3],0xb8d4e7);}
   if(act===1){for(let i=0;i<8;i++)add(a,'cube',[-7+i*2,4,.6],[.8,.8,.6],0x202a3b);}
   if(act===2){for(let i=0;i<7;i++)add(a,'cone',[Math.sin(t*4+i)*4,2,1.5+i*.2],[.08,.08,.9],0x76ddff,[0,0,t*3+i]);}
   if(act===3){for(let i=0;i<8;i++)add(a,'sphere',[-7+i*2,4,2],[.12,.12,.12],0xf4d66f);}
  }else if(id==='shadowkeeper'){
   if(act===0){add(a,'cube',[0,4,1.4],[2,.25,1.4],0x625c79);}
   if(act===1){add(a,'cylinder',[0,3,1.7],[.18,.18,1.6],0xd1b56d);add(a,'sphere',[0,3,2.7],[.35,.35,.35],0xffe5a0);}
   if(act===2){add(a,'sphere',[0,3,2],[1.5,1.5,1.5],0x161522);add(a,'cone',[0,3,3.6],[.6,.6,.9],0x3a3159);}
   if(act===3){for(let i=0;i<6;i++)add(a,'sphere',[-6+i*2,4,1],[.35,.35,.35],0x7d78a1);}
  }
  // Shared cinematic atmosphere: distant floating particles and practical light beacons.
  for(let i=0;i<8;i++)add(a,'sphere',[-6+i*1.7,3+Math.sin(t*.7+i)*.5,4+(i%3)*.45],[.045,.045,.045],0xd9d7c8);
  return a;
 };
 return {title,objects};
}

export class Cinema3D {
 private gl:WebGLRenderingContext|null=null; private raf=0; private start=0; private stopped=false; private buffers=new Map<string,WebGLBuffer>(); private program:WebGLProgram|null=null;
 constructor(private canvas:HTMLCanvasElement,private filmId:string,private onTime:(seconds:number)=>void=()=>{},private shotPlan:{eye:V3;target:V3}[]=[],private shotDuration=8){this.start=performance.now();this.init();}
 private shader(type:number,src:string){const gl=this.gl!;const s=gl.createShader(type)!;gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s)||'shader error');return s;}
 private init(){
  const gl=this.canvas.getContext('webgl',{antialias:true,alpha:false,powerPreference:'low-power'});if(!gl)return;this.gl=gl;
  const vs=this.shader(gl.VERTEX_SHADER,`attribute vec3 aPosition;attribute vec3 aNormal;uniform mat4 uMvp;uniform mat4 uModel;varying vec3 vNormal;void main(){gl_Position=uMvp*vec4(aPosition,1.0);vNormal=mat3(uModel)*aNormal;}`);
  const fs=this.shader(gl.FRAGMENT_SHADER,`precision mediump float;uniform vec3 uColor;varying vec3 vNormal;void main(){float light=.35+.65*max(dot(normalize(vNormal),normalize(vec3(-.4,-.6,.9))),0.0);gl_FragColor=vec4(uColor*light,1.0);}`);
  const p=gl.createProgram()!;gl.attachShader(p,vs);gl.attachShader(p,fs);gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p)||'link error');this.program=p;
  for(const [key,data] of [['cube',cubeData()],['sphere',sphereData()],['cone',tubeData(true)],['cylinder',tubeData(false)]] as [string,number[]][]){const b=gl.createBuffer()!;gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);this.buffers.set(key,b);}
  gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);this.draw();
 }
 private draw=()=>{
  if(this.stopped)return;const gl=this.gl;if(!gl){this.raf=requestAnimationFrame(this.draw);return;}
  const w=Math.max(1,this.canvas.clientWidth),h=Math.max(1,this.canvas.clientHeight),d=Math.min(1.5,window.devicePixelRatio||1);this.canvas.width=Math.round(w*d);this.canvas.height=Math.round(h*d);gl.viewport(0,0,this.canvas.width,this.canvas.height);
  const elapsed=(performance.now()-this.start)/1000;const duration=this.shotPlan.length*this.shotDuration;if(duration>0&&elapsed>=duration){this.onTime(duration);this.stopped=true;return;}this.onTime(elapsed);
  const shot=Math.min(Math.max(0,this.shotPlan.length-1),Math.floor(elapsed/this.shotDuration));
  const palette=this.filmId==='christmas-star'?[.055,.08,.13]:this.filmId==='claws'?[.025,.12,.18]:[.035,.045,.075];
  gl.clearColor(palette[0],palette[1],palette[2],1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  const p=this.program!;gl.useProgram(p);
  const planned=this.shotPlan[shot];
  const baseEye:[number,number,number]=planned?.eye??[Math.sin(elapsed*.12)*.75,-11+Math.sin(shot*.7)*.35,5.2+Math.sin(elapsed*.17)*.25];
  const baseTarget:[number,number,number]=planned?.target??[0,0,1.1];
  // Three camera edits inside every scene: wide establishing shot, moving medium, close reaction.
  const sceneProgress=(elapsed%this.shotDuration)/this.shotDuration;
  const cameraCut=Math.min(2,Math.floor(sceneProgress*3));
  const zoom=cameraCut===0?1:cameraCut===1?.82:.7;
  const side=(cameraCut===1?-.62:cameraCut===2?.68:0)*(shot%2===0?1:-1);
  const eye:[number,number,number]=[
   baseTarget[0]+(baseEye[0]-baseTarget[0])*zoom+side+Math.sin(elapsed*.7)*.08,
   baseTarget[1]+(baseEye[1]-baseTarget[1])*zoom,
   baseTarget[2]+(baseEye[2]-baseTarget[2])*zoom+Math.sin(elapsed*.55)*.1
  ];
  const target:[number,number,number]=[
   baseTarget[0]+Math.sin(elapsed*.42)*.22,
   baseTarget[1]+Math.cos(elapsed*.31)*.12,
   baseTarget[2]+Math.sin(elapsed*.6)*.05
  ];
  const vp=mul(perspective(0.78,this.canvas.width/this.canvas.height,.1,100),lookAt(eye,target));
  const scene=sceneFor(this.filmId);const objs=scene.objects(elapsed,shot);
  const pos=gl.getAttribLocation(p,'aPosition'),normal=gl.getAttribLocation(p,'aNormal'),mvpLoc=gl.getUniformLocation(p,'uMvp'),modelLoc=gl.getUniformLocation(p,'uModel'),colorLoc=gl.getUniformLocation(p,'uColor');
  for(const o of objs){const b=this.buffers.get(o.shape);if(!b)continue;gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.enableVertexAttribArray(pos);gl.enableVertexAttribArray(normal);gl.vertexAttribPointer(pos,3,gl.FLOAT,false,24,0);gl.vertexAttribPointer(normal,3,gl.FLOAT,false,24,12);
   const m=model(o.p,o.s,o.r),mvp=mul(vp,m);gl.uniformMatrix4fv(mvpLoc,false,new Float32Array(mvp));gl.uniformMatrix4fv(modelLoc,false,new Float32Array(m));gl.uniform3fv(colorLoc,new Float32Array(o.c));gl.drawArrays(gl.TRIANGLES,0,o.shape==='cube'?36:o.shape==='sphere'?12*18*6:20*6);
  }
  this.raf=requestAnimationFrame(this.draw);
 };
 stop(){this.stopped=true;cancelAnimationFrame(this.raf);const gl=this.gl;if(gl){for(const buffer of this.buffers.values())gl.deleteBuffer(buffer);if(this.program)gl.deleteProgram(this.program);}}
}
