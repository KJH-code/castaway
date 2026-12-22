/* 20-terrain.js — CASTAWAY
   땅과 물 — 가지·잎 인스턴스 자료 · 나무껍질 · 땅 셰이더(바이옴 결·자갈밭) · 암석 재질 · 지형 청크(LOD) · 바다·하천 물
   (island_world (6).html 이 이 차례로 읽는다 — 차례와 묶음은 README.md 의 「코드 지도」에 있다) */
"use strict";

/* ============================================================================
   9) 3D 월드 렌더링
   ----------------------------------------------------------------------------
   · 지형은 16×16 셀 청크 144개로 분할한다. 청크마다 별도 Mesh라서 three.js의
     프레임 컬링이 그대로 먹고, 나중에 청크 단위 LOD·스트리밍으로 확장하기 쉽다.
   · 정점 색 + flatShading으로 텍스처 없이 바이옴을 표현하고,
     저해상도 렌더 타깃을 확대해 리썰 컴퍼니풍 픽셀 질감을 낸다.
   ========================================================================== */
const CH=32, NC=N/CH;                 // 32 × 24 = 768 → 청크 576개 (한 변 80 m)
let renderer,scene,camera,sun,hemi,amb,flash,ocean,riverMesh,propGroup;
const chunks=[];
/* renderScale — 그리는 캔버스를 창 크기의 몇 배로 잡는가. 가로·세로에 각각
   곱하므로 픽셀 수는 이 값의 제곱으로 간다(0.5 → 창의 1/4 픽셀).
   0.5 에서 1.0 으로 올렸다 = 픽셀 수 네 배. */
let renderScale=1.0, farScale=1.0, showProps=true;

const cv=document.getElementById('c');

/* 여러 조각을 한 덩어리로 합친다. InstancedMesh 는 지오메트리 하나만 인스턴스할 수
   있으므로, 참나무 수관처럼 여러 덩어리로 된 실루엣은 미리 합쳐 둬야 한다. */
/* ── 가지 치기 ───────────────────────────────────────────────────────────
   줄기에서 나온 원가지가 제 몸에서 곁가지를 치고, 곁가지가 또 곁가지를 친다.
   **몇 개를 치는가는 그 가지의 길이에 비례한다** — LIMB_SPACE 마다 하나씩.

   곁가지 길이 = 부모 가지의 길이 − 부모 밑동에서 곁가지가 붙은 데까지의 거리,
   거기에 ±0.1 m. 실제 나무에서 갈라진 두 가지의 끝이 대충 같은 높이에
   모이는 까닭이 이것이다 — 갈라진 자리에서 남은 만큼씩 더 자란다.

   잎은 곁가지를 치지 않은 **끝가지**에만 단다. 가지마다 달면 줄기 한복판에도
   잎덩이가 박혀 속이 꽉 찬 공처럼 보인다.

   길이는 전부 세계 단위(m)다 — ±0.1 m 이 글자 그대로 10 cm 이어야 하므로
   나무 크기(p.s)를 먼저 곱해 두고 센다. */
const _lbV=new THREE.Vector3(), _lbS=new THREE.Vector3(), _lbD=new THREE.Vector3(),
      _lbQ=new THREE.Quaternion(), _lbQ2=new THREE.Quaternion(),
      _lbE=new THREE.Euler(), _lbB=new THREE.Vector3();
const leafGeoTris={}, TREE_N={}, TREE_T={};   // 검사용 창구
const LIMB_MIN=0.06;
/* 짧은 가지(SHORT_LIMB 밑, m)는 3각 2마디(12 삼각형) 지오메트리로 따로 담는다 — 긴 가지는 4각 6마디(48).
   잔가지는 꺾임이 안 보이는데 똑같이 48 을 먹었다. 가지 j 가 어느 메시 몇 번인지는 p._lmap
   (≥0 긴 메시 p._lb 의 번호 · <0 이면 −(번호+1) 로 짧은 메시 p._ls). 잎 번호는 그대로 (_lbBase+j)*LPB. */
const SHORT_LIMB=0.5;
/* ── 가지·잎 인스턴스 자료 줄이기 ────────────────────────────────────────
   가지·잎은 섬 전체에 인스턴스가 900만(잎 608만 · 가지 320만)이고, 인스턴스마다 4×4 행렬(16 float = 64 B)을
   들고 있어 잎만 389 MB · 가지 205 MB 였다(JS 에 다 들고 있고, 다가간 칸은 GPU 에도 올라간다).
   그런데 가지·잎 행렬은 전부 **자리 · 회전 · 크기(가로 x=z, 세로 y)** 로 짠 것이다(가지는 굵기·길이, 잎은 0.82 비).
   그래서 **8 float(32 B)** 로 담는다: iA = (자리 x,y,z, 가로 크기) · iB = (회전 사원수 x,y,z, 세로 크기).
   사원수는 q 와 −q 가 같은 회전이므로 w 를 늘 0 이상으로 맞춰 두고 w = √(1−x²−y²−z²) 로 되살린다.
   셰이더가 정점마다 행렬을 다시 짠다(`INST_DECL` · `iCompose` — Matrix4.compose 와 같은 식).
   **Three 의 인스턴싱 조각 셋(defaultnormal·project·worldpos)은 `instanceMatrix` 대신 매크로 `INST_MAT` 를
   쓰게 고쳐 두었다** — 재질에 `INST_C` 를 정의하면 iMat, 아니면 원래 instanceMatrix 다(다른 재질은 그대로).
   우리 셰이더(`barkMat`·`envPatch`)도 `INST_MAT` 를 쓴다. Three 는 인스턴스 메시면 instanceMatrix 를 꼭 선언하므로
   압축 메시는 **한 칸짜리 행렬 버퍼**를 달아 두고(셰이더가 안 쓰니 묶이지도 않는다) `count` 만 진짜로 준다.
   그림자도 같은 식이어야 한다 — 압축 메시는 깊이·거리 재질(`customDepthMaterial`·`customDistanceMaterial`)을 꼭 단다
   (없으면 Three 기본 재질이 한 칸짜리 instanceMatrix 를 읽다 넘친다).
   **가지·잎 행렬은 `getLimbM`/`setLimbM`·`instGetM`/`instSetM` 으로만 읽고 쓸 것** — getMatrixAt/setMatrixAt 은
   한 칸짜리 빈 버퍼를 건드린다. 먼 나무 복제·임포스터는 예전 그대로의 InstancedMesh 다. */
const INST_GUARD=`
#ifndef INST_MAT
#ifdef INST_C
#define INST_MAT iMat
#else
#define INST_MAT instanceMatrix
#endif
#endif
`;
for(const k of ['defaultnormal_vertex','project_vertex','worldpos_vertex'])
  THREE.ShaderChunk[k]=INST_GUARD+THREE.ShaderChunk[k].replace(/instanceMatrix/g,'INST_MAT');
const INST_DECL=`attribute vec4 iA; attribute vec4 iB; mat4 iMat;
mat4 iCompose(vec4 a, vec4 b){
  vec3 q=b.xyz; float w=sqrt(max(0.0,1.0-dot(q,q)));
  float x2=q.x+q.x, y2=q.y+q.y, z2=q.z+q.z;
  float xx=q.x*x2, xy=q.x*y2, xz=q.x*z2, yy=q.y*y2, yz=q.y*z2, zz=q.z*z2, wx=w*x2, wy=w*y2, wz=w*z2;
  float sx=a.w, sy=b.w;
  return mat4((1.0-(yy+zz))*sx, (xy+wz)*sx, (xz-wy)*sx, 0.0,
              (xy-wz)*sy, (1.0-(xx+zz))*sy, (yz+wx)*sy, 0.0,
              (xz+wy)*sx, (yz-wx)*sx, (1.0-(xx+yy))*sx, 0.0,
              a.x, a.y, a.z, 1.0);
}
`;
/* 재질을 압축 인스턴스용으로 — INST_C 를 정의하고, main 첫머리에서 iMat 을 짠다 */
function instCompact(m){
  m.defines=Object.assign({},m.defines||{},{INST_C:''});
  const prev=m.onBeforeCompile;
  m.onBeforeCompile=(sh,r)=>{
    if(prev&&prev!==THREE.Material.prototype.onBeforeCompile) prev(sh,r);
    sh.vertexShader=sh.vertexShader.replace('void main() {',INST_DECL+'void main() {\n  iMat=iCompose(iA,iB);');
  };
  const pk=Object.prototype.hasOwnProperty.call(m,'customProgramCacheKey')?m.customProgramCacheKey:null;
  m.customProgramCacheKey=()=>'instC'+(pk?'-'+pk.call(m):'');
  return m;
}
/* 압축 인스턴스 메시 — 밑 지오메트리의 정점·인덱스를 나눠 쓰고 iA·iB 만 제 것 */
function instMesh(base,mat,n,depth,dist){
  const g=new THREE.BufferGeometry();
  for(const k in base.attributes) g.setAttribute(k,base.attributes[k]);
  if(base.index) g.setIndex(base.index);
  if(!base.boundingSphere) base.computeBoundingSphere();
  g.boundingSphere=base.boundingSphere;
  const A=new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1,n)*4),4),
        B=new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1,n)*4),4);
  g.setAttribute('iA',A); g.setAttribute('iB',B);
  const m=new THREE.InstancedMesh(g,mat,1);         // 행렬 버퍼는 한 칸짜리(셰이더가 안 쓴다)
  m.count=n; m.iA=A; m.iB=B; m.userData.instC=true;
  m.customDepthMaterial=depth; m.customDistanceMaterial=dist;
  return m;
}
const _iP=new THREE.Vector3(), _iQ=new THREE.Quaternion(), _iS=new THREE.Vector3();
/* 자리 · 회전 · 가로(x=z) · 세로 크기를 그대로 적는다 — 짓는 동안 */
function instPut(m,i,P,Q,sx,sy){
  const a=m.iA.array, b=m.iB.array, o=i*4;
  a[o]=P.x; a[o+1]=P.y; a[o+2]=P.z; a[o+3]=sx;
  if(Q.w<0){ b[o]=-Q.x; b[o+1]=-Q.y; b[o+2]=-Q.z; } else { b[o]=Q.x; b[o+1]=Q.y; b[o+2]=Q.z; }
  b[o+3]=sy;
}
function instGetM(m,i,M){
  const a=m.iA.array, b=m.iB.array, o=i*4, qx=b[o], qy=b[o+1], qz=b[o+2];
  _iQ.set(qx,qy,qz,Math.sqrt(Math.max(0,1-qx*qx-qy*qy-qz*qz)));
  _iP.set(a[o],a[o+1],a[o+2]); _iS.set(a[o+3],b[o+3],a[o+3]);
  return M.compose(_iP,_iQ,_iS);
}
/* 행렬을 받아 적는다 — 놀 때(꺾기·벌목). 바뀐 칸만 올리게 구간을 넓히고, 그림자도 다시 그리게 한다 */
function instSetM(m,i,M){
  M.decompose(_iP,_iQ,_iS);
  if(!(Math.abs(_iS.x*_iS.y*_iS.z)>1e-12)){ _iQ.set(0,0,0,1); _iS.set(0,0,0); }
  instPut(m,i,_iP,_iQ,_iS.x,_iS.y);
  for(const A of [m.iA,m.iB]){
    const r=A.updateRange, lo=i*4;
    if(r.count<0){ r.offset=lo; r.count=4; }
    else{ const hi=Math.max(r.offset+r.count,lo+4); r.offset=Math.min(r.offset,lo); r.count=hi-r.offset; }
    A.needsUpdate=true;
  }
  if(LIGHT.live&&m.castShadow) LIGHT.dirtyAt(_iP.x,_iP.z,2);
}
function limbAt(p,j){ const v=p._lmap[j]; return v>=0?[p._lb,v]:[p._ls,-v-1]; }
function getLimbM(p,j,M){ const [m,i]=limbAt(p,j); return instGetM(m,i,M); }
/* 가지 위 u(0 밑동 → 1 끝) 자리가 곧은 중심선에서 얼마나 비켜 있나 — 세계 좌표 벡터로 더해 준다.
   가지는 곧은 선이 아니다: 지오메트리가 활(1.25)·S(0.5, 긴 가지만) 로 굽고, 셰이더(barkMat 'limb')가 안쪽
   정점 줄마다 ±1.2 를 민다(전부 굵기 단위 — 인스턴스가 x·z 를 굵기로 늘린다). 곁가지를 곧은 선에 붙였더니
   어미 가지에서 떨어져 허공에 떴다. 셰이더와 **같은 식**(같은 씨앗 = 인스턴스 자리, float32)으로 줄 사이를 잇는다. */
const _lbX=new THREE.Vector3(), _lbZ=new THREE.Vector3();
function limbBend(wx,wy,wz,q,len,rad,u,out){
  const sh=len<SHORT_LIMB, rows=sh?2:6, f=Math.fround;
  const sx=f(wx), sy=f(wy), sz=f(wz), b=sx*0.0371+sy*0.0213+sz*0.0517;
  const at=(i)=>{ const t=i/rows, seg=Math.round(t*6);
    let x=1.25*Math.sin(Math.PI*t), z=sh?0:0.5*Math.sin(2*Math.PI*t);
    if(seg>=1&&seg<=5){ let h=b+seg*0.3183; h-=Math.floor(h);
      const k=h*137.13+0.123, k2=h*71.37+0.567; x+=(k-Math.floor(k)-0.5)*2.4; z+=(k2-Math.floor(k2)-0.5)*2.4; }
    return [x,z]; };
  const fi=u*rows, i0=Math.min(rows-1,Math.floor(fi)), w=fi-i0, a=at(i0), c=at(i0+1);
  const dx=(a[0]+(c[0]-a[0])*w)*rad, dz=(a[1]+(c[1]-a[1])*w)*rad;
  _lbX.set(1,0,0).applyQuaternion(q); _lbZ.set(0,0,1).applyQuaternion(q);
  return out.copy(_lbX).multiplyScalar(dx).addScaledVector(_lbZ,dz);
}
function setLimbM(p,j,M){ const [m,i]=limbAt(p,j); instSetM(m,i,M); }                 // 곁가지가 가질 수 있는 가장 짧은 길이 (m)
/* 곁가지 하나가 차지하는 가지 길이(m). 나무마다 다르다(TREE[].space).
   작을수록 촘촘하다 — 0.56/0.505 에서 0.40/0.355 로 내려 가지 수를 두 배로
   올렸다(참나무 345 → 678 · 전나무 329 → 652). 아래 값은 못 찾았을 때의 기본. */
const LIMB_SPACE=0.8;
/* 가지 하나에 달리는 잎 인스턴스 수. 참나무는 한 장씩 다섯을 가지 위에
   흩어 달고, 전나무는 바늘 한 다발을 끝에 하나 단다.
   참나무는 판때기 하나가 잎 아홉 장짜리 한 줌이라 다섯에서 셋으로 줄였다. */
const LEAF_PER={oak:2, fir:2};   // 전나무 — 잔가지 그림 둘(끝 쪽 · 밑 쪽 — 30-props.js putLeaf)   // FPS: 참나무 가지마다 잎 판 셋 → 둘(판을 1.2배 키워 덮는 넓이는 같다 — 30-props.js putLeaf). 숲의 한 칸에 13만 장이었다
const LEAF_BACK=0.10;                // 가지 끝에서 이만큼 앞부터 달기 시작한다 (m)
const LIMB_DEPTH=4;                  // 안전장치 — 길이가 먼저 재귀를 멎게 한다
function growLimbs(p,TR,emit){
  const rnd=mulberry32((p._hash||0)^0x7a5d1c9b);
  const S=p.s;
  if(TR.form==='oak') return growOak(p,TR,emit,rnd);
  const LAYER=[1.0,0.76,0.55];       // 겉가지·속가지 층 — 속이 비어 보이지 않게
  for(let j=0;j<TR.n;j++){
    const t=(j+0.5)/TR.n;
    const az=(p.brMax+j)*2.399+rnd()*0.35;
    const jt=rnd()-0.5;
    const lay=LAYER[j%3];
    _lbE.set(0,az,TR.t0+(TR.t1-TR.t0)*t+jt*0.16);
    const q=new THREE.Quaternion().setFromEuler(_lbE);
    const base=new THREE.Vector3(0,(TR.y0+(TR.y1-TR.y0)*t)*S,0);
    const len=(TR.L0+(TR.L1-TR.L0)*t)*lay*(1+jt*0.22)*S;
    grow(base,q,len,TR.rad*S,0);
  }
  function grow(base,q,len,rad,depth){
    /* 곁가지 수 — 가지 길이에 비례한다. 깊이별로 정해 둔 확률을 쓰지 않는다.
       곁가지 하나가 가지 LIMB_SPACE(m)를 차지한다고 보고 len/LIMB_SPACE 개를
       낸다. 정수부는 그대로 내고 소수부는 그 확률로 한 개 더 낸다 —
       1.6 이면 둘이 60%, 하나가 40% 다.

       이러면 긴 가지가 많이, 짧은 가지가 적게 갈라진다(실제 나무가 그렇다).
       곁가지는 부모의 0.2~0.58 로 짧아지므로 대를 거듭할수록 기댓값이
       빠르게 0 으로 간다 — 재귀가 길이로 저절로 멎는다. LIMB_DEPTH 는
       이제 규칙이 아니라 안전장치다. */
    const want=len/(TR.space||LIMB_SPACE);
    let nc=Math.floor(want);
    if(rnd()<want-nc) nc++;
    if(depth>=LIMB_DEPTH) nc=0;
    const kids=[];
    for(let c=0;c<nc;c++){
      // 붙는 자리 — 밑동 쪽에 붙으면 곁가지가 부모만큼 길어져 Y 자가 된다.
      // 가운데보다 조금 위(0.42~0.80)에서 갈라지게 둔다.
      const u=0.42+rnd()*0.38;
      /* 짧아졌다고 버리지 않는다 — 잔가지가 없으면 우듬지 끝이 휑하다.
         길이가 0 이나 음수로 내려가는 것만 막는다. */
      const kl=Math.max(LIMB_MIN, len*(1-u)+(rnd()-0.5)*0.2);   // ±0.1 m
      _lbE.set(0,rnd()*6.283,(0.55+rnd()*0.42)*(rnd()<0.5?1:-1));
      _lbQ2.setFromEuler(_lbE);
      const kq=q.clone().multiply(_lbQ2);
      _lbD.set(0,1,0).applyQuaternion(q);
      const kb=base.clone().addScaledVector(_lbD,len*u);
      if(p._org) kb.add(limbBend(p._org.x+base.x,p._org.y+base.y,p._org.z+base.z,q,len,rad,u,_lbB));
      kids.push([kb,kq,kl]);
    }
    /* 잎은 모든 가지에 단다. 예전에는 끝가지에만 달아 속가지가 맨 나무처럼
       드러났다. 대신 곁가지를 친 가지는 덩이를 작게 준다 — 실제로도 속에
       든 가지일수록 잎이 성기다. */
    const leafS=TR.leaf*S*(kids.length?0.62:1.0)*(0.8+rnd()*0.5);
    emit(base,q,len,rad,leafS);
    for(const [kb,kq,kl] of kids) grow(kb,kq,kl,rad*0.72,depth+1);
  }
}

/* ── 참나무 가지: 굵은 원가지가 갈라지며 가늘어진다 ─────────────────────
   예전에는 참나무도 전나무처럼 줄기에 굵기 4.6 cm 짜리 가는 막대 50개를 빗살처럼
   꽂았다 — 실제 참나무와 가장 다른 점이었다. 실제 참나무는
   ① 줄기 위쪽에서 **굵은 원가지 몇 개**(줄기 굵기의 절반 남짓)가 비스듬히 위·바깥으로 뻗고
   ② 가지 끝이 **두셋으로 갈라지며**(차례로 짧아지고 가늘어진다 — 갈라진 굵기의 제곱 합 ≈ 어미)
   ③ 몸통 중간에서도 잔가지를 치고 ④ 바깥 가지일수록 옆으로 눕는다 — 그래서 수관이 넓은 우산꼴이다.
   가지 지오메트리가 밑동 1 → 끝 0.5 로 가늘어지므로, 끝에서 갈라지는 자식은 어미 끝 굵기에서 시작한다.
   굵은 가지(4 cm 넘게)에는 잎을 달지 않는다. */
function growOak(p,TR,emit,rnd){
  const S=p.s, n=TR.sc;
  const up=new THREE.Vector3(0,1,0);
  const qFrom=(d)=>new THREE.Quaternion().setFromUnitVectors(up,d);
  for(let j=0;j<n;j++){
    const t=j/(n-1||1);
    const az=(p.brMax+j)*2.399+rnd()*0.5;
    const lead=(j===n-1);                         // 맨 위 하나는 줄기를 잇는 우듬지
    const tilt=lead?0.12+rnd()*0.15:(1.05-0.45*t)+(rnd()-0.5)*0.25;   // 수직에서 기운 각
    const d=new THREE.Vector3(-Math.sin(tilt)*Math.cos(az),Math.cos(tilt),Math.sin(tilt)*Math.sin(az));
    const base=new THREE.Vector3(0,(TR.y0+(TR.y1-TR.y0)*t)*S,0);
    const len=(lead?TR.L1:TR.L0*(0.85+rnd()*0.3))*S;
    grow(base,d,len,TR.rad*(lead?0.85:1)*(0.85+rnd()*0.25)*S,0);
  }
  function grow(base,d,len,rad,depth){
    const q=qFrom(d);
    const kids=[];
    const end=base.clone().addScaledVector(d,len);
    if(depth<TR.depth && len>0.3*S){
      // ② 끝에서 갈래 — 둘, 가끔 셋. 한쪽이 더 굵고 곧다(주축을 잇는다)
      const nf=rnd()<0.25?3:2;
      const side=new THREE.Vector3().crossVectors(d,Math.abs(d.y)>0.95?new THREE.Vector3(1,0,0):up).normalize();
      side.applyAxisAngle(d,rnd()*6.283);
      for(let c=0;c<nf;c++){
        const main=(c===0);
        const ang=main?0.18+rnd()*0.2:0.45+rnd()*0.4;
        const ax=side.clone().applyAxisAngle(d,c*6.283/nf);
        const kd=d.clone().applyAxisAngle(ax,ang);
        // ④ 바깥으로 눕기 · 끝은 빛 쪽으로 살짝 든다
        const out=new THREE.Vector3(kd.x,0,kd.z); if(out.lengthSq()>1e-6) out.normalize();
        kd.addScaledVector(out,0.12).addScaledVector(up,0.05*(depth>=2?1:-1)).normalize();
        const kl=len*(main?0.72+rnd()*0.12:0.55+rnd()*0.15);
        const kr=rad*0.5*(main?0.85:0.62);
        kids.push([end,kd,kl,kr]);
      }
      // ③ 몸통 중간의 잔가지 — 길이에 비례
      const want=len/(TR.space*S);
      let ns=Math.floor(want); if(rnd()<want-ns) ns++;
      for(let c=0;c<ns;c++){
        const u=0.3+rnd()*0.55;
        const kb=base.clone().addScaledVector(d,len*u);
        if(p._org) kb.add(limbBend(p._org.x+base.x,p._org.y+base.y,p._org.z+base.z,q,len,rad,u,_lbB));
        const ax=new THREE.Vector3().crossVectors(d,up);
        if(ax.lengthSq()<1e-6) ax.set(1,0,0); ax.normalize().applyAxisAngle(d,rnd()*6.283);
        const kd=d.clone().applyAxisAngle(ax,0.7+rnd()*0.4);
        kd.addScaledVector(up,0.15).normalize();
        kids.push([kb,kd,Math.max(0.25*S,len*(1-u)*(0.45+rnd()*0.25)),rad*(1-0.5*u)*0.45,true]);
      }
    }
    const leafS=rad>0.04*S?0:TR.leaf*S*(kids.length?0.7:1.0)*(0.8+rnd()*0.5);
    emit(base,q,len,rad,leafS);
    for(const [kb,kd,kl,kr,tw] of kids) grow(kb,kd,kl,kr,depth+(tw?2:1));
  }
}

/* 원기둥을 휘고 굵기를 흔든다. f(t,θ,r) → [새 반지름, x 밀기, z 밀기].
   t 는 밑동 0 → 끝 1. H 를 주면 가운데가 원점인 높이 H 원기둥(줄기)이고, 안 주면 밑동이 원점인 길이 1(가지)다. */
/* ── 나무껍질 · 꺾인 가지 ─────────────────────────────────────────────────
   ① **꺾임**(가지만 · 정점 셰이더): 가지는 6마디인데, 마디 경계(정점 줄)마다 인스턴스 자리로 씨앗을
      뽑아 옆으로 ±1.2 굵기씩 밀어 **마디 사이가 곧고 마디에서 꺾인** 지그재그를 만든다(참나무 큰 가지가
      팔꿈치처럼 꺾이는 것). 양 끝 줄은 0 이라 붙는 자리·끝은 그대로다. 정점 줄에서만 셈하므로 따로
      정점이 늘지 않고, 가지마다 꺾임이 다르다(한 지오메트리를 나눠 쓰는 인스턴스라 CPU 로는 못 한다).
   ② **껍질**(조각 셰이더): 세로로 길게 갈라진 골(늘인 잡음의 능선) + 골 사이 판(가로 금으로 끊긴
      조각) + 판마다 밝기 흔들기 + 골은 짙게. 램버트라 화소 법선을 못 흔드니 골 옆 해 쪽 면을 조금
      밝혀 요철을 흉내 낸다. 좌표는 가지 둘레각 × 길이(m) — 굵기가 달라도 결 간격이 m 단위로 같다. */
let LIMB_FAR_MAT=null, LIMB_MAT_C=null, LIMB_DEPTH_C=null, LIMB_DIST_C=null;
function barkMat(col,kind){
  const m=new THREE.MeshLambertMaterial({color:col});
  m.onBeforeCompile=sh=>{
    sh.vertexShader='varying vec3 vBk;\nvarying vec2 vBkP;\nvarying float vBkT;\nvarying float vBkY0;\n'+sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      float bkLen=1.0, bkR=1.0; vBkT=0.0;
      ${INST_GUARD}
      #ifdef USE_INSTANCING
        bkLen=length(INST_MAT[1].xyz); bkR=length(INST_MAT[0].xyz);
      #endif
      ${kind==='limb'?`
      #ifdef USE_INSTANCING
      {
        float seg=floor(transformed.y*6.0+0.5);
        vec3 sd=INST_MAT[3].xyz;
        float h=fract(dot(sd,vec3(0.0371,0.0213,0.0517))+seg*0.3183);   // limbBend() 와 같은 식 — CPU 가 곁가지 자리를 맞춘다
        float k=fract(h*137.13+0.123), k2=fract(h*71.37+0.567);
        float on=step(0.5,seg)*step(seg,5.5);
        transformed.x+=(k-0.5)*2.4*on;
        transformed.z+=(k2-0.5)*2.4*on;
      }
      #endif`:''}
      ${kind==='trunk'?`
      #ifdef USE_INSTANCING
        vBkT=(fract(sin(dot(INST_MAT[3].xz,vec2(12.9898,78.233)))*43758.5453)-0.5)*0.55;   // 나선 목리 — 그루마다 꼬임 세기 · 방향(라디안/m)
      #endif`:''}
      vBk=vec3(0.0, transformed.y*bkLen, length(position.xz)*bkR); vBkP=position.xz; vBkY0=position.y;`);
    sh.fragmentShader=`varying vec3 vBk;
varying vec2 vBkP;
varying float vBkT;
varying float vBkY0;
float bh(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float bn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(bh(i),bh(i+vec2(1,0)),f.x),mix(bh(i+vec2(0,1)),bh(i+vec2(1,1)),f.x),f.y); }
`+sh.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      {
        /* 둘레의 각은 **화소에서** 센다(사용자 지적: 나무껍질이 깨진다) — 정점에서 세어 넘기면 +π → −π 로 넘어가는 이음매의
           세모 한 줄에서 각이 거꾸로 한 바퀴를 훑어, 줄기마다 결이 뭉개진 세로 금이 났다 */
        float ang=atan(vBkP.y,vBkP.x)+vBk.y*vBkT;                    // 나선 목리 — 골이 높이를 따라 돌아간다(2026-11-04)
        /* 둘레 길이(m) = 각 × 반지름 — 굵은 줄기는 골이 많고 가는 가지는 적다 */
        float circ=6.2832*max(vBk.z,0.02);
        float nAround=max(2.0,floor(circ/0.13));
        vec2 q=vec2(ang/6.2832*nAround, vBk.y);
        /* 멀어서 골 하나가 화소 하나보다 작아지면 무늬를 평균 밝기로 녹인다 — 그대로 두면 자글거리며 부서져 보였다 */
        vec2 qd=fwidth(q); float aa=1.0-smoothstep(0.30,0.85,max(qd.x,qd.y*2.0));
        q.x+=(bn(vec2(q.y*1.3,q.x*0.4))-0.5)*1.4+(bn(vec2(q.y*4.1,q.x*1.7))-0.5)*0.35;   // 골이 구불구불
        float id=floor(q.x), col=fract(q.x);
        float fw=0.10+0.12*bn(vec2(id*3.1,q.y*2.0));                   // 골 너비도 자리마다 다르다
        float fis=smoothstep(0.0,fw,col)*smoothstep(1.0,1.0-fw,col);   // 0 = 골 · 1 = 판 가운데
        float pl=0.8+1.4*bh(vec2(id,7.0));                             // 판 길이 — 골 줄마다 다르다(길쭉해야 벽돌처럼 안 보인다)
        float qy=q.y/pl+bh(vec2(id,3.0))*5.0+(bn(vec2(id,q.y*2.0))-0.5)*0.6;
        float cut=fract(qy), plate=bh(vec2(id,floor(qy)));
        float br=0.70+0.40*plate;
        br*=mix(0.38,1.0,fis);
        br*=mix(0.80,1.0,smoothstep(0.0,0.06,cut)*smoothstep(1.0,0.96,cut)*(0.6+0.4*fis));   // 판을 가로지르는 금은 옅게
        br*=1.0+0.22*(col-0.5)*fis;                                    // 판 한쪽 면이 밝다(요철 흉내)
        br*=0.82+0.30*bn(vec2(ang*14.0,vBk.y*24.0));                    // 잔 세로 결
        br=mix(0.70,br,aa);                                            // 멀면 평균 밝기(골·판·잔 결의 평균)
        br*=0.9+0.2*bn(vec2(ang,vBk.y)*vec2(1.1,0.9));                 // 큰 얼룩(멀어도 남긴다)
        /* **실제 껍질처럼**(2026-11-04 사용자 요청) — 골이 그물처럼 갈라졌다 합친다(코르크층이 자라며 찢어진 금은 비스듬히 엇갈려 길쭉한 마름모 판을 남긴다) ·
           골 밑은 더 깊고 검다 · 껍질 판 등은 바래서 밝다 · 밑동 1.5 m 안 그늘진 쪽엔 이끼, 판 위엔 회백 지의류 점 */
        { float sl=ang/6.2832*nAround, x2=fract(sl+vBk.y*1.9+bn(vec2(vBk.y*2.3,sl*0.5))*0.8), x3=fract(sl-vBk.y*1.9+bn(vec2(vBk.y*2.1+4.0,sl*0.5))*0.8);
          float net=min(smoothstep(0.0,0.09,x2)*smoothstep(1.0,0.91,x2),smoothstep(0.0,0.09,x3)*smoothstep(1.0,0.91,x3));
          br*=mix(1.0,mix(0.55,1.0,net),aa*0.6);
          br*=mix(1.0,1.12,fis*aa*0.6);
          float moss=smoothstep(-1.2,-2.4,vBkY0)*smoothstep(0.45,0.70,bn(vec2(ang*2.0,vBk.y*3.0)+11.0))*(0.5+0.5*sin(ang));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.20,0.30,0.10),moss*0.55);
          float lic=smoothstep(0.80,0.86,bn(vec2(ang*9.0,vBk.y*11.0)+5.0))*fis*aa;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.62,0.64,0.56)/max(br,0.2),lic*0.35); }
        diffuseColor.rgb*=br;
      }`);
  };
  m.customProgramCacheKey=()=>'bark-'+kind;
  return m;
}
function gnarl(g,f,H){
  const p=g.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    const t=H?(y+H/2)/H:y, r=Math.hypot(x,z), th=Math.atan2(z,x);
    const [nr,dx,dz]=f(t,th,r), k=r>1e-6?nr/r:0;
    p.setXYZ(i,x*k+dx,y,z*k+dz);
  }
  g.computeVertexNormals();
  return g;
}
function mergeParts(parts){
  const M=new THREE.Matrix4(), NM=new THREE.Matrix3(), V=new THREE.Vector3();
  const chunks=[]; let total=0;
  for(const pt of parts){
    const g=pt.g.index?pt.g.toNonIndexed():pt.g;
    const pos=Float32Array.from(g.attributes.position.array);
    const nor=Float32Array.from(g.attributes.normal.array);
    M.compose(new THREE.Vector3(pt.x||0,pt.y||0,pt.z||0),
      pt.q||new THREE.Quaternion().setFromEuler(new THREE.Euler(pt.rx||0,pt.ry||0,pt.rz||0)),
      new THREE.Vector3(pt.s||1,pt.sy||pt.s||1,pt.s||1));
    NM.getNormalMatrix(M);
    for(let i=0;i<pos.length;i+=3){
      V.set(pos[i],pos[i+1],pos[i+2]).applyMatrix4(M);
      pos[i]=V.x; pos[i+1]=V.y; pos[i+2]=V.z;
      V.set(nor[i],nor[i+1],nor[i+2]).applyMatrix3(NM).normalize();
      nor[i]=V.x; nor[i+1]=V.y; nor[i+2]=V.z;
    }
    chunks.push([pos,nor]); total+=pos.length;
  }
  const P=new Float32Array(total), N=new Float32Array(total);
  let o=0; for(const c of chunks){ P.set(c[0],o); N.set(c[1],o); o+=c[0].length; }
  const out=new THREE.BufferGeometry();
  out.setAttribute('position',new THREE.BufferAttribute(P,3));
  out.setAttribute('normal',new THREE.BufferAttribute(N,3));
  out.computeBoundingSphere();
  return out;
}

// 해당 지점의 지형 법선 — 그림자를 비탈에 눕히는 데 쓴다
const _UP=new THREE.Vector3(0,1,0);
function terrainNormal(wx,wz,out){
  const x=clamp(Math.round(wx/CELL+N/2),1,N-2), z=clamp(Math.round(wz/CELL+N/2),1,N-2);
  const dx=(F.elev[IDX(x+1,z)]-F.elev[IDX(x-1,z)])/(2*CELL);
  const dz=(F.elev[IDX(x,z+1)]-F.elev[IDX(x,z-1)])/(2*CELL);
  return out.set(-dx,1,-dz).normalize();
}
/* 예전에는 여기 `makeShadowTex` 가 있었다 — 나무 밑에 깔던 반투명 원반이다.
   이제 그림자는 `LIGHT` 가 그림자 지도로 실제로 드리우므로 걷어냈다. */

function biomeColorAt(i,out){
  out.setHex(BIOME_INFO[F.biome[i]].c);
  const e=F.elev[i];
  // 습도·경사로 명도를 흔들어 같은 바이옴이 단색 판때기로 보이지 않게 한다
  let v=1+(F.moist[i]-0.5)*0.12-clamp(F.slope[i],0,1)*0.14;
  /* 셀마다 어긋나던 ±2% 얼룩은 뺐다 — 2.5 m 칸이 그대로 바둑판으로 보였다. 잔 얼룩은 셰이더 잡음이 한다 */
  out.multiplyScalar(clamp(v,0.68,1.32));
  // 물가 젖은 띠: 수면 위 1.2 m 까지는 어둡고 푸르게 — 물(바다 · 웅덩이)에서 SEA_REACH m 안만(뭍 속 낮은 들은 마른 땅이다 · 2026-11-11)
  if(e>0&&e<1.2&&!(F.dWater[i]>SEA_REACH+CELL)){
    const w=1-e/1.2;
    out.lerp(TMP_WET.setHex(0x3a4a4a),w*0.55).multiplyScalar(1-w*0.18);
  }
  return out;
}
const TMP_WET=new THREE.Color();

/* ── 땅 표면 ──────────────────────────────────────────────────────────────
   정점 색(바이옴)만으로는 2.5 m 격자보다 잘게 아무것도 없어, 가까이서 보면 색 판때기였다.
   셰이더가 화소마다 세 가지를 더한다(`terrainMat`):
   ① **얼룩** — 값잡음 세 겹(40 m · 6 m · 0.8 m). 큰 얼룩은 명도·색조를 조금, 잔 얼룩은
      흙·풀의 결을 낸다. 잔 겹은 멀수록 흐린다(멀리서 들끓지 않게).
   ② **바위** — 비탈이 가팔라지면(법선 y 0.82 → 0.62) 흙·풀 대신 바위가 드러난다. 바위에는
      높이를 따라 층리(가로 띠)를 새긴다 — 퇴적·용암층이 층층이 쌓인 결.
   ③ **잔 요철 명암** — 램버트는 빛을 정점마다 세므로 화소 법선을 흔들어도 소용없다.
      대신 잔 얼룩의 **기울기와 해 방향의 내적**으로 밝기를 곱해, 햇빛 쪽 면이 밝고 반대가
      어두운 요철을 흉내 낸다(해가 낮을수록 짙다 — 저녁 땅이 거칠어 보이는 것). */
const TERR_U={uSunDir:{value:new THREE.Vector3(0,1,0)}, uBio:{value:null}, uBio2:{value:null},
  uBioN:{value:768}, uCell:{value:2.5}, uGeo:{value:null}};
{ const t=new THREE.DataTexture(new Uint8Array([0,0,0,255]),1,1,THREE.RGBAFormat); t.needsUpdate=true; TERR_U.uGeo.value=t; }   // 지질도(37-geo-meshes.js geolBuild) — 짓기 전엔 화강암 하나
/* 바이옴 색을 정점이 아니라 **텍스처**로 — 정점 색은 삼각형 안에서 직선으로 섞이므로 바이옴이 바뀌는
   자리(2.5 m 칸)마다 삼각형 톱니가 그대로 보였다. 격자 한 칸 = 텍셀 하나로 담아 두고, 셰이더가
   잡음으로 비튼 자리(±3 m)에서 쌍선형으로 읽는다 — 경계가 물결치듯 구불구불해진다. */
/* 자갈밭 정도(0~1) — 애추 사면은 돌무더기, 노출 암반은 반쯤, 하천 바닥·분기공은 조금.
   땅 셰이더(잔돌 무늬)와 돌 흩뿌리기(`RUBBLE`)가 같은 값을 쓴다 */
const GRAVEL_K=(()=>{ const a=new Float32Array(16); a[B.SCREE]=1.0; a[B.ROCK]=0.55; a[B.RIVER]=0.6; a[B.FUMAROLE]=0.4; return a; })();
const gravelAt=i=>F.elev[i]>0.15?GRAVEL_K[F.biome[i]]:(F.biome[i]===B.RIVER?0.6:0);
/* 바이옴 결 가림막(`bioTex2`) — 색만으로는 숲 바닥도 모래밭도 같은 잔 얼룩이었다. 바이옴마다 제 결을 그리려고
   셰이더에 '여기가 무슨 땅인가'를 네 채널로 넘긴다: R 모래(해변·사구·바다 바닥) · G 활엽수림 낙엽 ·
   B 침엽수림 솔잎 · A 진흙(습지·하천). 자갈밭은 `bioTex` 의 알파, 풀밭·관목지는 남은 자리다. */
let bioTex=null, bioTex2=null;
function buildBioTex(){
  if(bioTex) bioTex.dispose();
  if(bioTex2) bioTex2.dispose();
  const d=new Uint8Array(N*N*4), d2=new Uint8Array(N*N*4), col=new THREE.Color();
  for(let z=0;z<N;z++) for(let x=0;x<N;x++){
    const i=IDX(x,z), o=(z*N+x)*4, bi=F.biome[i];
    d2[o]  =(bi===B.BEACH||bi===B.DUNE)?255:(bi===B.SHELF?235:(bi===B.DEEP?150:0));
    d2[o+1]=(bi===B.BROADLEAF||bi===B.BAMBOO)?255:0;
    d2[o+2]=bi===B.CONIFER?255:0;
    d2[o+3]=bi===B.MARSH?255:(bi===B.RIVER?110:0);
    biomeColorAt(i,col);
    d[o]=clamp(col.r*255,0,255); d[o+1]=clamp(col.g*255,0,255); d[o+2]=clamp(col.b*255,0,255);
    d[o+3]=Math.round(gravelAt(i)*255);          // 알파 = 자갈밭 정도(셰이더가 잔돌을 깐다)
  }
  bioTex=new THREE.DataTexture(d,N,N,THREE.RGBAFormat);
  bioTex.magFilter=bioTex.minFilter=THREE.LinearFilter; bioTex.generateMipmaps=false;
  bioTex.wrapS=bioTex.wrapT=THREE.ClampToEdgeWrapping; bioTex.needsUpdate=true;
  bioTex2=new THREE.DataTexture(d2,N,N,THREE.RGBAFormat);
  bioTex2.magFilter=bioTex2.minFilter=THREE.LinearFilter; bioTex2.generateMipmaps=false;
  bioTex2.wrapS=bioTex2.wrapT=THREE.ClampToEdgeWrapping; bioTex2.needsUpdate=true;
  TERR_U.uBio.value=bioTex; TERR_U.uBio2.value=bioTex2; TERR_U.uBioN.value=N; TERR_U.uCell.value=CELL;
}
/* 심플렉스 잡음(애시마 · MIT) — 값잡음은 정사각 격자 모서리에 값을 두고 섞어, 두 겹을 돌려
   평균해도 네모난 덩이가 남았다. 심플렉스는 삼각 격자에 기울기를 두므로 축 방향 결이 없다. */
const SIMPLEX2=`
vec3 sxp(vec3 x){ return mod(((x*34.0)+1.0)*x,289.0); }
float snoise(vec2 v){
  const vec4 C=vec4(0.211324865405187,0.366025403784439,-0.577350269189626,0.024390243902439);
  vec2 i=floor(v+dot(v,C.yy)); vec2 x0=v-i+dot(i,C.xx);
  vec2 i1=(x0.x>x0.y)?vec2(1.0,0.0):vec2(0.0,1.0);
  vec4 x12=x0.xyxy+C.xxzz; x12.xy-=i1; i=mod(i,289.0);
  vec3 p=sxp(sxp(i.y+vec3(0.0,i1.y,1.0))+i.x+vec3(0.0,i1.x,1.0));
  vec3 m=max(0.5-vec3(dot(x0,x0),dot(x12.xy,x12.xy),dot(x12.zw,x12.zw)),0.0); m=m*m; m=m*m;
  vec3 x=2.0*fract(p*C.www)-1.0; vec3 h=abs(x)-0.5; vec3 ox=floor(x+0.5); vec3 a0=x-ox;
  m*=1.79284291400159-0.85373472095314*(a0*a0+h*h);
  vec3 g; g.x=a0.x*x0.x+h.x*x0.y; g.yz=a0.yz*x12.xz+h.yz*x12.yw;
  return 130.0*dot(m,g);
}`;
/* ── 사람 둘레의 덧판 ───────────────────────────────────────────────────────
   땅 메시는 격자 칸마다 정점 하나다(6배 섬에서 15 m) — 그 안은 세모 두 장이라 발밑에 굴곡이 없고, 물체가 앉는 면
   (`heightAt` — 쌍선형)과도 어긋나 험한 칸에서는 돌이 한 뼘씩 뜨거나 묻혔다. 사람 둘레 58 m 는 **촘촘한 판(0.75 m 격자)**
   으로 갈아 그린다:
     · 판의 정점은 셰이더가 놓는다 — 표고 텍스처(`uElev`)의 쌍선형 높이 + 잔 기복(10-worldgen.js `RELIEF` 와 같은 식:
       `uRel` 의 31 m 배율 × 가림막 `uTL`.a × 0.70 m). `heightAt` 과 같은 면이다(사람·물체가 이 면에 선다).
     · 판은 카메라를 따라 0.75 m 씩 미끄러진다(가운데 `uPC`). 정점이 세계 격자에 붙어 있어 움직여도 땅이 일렁이지 않는다.
     · 본 땅은 그 원(`uPR`) 안의 화소를 버리고 덧판은 원 밖을 버린다 — 겹치는 데가 없다. 원 가장자리로 가면서 기복이 잦아들고
       (0.74~0.89 R) 높이가 본 땅의 세모 면으로 옮겨 가(0.89~0.985 R) 이음매에서 두 면이 만난다.
     · 그림자도 같아야 한다 — 깊이·거리 재질에 같은 정점 식과 같은 버림을 넣는다(`terrDepthMat`).
   조각 셰이더는 본 땅과 같다(바이옴·사진 결·화소 빛). 사진 결을 못 쓰는 장치(WebGL1)에서는 덧판을 끈다(`uPR` 0) */
/* **매끈한 땅(P.sm)이면 덧판이 258 m 까지 넓다**(사용자 지적 2026-11-04 — 피라미드 언덕 · 톱니 벼랑 · 다각형 물가). 15 m 세모 면 대신 매끈한 면을
   그리려면 정점이 촘촘해야 해서, 판의 정점을 고르지 않게 둔다(`patchLattice`): 가운데 54 m 까지 0.75 m · 78 m 까지 1.5 m · 126 m 까지 3 m · 그 밖 6 m.
   판은 가장 굵은 눈금(6 m)에 끊어 옮기므로(`uPL`) 어느 띠의 정점도 늘 제 눈금의 세계 자리에 선다 — 걸어도 땅이 일렁이지 않는다. 원(버리기 · 가장자리
   섞기)의 가운데는 예전처럼 0.75 m 에 끊은 `uPC` 다. 잔 기복은 43~52 m 에서 잦아든다(예전과 같은 거리). 판이 넓은 만큼 본 땅의 LOD 도 그 안은 촘촘하게 둔다 */
const TPATCH={m:null, R:58, S:0.75, G:160, on:true, RS:258, snap:0.75, built:0};
TERR_U.uPC={value:new THREE.Vector2(1e9,1e9)}; TERR_U.uPR={value:0}; TERR_U.uTri={value:0};   // uTri 1: 바탕이 세모 면(지형 판 3 — heightAt 과 같다)
TERR_U.uPL={value:new THREE.Vector2(1e9,1e9)}; TERR_U.uSm={value:0};                            // uPL 판 격자의 가운데 · uSm 1: 매끈한 땅(P.sm — heightAt 과 같다)
const TPATCH_GLSL=()=>`uniform sampler2D uElev; uniform vec2 uGrid; uniform sampler2D uTL; uniform sampler2D uRel; uniform vec2 uPC; uniform float uPR; uniform float uTri; uniform vec2 uPL; uniform float uSm;
vec3 patchPos; vec3 patchNor;
float pE(ivec2 g){ vec4 t=texelFetch(uElev,clamp(g,ivec2(0),ivec2(int(uGrid.x)-1)),0); return (t.r*255.0*256.0+t.g*255.0)/65535.0*1200.0-100.0; }
/* 매끈한 면(10-worldgen.js hSmooth 와 같은 식) — (높이, ∂h/∂gx, ∂h/∂gz). 네 꼭짓점 범위 밖으로 넘치면 잘라 평평하게(기울기 0) */
float cr4(float a,float b,float c,float d,float t){ return b+0.5*t*(c-a+t*(2.0*a-5.0*b+4.0*c-d+t*(3.0*(b-c)+d-a))); }
float cr4d(float a,float b,float c,float d,float t){ return 0.5*(c-a+t*(2.0*(2.0*a-5.0*b+4.0*c-d)+t*3.0*(3.0*(b-c)+d-a))); }
vec3 pS(ivec2 i, vec2 f){
  float r[4]; float rd[4]; float h00=0.0, h10=0.0, h01=0.0, h11=0.0;
  for(int k=0;k<4;k++){ int zz=i.y-1+k; float a=pE(ivec2(i.x-1,zz)), b=pE(ivec2(i.x,zz)), c=pE(ivec2(i.x+1,zz)), d=pE(ivec2(i.x+2,zz));
    r[k]=cr4(a,b,c,d,f.x); rd[k]=cr4d(a,b,c,d,f.x);
    if(k==1){ h00=b; h10=c; } if(k==2){ h01=b; h11=c; } }
  float H=cr4(r[0],r[1],r[2],r[3],f.y), lo=min(min(h00,h10),min(h01,h11)), hi=max(max(h00,h10),max(h01,h11));
  vec2 dg=vec2(cr4(rd[0],rd[1],rd[2],rd[3],f.y),cr4d(r[0],r[1],r[2],r[3],f.y));
  if(H<lo||H>hi){ H=clamp(H,lo,hi); dg=vec2(0.0); }
  return vec3(H,dg); }
float pB(vec2 g){ g=clamp(g,vec2(0.0),vec2(uGrid.x-1.001)); ivec2 i=ivec2(floor(g)); vec2 f=g-vec2(i);
  return mix(mix(pE(i),pE(i+ivec2(1,0)),f.x),mix(pE(i+ivec2(0,1)),pE(i+ivec2(1,1)),f.x),f.y); }
void patchCalc(vec3 pos){
  vec2 w=pos.xz+uPC, g=clamp(w/uGrid.y+uGrid.x*0.5,vec2(0.0),vec2(uGrid.x-1.001));
  ivec2 i=ivec2(floor(g)); vec2 f=g-vec2(i);
  float h00=pE(i), h10=pE(i+ivec2(1,0)), h01=pE(i+ivec2(0,1)), h11=pE(i+ivec2(1,1));
  float ht=(f.x+f.y<=1.0)?h00+(h10-h00)*f.x+(h01-h00)*f.y:h11+(h01-h11)*(1.0-f.x)+(h10-h11)*(1.0-f.y);   // 본 땅의 세모 면(빗금은 10–01)
  float hb=mix(mix(mix(h00,h10,f.x),mix(h01,h11,f.x),f.y),ht,uTri);                              // heightAt 의 면 — 판 1·2 는 쌍선형, 판 3 은 세모 면
  vec3 sm=vec3(0.0); if(uSm>0.5){ sm=pS(i,f); hb=sm.x; }                                            // 매끈한 땅(P.sm)
  float d=length(pos.xz);
  float m=textureLod(uTL,(g+0.5)/uGrid.x,0.0).a;
  ivec2 gm=ivec2(int(uGrid.x)-1);                                                                 // 땅의 거칠기(표고 텍스처의 B) — 프랙털의 비
  float gr=mix(mix(texelFetch(uElev,clamp(i,ivec2(0),gm),0).b,texelFetch(uElev,clamp(i+ivec2(1,0),ivec2(0),gm),0).b,f.x),
               mix(texelFetch(uElev,clamp(i+ivec2(0,1),ivec2(0),gm),0).b,texelFetch(uElev,clamp(i+ivec2(1,1),ivec2(0),gm),0).b,f.x),f.y);
  float fr=0.20+0.55*gr;
  float rel=((textureLod(uRel,(mat2(0.8253,-0.5646,0.5646,0.8253)*w+vec2(17.0,3.0))/31.0,0.0).r-0.5)
            +fr*0.5*(textureLod(uRel,(mat2(-0.3233,-0.9463,0.9463,-0.3233)*w+vec2(5.0,41.0))/7.5,0.0).r-0.5))*${RELIEF.amp.toFixed(3)}*m*(1.0-smoothstep(42.9,51.6,d));        // 잔 기복은 43~52 m 에서 잦아든다(예전 덧판 58 m 의 0.74~0.89 그대로)
  float ed=smoothstep(uPR*0.89,uPR*0.985,d);
  patchPos=vec3(w.x,mix(hb+rel,ht,ed),w.y);
  float sw=uGrid.y>=7.5?1.0:2.0;                                                                  // 본 땅의 정점 법선과 같은 폭(buildChunks)
  patchNor=normalize(vec3(-(pB(g+vec2(sw,0.0))-pB(g-vec2(sw,0.0))),2.0*sw*uGrid.y,-(pB(g+vec2(0.0,sw))-pB(g-vec2(0.0,sw)))));
  if(uSm>0.5) patchNor=normalize(mix(normalize(vec3(-sm.y,uGrid.y,-sm.z)),patchNor,ed));          // 매끈한 면의 법선 — 가장자리에서 본 땅의 정점 법선으로
}
`;
/* 땅 화소 버리기 — ① 덧판 원(본 땅은 원 안 · 덧판은 원 밖) ② 큰 지형 모형의 안쪽(37-geo-meshes.js 가림막 uGeoM — 모형이 땅을 덮는다 · 2026-11-05)
   ③ 판 10 굴의 땅 뚫기 자리(32-caves.js cv10Hole — 굴 자리 그림 A>=0.75). 굴이 없으면 켜짐 0 이라 건너뛴다
   ④ 함몰 입구 · 바닷가 굴의 굴길(96-underworld.js — 처음 두 토막) — 굴 천장 밑의 땅 화소를 버려 비탈에 굴 입구가 열린다(높이 vy 를 아는 땅 셰이더만) */
const TERR_HOLE=(sh,v,patch,vy)=>sh.replace(/void main\s*\(\)\s*\{/,()=>{
  const C10=typeof CV10_COMMON_GLSL!=='undefined';
  return (C10?CV10_COMMON_GLSL:'')+'uniform vec2 uPC; uniform float uPR; uniform sampler2D uGeoM; uniform vec3 uGeoMG;'+(vy?' uniform vec4 uUdA[20]; uniform vec4 uUdB[20]; uniform vec4 uUdC[20]; uniform int uUdN;':'')+'\nvoid main() {\n\tif(distance('+v+',uPC)'+(patch?'>=':'<')+'uPR) discard;\n\tif(uGeoMG.z>0.5&&texture2D(uGeoM,('+v+'/uGeoMG.y+uGeoMG.x*0.5+0.5)/uGeoMG.x).r>0.5) discard;'+(C10?'\n\tif('+(vy?'cv10HoleR':'cv10Hole')+'('+v+')) discard;':'')
  +(vy?'\n\tfor(int k=0;k<20;k++){ if(k>=uUdN) break; vec4 A=uUdA[k], Bq=uUdB[k], Cq=uUdC[k]; vec2 ab=A.zw-A.xy; float t0=dot('+v+'-A.xy,ab)/max(dot(ab,ab),1e-4); if(Bq.z<0.0&&t0<0.0) continue; float t=clamp(t0,0.0,1.0), w=abs(Bq.z)*(1.0+0.18*sin(t*Cq.x/9.0+Cq.y)); float d=length(A.xy+ab*t-'+v+');'
    +' if(d<w){ float u=d/w, f=mix(Bq.x,Bq.y,t), c=f+Bq.w*0.45+Bq.w*0.55*sqrt(max(0.0,1.0-u*u)), fl=f+(1.0-pow(max(0.0,1.0-pow(u,8.0)),0.25))*Bq.w*0.45; if('+vy+'<c+0.4&&'+vy+'>fl-0.3) discard; } }':''); });   // 바닥은 굴길처럼 가장자리에서 솟는다(underQ) — 예전엔 가운데 바닥 −2 m 까지 뚫어 옆에 틈이 나 섬 속이 보였다(2026-11-08)
/* 그림자에 찍히는 땅 — 본 땅은 원 안을 버리고, 덧판은 제 정점 식으로 서서 원 밖을 버린다 */
function terrDepthMat(dist,patch){
  const m=dist?new THREE.MeshDistanceMaterial():new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking});
  m.onBeforeCompile=sh=>{
    sh.uniforms.uPC=TERR_U.uPC; sh.uniforms.uPR=TERR_U.uPR; sh.uniforms.uGeoM=TERR_U.uGeoM; sh.uniforms.uGeoMG=TERR_U.uGeoMG;
    if(TERR_U.uCv10T){ sh.uniforms.uCv10T=TERR_U.uCv10T; sh.uniforms.uCv10R=TERR_U.uCv10R; sh.uniforms.uCv10B=TERR_U.uCv10B; }
    if(patch){ sh.uniforms.uElev=WATER_U.uElev; sh.uniforms.uGrid=WATER_U.uGrid; sh.uniforms.uTL=TERR_U.uTL; sh.uniforms.uRel=TERR_U.uRel; sh.uniforms.uTri=TERR_U.uTri;
      sh.uniforms.uPL=TERR_U.uPL; sh.uniforms.uSm=TERR_U.uSm;
      sh.vertexShader='varying vec2 vHXZ;\n'+TPATCH_GLSL().replace('uniform vec2 uPC; uniform float uPR;','uniform vec2 uPC; uniform float uPR;')
        +sh.vertexShader.replace('#include <begin_vertex>','patchCalc(position+vec3(uPL.x-uPC.x,0.0,uPL.y-uPC.y));\nvec3 transformed=patchPos;\nvHXZ=transformed.xz;'); }
    else sh.vertexShader='varying vec2 vHXZ;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvHXZ=(modelMatrix*vec4(transformed,1.0)).xz;');
    sh.fragmentShader='varying vec2 vHXZ;\n'+TERR_HOLE(sh.fragmentShader,'vHXZ',patch);
  };
  m.customProgramCacheKey=()=>'terr-'+(dist?'dist':'depth')+(patch?'P':'B');
  return m;
}
let TERR_SHADOW=null;                   // 본 땅의 깊이·거리 재질(묶음이 다 같이 쓴다)
/* 덧판 메시 — 한 번 만들어 둔다(정점은 가운데에서의 자리만 가진다. 높이는 셰이더가 준다) */
/* 판 정점의 한 축 자리 — 가운데에서 바깥으로 0.75 · 1.5 · 3 · 6 m 띠(띠의 끝은 모두 6 m 의 배수라 어느 띠든 제 눈금이 세계 격자에 맞는다).
   R 을 덮고 남게(판 가운데 uPL 은 원 가운데 uPC 에서 눈금 반 + 0.4 m 까지 떨어진다). 가장 굵게 쓴 눈금을 돌려준다(판을 그만큼씩 옮긴다) */
function patchLattice(R){
  const bands=[[54,0.75],[78,1.5],[126,3],[1e9,6]], ext=R+3.4, o=[0];
  let x=0, snap=0.75;
  for(const [end,st] of bands){ while(x<end-1e-6&&x<ext){ x+=st; o.push(x); snap=st; } if(x>=ext) break; }
  const ax=o.slice(1).reverse().map(v=>-v).concat(o);
  return {ax, snap};
}
function terrainPatchGeo(R){
  const L=patchLattice(R), ax=L.ax, nv=ax.length, P=new Float32Array(nv*nv*3), G=nv-1;
  const I=nv*nv>65535?new Uint32Array(G*G*6):new Uint16Array(G*G*6);
  for(let j=0;j<nv;j++) for(let i=0;i<nv;i++){ const o=(j*nv+i)*3; P[o]=ax[i]; P[o+2]=ax[j]; }
  let q=0; for(let j=0;j<G;j++) for(let i=0;i<G;i++){ const a=j*nv+i, b=a+1, c=a+nv, d=c+1; I[q++]=a; I[q++]=c; I[q++]=b; I[q++]=b; I[q++]=c; I[q++]=d; }
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.BufferAttribute(P,3)); g.setIndex(new THREE.BufferAttribute(I,1));
  TPATCH.snap=L.snap; TPATCH.built=R;
  return g;
}
function terrainPatch(){
  if(TPATCH.m) return;
  const m=new THREE.Mesh(terrainPatchGeo(TPATCH.R),terrainMat(true)); m.frustumCulled=false; m.matrixAutoUpdate=false; m.updateMatrix(); m.visible=false;
  m.customDepthMaterial=terrDepthMat(false,true); m.customDistanceMaterial=terrDepthMat(true,true);
  scene.add(m); TPATCH.m=m;
}
/* 프레임마다 — 덧판을 카메라 밑에 놓는다(격자 간격으로 끊어) */
function updateTerrainPatch(){
  const T=TPATCH; if(!T.m) return;
  const on=T.on&&GND_OK();
  const R=TERR_U.uSm.value>0.5?T.RS:58;                 // 매끈한 땅이면 넓은 판
  if(R!==T.R||T.built!==R){ T.R=R; const g=terrainPatchGeo(R); T.m.geometry.dispose(); T.m.geometry=g; }
  T.m.visible=on; TERR_U.uPR.value=on?T.R:0;
  if(on){ const cx=camera.position.x, cz=camera.position.z, k=T.snap;
    TERR_U.uPC.value.set(Math.round(cx/T.S)*T.S,Math.round(cz/T.S)*T.S);
    TERR_U.uPL.value.set(Math.round(cx/k)*k,Math.round(cz/k)*k); }
}
function terrainMat(patch){
  const m=new THREE.MeshLambertMaterial({vertexColors:!patch});
  m.onBeforeCompile=sh=>{
    Object.assign(sh.uniforms,TERR_U);
    if(patch){ sh.uniforms.uElev=WATER_U.uElev; sh.uniforms.uGrid=WATER_U.uGrid;
      sh.vertexShader='varying vec3 vTW;\nvarying vec3 vTN;\nvarying float vTD;\n'+TPATCH_GLSL()
        +sh.vertexShader.replace('#include <beginnormal_vertex>','patchCalc(position+vec3(uPL.x-uPC.x,0.0,uPL.y-uPC.y));\nvec3 objectNormal=patchNor;')
          .replace('#include <begin_vertex>','vec3 transformed=patchPos;\nvTW=transformed;\nvTN=patchNor;\nvTD=length((modelViewMatrix*vec4(transformed,1.0)).xyz);'); }
    else
    sh.vertexShader='varying vec3 vTW;\nvarying vec3 vTN;\nvarying float vTD;\n'+sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvTW=(modelMatrix*vec4(transformed,1.0)).xyz;\nvTN=normal;\nvTD=length((modelViewMatrix*vec4(transformed,1.0)).xyz);');
    /* 사진 결(22-ground-textures.js)을 쓸 수 있으면 조각 쪽은 그쪽 것을 쓴다 — 훨씬 가볍다. 아래 수식 판은 WebGL1 용으로 남긴다 */
    if(GND_OK()){ sh.fragmentShader=TERR_HOLE(gndTerrainFrag(sh.fragmentShader),'vTW.xz',patch,'vTW.y'); return; }
    sh.fragmentShader=`uniform vec3 uSunDir;
uniform sampler2D uBio; uniform sampler2D uBio2; uniform float uBioN, uCell;
varying vec3 vTW;
varying vec3 vTN;
varying float vTD;
${SIMPLEX2}
/* 0..1 로 옮긴 심플렉스 — 예전 값잡음 두 겹 평균과 퍼짐(표준편차 ≈ 0.2)을 맞춘다 */
float vn(vec2 p){ return 0.5+0.36*snoise(p); }
vec2 th2(vec2 p){ return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453); }
`+sh.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      {
        float nearK=clamp(1.0-vTD/120.0,0.0,1.0);
        vec2 p=vTW.xz;
        /* 바이옴 색 — 비튼 자리에서 텍스처로 읽는다(경계가 칸·삼각형을 따르지 않고 굽이친다) */
        vec2 wp=p+vec2(snoise(p/16.0),snoise(p/16.0+31.7))*2.6+vec2(snoise(p/3.5+5.1),snoise(p/3.5+9.3))*0.8;
        /* 경계를 부드럽게 — 가운데 + 둘레 여섯 점(반경 3.5 m)을 평균한다. 한 점만 읽으면 칸 폭(2.5 m)만큼의 띠로 뚝 바뀐다 */
        vec2 bu=(wp/uCell+uBioN*0.5+0.5)/uBioN; float br=3.5/uCell/uBioN;
        vec4 bc=texture2D(uBio,bu)*2.0;
        for(int k=0;k<6;k++){ float an=float(k)*1.0472+0.5; bc+=texture2D(uBio,bu+vec2(cos(an),sin(an))*br); }
        diffuseColor.rgb=bc.rgb/8.0;
        float grav=smoothstep(0.08,0.60,bc.a/8.0);          // 자갈밭 정도(바이옴 텍스처의 알파)
        /* 바이옴 결 가림막 — 모래 · 낙엽 · 솔잎 · 진흙(120 m 안에서만 읽는다) */
        float mSand=0.0, mLeaf=0.0, mNeed=0.0, mMud=0.0;
        if(nearK>0.0){
          vec4 m2=texture2D(uBio2,bu)*2.0;
          for(int k=0;k<3;k++){ float an=float(k)*2.0944+0.5; m2+=texture2D(uBio2,bu+vec2(cos(an),sin(an))*br); }
          m2/=5.0;
          mSand=smoothstep(0.2,0.7,m2.r); mLeaf=smoothstep(0.2,0.7,m2.g); mNeed=smoothstep(0.2,0.7,m2.b); mMud=smoothstep(0.2,0.7,m2.a);
        }
        /* 얼룩은 비튼 좌표에서 읽는다 — 곧은 잡음은 둥근 얼룩이 고르게 늘어서 무늬로 읽혔다 */
        vec2 pw=p+vec2(snoise(p/23.0+1.7),snoise(p/23.0+8.2))*9.0;
        float big=vn(pw/40.0)*0.65+vn(pw/17.0+4.4)*0.35, mid=vn(pw/6.0+7.3)*0.7+vn(pw/2.6+1.9)*0.3;
        /* 잔 얼룩·잔 요철은 120 m 밖에서 nearK 가 정확히 0 이라 곱해도 1 이다 — 그 밖에선 심플렉스 여섯 번을
           아예 안 센다(먼 땅이 화면의 대부분이다). 값은 그대로다: mix(1,x,0)=1 · 1−x·0=1 */
        float fine=0.5;
        if(nearK>0.0) fine=vn(p/0.8+3.1)*0.6+vn(p/0.3+9.7)*0.4;
        vec3 c=diffuseColor.rgb;
        // 큰 얼룩은 밝기와 색조를 함께 흔든다(마른 데는 누렇게, 젖은 데는 푸르게)
        // 대비는 옅게 — 두 겹 평균이라 값이 가운데로 몰리므로 (v−0.5) 로 흔든다
        c*=1.0+0.16*(big-0.5);
        c*=mix(vec3(0.96,0.99,1.04),vec3(1.05,1.01,0.93),vn(p/70.0+2.0));
        c*=1.0+0.08*(mid-0.5);
        c*=mix(1.0,1.0+0.12*(fine-0.5),nearK);
        // 바위 — 가파를수록 드러난다. 높이를 따라 층리
        float steep=1.0-smoothstep(0.62,0.82,normalize(vTN).y);
        float strata=0.5+0.5*sin(vTW.y*2.3+vn(p/9.0)*5.0)*0.6+vn(vec2(vTW.y*1.7,p.x/12.0))*0.4;
        vec3 rock=vec3(0.36,0.34,0.31)*(0.78+0.3*strata)*(0.9+0.2*mid);
        c=mix(c,rock,steep*0.85);
        /* ── 자갈밭 — 예전엔 애추 사면이 모래처럼 매끈한 한 가지 색이었다(사용자 지적: 자갈이 납작하고 결이 없다).
           120 m 안에서는 돌무더기 얼룩(0.5 m · 1.6 m 두 겹)으로 밝고 어두운 돌밭 결을 내고, 색도 찬 회색 ↔ 누런 회색으로
           흔든다. 낱낱의 돌은 아래 '발밑 결'이 가까이서 그린다 */
        if(grav>0.0&&nearK>0.0){
          float g1=vn(p/0.5+2.2), g2=vn(p/1.6+6.1);
          c*=1.0+grav*nearK*(0.34*(g1-0.5)+0.26*(g2-0.5));
          c=mix(c,c*mix(vec3(0.90,0.94,1.02),vec3(1.08,1.02,0.90),vn(p/3.3+4.0)),grav*nearK);
        }
        /* ── 바이옴마다 제 결(120 m 안) ────────────────────────────────────────
           모래는 바람·물결이 빗은 잔물결, 활엽수림 바닥은 낙엽 얼룩과 검은 흙, 침엽수림은 붉은 솔잎 융단,
           습지는 검은 진흙과 물 고인 자리. 색을 섞는 방식(바탕색에 얼룩 색을 잡음으로 섞기)은 Babylon.js 의
           절차적 풀 텍스처(grassProceduralTexture — fbm 으로 풀빛 셋을 섞는다 · Apache-2.0)에서 생각을 얻었다. */
        if(nearK>0.0){
          float fl=1.0-steep;
          float rp=sin((p.x*0.82+p.y*0.57)*5.5+snoise(p/3.1)*2.6+snoise(p/0.9+4.0)*0.7);
          c*=1.0+mSand*fl*nearK*nearK*0.085*rp;
          c=mix(c,c*vec3(1.06,1.03,0.95),mSand*nearK*0.5*vn(p/5.0+1.3));
          float lf=vn(p/1.3+3.0)*0.6+vn(p/0.45+6.0)*0.4;
          c=mix(c,vec3(0.36,0.27,0.14)*(0.8+0.5*lf),mLeaf*fl*nearK*smoothstep(0.42,0.62,lf)*0.55);
          c=mix(c,vec3(0.13,0.11,0.08),mLeaf*fl*nearK*smoothstep(0.40,0.26,lf)*0.45);
          c=mix(c,vec3(0.33,0.20,0.11)*(0.75+0.5*lf),mNeed*fl*nearK*(0.35+0.4*smoothstep(0.35,0.65,lf)));
          float pud=smoothstep(0.56,0.70,vn(p/2.1+8.0)*0.7+vn(p/0.7+2.0)*0.3);
          c=mix(c,vec3(0.10,0.11,0.09),mMud*fl*nearK*0.45*(1.0-pud));
          c=mix(c,vec3(0.16,0.21,0.22)+vec3(0.12)*pow(max(uSunDir.y,0.0),2.0),mMud*fl*nearK*pud*0.8);
        }
        // 잔 요철 명암 — 잔 얼룩의 기울기 · 해 방향
        if(nearK>0.0){
          vec2 e=vec2(0.25,0.0);
          vec2 gr=vec2(vn((p+e.xy)/0.8+3.1)-vn((p-e.xy)/0.8+3.1), vn((p+e.yx)/0.8+3.1)-vn((p-e.yx)/0.8+3.1));
          float lowSun=1.0-clamp(uSunDir.y,0.0,1.0);
          c*=1.0-dot(gr,normalize(uSunDir.xz+1e-4))*(0.18+0.32*lowSun)*nearK*(0.5+steep);
        }
        /* ── 발밑 결(30 m 안) — 가까이서 보면 물감 칠한 언덕처럼 매끈하던 것 ──────────
           ① 흙 알갱이(3·8 cm 두 겹) ② 잔돌 — 22 cm 보로노이 칸의 일부만 돌이 되고, 돌마다
           해 쪽 면은 밝고 반대쪽·밑동은 그늘(오목한 테두리) ③ 풀빛 땅엔 한 방향으로 늘인
           잡음으로 풀잎 결 ④ 오목한 데 그늘 — 잔 요철이 낮은 자리를 어둡게(흙 틈·발자국 자리).
           비탈 바위 위에서는 ①④만 남기고 풀 결은 뺀다. */
        float dK=clamp(1.0-vTD/30.0,0.0,1.0); dK*=dK;
        dK=max(dK,grav*clamp(1.0-vTD/48.0,0.0,1.0));        // 자갈밭의 돌은 48 m 까지 보인다
        if(dK>0.001){
          float gA=vn(p/0.03+11.3), gB=vn(p/0.08+5.7);
          c*=1.0+(0.26*(gA-0.5)+0.18*(gB-0.5))*dK;
          /* 칸 자리를 잡음으로 비틀어(±5 cm) 돌 둘레가 반듯한 다각형이 되지 않게 한다 — 안 비틀면 포장석처럼 보인다 */
          vec2 q=(p+(vec2(vn(p/0.31+1.7),vn(p/0.31+8.3))-0.5)*0.11)/0.19, qi=floor(q), qf=fract(q); float d1=9.0, d2=9.0; vec2 cid=vec2(0.0), dv=vec2(0.0);
          for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
            vec2 o=vec2(float(x),float(y)), r=o+th2(qi+o)-qf; float d=dot(r,r);
            if(d<d1){ d2=d1; d1=d; cid=qi+o; dv=r; } else if(d<d2) d2=d;
          }
          vec2 hs=th2(cid+7.1); d1=sqrt(d1);
          float edge=sqrt(d2)-d1;                                 // 이웃 칸 경계까지 — 자갈밭에선 칸 하나가 돌 하나다
          float green=clamp((c.g-max(c.r,c.b))*8.0,0.0,1.0);
          float stoneP=mix(0.08,0.025,green)+steep*0.18;          // 풀밭엔 돌이 드물고 비탈엔 많다
          stoneP=mix(stoneP,0.84,grav);                           // 자갈밭은 칸마다 거의 다 돌이다(여섯에 하나는 흙·잔자갈 틈)
          /* 돌은 둥근 동전이 아니다 — 칸마다 납작하게 눕히고 돌려, 둘레를 각진 잡음으로 깎는다 */
          vec2 ax=normalize(th2(cid+5.5)-0.5+1e-3); vec2 dl=vec2(dot(dv,ax),dot(dv,vec2(-ax.y,ax.x))*(1.3+0.9*hs.y));
          float ang=atan(dl.y,dl.x);
          d1=length(dl)/(0.78+0.22*sin(ang*3.0+hs.x*17.0)+0.12*sin(ang*5.0+hs.y*9.0));
          float rad=mix(0.13+0.2*hs.y*hs.y,0.55,grav);
          float st=step(1.0-stoneP,hs.x)*smoothstep(rad,rad-0.05,d1);
          /* 자갈밭 — 돌이 드문드문 박힌 흙이 아니라 **돌이 서로 맞닿아 깔린 밭**이다. 보로노이 칸 하나를 돌 하나로 치고
             (경계에서 3 cm 안쪽부터 돌) 칸 사이 경계가 돌 틈이 된다 */
          st=mix(st,step(1.0-stoneP,hs.x)*smoothstep(0.03,0.13,edge),grav);
          vec2 h3=th2(cid+3.3);
          vec3 sc=mix(vec3(0.42,0.40,0.37),vec3(0.55,0.50,0.43),h3.x)*(0.85+0.3*gB);
          /* 자갈밭의 돌은 색이 여럿이다 — 회색 · 누런 회색 바탕에 검푸른 돌(22%)과 흰 돌(10%)이 섞인다 */
          vec3 gp=mix(vec3(0.47,0.46,0.44),vec3(0.58,0.54,0.47),h3.x);
          gp=mix(gp,vec3(0.34,0.34,0.35),step(0.80,h3.y)); gp=mix(gp,vec3(0.66,0.64,0.60),step(h3.y,0.10));
          gp*=0.62+0.46*smoothstep(0.0,0.30,edge);                // 가운데는 밝고 둘레는 어둡게 — 납작한 타일이 아니라 둥근 돌로 읽힌다
          sc=mix(sc,gp*(0.9+0.2*gB),grav);
          c*=1.0-0.38*grav*dK*(1.0-st);                           // 돌 사이 틈은 그늘진 흙
          float lit=clamp(0.5-dot(normalize(-dv+1e-4),normalize(uSunDir.xz+1e-4))*0.5*(d1/rad),0.0,1.0);
          sc*=0.75+0.5*lit;
          c=mix(c,sc,st*dK);
          float rim=step(1.0-stoneP,hs.x)*smoothstep(rad+0.05,rad,d1)*(1.0-smoothstep(rad,rad-0.04,d1));
          c*=1.0-0.2*rim*dK;
          /* ── 바이옴마다 발밑의 것 ── 같은 보로노이 칸을 돌 대신 낙엽·조개 부스러기·들꽃으로도 쓴다 */
          float flat1=1.0-steep;
          /* 낙엽 — 활엽수림 바닥은 칸의 절반이 떨어진 잎 한 장(뾰족한 타원 + 가운데 잎맥) */
          /* step(hs.x, 0) 은 hs.x 가 정확히 0 일 때 1 이다 — float32 의 fract 는 256칸에 하나꼴로 딱 0 이 나와,
             낙엽이 없어야 할 자갈밭·모래에도 잎이 드문드문 찍혔다. 그래서 '작다(<)'로 엄격하게 가른다 */
          float isLeaf=((hs.x<0.5*mLeaf*flat1)?1.0:0.0)*(1.0-st);
          if(isLeaf>0.0){
            vec2 ld=vec2(dot(dv,ax),dot(dv,vec2(-ax.y,ax.x)));
            float lsh=smoothstep(1.0,0.80,length(vec2(ld.x/0.46,ld.y/0.22)));
            vec3 lc=mix(vec3(0.52,0.36,0.14),vec3(0.36,0.20,0.09),h3.x);
            lc=mix(lc,vec3(0.62,0.50,0.16),step(0.72,h3.y)); lc=mix(lc,vec3(0.30,0.33,0.12),step(h3.y,0.14));
            lc*=1.0-0.45*smoothstep(0.035,0.0,abs(ld.y))*step(abs(ld.x),0.40);
            c=mix(c,lc*(0.85+0.3*gB),lsh*isLeaf*dK);
          }
          /* 솔잎 — 두 방향으로 흩어진 가는 바늘 */
          if(mNeed>0.01){
            vec2 n1=vec2(p.x*0.8+p.y*0.6,-p.x*0.6+p.y*0.8), n2=vec2(p.x*0.3-p.y*0.95,p.x*0.95+p.y*0.3);
            float nd=max(smoothstep(0.62,0.80,vn(vec2(n1.x/0.006,n1.y/0.07))),smoothstep(0.64,0.82,vn(vec2(n2.x/0.006,n2.y/0.07)+9.0)));
            c=mix(c,vec3(0.50,0.30,0.14),nd*mNeed*flat1*dK*0.6*(1.0-st));
          }
          /* 모래 — 반짝이는 알갱이와 드문 조개 부스러기 */
          if(mSand>0.01){
            c+=vec3(0.16,0.15,0.12)*step(0.965,th2(floor(p/0.014)).x)*mSand*dK*(1.0-st);
            c=mix(c,vec3(0.90,0.86,0.78),step(hs.x,0.03)*smoothstep(0.20,0.14,length(dv))*(1.0-st)*mSand*dK);
          }
          /* 풀밭 — 드문드문 핀 들꽃(흰·노랑·보라) */
          float flw=step(hs.x,0.022)*smoothstep(0.35,0.75,green)*(1.0-mLeaf)*(1.0-mNeed)*(1.0-grav)*(1.0-mSand)*flat1;   // 풀빛이 뚜렷한 데만(자갈밭·모래엔 안 핀다)
          if(flw>0.0){
            float fr=length(dv);
            vec3 fcol=h3.x<0.4?vec3(0.95,0.95,0.90):(h3.x<0.75?vec3(0.95,0.80,0.20):vec3(0.62,0.45,0.85));
            c=mix(c,fcol,smoothstep(0.17,0.12,fr)*flw*dK);
            c=mix(c,vec3(0.85,0.60,0.10),smoothstep(0.06,0.04,fr)*flw*dK);
          }
          /* 마른 땅(관목지) — 갈라진 금 */
          float dry=clamp(1.0-green*1.5-mSand-mLeaf-mNeed-mMud-grav-steep,0.0,1.0);
          c*=1.0-0.30*dry*smoothstep(0.045,0.0,edge)*dK;
          vec2 gq=vec2(p.x*0.6+p.y*0.8,-p.x*0.8+p.y*0.6);
          float blade=vn(vec2(gq.x/0.012,gq.y/0.12)+vn(p/0.5)*3.0);
          c*=1.0+0.30*(blade-0.5)*green*(1.0-steep)*dK*(1.0-st);
          float cav=smoothstep(0.42,0.25,fine*0.6+gB*0.4);
          c*=1.0-0.25*cav*dK;
        }
        diffuseColor.rgb=c;
      }`);
  };
  m.customProgramCacheKey=()=>'terrain'+(patch?'P':'')+(GND_OK()?'-photo':'');
  return m;
}
/* ── 암석 재질 ──────────────────────────────────────────────────────────
   광물 색 한 가지로 칠하던 암석에 화소마다 네 겹을 얹는다(`rockMat`, 광물마다 셰이더 하나):
   ① 얼룩 — 값잡음 두 겹(1.2 m · 0.25 m)으로 명도·색조를 흔든다
   ② 결 — `LUSTRE[k].tex` 를 따른다: speck(화강암·자갈 — 검고 흰 알갱이), vein(구리 — 공작석
      녹색 줄), crack(석탄 — 가는 검은 금), step(방연석·섬아연석 — 층층 어긋난 띠),
      grain(철·주석 — 잔 알갱이 반짝임), botry(황·진사 — 둥근 혹 그늘), conch(부싯돌 — 조개 무늬 물결)
   ③ 윗면 이끼·지의류 — 위를 향한 면(법선 y>0.55)에 얼룩덜룩 회녹색. 황·진사는 안 낀다
   ④ 밑동 그늘 — 땅에 닿은 아래쪽은 빛이 덜 든다(앰비언트 오클루전 흉내)
   금속 광택(`met`)은 해 방향 반사 하이라이트로 얹는다 — 램버트는 반사가 없어서다. */
/* 지질도 읽기(37-geo-meshes.js geolBuild) — 땅 셰이더의 벼랑 면과 rockMat 이 같이 쓴다. uBioN · uCell 은 읽는 쪽이 선언한다.
   갈래마다 바위 사진 두 장 · 빛깔 · 사진 빛깔을 남길 몫(사진은 평균 밝기 0.5 로 맞춰 두었으므로 밝기는 빛깔이 정한다):
   0 현무암 — 4 검고 고운 바닷가 바위 · 2 금 간 바위 · 짙은 잿빛(반사율 0.1 안팎)
   1 사암 — 1 켜 진 사암 벼랑 · 담황~옅은 붉은 갈색
   2 석회암 — 0 잿빛 벼랑 면 · 5 지의류 낀 바위 · 흰빛(반사율 0.3~0.4) · 빛깔은 거의 없다
   3 화강암 — 0 잿빛 벼랑 면 · 2 금 간 바위 · 옅은 잿빛에 아주 조금 분홍 */
const GEOL_GLSL=`uniform sampler2D uGeo;
vec4 geoW(vec2 xz){ vec4 t=texture2D(uGeo,(xz/uCell+uBioN*0.5+0.5)/uBioN); return vec4(t.rgb,max(0.0,1.0-t.r-t.g-t.b)); }   // 화강암 몫(A)은 1 − 나머지 셋 — 텍스처의 A 칸은 바닷물이 닿는 데다(seaReach)
float seaReach(vec2 xz){ return texture2D(uGeo,(xz/uCell+uBioN*0.5+0.5)/uBioN).a; }
int geoPick(vec4 w,float u){ float c=w.r; if(u<c) return 0; c+=w.g; if(u<c) return 1; c+=w.b; if(u<c) return 2; return 3; }
void geoLay(int t,out float la,out float lb){ if(t==0){ la=4.0; lb=8.0; } else if(t==1){ la=1.0; lb=7.0; } else if(t==2){ la=6.0; lb=5.0; } else { la=6.0; lb=2.0; } }
vec3 geoTint(vec4 w){ return w.r*vec3(0.56,0.56,0.58)+w.g*vec3(1.03,0.92,0.80)+w.b*vec3(1.16,1.14,1.09)+w.a*vec3(0.98,0.96,0.94); }
float geoSat(vec4 w){ return w.r*0.10+w.g*0.30+w.b*0.05+w.a*0.12; }
`;
function rockMat(k,col){
  const m=new THREE.MeshLambertMaterial({color:col});
  const L=LUSTRE[k]||{met:0.05,tex:'speck'};
  const TEX={speck:0,vein:1,crack:2,step:3,grain:4,botry:5,conch:6,smooth:7}[L.tex]||0;
  const moss=(k==='sulfur'||k==='cinnabar'||k==='pebble'||k==='flint'||k==='underrock'||k==='basaltcol')?0:1;   // 자갈·부싯돌엔 이끼가 없다(바닷가 자갈 윗면이 곰팡이 핀 것처럼 보였다 — 사용자 지적)
  const FACET=(HABIT[k]&&HABIT[k].smooth===0)?1:0;      // 면마다 각진 바위만 면별 톤을 준다
  const PHOTO=GND_OK();                                 // 사진 결을 쓸 수 있나(22-ground-textures.js)
  const RPH=PHOTO&&!!TERR_U.uRk;                        // 바위 사진 여섯 장 + 법선 지도(data-rock-textures.js · rockPhotoInit)
  const big=!(k==='pebble'||k==='flint');
  m.userData.melt=big?0.5:0.1; m.userData.meltAttr=true;   // 높이는 바위마다(aMelt — buildProps 가 제 크기의 0.4배로 적는다)                        // 밑동이 땅 빛깔로 녹아든다(envPatch — 45-sky.js '땅에 녹아들기')
  /* **바위 재질은 셰이더 하나다**(FPS — 사용자 지적: 버벅임). 예전엔 광물마다 제 셰이더라(화강암 · 구리 · 현무암 · 신전 돌 …
     스무 남짓) 광원 수가 바뀔 때마다 그 수만큼 다시 짰다(M1 에서 하나에 0.1~0.5초 — 처음 보는 바위마다 멈칫했다). 이제 광물마다
     다른 것(결 갈래 · 각진 면 · 크기 · 금 · 이끼 · 광택 · 종류별 무늬)은 유니폼으로 넘긴다 — 같은 셰이더에 값만 다르다 */
  const KIND={sulfur:1,basalt:2,basaltcol:3,sandstone:4,karst:5}[k]||0;
  /* 바위 갈래(지질도와 같은 차례 — 0 현무암 · 1 사암 · 2 석회암 · 3 화강암). 광물 바위는 제 갈래로 · 큰 바위(cragMat)와 큰 지형 모형(geoMat)은
     uRkGeo 를 켜서 그 자리 지질도를 읽는다(37-geo-meshes.js geolBuild) */
  const GT={basalt:0,basaltcol:0,obsidian:0,sandstone:1,karst:2,limestone:2}[k]; 
  m.userData.rkU={uRkTex:{value:TEX},uRkFacet:{value:FACET},uRkBig:{value:big?1:0},uRkCrack:{value:k.startsWith('temple')?0.22:0.30},
    uRkKind:{value:KIND},uRkMoss:{value:moss},uRkMet:{value:L.met},uRkGeo:{value:0},uRkGT:{value:GT===undefined?3:GT}};
  m.onBeforeCompile=sh=>{
    Object.assign(sh.uniforms,TERR_U); Object.assign(sh.uniforms,m.userData.rkU);
    sh.vertexShader='varying vec3 vRW;\nvarying vec3 vRN;\nvarying vec3 vRV;\n#ifdef RK_OFS\nattribute float aOfs;\nvarying float vROf;\n#endif\n'+sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvRW=(modelMatrix*vec4(transformed,1.0)).xyz;\nvRN=normal;\nvRV=(modelViewMatrix*vec4(transformed,1.0)).xyz;\n#ifdef RK_OFS\nvROf=aOfs;\n#endif');
    sh.fragmentShader=`uniform vec3 uSunDir;
uniform int uRkTex, uRkKind; uniform float uRkFacet, uRkBig, uRkCrack, uRkMoss, uRkMet, uRkGeo, uRkGT;
uniform float uBioN, uCell; uniform sampler2D uTL;
${GEOL_GLSL}
varying vec3 vRW;
varying vec3 vRN;
varying vec3 vRV;
#ifdef RK_OFS
varying float vROf;
#endif
${PHOTO?'uniform mediump sampler2DArray uGnd;':''}
${RPH?`uniform mediump sampler2DArray uRk;
uniform mediump sampler2DArray uRkN;
vec3 rkTri(vec3 q,vec3 tw,float L){ return texture(uRk,vec3(q.zy,L)).rgb*tw.x+texture(uRk,vec3(q.xz,L)).rgb*tw.y+texture(uRk,vec3(q.xy,L)).rgb*tw.z; }`:''}
float rh(vec3 p){ return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453); }
/* 금 — 보로노이 칸의 경계(곧은 선이 모가 나게 꺾인다 — 사용자 지적: 금은 굽지 않는다). x = 경계까지(두 가까운 씨앗 거리의 차) · y = 그 경계의 난수
   (경계마다 금이 될지 말지 — 몇 줄만 남겨 가지 친 금이 된다) */
vec2 ckH(vec2 p){ return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453); }
vec2 ckEdge(vec2 x){
  vec2 n=floor(x), f=fract(x); float d1=8.0, d2=8.0; vec2 c1=vec2(0.0), c2=vec2(0.0);
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(float(i),float(j)), r=g+ckH(n+g)*0.9+0.05-f; float d=dot(r,r);
    if(d<d1){ d2=d1; c2=c1; d1=d; c1=n+g; } else if(d<d2){ d2=d; c2=n+g; } }
  return vec2(sqrt(d2)-sqrt(d1), fract(sin(dot(c1+c2,vec2(41.3,289.1))+dot(c1*c2,vec2(7.7,3.1)))*43758.5453)); }
/* 금 한 장(2 차원) — 두 겹(k · 2.7k). keep: 남길 경계의 몫 */
float ckNet(vec2 u,float k){
  float c=0.0, kk=k, w=0.035;
  for(int i=0;i<2;i++){ vec2 e=ckEdge(u*kk+float(i)*17.3); float fw=fwidth(e.x)+1e-4;
    c=max(c,(1.0-smoothstep(0.0,w+fw,e.x))*step(i==0?0.55:0.45,e.y)*(1.0-smoothstep(0.15,0.45,fw))*(i==0?1.0:0.7)); kk*=2.7; w*=0.9; }
  return c; }

float rn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(rh(i),rh(i+vec3(1,0,0)),f.x),mix(rh(i+vec3(0,1,0)),rh(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(rh(i+vec3(0,0,1)),rh(i+vec3(1,0,1)),f.x),mix(rh(i+vec3(0,1,1)),rh(i+vec3(1,1,1)),f.x),f.y),f.z); }
/* 광물 알갱이 — 격자 칸마다 흔든 씨앗점 하나를 두고 가장 가까운 씨앗이 그 자리의 알갱이다
   (보로노이). floor(p) 로 칸을 통째로 칠하면 알갱이가 정육면체라 네모가 줄지어 보였다.
   x = 그 알갱이의 난수(무슨 광물인지), y = 알갱이 경계까지 거리(가장 가까운 둘의 차) */
vec2 grain(vec3 p){
  vec3 i=floor(p), f=fract(p); float d1=9.0, d2=9.0, id=0.0;
  for(int z=-1;z<=1;z++) for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec3 c=vec3(float(x),float(y),float(z));
    vec3 o=vec3(rh(i+c),rh(i+c+17.3),rh(i+c+41.9));
    float d=length(c+o-f);
    if(d<d1){ d2=d1; d1=d; id=rh(i+c+7.7); } else if(d<d2) d2=d;
  }
  return vec2(id,d2-d1);
}
`+sh.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      {
        vec3 p=vRW; vec3 n=normalize(vRN);
        #ifdef RK_OFS
        /* 덩이마다 무늬를 비킨다(cragMat 만 — 33-crags.js) — 굴 · 큰 바위는 덩이를 한 메시로 합쳐 세계 좌표로 읽어서, 맞닿은 덩이의 금과 얼룩이
           이음매를 건너 이어져 한 바위를 칼로 자른 것처럼 보였다. 덩이 빛깔(정점 빛깔)이 덩이마다 달라 그것으로 민다.
           정점 빛깔이 한 면 안에서 바뀌는 재질(땅속 세계 등)에 켜면 무늬가 그 기울기만큼 일그러진다 */
        p+=vec3(61.7,37.3,53.1)*vROf;   // 덩이마다 같은 값(aOfs — 33-crags.js cragMesh). 예전엔 정점 빛깔로 비켜, Meshy 꼴의 오목함(정점마다 다른 빛깔)이 무늬를 수십 m 씩 끌어 줄무늬로 늘였다(2026-11-05)
        #endif
        float dist=length(vRV), nearK=clamp(1.0-dist/60.0,0.0,1.0);   // 카메라 공간에서 잰다(세계 cameraPosition 으로 쟀더니 0 이 나왔다)
        vec3 c=diffuseColor.rgb;
        float a=rn(p/1.2), b=rn(p/0.25+3.7);
        /* 만화풍 — 얼룩은 옅게, 대신 **면마다 한 톤**(법선을 굵게 끊어 뽑은 난수)을 달리 칠한다.
           바위가 면마다 각져 있어(HABIT smooth 0) 면 하나가 한 가지 밝기의 판으로 읽힌다 */
        c*=0.92+0.16*a;
        c*=mix(1.0,0.95+0.10*b,nearK);
        c*=mix(vec3(1.015,1.0,0.985),vec3(0.985,0.995,1.015),rn(p/3.0+9.1));   // 빛깔 흔들림은 아주 조금(사용자 지적 2026-11-05: 너무 알록달록하다)
        c*=mix(1.0,0.90+0.20*rh(floor(n*5.0+0.5)+floor(p/4.0)),uRkFacet);
        int T=${TEX};   // 결 갈래는 셰이더에 박는다 — 유니폼으로 돌렸더니 공작석 고리(27번)까지 모든 바위가 안고 돌아 GPU 가 10 → 16 ms
        float f=rn(p/0.05+1.3);
        /* 알갱이(화강암·자갈) — 예전엔 3.5 cm 칸을 검정·흰색으로 빽빽이 칠해 QR 코드 같았다.
           이제 12 cm 칸에 **드문드문 둥근 점**만 찍는다(어두운 점 9% · 밝은 점 8%, 가장자리는 부드럽게) */
        vec3 c0=c;                                                          // 바탕색 × 덩이 빛깔(사진을 곱하기 전)
        ${RPH?`/* **사진 결 — 바위 사진 여섯 장 가운데 둘을 골라 잡음으로 섞는다**(사용자 요청: 바위 무늬가 너무 평범하다 · data-rock-textures.js).
           11 m 잡음이 다섯 장(이끼 낀 3번은 빼고 — 그것은 위를 보는 면에만) 사이의 자리를 정하고, 1.3 m 잡음이 두 장의 경계를 들쭉날쭉하게 한다 —
           바위마다, 한 바위 안에서도 결이 바뀐다. x·y·z 세 방향에서 읽어 면이 보는 쪽대로 섞는다(늘어짐 없이 감긴다).
           큰 바위는 1.7 m 에 한 장(예전 0.9 m 는 큰 벼랑에 같은 얼룩이 줄지어 보였다) · 둘째 장은 배율과 자리를 비켜 읽어 되풀이가 겹치지 않는다 */
        float RS=uRkBig>0.5?1.7:0.35;
        vec3 tw=pow(abs(n),vec3(4.0)); tw/=tw.x+tw.y+tw.z+1e-4;
        vec3 q=p/RS, q2=q*0.83+vec3(0.37,0.11,0.59);
        /* **그 자리 바위대로 사진을 고른다**(2026-11-05 사용자 요청 — 예전엔 11 m 잡음으로 아무 사진이나 골라, 한 벼랑에 사암 · 현무암 · 화강암이 얼룩덜룩 섞였다).
           지질도(큰 바위 · 지형 모형) 또는 광물의 갈래(광물 바위)가 갈래를 정하고, 갈래 안의 두 장은 7 m 잡음으로 섞는다. 갈래 경계는 잡음으로 들쭉날쭉 —
           사진은 경계에서 바뀌고(지층의 경계처럼) 빛깔은 몫대로 매끄럽게 바뀐다. 지질도는 비키지 않은 세계 좌표(vRW)로 읽는다 */
        vec4 gw=uRkGeo>0.5?geoW(vRW.xz):vec4(uRkGT<0.5?1.0:0.0,abs(uRkGT-1.0)<0.5?1.0:0.0,abs(uRkGT-2.0)<0.5?1.0:0.0,uRkGT>2.5?1.0:0.0);
        int gt=geoPick(gw,clamp(rn(p/9.0+vec3(3.1,0.7,7.7))*0.7+rn(p/1.4+2.2)*0.3,0.0,0.999));
        float la, lb; geoLay(gt,la,lb);
        float fb=smoothstep(0.30,0.70,rn(p/7.0+vec3(5.3,1.9,0.4))+(rn(p/1.3+2.2)-0.5)*0.5);
        vec3 rk=mix(rkTri(q,tw,la),rkTri(q2,tw,lb),fb);
        rk=mix(vec3(dot(rk,vec3(0.30,0.59,0.11))),rk,uRkBig>0.5?geoSat(gw):0.6);   // 큰 바위는 사진 빛깔을 조금만 — 사진의 주황 · 푸른 기가 그대로 나와 알록달록했다
        c*=mix(vec3(1.0),rk*2.0,0.92);
        if(uRkGeo>0.5){
          c*=geoTint(gw);
          float nearG=clamp(1.0-dist/14.0,0.0,1.0);
          /* 현무암 — 잔 기공(가스 구멍) · 산화된 붉은 갈색 얼룩 */
          c*=1.0-0.28*gw.r*smoothstep(0.84,0.92,rn(p/0.035))*nearK;
          c=mix(c,c*vec3(1.14,0.94,0.82),gw.r*0.35*smoothstep(0.55,0.78,rn(p/6.0+11.0)));
          /* 사암 — 가로 켜(0.3~1.2 m · 세계 높이로 — 이웃 덩이와 이어진다) · 옆면을 타고 내린 검은 사막 칠(빗물이 망간을 남긴 세로 줄) */
          float st=vRW.y*1.25+(rn(vec3(vRW.x,0.0,vRW.z)/3.0)-0.5)*0.9;
          c*=mix(1.0,0.90+0.16*rh(vec3(0.0,floor(st),3.0)),gw.g);
          c*=1.0-gw.g*0.30*smoothstep(0.62,0.92,rn(vec3(vRW.x*1.4,vRW.y*0.07,vRW.z*1.4)))*(1.0-abs(n.y));
          /* 석회암 — 빗물에 녹은 잔 구멍 · 옆면의 세로 골(카렌) */
          c*=1.0-0.30*gw.b*smoothstep(0.86,0.94,rn(p/0.08+2.0))*nearK;
          c*=mix(1.0,0.86,gw.b*smoothstep(0.45,0.85,rn(vec3(vRW.x*3.0,vRW.y*0.25,vRW.z*3.0)))*(1.0-abs(n.y)));
          /* 화강암 — 장석 · 석영 · 흑운모 알갱이(가까이서만 · 화소보다 잘면 뺀다) */
          float fw=fwidth(p.x+p.y+p.z);
          c*=mix(1.0,0.80+0.36*rn(p/0.014),gw.a*nearG*(1.0-smoothstep(0.004,0.012,fw)));
        }
        /* 결의 높낮이 — 법선 지도로 화소마다 면을 기울여, 볕이 금과 혹을 따라 갈리게 한다(45 m 안 · 많이 섞인 쪽 한 장만 읽는다).
           램버트는 빛을 정점에서 세므로 그 값을 '기울인 면 / 본래 면' 의 볕 차이만큼 밝히고 어둡게 고친다. 패인 데는 하늘을 덜 본다 */
        float nearN=clamp(1.0-dist/45.0,0.0,1.0);
        if(nearN>0.0){
          float L=fb<0.5?la:lb; vec3 qq=fb<0.5?q:q2;
          vec3 tx=texture(uRkN,vec3(qq.zy,L)).rgb*2.0-1.0, ty=texture(uRkN,vec3(qq.xz,L)).rgb*2.0-1.0, tz=texture(uRkN,vec3(qq.xy,L)).rgb*2.0-1.0;
          tx=vec3(tx.xy+n.zy,n.x); ty=vec3(ty.xy+n.xz,n.y); tz=vec3(tz.xy+n.xy,n.z);
          vec3 np=normalize(mix(n,normalize(tx.zyx*tw.x+ty.xzy*tw.y+tz.xyz*tw.z),uRkBig>0.5?0.9:0.6));
          float sunK=smoothstep(0.0,0.25,uSunDir.y);
          c*=1.0+clamp((dot(np,uSunDir)-dot(n,uSunDir))*1.5,-0.5,0.5)*nearN*sunK;
          c*=mix(1.0,0.70+0.30*clamp(dot(np,n),0.0,1.0),nearN);
        }
        /* **프랙털 금**(사용자 요청) — 보로노이 경계로 곧게 꺾이는 금(굽지 않는다) 두 겹(2.5 m · 0.9 m)을 세 방향에서 읽어 면이 보는 쪽대로 섞는다.
           60 m 안만 · 화소보다 잘아지면 뺀다 */
        if(nearK>0.0){ float ck=ckNet(p.zy+3.7,0.4)*tw.x+ckNet(p.xz+1.3,0.4)*tw.y+ckNet(p.xy+5.9,0.4)*tw.z;
          c*=1.0-uRkCrack*ck*nearK; }   // 다듬은 신전 돌은 금이 드물다(97-temples.js)
        if(uRkKind==1){ /* 유황 — **그러데이션**(사용자 요청): 밑은 잿빛 누런 흙빛, 위로 갈수록(볕과 김을 받는 쪽) 샛노란 딱지. 잡음으로 경계를 흔든다 */
        c*=mix(vec3(0.60,0.55,0.44),vec3(1.06,1.02,0.90),smoothstep(-0.35,0.75,n.y+0.45*(a-0.5)+0.25*(b-0.5))); }
        if(uRkKind==2)/* 현무암 — 옆면에 기둥 결(위에서 본 보로노이 칸의 경계가 세로로 내리 그은 금이 된다) · 잔 기공 */
        { vec2 ce=ckEdge(p.xz*0.9); float side=1.0-smoothstep(0.55,0.85,abs(n.y));
          c*=1.0-0.42*(1.0-smoothstep(0.0,0.05+fwidth(ce.x),ce.x))*side*nearK;
          c*=1.0-0.30*smoothstep(0.84,0.92,rn(p/0.035))*nearK; }
        if(uRkKind==3)/* 바위섬의 현무암 기둥 — 잔 기공 · 물가(해수면 ±1.5 m)는 젖어 어둡고 그 밑은 더 어둡다 */
        { c*=1.0-0.30*smoothstep(0.84,0.92,rn(p/0.035))*nearK;
          /* 가로 절리 — 기둥은 식으며 0.4~1.2 m 마다 가로로도 금이 간다(공이음). 기둥마다(2 m 칸) 금의 높이가 다르다 */
          float side=1.0-smoothstep(0.35,0.7,abs(n.y)), ph=rh(vec3(floor(p.x/1.9),7.0,floor(p.z/1.9)));
          float jy=p.y*(1.1+0.9*ph)+ph*13.0, jl=abs(fract(jy)-0.5)*2.0;
          c*=1.0-0.38*smoothstep(0.90,0.985,jl)*step(0.35,rh(vec3(floor(jy),ph*31.0,1.0)))*side*nearK;
          c*=mix(0.55,1.0,smoothstep(-0.6,1.6,p.y));
          c=mix(c,c*vec3(0.62,0.86,0.66),smoothstep(1.6,-0.4,p.y)*smoothstep(-2.5,-0.5,p.y)*0.6);         // 물가 — 바닷말 · 따개비 띠
          /* 윗면 — 지의류(주황 · 잿빛)와 새똥 얼룩, 높은 데에는 흙과 풀 */
          float up=smoothstep(0.55,0.9,n.y)*smoothstep(1.5,3.0,p.y);
          float li=smoothstep(0.55,0.75,rn(p/0.7+4.0))*up;
          c=mix(c,vec3(0.62,0.42,0.18)*(0.8+0.4*rn(p/0.2)),li*0.55);
          c=mix(c,vec3(0.78,0.78,0.74),smoothstep(0.72,0.85,rn(p/0.45+9.0))*up*0.6);
          c=mix(c,vec3(0.20,0.24,0.10)*(0.8+0.5*rn(p/0.3+2.0)),smoothstep(0.35,0.6,rn(p/2.2+1.0))*up*smoothstep(5.0,9.0,p.y)*0.85); }
        if(uRkKind==4)/* 사암 — 가로 켜. 켜마다 빛깔이 조금씩 다르고 경계가 들쭉날쭉하다 */
        { float st=p.y*4.0+(rn(p/1.6)-0.5)*1.2; c*=mix(vec3(0.84,0.78,0.72),vec3(1.07,1.03,0.97),0.5+0.5*sin(st*3.1416));
          c*=0.90+0.12*rh(vec3(0.0,floor(st),0.0)); }
        if(uRkKind==5)/* 석회암 — 빗물에 녹은 잔 구멍 · 옆면을 타고 내린 세로 골 */
        { c*=1.0-0.38*smoothstep(0.86,0.94,rn(p/0.08+2.0))*nearK;
          c*=mix(1.0,0.88,smoothstep(0.45,0.85,rn(vec3(p.x*3.0,p.y*0.25,p.z*3.0)))*(1.0-abs(n.y))); }
        /* 위를 보는 면에는 이끼 낀 바위 사진(3번)이 얼룩지게 앉는다(넓은 잡음으로 군데군데) */
        { float mk=1.0; if(uRkGeo>0.5){ vec4 gm=geoW(vRW.xz); float can=texture2D(uTL,(vRW.xz/uCell+uBioN*0.5+0.5)/uBioN).b;
            mk=(0.35+0.9*can)*(1.0-0.85*gm.g)*(1.0-0.5*gm.r); }                                   // 이끼는 숲 그늘의 젖은 바위에 — 마른 사암 · 바닷바람 맞는 현무암엔 드물다
          float um=smoothstep(0.45,0.9,n.y)*uRkMoss*mk*smoothstep(0.38,0.62,rn(p/3.3+5.5)+(rn(p/0.6)-0.5)*0.4);
          vec3 mz=texture(uRk,vec3(p.xz/(RS*0.9),3.0)).rgb;
          c=mix(c,c0*mz*2.0*vec3(0.95,1.03,0.88),um*0.85); }`
        :PHOTO?`/* 사진 결 — 진짜 바위 사진(4번 층)을 x·y·z 세 방향에서 읽어 면이 보는 쪽대로 섞는다(늘어짐 없이 감긴다).
           큰 바위는 0.9 m 에 한 장, 자갈·부싯돌은 손바닥만 하니 0.3 m 에 한 장. 그린 점무늬(예전)는 모자이크 같았다 */
        { vec3 tw=pow(abs(n),vec3(4.0)); tw/=tw.x+tw.y+tw.z+1e-4; float RS=uRkBig>0.5?0.9:0.3;
          vec3 rk=texture(uGnd,vec3(p.zy/RS,4.0)).rgb*tw.x+texture(uGnd,vec3(p.xz/RS,4.0)).rgb*tw.y+texture(uGnd,vec3(p.xy/RS,4.0)).rgb*tw.z;
          c*=mix(vec3(1.0),rk*2.0,0.9); }`
        :`if(T==0){ vec2 gr=grain(p/0.12+rn(p/0.5)*0.5); float g=gr.x; float dot0=smoothstep(0.10,0.30,gr.y);
          c=mix(c,c*0.55,step(0.91,g)*dot0*0.8*nearK); c=mix(c,min(c*1.45,vec3(0.92)),step(g,0.08)*dot0*0.7*nearK); }`}
        /* 줄무늬 셋 — 예전엔 셋 다 세계 높이 p.y 에 맨 곧은 띠라 모든 바위가 같은 가로 줄무늬(얼룩말)였다.
           이제 광물마다 실제 결을 따른다. 결의 방향은 6 m 짜리 잡음으로 천천히 돌려 바위마다 다르게 눕는다. */
        vec3 ax=normalize(vec3(rn(p/6.0+0.5)-0.5,0.6,rn(p/6.0+3.5)-0.5));   // 이어지는 잡음이라 한 바위 안에서 끊기지 않는다
        if(T==1){
          /* 공작석 — 사진처럼 **가는 띠가 촘촘히 겹겹이** 굽이친다. 짙은 녹색 바탕에 밝은 녹색 가는 선,
             중심(눈)이 여럿이라 띠가 서로 밀어 휘고, 곳곳에 작은 동그란 눈이 박힌다.
             띠 간격 약 1.5 cm(주파수 420) · 선 굵기는 띠의 12% 안팎으로 가늘게 · 잡음으로 크게 휘게 한다 */
          vec3 q=p+(vec3(rn(p/0.45),rn(p/0.45+2.1),rn(p/0.45+4.3))-0.5)*0.30
                  +(vec3(rn(p/0.12+7.0),rn(p/0.12+9.0),rn(p/0.12+11.0))-0.5)*0.03;
          /* 띠의 중심(눈)은 0.9 m 칸마다 하나 — **가장 가까운 눈을 둘레 27칸에서 찾는다**(보로노이).
             제 칸 눈만 쓰면 칸 경계에서 띠가 뚝 끊겨 바위에 네모 조각이 졌다. */
          vec3 qi=floor(q/0.9); float r=9.0;
          for(int z=-1;z<=1;z++) for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
            vec3 ci=qi+vec3(float(x),float(y),float(z));
            vec3 cc=ci*0.9+0.45+(vec3(rh(ci),rh(ci+5.0),rh(ci+9.0))-0.5)*0.5;
            r=min(r,length(q-cc));
          }
          /* 띠 간격 약 1.4 cm(주파수 70). 예전 420(2.4 mm)은 화소보다 가늘어 뭉개졌다.
             화소 하나가 덮는 길이(거리×0.0016)가 띠 폭에 가까워지면 무늬를 평균색으로 녹인다 */
          float FQ=140.0;   // 띠 간격 약 7 mm
          float t=r*FQ+rn(p/0.2)*3.0;
          float w=fract(t), idb=floor(t);
          float line=1.0-smoothstep(0.0,0.14+0.08*rh(vec3(idb,1.0,2.0)),abs(w-0.5)*2.0-0.70);
          float tone=rh(vec3(idb,3.0,4.0));
          vec3 mal=mix(vec3(0.008,0.07,0.035),vec3(0.015,0.17,0.085),smoothstep(0.2,0.9,tone));
          mal=mix(mal,vec3(0.07,0.30,0.17),clamp(1.0-line,0.0,1.0)*step(0.35,tone)*0.9);
          mal=mix(mal,vec3(0.05,0.26,0.15),(1.0-smoothstep(0.0,0.02,r))*0.9);
          c=mal*mix(1.0,0.9+0.2*a,0.5);                                                          // 온 바위가 공작석 — 본래 색은 안 남긴다
        }
        else if(T==2){
          /* 석탄 — 반짝이는 띠(비트레인)와 흐린 띠(듀레인)가 켜켜이 · 층에 수직으로 두 갈래 결리(갈라진 금) */
          float t=dot(p,ax)*9.0+rn(p/0.6)*2.5;
          float layer=rn(vec3(floor(t),0.0,3.1));
          float lf=fract(t);
          c*=mix(0.78,1.25,step(0.62,layer))*(0.92+0.08*smoothstep(0.0,0.15,lf)*smoothstep(1.0,0.85,lf));
          vec3 b1=normalize(cross(ax,vec3(0.0,0.0,1.0))), b2=cross(ax,b1);
          float k1=abs(fract(dot(p,b1)*2.6+rn(p/0.4)*0.3)-0.5), k2=abs(fract(dot(p,b2)*1.7+rn(p/0.5+2.0)*0.3)-0.5);
          float crackk=(1.0-smoothstep(0.0,0.035,k1))*step(0.45,rn(p/0.7+5.0))
                      +(1.0-smoothstep(0.0,0.03,k2))*step(0.6,rn(p/0.9+9.0));
          c*=1.0-clamp(crackk,0.0,1.0)*0.65*mix(0.4,1.0,nearK);
        }
        else if(T==3){
          /* 방연석·섬아연석 — 정육면체 쪼개짐. 돌린 좌표에서 크기가 들쭉날쭉한 네모 조각(두 겹 크기)이
             계단처럼 어긋나고, 조각마다 볕을 받는 정도가 달라 면이 반짝인다. 조각 사이는 가는 금. */
          vec3 bx=normalize(cross(ax,vec3(0.3,0.1,1.0))), by=cross(ax,bx);
          vec3 q=vec3(dot(p,bx),dot(p,ax),dot(p,by));
          float sz=mix(0.22,0.09,step(0.5,rn(floor(q/0.66)+1.9)));        // 큰 조각 사이사이 잔 조각
          vec3 qc=q/sz; vec3 id=floor(qc), f=fract(qc);
          float face=rn(id*1.7+0.3);
          float e=min(min(min(f.x,1.0-f.x),min(f.y,1.0-f.y)),min(f.z,1.0-f.z));
          c*=mix(1.0,0.78+0.42*face,mix(0.55,1.0,nearK));
          c*=1.0-(1.0-smoothstep(0.0,0.04,e))*0.25*nearK;                 // 조각 사이 금
          c+=vec3(0.18)*step(0.86,face)*nearK*uRkMet;        // 볕 받은 면의 번쩍임
        }
        else if(T==4){ vec2 gr=grain(p/0.07); c*=1.0+step(0.955,gr.x)*smoothstep(0.08,0.25,gr.y)*0.45*nearK; }   // 잔 반짝임 — 드물고 옅게
        else if(T==5){ c*=0.7+0.5*smoothstep(0.2,0.7,rn(p/0.12)); }
        else if(T==6){ c*=0.85+0.25*sin(length(p.xz-floor(p.xz/0.4)*0.4)*40.0)*nearK; }
        #ifdef RK_OFS
        /* **화강암 토르의 겉**(2026-11-04 사용자 지적 — 실제 바위처럼): 빗물이 흘러내린 검은 물때 줄(옆면 · 세로로 늘인 잡음) ·
           껍질 지의류 — 회백색 얼룩(레카노라 · 온 면) · 주황 점(크산토리아 — 새 앉는 윗면) */
        { float sd=1.0-abs(n.y);
          float yb=p.y+rn(p/7.0)*1.6, lb=fract(yb/1.1);                                                     // 층리 — 켜마다 빛깔 · 처마 밑 그늘
          c*=(0.84+0.30*fract(sin(floor(yb/1.1)*12.9898)*43758.5453))*mix(0.70,1.0,smoothstep(0.0,0.12,lb)*(0.4+0.6*sd)+(1.0-sd)*0.6);
          c*=1.0-0.30*smoothstep(0.55,0.85,rn(vec3(p.x*1.6,p.y*0.10,p.z*1.6)+3.3))*sd;
          float li=rn(p/0.45+7.1)*0.6+rn(p/0.13+2.9)*0.4;
          c=mix(c,vec3(0.60,0.61,0.56),smoothstep(0.64,0.70,li)*(0.45+0.4*smoothstep(-0.2,0.6,n.y))*0.6);
          c=mix(c,vec3(0.70,0.45,0.16),smoothstep(0.80,0.84,rn(p/0.30+11.3))*smoothstep(0.0,0.5,n.y+0.3)*0.5); }
        #endif
        // 이끼·지의류 — 위를 향한 면
        float up=smoothstep(0.55,0.85,n.y)*uRkMoss;
        /* 이끼는 둥근 얼룩이 아니라 방석이 번져 붙은 꼴이다 — 자리를 잡음으로 비틀고(도메인 워프)
           세 겹 잡음을 문턱으로 잘라 가장자리를 들쭉날쭉하게, 안쪽엔 방석 결과 빈틈을 둔다 */
        vec3 wq=p+(vec3(rn(p/0.9),rn(p/0.9+5.3),rn(p/0.9+8.1))-0.5)*0.9;
        float mm=rn(wq/0.8+2.2)*0.55+rn(wq/0.28+1.7)*0.30+rn(wq/0.09+4.4)*0.15;
        float lichen=smoothstep(0.50,0.56,mm+0.18*(up-1.0))*up;
        float tuft=mix(0.8,0.55+0.7*rn(p/0.035+6.1),nearK);                 // 방석마다 도톰한 결
        vec3 mc=mix(vec3(0.24,0.34,0.13),vec3(0.33,0.40,0.15),rn(wq/1.6+7.7)); // 짙은 풀빛 ↔ 누런 풀빛
        mc*=0.75+0.35*smoothstep(0.50,0.75,mm);                               // 가장자리는 얇아 어둡다
        c=mix(c,mc*tuft,lichen*${RPH?'0.45':'0.92'});                        // 사진 이끼가 있으면 그린 이끼는 옅게
        ${RPH?`/* 사진처럼 — 예전의 만화풍(단을 지은 밑동 그늘 · 잉크 선 테두리)을 걷고 부드러운 그늘만 남긴다 */
        c*=mix(0.72,1.0,smoothstep(-0.85,0.15,n.y))*mix(1.0,1.05,smoothstep(0.2,0.9,n.y));
        { vec3 Vr=-normalize(vRV), nr=normalize(mat3(viewMatrix)*n);
          c*=mix(0.86,1.0,smoothstep(0.0,0.45,abs(dot(nr,Vr)))); }`
        :`// 밑동 그늘 — 만화처럼 **단을 지어** 칠한다: 아래를 보는 면은 짙게, 위를 보는 면은 한 톤 밝게
        c*=mix(0.64,1.0,smoothstep(-0.38,-0.22,n.y))*mix(1.0,1.10,smoothstep(0.42,0.56,n.y));
        // 테두리 — 눈에서 비껴 선 면(윤곽 쪽)을 어둡게 눌러 잉크 선 같은 가장자리를 낸다
        { vec3 Vr=-normalize(vRV), nr=normalize(mat3(viewMatrix)*n);
          c*=mix(0.60,1.0,smoothstep(0.04,0.38,abs(dot(nr,Vr)))); }`}
        // 금속 광택 — 해 쪽 반사
        vec3 V=-normalize(vRV), nv=normalize(mat3(viewMatrix)*n), sv=normalize(mat3(viewMatrix)*uSunDir);
        float sp=pow(max(dot(reflect(-sv,nv),V),0.0),24.0)*uRkMet*max(uSunDir.y,0.0);
        c+=vec3(sp*0.7);
        /* **젖은 바위의 번들거림**(2026-11-04 사용자 요청 — 젖은 바위가 빛나고 반짝이는 것) — 물가(해수면 −1.5~2.2 m)의 바위는 젖어 짙어지고 해를 좁고 밝게 되비친다 ·
           마른 바위도 아주 옅은 윤기(밝은 데가 살아 보이게). 비스듬히 볼 때는 하늘빛이 비친다(프레넬) */
        { float wet=smoothstep(2.2,0.3,p.y)*smoothstep(-1.5,-0.2,p.y), gl=max(uSunDir.y,0.0);
          float sw=pow(max(dot(reflect(-sv,nv),V),0.0),70.0)*(0.12+0.88*wet)*gl, fr=pow(1.0-max(dot(nv,V),0.0),3.0);
          c=c*mix(1.0,0.68,wet)+vec3(sw*(0.5+1.6*wet))+vec3(0.10,0.12,0.14)*fr*wet; }
        diffuseColor.rgb=c;
      }`);
  };
  m.customProgramCacheKey=()=>'rock-u'+TEX+(PHOTO?'-photo':'')+(RPH?'-rk':'');
  return m;
}
/* ── 지형 청크 · 거리 단계(LOD) ──────────────────────────────────────────
   청크(80 m · 32×32 칸)는 **인덱스 지오메트리**다 — 격자점 33×33 = 1,089 정점을 세모들이 나눠 쓴다.
   예전엔 세모마다 정점 셋을 따로 둬서(6,144 정점) 정점 셰이더(램버트는 조명을 정점에서 센다)가
   5.6배 더 돌았고 메모리도 청크 576 개에 127 MB 였다(이제 22 MB).
   **먼 청크는 속 격자를 건너뛴다**(`TERR_LOD` — 2·4·8 칸마다 한 점). 이웃 청크와 맞닿는 테두리 한 줄은
   어느 단계든 **늘 촘촘한 그대로** 두고, 그 테두리와 성긴 속 격자 사이만 지퍼처럼 세모로 잇는다 —
   그래서 이웃끼리 단계가 달라도 틈(갈라진 금)이 안 생기고 치마도 필요 없다. 단계마다 세모 수:
   1칸 2,048 · 2칸 576 · 4칸 224 · 8칸 144. 네 단계의 인덱스를 한 버퍼(`TERR_IDX`)에 이어 담아 두고,
   청크 묶음(아래 `TERR_BLK`)이 청크마다 제 단계 구간을 옮겨 이어 붙여 한 번에 그린다.
   단계는 **화면 오차**로 고른다(`updateTerrainLOD`) — 지을 때 단계마다 '성긴 면이 참 높이에서 벗어나는
   가장 큰 값'(m)을 재 두고(`lodErr`), 그 오차가 화면에서 `TERR_LOD_PX`(1 화소) 밑이 되는 가장 성긴 단계를 쓴다.
   평평한 데는 일찍, 험한 데는 늦게 성겨진다. `TERR_LOD_NEAR`(60 m) 안은 늘 촘촘하다.
   섬 끝 청크는 격자가 31 칸이라 마지막 줄을 되풀이해 32 칸으로 맞춘다(넓이 0 세모 — 안 보인다). */
const TERR_LOD=[1,2,4,8], TERR_LOD_PX=1.0, TERR_LOD_NEAR=60;
let TERR_IDX=null;               // {attr, ranges:[[처음,개수]…]} — 모든 청크가 나눠 쓴다
function terrainLodIndex(n){
  const nv=n+1, V=(i,j)=>j*nv+i, out=[], ranges=[];
  const tri=(a,b,c)=>{
    // 위(+y)를 보게 — 세모 (a,b,c) 의 (b−a)×(c−a) 의 y 성분이 양수여야 앞면이 위다
    const ax=a%nv, az=(a/nv)|0, bx=b%nv, bz=(b/nv)|0, cx=c%nv, cz=(c/nv)|0;
    const cy=(bz-az)*(cx-ax)-(bx-ax)*(cz-az);
    if(cy===0) return; if(cy>0) out.push(a,b,c); else out.push(a,c,b);
  };
  for(const st of TERR_LOD){
    const s0=out.length;
    if(st===1){
      for(let j=0;j<n;j++) for(let i=0;i<n;i++){ tri(V(i,j),V(i,j+1),V(i+1,j)); tri(V(i+1,j),V(i,j+1),V(i+1,j+1)); }
    }else{
      const M=n/st-2;                     // 속 격자 칸 수(한 변)
      for(let b=st;b<=n-2*st;b+=st) for(let a=st;a<=n-2*st;a+=st){
        tri(V(a,b),V(a,b+st),V(a+st,b)); tri(V(a+st,b),V(a,b+st),V(a+st,b+st));
      }
      /* 테두리 띠 넷 — 바깥 촘촘한 줄(0..n)과 안쪽 성긴 줄(st..n−st)을 지퍼로 잇는다.
         side 는 (바깥 점, 안쪽 점) 을 매개 t 로 돌려준다 */
      const sides=[
        [k=>V(k,0),   m=>V(st+m*st,st)],
        [k=>V(n,k),   m=>V(n-st,st+m*st)],
        [k=>V(n-k,n), m=>V(n-st-m*st,n-st)],
        [k=>V(0,n-k), m=>V(st,n-st-m*st)]];
      for(const [O,I] of sides){
        let o=0, q=0;
        while(o<n||q<M){
          if(q>=M||(o<n&&(o+1)/n<=(st+(q+1)*st)/n)){ tri(O(o),O(o+1),I(q)); o++; }
          else{ tri(O(o),I(q+1),I(q)); q++; }
        }
      }
    }
    ranges.push([s0,out.length-s0]);
  }
  const arr=nv*nv>65535?new Uint32Array(out):new Uint16Array(out);
  return {attr:new THREE.BufferAttribute(arr,1), ranges};
}
/* ── 청크 묶음 ─────────────────────────────────────────────────────────
   청크는 **그리는 단위가 아니다** — 4×4 청크(320 m · `TERR_G`)를 한 지오메트리(`TERR_BLK` — 묶음 36 개)로 짓고, 청크는 그 안의
   제 정점 구간(33×33)과 단계(`lod`)만 가진다. 묶음의 인덱스는 청크마다 제 단계 구간(`TERR_IDX`)을 제 정점 자리로 밀어 이어 붙인 것이고,
   단계가 바뀐 청크가 있는 묶음만 다시 잇는다(`updateTerrainLOD` 끝 · 바뀐 앞부분만 올린다).
   예전엔 청크 하나가 메시 하나라 보이는 청크마다 그리기 호출을 썼다 — 본 패스 그리기 호출 500 가운데 165 가 지형이었다
   (청크 576 중 대부분이 세모 144 개짜리 가장 성긴 단계). 세모·단계 고르기는 그대로라 화면은 같고, 대신 화면 밖 거르기가
   묶음(320 m) 단위로 굵어진다. */
const TERR_G=4, TERR_BLK=[];
function buildChunks(){
  _tlK=NaN;                                  // 새 청크 — 다음 updateTerrainLOD 가 단계를 다시 고른다
  for(const B of TERR_BLK){ scene.remove(B.m); B.m.geometry.dispose(); }
  TERR_BLK.length=0; chunks.length=0;
  const col=new THREE.Color();
  // 면 단위 각짐을 없앤다 — 법선과 색을 정점마다 따로 주고 부드럽게 보간한다
  const mat=terrainMat();
  const n=CH, nv=CH+1, NV=nv*nv, G=TERR_G;
  if(!TERR_IDX) TERR_IDX=terrainLodIndex(n);
  const H=new Float32Array(NV), box=new THREE.Box3(), v3=new THREE.Vector3();
  for(let bz=0;bz<NC;bz+=G) for(let bx=0;bx<NC;bx+=G){
    const P=new Float32Array(G*G*NV*3), Cc=new Float32Array(G*G*NV*3), Nn=new Float32Array(G*G*NV*3), B={ck:[], dirty:true};
    for(let k=0;k<G*G;k++){
    const cx=bx+(k%G), cz=bz+((k/G)|0), x0=cx*CH, z0=cz*CH;
    const pos=P.subarray(k*NV*3,(k+1)*NV*3), c=Cc.subarray(k*NV*3,(k+1)*NV*3), nor=Nn.subarray(k*NV*3,(k+1)*NV*3);
    // 정점마다 높이장의 기울기에서 법선을 직접 구한다.
    // 이웃 청크도 같은 전역 격자를 보므로 경계에서 이음매가 생기지 않는다.
    for(let j=0;j<nv;j++) for(let i=0;i<nv;i++){
      const x=Math.min(N-1,x0+i), z=Math.min(N-1,z0+j), id=IDX(x,z), p=(j*nv+i)*3;
      pos[p]=(x-N/2)*CELL; pos[p+1]=F.elev[id]; pos[p+2]=(z-N/2)*CELL; H[j*nv+i]=F.elev[id];
      // ±2 셀 스텐실 — 폭을 넓히면 셀 단위 요철이 조명에 덜 드러난다. 칸이 큰 섬(7.5 m 이상)은 ±1 — 칸 하나가 이미 큰 지형이라
      // 넓히면 벼랑·능선의 면이 뭉개진다(잔 기복은 화소에서 따로 얹는다 — 22-ground-textures.js)
      const sw=CELL>=7.5?1:2;
      const xm=Math.max(0,x-sw), xp=Math.min(N-1,x+sw);
      const zm=Math.max(0,z-sw), zp=Math.min(N-1,z+sw);
      const gx=(F.elev[IDX(xp,z)]-F.elev[IDX(xm,z)])/((xp-xm)*CELL);
      const gz=(F.elev[IDX(x,zp)]-F.elev[IDX(x,zm)])/((zp-zm)*CELL);
      const inv=1/Math.sqrt(gx*gx+1+gz*gz);
      nor[p]=-gx*inv; nor[p+1]=inv; nor[p+2]=-gz*inv;
      biomeColorAt(id,col);
      c[p]=col.r; c[p+1]=col.g; c[p+2]=col.b;
    }
    /* 단계마다 오차 — 성긴 칸(st×st) 네 모서리의 쌍선형 면이 그 안 격자점 참 높이에서 벗어나는 가장 큰 값.
       테두리 띠는 세모가 다르지만 어림으로 같이 잰다 */
    const err=[0];
    for(let k=1;k<TERR_LOD.length;k++){
      const st=TERR_LOD[k]; let e=0;
      for(let b=0;b<n;b+=st) for(let a=0;a<n;a+=st){
        const h00=H[b*nv+a], h10=H[b*nv+a+st], h01=H[(b+st)*nv+a], h11=H[(b+st)*nv+a+st];
        for(let j=0;j<=st;j++) for(let i=0;i<=st;i++){
          const u=i/st, v=j/st, hb=(h00*(1-u)+h10*u)*(1-v)+(h01*(1-u)+h11*u)*v;
          const d=Math.abs(H[(b+j)*nv+a+i]-hb); if(d>e) e=d;
        }
      }
      err.push(e);
    }
    /* 청크의 경계구 — 단계 고르기가 쓴다(예전 청크 메시의 computeBoundingSphere 와 같은 식: 상자 가운데 · 가장 먼 점) */
    box.makeEmpty(); for(let q=0;q<NV;q++) box.expandByPoint(v3.set(pos[q*3],pos[q*3+1],pos[q*3+2]));
    const bs=new THREE.Sphere(); box.getCenter(bs.center); let r2=0;
    for(let q=0;q<NV;q++){ const d2=bs.center.distanceToSquared(v3.set(pos[q*3],pos[q*3+1],pos[q*3+2])); if(d2>r2) r2=d2; }
    bs.radius=Math.sqrt(r2);
    const ck={cx,cz,bs,lodErr:err,lod:0,blk:B,k};
    B.ck.push(ck); chunks.push(ck);
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(P,3));
    g.setAttribute('color',new THREE.BufferAttribute(Cc,3));
    g.setAttribute('normal',new THREE.BufferAttribute(Nn,3));
    const ix=new THREE.BufferAttribute(new Uint16Array(G*G*TERR_IDX.ranges[0][1]),1);   // 가장 촘촘한 단계로 다 차도 들어가는 크기
    ix.setUsage(THREE.DynamicDrawUsage); g.setIndex(ix); g.setDrawRange(0,0);
    g.computeBoundingSphere();
    B.m=new THREE.Mesh(g,mat); B.m.matrixAutoUpdate=false; B.m.updateMatrix();
    if(!TERR_SHADOW) TERR_SHADOW=[terrDepthMat(false,false),terrDepthMat(true,false)];
    B.m.customDepthMaterial=TERR_SHADOW[0]; B.m.customDistanceMaterial=TERR_SHADOW[1];        // 덧판 자리는 그림자에서도 비운다
    scene.add(B.m); TERR_BLK.push(B);
  }
  terrainPatch();
  terrainJoin(true);
}
/* 단계가 바뀐 청크가 있는 묶음의 인덱스를 다시 잇는다 — 청크 k 의 단계 구간을 k·1089 만큼 밀어 차례로 */
function terrainJoin(all){
  const IA=TERR_IDX.attr.array, NV=(CH+1)*(CH+1);
  for(const B of TERR_BLK){
    if(!B.dirty&&!all) continue;
    const ix=B.m.geometry.index, A=ix.array; let o=0;
    for(const c of B.ck){ const r=TERR_IDX.ranges[c.lod], base=c.k*NV; for(let i=0;i<r[1];i++) A[o+i]=IA[r[0]+i]+base; o+=r[1]; }
    ix.updateRange.offset=0; ix.updateRange.count=o; ix.needsUpdate=true;
    B.m.geometry.setDrawRange(0,o); B.dirty=false;
  }
}
/* 청크마다 단계를 고른다 — 카메라에서 청크 경계구까지 거리 d, 오차 e 가 화면에서 e·K/d 화소
   (K = 화면 높이 / (2·tan(화각/2))). 1 화소 밑이 되는 가장 성긴 단계 */
const TERR_STAT=[0,0,0,0];
let _tlX=NaN, _tlY=NaN, _tlZ=NaN, _tlK=NaN;     // 지난번 카메라 자리·화면 배율 — 같으면 단계도 같다
function updateTerrainLOD(){
  updateTerrainPatch();
  if(!TERR_IDX||!chunks.length) return;
  /* 화면 높이는 **그리는 그림판**의 높이로(2026-11-09 FPS) — 캠코더가 켜져 있으면 장면은 480 줄(자동 품질이 낮으면 336 줄)로 그려지는데
     창 높이(838)로 1 화소 오차를 재 땅이 2~2.5 배 촘촘했다(본 땅 60만 세모 — 그림자에도 같은 수) */
  const K=renderH()/(2*Math.tan(camera.fov*Math.PI/360)), cp=camera.position;
  if(cp.x===_tlX&&cp.y===_tlY&&cp.z===_tlZ&&K===_tlK) return;
  _tlX=cp.x; _tlY=cp.y; _tlZ=cp.z; _tlK=K;
  TERR_STAT.fill(0);
  const near=Math.max(TERR_LOD_NEAR,TERR_U.uPR.value+15);   // 덧판 안은 늘 촘촘하게 — 덧판 가장자리가 본 땅의 세모 면(LOD 1)에 이어진다
  for(const c of chunks){
    const bs=c.bs, d=Math.max(1,cp.distanceTo(bs.center)-bs.radius), E=c.lodErr;
    let lv=0;
    if(d>near) for(let k=E.length-1;k>0;k--) if(E[k]*K/d<TERR_LOD_PX){ lv=k; break; }
    if(lv!==c.lod){ c.lod=lv; c.blk.dirty=true; }
    TERR_STAT[lv]++;
  }
  terrainJoin(false);
}

/* ── 물 ─────────────────────────────────────────────────────────────────
   예전 물은 단색 반투명 판에, CPU 가 매 프레임 정점을 흔들고 법선을 다시 셌다.
   이제 **셰이더가 물을 계산한다**(`waterMat`):
   ① **파도** — 방향·파장이 다른 사인파 여덟 겹. 빠르기는 심해파 분산 ω=√(g·k) 로
      파장에서 나온다(긴 파도가 빠르다). 굵은 셋은 정점을 들어 올리고, 잔 다섯은
      화소마다 법선만 흔든다(멀수록 흐려 반짝임이 들끓지 않게).
   ② **반사** — 프레넬(슐릭, 물 F0 0.02): 내려다보면 물속이 보이고, 비스듬히 볼수록
      하늘이 비친다. 비치는 하늘은 반사 방향의 높이로 지평선색↔천정색을 섞는다.
   ③ **해 반짝임** — 반사 방향이 해와 맞는 화소(물결 하나하나가 작은 거울).
   ④ **물속** — 수심 d(지형 높이 텍스처 `waterElevTex` 로 잰다)만큼 빛이 빠진다.
      물은 빨강을 가장 빨리 먹는다(흡수 0.45·0.07·0.04 /m) — 얕은 데는 모래가 비친
      청록, 깊은 데는 남색이다. 오가는 길이라 2d 로 센다.
   ⑤ **거품** — 물가 얕은 띠(0.5 m 안)에 밀려왔다 빠지는 흰 거품.
   ⑥ 물가에서는 알파를 0 으로 내려 땅과 이음매 없이 섞는다.
   빛은 스스로 계산한다(MeshBasic + 손수 조명) — 셰이더 물에는 램버트 조명이 안 맞는다.
   그래서 물 위에는 물체·구름 그림자가 지지 않는다. */
let waterElevTex=null;
const WATER_U={uTime:{value:0}, uSunDir:{value:new THREE.Vector3(0,1,0)},
  uSunCol:{value:new THREE.Color(1,1,1)}, uAmb:{value:new THREE.Color(0.3,0.35,0.4)},
  uSkyZ:{value:new THREE.Color(0.3,0.5,0.9)}, uSkyH:{value:new THREE.Color(0.7,0.8,0.9)},
  uElev:{value:null}, uGrid:{value:new THREE.Vector2(768,2.5)}, uBedB:{value:null},
  uFoam:{value:null}, uRockD:{value:null}, uRockN:{value:0}, uLakeY:{value:-1e4}, uRapK:{value:0}};   // uRapK — 판 15: 가파른 강물(급류)의 흰 물을 더 일찍(기울기 0.3 부터)   // uLakeY — 층층 대지 섬의 호수 수면(그 높이의 물은 호수 빛깔 · buildWater) · uFoam — 바다 거품의 결(96-foam.js foamTex)
function waterMat(river){
  /* 램버트로 세우는 까닭은 오직 그림자다 — 조명은 아래에서 손수 센다. 램버트여야 그림자 지도
     유니폼이 붙고 `envPatch` 가 구름 그림자(`cloudSh`)를 얹는다. 예전엔 MeshBasic 이라 물에
     바위·나무·구름 그림자가 하나도 안 졌다 */
  const m=new THREE.MeshLambertMaterial({transparent:true,depthWrite:true,side:THREE.DoubleSide});   // 양면 — 물속에서 올려다보면 판의 뒷면이 보인다(예전엔 앞면만이라 물속에서 수면이 아예 안 그려졌다)
  m.userData.lightRole='recv';
  m.onBeforeCompile=sh=>{
    Object.assign(sh.uniforms,WATER_U);
    sh.uniforms.uWT=WATER_U.uTime;   // envPatch 가 제 uTime(바람 시계)을 따로 선언하므로 이름을 가른다
    sh.uniforms.uRiver={value:river?1:0};
    sh.uniforms.uSm=TERR_U.uSm; sh.uniforms.uTri=TERR_U.uTri; sh.uniforms.uPC=TERR_U.uPC; sh.uniforms.uPR=TERR_U.uPR;   // 바닥을 그려진 땅으로 잰다(bedAt)
    const WAVES=`
    const float G=9.81;
    // (방향 각, 파장 m, 진폭 m) — 굵은 셋은 정점, 잔 다섯은 법선만
    vec3 wv(int i){
      if(i==0) return vec3(0.35,62.0,0.30); if(i==1) return vec3(-0.55,37.0,0.20);
      if(i==2) return vec3(1.20,21.0,0.10); if(i==3) return vec3(0.05,8.7,0.045);
      if(i==4) return vec3(-1.10,5.3,0.028); if(i==5) return vec3(0.80,3.1,0.017);
      if(i==6) return vec3(2.30,1.7,0.009); return vec3(-2.60,0.9,0.005); }
    `;
    sh.vertexShader='uniform float uWT;\nuniform float uRiver;\nvarying vec3 vWW;\nvarying vec3 vVD;\nvarying vec3 vWN;\nattribute float aEdge;\nvarying float vEdge;\nvarying float vRise;\n'+WAVES+
      sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      vec3 wp0=(modelMatrix*vec4(transformed,1.0)).xyz;
      vRise=0.0;                                       // 수면이 오르는 빠르기(m/s) — 바다 거품이 물머리를 따라 오르내린다(96-foam.js)
      if(uRiver<0.5){
        /* 멀어질수록 파도를 눕힌다 — 판의 칸이 파장보다 굵어지는 거리(파장의 3~11배)에서. 굵은 칸으로 짧은 파도를 세우면
           수면이 제멋대로 꺾이고, 판이 사람을 따라 옮겨질 때마다 그 꺾임이 바뀌어 먼바다가 어른거린다 */
        float od=length(position.xz);
        for(int i=0;i<3;i++){ vec3 w=wv(i); vec2 d=vec2(cos(w.x),sin(w.x)); float k=6.2832/w.y, fa=w.z*(1.0-smoothstep(w.y*3.0,w.y*11.0,od)), ph=k*dot(d,wp0.xz)-sqrt(G*k)*uWT;
          transformed.y+=fa*sin(ph); vRise-=fa*sqrt(G*k)*cos(ph); }
      }
      vWW=(modelMatrix*vec4(transformed,1.0)).xyz;
      vWN=normalize(mat3(modelMatrix)*normal);       // 수면의 기울기 — 바다는 곧게 위, 하천은 물길을 따라 눕는다
      vEdge=aEdge;
      // 눈→물 방향(세계) — 카메라 공간 위치를 뷰 행렬의 회전으로 되돌린다(cameraPosition 은 믿지 않는다)
      vec3 mvp=(modelViewMatrix*vec4(transformed,1.0)).xyz;
      vVD=vec3(dot(viewMatrix[0].xyz,mvp),dot(viewMatrix[1].xyz,mvp),dot(viewMatrix[2].xyz,mvp));`);
    sh.fragmentShader=`uniform float uWT;
uniform float uRiver;
uniform float uLakeY;
uniform float uRapK;
varying float vEdge;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmb;
uniform vec3 uSkyZ;
uniform vec3 uSkyH;
uniform sampler2D uElev;
uniform float uSm; uniform float uTri; uniform vec2 uPC; uniform float uPR;
uniform sampler2D uBedB;
uniform sampler2D uNz;
uniform vec2 uGrid;
uniform sampler2D uFoam;
uniform sampler2D uRockD;
uniform float uRockN;
varying float vRise;
varying vec3 vWW;
varying vec3 vVD;
varying vec3 vWN;
`+WAVES+`
float elev1(vec2 g){ vec4 t=texture2D(uElev,(g+0.5)/uGrid.x); return (t.r*255.0*256.0+t.g*255.0)/65535.0*1200.0-100.0; }
// 16비트를 나눠 담았으니 텍스처 보간은 못 쓴다 — 네 점을 직접 섞는다
float elevAt(vec2 xz){ vec2 g=xz/uGrid.y+uGrid.x*0.5; vec2 i=floor(g), f=g-i;
  return mix(mix(elev1(i),elev1(i+vec2(1,0)),f.x),mix(elev1(i+vec2(0,1)),elev1(i+vec2(1,1)),f.x),f.y); }
/* 물에 선 바위의 물가까지 m — 격자점 하나. 그 바위가 든 작은 칸의 가운데가 가까우면 촘촘한 꼴의 물가(r), 멀면 성긴 꼴의 물가(g) — 33-crags.js updateCrags 와 같은 거리 */
float rockAt(vec2 i){ vec4 t=texture2D(uRockD,(i+0.5)/(uGrid.x*2.0)); vec2 oc=(i*0.5-uGrid.x*0.5)*uGrid.y+(t.ba*255.0-128.0)*2.0;
  return (distance(oc,uPC)<uRockN?t.r:t.g)*25.5-8.0; }
/* **물 밑 바닥 = 그려진 땅**(2026-11-04 — 물가의 거품 띠 · 얕은 물이 땅과 따로 놀았다): 덧판 안(uPR)이고 매끈한 땅(uSm)이면 덧판과 같은
   캣멀-롬 면(10-worldgen.js hSmooth), 그 밖은 본 땅의 세모 면(uTri) · 옛 섬은 쌍선형. 그래서 알파 · 거품이 실제로 물과 땅이 만나는 금을 따른다 */
float wcr(float a,float b,float c,float d,float t){ return b+0.5*t*(c-a+t*(2.0*a-5.0*b+4.0*c-d+t*(3.0*(b-c)+d-a))); }
float wE(vec2 g){ return elev1(clamp(g,vec2(0.0),vec2(uGrid.x-1.0))); }
float bedAt(vec2 xz){ vec2 g=clamp(xz/uGrid.y+uGrid.x*0.5,vec2(0.0),vec2(uGrid.x-1.001)); vec2 i=floor(g), f=g-i;
  float h00=wE(i), h10=wE(i+vec2(1,0)), h01=wE(i+vec2(0,1)), h11=wE(i+vec2(1,1));
  if(uSm>0.5&&distance(xz,uPC)<uPR){
    float r0=wcr(wE(i+vec2(-1,-1)),wE(i+vec2(0,-1)),wE(i+vec2(1,-1)),wE(i+vec2(2,-1)),f.x);
    float r1=wcr(wE(i+vec2(-1,0)),h00,h10,wE(i+vec2(2,0)),f.x);
    float r2=wcr(wE(i+vec2(-1,1)),h01,h11,wE(i+vec2(2,1)),f.x);
    float r3=wcr(wE(i+vec2(-1,2)),wE(i+vec2(0,2)),wE(i+vec2(1,2)),wE(i+vec2(2,2)),f.x);
    return clamp(wcr(r0,r1,r2,r3,f.y),min(min(h00,h10),min(h01,h11)),max(max(h00,h10),max(h01,h11))); }
  if(uTri>0.5) return (f.x+f.y<=1.0)?h00+(h10-h00)*f.x+(h01-h00)*f.y:h11+(h01-h11)*(1.0-f.x)+(h10-h11)*(1.0-f.y);
  return mix(mix(h00,h10,f.x),mix(h01,h11,f.x),f.y); }
// 하구의 흙탕물 띠 — 높이 텍스처의 알파 칸(riverPlume · 섬을 지을 때 잰 몫), 네 점을 손으로 섞는다
float plm1(vec2 g){ return texture2D(uElev,(g+0.5)/uGrid.x).a; }
float plumeAt(vec2 xz){ vec2 g=xz/uGrid.y+uGrid.x*0.5; vec2 i=floor(g), f=g-i;
  return mix(mix(plm1(i),plm1(i+vec2(1,0)),f.x),mix(plm1(i+vec2(0,1)),plm1(i+vec2(1,1)),f.x),f.y); }
`+sh.fragmentShader.replace('vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',`
      // 직사광만 가린다 — 하늘 반사·하늘빛은 그늘에서도 그대로다
      float shM=getShadowMask()*cloudSh();
      float dist=length(vVD);
      // 법선 — 여덟 겹 파도의 기울기를 더한다(잔 파도는 멀수록 흐리게)
      vec2 grad=vec2(0.0);
      /* **강물 몫 rv**(0 바닷물 · 1 강물) — 예전엔 강 판/바다 판(uRiver)으로 딱 갈라 하구에서 물결 · 반사 · 윤슬 · 깊이 몫이 금을 그었다
         (물빛만 수면 높이로 이어 두었다). 이제 강 판은 수면이 바다 높이로 내려올수록(fr → 0) 이것들도 다 바다 값이 된다. 바다는 0 —
         예전 그대로. **흙탕물 sed**(사용자 지적 — 강과 바다가 만나는 데서 초록 강물과 남색 바다가 금을 긋는다): 하구의 흙탕물 띠
         (plumeAt — 섬을 지을 때 물길에서 바다로 잰 몫)만큼 흙 알갱이가 빛을 되튕겨 밝고 누렇게 된다(깊이를 가린다). 강 판은 하구 쪽(1−fr)만 받아
         두 판이 만나는 데서 값이 같고, 바다 쪽으로 띠를 따라 옅어진다. 띠 가장자리는 느리게 흐르는 잡음으로 흔든다 */
      float fr=smoothstep(0.2,1.7,vWW.y);
      float rv=uRiver>0.5?fr:0.0;
      rv*=mix(0.35,1.0,smoothstep(0.4,1.2,abs(vWW.y-uLakeY)));   // 호수(판 11) — 깊은 강물 빛(검은 올리브)이 아니라 푸른 호수 빛 · 잔물결은 조금 더(2026-11-08)
      float sed=plumeAt(vWW.xz)*(uRiver>0.5?1.0-fr:1.0);
      if(sed>0.0) sed*=clamp(0.55+0.9*texture2D(uNz,vWW.xz/(uGrid.y*9.0)+vec2(uWT*0.0012,uWT*0.0007)).r,0.0,1.0);
      float ampK=mix(1.0,0.25,rv);
      /* 화소 하나가 덮는 수면 길이(발자국) — 멀수록, 스치듯 볼수록(1/sinθ) 길어진다.
         물결 한 파장이 화소 몇 개보다 작아지면 눈은 그 물결을 **따로 보지 못하고 평균**만 본다.
         그런데 법선을 그 자리 한 점에서만 뽑으면 화소마다 제멋대로 튀어(에일리어싱) 수평선에
         자글자글한 무늬가 섰다. 그래서 파장이 발자국의 4배보다 짧은 물결은 법선에서 걷어 내고,
         걷어 낸 기울기의 분산(σ²)은 **거칠기**로 돌린다 — 반사가 뭉개지고 반짝임이 넓게 번진다
         (실제 먼 바다가 매끈한 광택 띠로 보이는 까닭). */
      vec3 V=-normalize(vVD);
      float foot=dist*0.0016/max(abs(V.y),0.04);
      float lost=0.0;
      for(int i=0;i<8;i++){ vec3 w=wv(i); vec2 d=vec2(cos(w.x),sin(w.x)); float k=6.2832/w.y;
        float fade=clamp(w.y/(foot*4.0)-1.0,0.0,1.0);
        float sl=w.z*k*ampK;                                   // 이 물결의 기울기 진폭
        if(fade>0.0) grad+=d*(sl*cos(k*dot(d,vWW.xz)-sqrt(G*k)*uWT))*fade;   // 다 걷어 낸 물결(먼 물)은 cos 를 안 센다 — 0 을 더하던 것
        lost+=0.5*sl*sl*(1.0-fade*fade); }
      /* 물결 기울기를 **수면의 기울기 위에** 얹는다. 예전엔 수면이 늘 수평이라고 쳤다 — 비탈을 타고 내려오는 하천을
         아래쪽(하류)에서 올려다보면 눈이 수면보다 낮아 '밑에서 본 것'으로 잘못 갈려, 프레넬이 1 이 되고 물길 전체가
         하늘을 통째로 비추는 흰 띠로 빛났다(사용자 지적: 하천에서 오르막을 볼 때 물빛이 기괴하다). */
      vec3 Ng=normalize(vWN);
      vec3 Nw=normalize(Ng+vec3(-grad.x,0.0,-grad.y));
      float under=step(dot(Ng,V),0.0);                 // 정말로 수면 밑(물속)에서 올려다보는가 — 물결 법선은 그대로 둔다(아래 ④에서 굴절 · 전반사가 물결을 따라 일렁인다)
      vec3 Rr=reflect(-V,Nw); Rr.y=abs(Rr.y);
      /* ① 프레넬 — 쉴릭 어림 대신 **편광 없는 빛의 프레넬 식 그대로**(공기 1 → 물 1.333).
         수직으로 내려다보면 2% 만 비치고, 스치는 각일수록 하늘이 거울처럼 비친다. */
      float ci=clamp(dot(Nw,V),1e-4,1.0);
      float st2=(1.0-ci*ci)/1.7769, ct=sqrt(max(0.0,1.0-st2));
      float rs=(ci-1.333*ct)/(ci+1.333*ct), rp=(ct-1.333*ci)/(ct+1.333*ci);
      float F=0.5*(rs*rs+rp*rp);
      /* 비치는 하늘 — 하늘빛은 지평선에서 몇 도만 올라가도 천정색에 가까워진다(지평선이 흰 건
         공기를 길게 지나서다). 높이에 곧게 섞었더니 물결에 비친 하늘이 온통 지평선 흰빛이라
         한낮 바다가 회색 거울이었다 */
      vec3 sky=mix(uSkyH,uSkyZ,1.0-exp(-Rr.y*9.0));
      /* 하천은 거울이 아니다 — 좁고 물살이 잘아 하늘이 통째로 비치지 않고, 둑·나무 그늘이 섞여 비친다.
         비치는 몫을 0.42 에서 막고, 비치는 빛도 하늘과 둘레 어둠을 반씩 섞는다 */
      /* **비치는 것이 하늘인가 뭍인가**(사용자 지적: 물빛을 죽이지 말고 비치는 얼개를 고쳐라) — 예전엔 하천이 하늘을
         통째로 비추지 않게 비치는 몫을 0.42 로 막고 잿빛을 반 섞었다. 그래서 물이 칙칙했다. 이제 반사된 빛줄기를 따라
         네 걸음(3 · 9 · 27 · 81 m) 나가 보고, 그 자리의 땅(뭍이면 나무 키 3 m 를 더해)이 빛줄기보다 높으면 **뭍이 비친
         것**으로 친다 — 둑과 숲에 싸인 하천은 어두운 풀빛이 비치고, 트인 데서는 하늘이 그대로 비친다. 바닷가 얕은 물에도
         섬이 비친다. 땅 높이 텍스처를 네 번 읽는 값이다 */
      float hitK=0.0;
      { float tt=3.0;
        for(int i=0;i<4;i++){ vec2 g=floor((vWW.xz+Rr.xz*tt)/uGrid.y+uGrid.x*0.5); float e=elev1(g);
          hitK=max(hitK,smoothstep(0.0,2.0,e+step(0.4,e)*3.0-(vWW.y+Rr.y*tt))); tt*=3.0; }
        vec3 land=(uAmb*0.9+uSunCol*max(uSunDir.y,0.0)*0.22)*vec3(0.12,0.16,0.085);
        sky=mix(sky,land,hitK*0.92); }
      F=min(F,mix(1.0,0.85,rv));
      /* ② 해 반짝임 — 물결 사면 하나하나가 해를 반사하는 몫. 세기도 그 자리의 프레넬을 따른다
         (해가 낮을수록 물결이 금빛으로 번뜩이는 까닭) */
      float sd=max(dot(Rr,uSunDir),0.0);
      // 거칠기(걷어 낸 기울기 분산)만큼 반짝임 꼬리를 넓히고 에너지는 지킨다(넓어진 만큼 낮게)
      float e1=700.0/(1.0+lost*700.0), e2=90.0/(1.0+lost*90.0);
      vec3 spec=uSunCol*F*(pow(sd,e1)*e1+pow(sd,e2)*e2*0.024)*step(0.0,uSunDir.y)*shM;
      /* 하천의 해 반짝임 — 잔물결이 작아 해가 거의 한 점 거울로 비쳐 눈을 찔렀다. 넓고 옅게 흩는다 */
      /* 반사를 눌러 끄는 대신 **잘게 부순다** — 물살을 따라 흐르는 잡음으로 반짝이는 자리를 조각내 윤슬로 만든다 */
      if(rv>0.0){
        float gl=texture2D(uNz,vWW.xz/0.9+vec2(uWT*0.05,uWT*0.03)).r*texture2D(uNz,vWW.xz/2.3-vec2(uWT*0.04,0.0)).g;
        spec=mix(spec,uSunCol*F*(pow(sd,60.0)*smoothstep(0.16,0.40,gl)*9.0+pow(sd,14.0)*0.16)*step(0.0,uSunDir.y)*shM,rv); }
      spec*=1.0-hitK;                                   // 뭍이 비치는 자리에는 해가 안 비친다
      /* ③ 물속 — **스넬 굴절**: 보는 빛줄기·햇빛이 물에 들어가며 꺾인다(비스듬할수록 물속
         경로가 길다 — 1/μ). 물의 고유 광학량(1/m, 680·550·440 nm):
           흡수 a — 순수 바닷물(0.45·0.057·0.015) + 용존유기물(CDOM, 파랑을 먹는다)
           산란 b — 물 분자(0.0022·(550/λ)^4.32) + 떠다니는 입자(λ⁻¹)
           뒤로 흩는 몫 b_b — 분자 0.5 · 입자 0.019
         깊은 물의 반사(고든): R∞ = 0.0949u + 0.0794u², u = b_b/(a+b_b) — 파랑이 남아 바다가 남색이다.
         얕으면 바닥이 비친다: R = R∞(1−e^−Kd) + (바닥 반사/π)·e^−Kd, K = (a+b_b)(1/μ해 + 1/μ눈).
         물 밖으로 나올 때(리 등): R↑ = 0.52·R/(1−1.7·R). 들어오는 빛(해+하늘)에 π·R↑ 를 곱한다. */
      vec3 tv=refract(-V,Nw,0.7502); float muV=max(-tv.y,0.08);
      vec3 ts=refract(-uSunDir,vec3(0.0,1.0,0.0),0.7502); float muS=max(-ts.y,0.08);
      float bed=bedAt(vWW.xz);
      float d=max(0.0,vWW.y-bed);
      /* **물빛에 쓰는 깊이는 흐린 바닥으로**(사용자 지적 — 얕은 청록 바다가 깊은 남색으로 칼로 자른 듯 · 곧은 금으로 바뀌었다).
         바다 밑이 6배 섬에서 수십 m 안에 3 → 15 m 로 꺼지는 데가 많아, 바닥이 비치는 몫 e^(−K·d) 가 거기서 한꺼번에 사라졌다.
         바닥을 반경 BED_BLUR m 로 흐린 지도(uBedB — buildBedBlur)로 깊이를 재 물빛만 수십 m 에 걸쳐 번지게 한다.
         물가 알파 · 거품 · 헤엄 깊이는 진짜 깊이(d) 그대로다. 강 판은 제 깊이 */
      float dO=d;
      /* 얕은 데(진짜 깊이 4 m 안)는 진짜보다 얕게 세지 않는다 — 흐린 바닥엔 뭍 높이가 섞여 물가를 따라 깊이가 0 으로 나와 모래 빛 띠가 섰다 */
      vec2 ubB=(vWW.xz/uGrid.y+uGrid.x*0.5+0.5)/uGrid.x; vec4 bB=texture2D(uBedB,ubB);
      /* 바닷물이 닿는 데(0~1 · seaReach — buildBedBlur 가 G 칸에 담는다): 바다 · 웅덩이와 거기서 파도 마루보다 낮은 땅을 따라 45 m 까지.
         그 밖의 낮은 뭍(바닷물 판이 파도 마루에 덮던 뭍 속 들판)엔 바닷물 · 거품을 안 그린다(2026-11-11 사용자 '거품이 뭍으로 올라온다') */
      float reach=uRiver<0.5?bB.g:1.0;
      if(uRiver<0.5) dO=max(max(0.0,vWW.y-(bB.r*64.0-60.0)),min(d,4.0));
      vec3 aW=vec3(0.45,0.0565,0.0145), bW=0.0022*vec3(0.401,1.0,2.622);
      vec3 aX=vec3(0.001,0.004,0.02), bP=vec3(0.81,1.0,1.25)*0.05, bot=vec3(0.46,0.41,0.30);             // 맑은 연안 · 모래 바닥
      /* 유기물이 든 개울 — 깊은 소도 새까맣지는 않게. 강물 몫(rv)만큼 섞는다 — 강 판은 하구로 갈수록 바닷물에 이어진다
         (사용자 지적: 하천과 바닷가가 만나는 데가 기괴하다) */
      aX=mix(aX,vec3(0.05,0.22,0.75),rv); bP=mix(bP,vec3(0.81,1.0,1.25)*1.2,rv); bot=mix(bot,vec3(0.27,0.24,0.18),rv);
      /* 흙탕물 — 떠 있는 흙 알갱이: 뒤로 흩는 몫이 크고(파장에 거의 무관) 파랑을 조금 먹는다(누런 띠) */
      aX+=sed*vec3(0.02,0.06,0.18); bP+=sed*vec3(5.6,6.0,6.2);
      vec3 aT=aW+aX, bb=0.5*bW+0.019*bP;
      vec3 u=bb/(aT+bb);
      vec3 Rinf=0.0949*u+0.0794*u*u;
      vec3 Kt=(aT+bb)*(1.0/muS+1.0/muV);
      /* 하천은 빛이 지나는 깊이를 0.6배로 센다 — 섬을 2배로 키우며 물도 두 배 깊어져(1 m 남짓) 한낮에도 검은 판처럼 보였다 */
      vec3 Tb=exp(-Kt*dO*mix(1.0,0.6,rv));
      vec3 rr=Rinf*(1.0-Tb)+(bot/3.14159)*Tb;
      vec3 Rup=0.52*rr/(1.0-1.7*rr);
      vec3 light=uAmb+uSunCol*max(uSunDir.y,0.0)*(1.0-F)*shM;
      vec3 body=3.14159*Rup*light;
      vec3 col=body*(1.0-F)+sky*F+spec;
      /* ④ **물속에서 올려다본 수면**(사용자 요청: 물속에서 본 수면 반사를 실제처럼) — 물에서 공기로 나가는 빛을 그대로 푼다.
           · 굴절 — 눈에서 수면으로 가는 빛줄기를 **물결 법선**으로 꺾어(스넬, 1.333 → 1) 그 쪽 하늘을 본다. 그래서 머리 위
             원(스넬의 창 — 수직에서 48.6° 안)에 하늘 전체가 오므라져 들어오고, 물결마다 창의 테두리와 안의 하늘 · 해가 일렁인다.
             물속으로 들어온 빛은 굴절률의 제곱(1.78배)만큼 짙어진다 — 창이 둘레보다 밝다(여기선 1.2배로 눅인다).
           · 프레넬 — 물 → 공기 정확식. 임계각에 다가갈수록 되비치는 몫이 1 로 올라 창의 테두리가 밝은 띠로 번진다.
           · 전반사 — 창 밖(48.6° 넘게 비스듬히)은 수면이 거울이다: 물속이 비친다. 되비친 빛줄기가 바닥까지 가는 길(수심 ÷ 기울기)만큼
             물빛에 묻히고(빨강부터 — 흡수 a + 뒤로 흩는 몫), 얕은 데선 그 길 끝의 햇빛 받은 바닥(모래 · 진흙)이 비친다.
           예전엔 물결 없이 평평한 법선에 잡음으로 테두리만 흔들고, 창 밖은 한 빛깔이었다 */
      if(under>0.5){
        /* 잔물결 — 밑에서 보면 바람에 이는 잔물결(수 cm ~ 수십 cm)이 창의 테두리를 잘게 찢고 해를 조각낸다. 굵은 물결 법선 위에
           흐르는 잡음 두 겹을 얹는다(멀수록 옅게 — 화소보다 잘아지면 자글거린다) */
        { vec2 rq=vWW.xz/1.7+vec2(uWT*0.050,uWT*0.037), rq2=vWW.xz/0.55-vec2(uWT*0.085,-uWT*0.062);
          vec2 g2=(vec2(texture2D(uNz,rq).r,texture2D(uNz,rq+0.37).g)-0.5)*0.17+(vec2(texture2D(uNz,rq2).b,texture2D(uNz,rq2+0.61).a)-0.5)*0.10;
          Nw=normalize(Nw+vec3(g2.x,0.0,g2.y)/(1.0+dist*0.06)); }
        vec3 I=normalize(vVD), nU=-Nw;                                // 눈 → 수면(위로) · 물 쪽을 보는 법선
        float cI=clamp(dot(I,Nw),0.0,1.0), sT2=1.7769*(1.0-cI*cI);
        vec3 lit=uAmb+uSunCol*max(uSunDir.y,0.0)*shM;
        vec3 deep=mix(vec3(0.02,0.16,0.20),vec3(0.09,0.12,0.08),rv)*(uAmb+uSunCol*max(uSunDir.y,0.0)*0.6);
        vec3 Rd=reflect(I,nU);                                       // 되비친 빛줄기 — 물속으로(아래로)
        float path=min(d/max(-Rd.y,0.06),80.0);
        vec3 cA=aT+bb*4.0;                                            // 지나며 잃는 몫(흡수 + 흩음)
        vec3 bedL=bot*lit*exp(-cA*d)*0.95, Tp=exp(-cA*path);
        vec3 refl=deep*(1.0-Tp)+bedL*Tp;
        vec3 cu;
        if(sT2>=1.0) cu=refl;                                         // 전반사
        else{
          float cT=sqrt(1.0-sT2);
          float rs=(1.333*cI-cT)/(1.333*cI+cT), rp=(cI-1.333*cT)/(cI+1.333*cT), Fw=0.5*(rs*rs+rp*rp);
          vec3 T=refract(I,nU,1.333);                                 // 공기로 나간 빛줄기
          vec3 skyT=mix(uSkyH,uSkyZ,1.0-exp(-max(T.y,0.0)*9.0));
          float sd2=max(dot(T,uSunDir),0.0);
          skyT+=uSunCol*(pow(sd2,2400.0)*40.0+pow(sd2,90.0)*0.5)*step(0.0,uSunDir.y)*shM;   // 해 — 물결에 부서져 번쩍인다
          cu=mix(skyT*1.2,refl,Fw);
        }
        col=cu;
      }
      /* 거품 — 하천은 예전 그대로(물가 띠 + 물길이 가파른 여울에서 물살을 따라 흘러내리는 흰 줄).
         **바다는 수면에 그린 파도 거품**(2026-11-11 사용자 요청 — 사면체 거품 조각을 걷고 진짜 거품처럼 · 거품이 뭍에 올라오지 않게).
         거품은 수면의 일부라 물이 있는 데에만 선다(물 판은 바닥이 수면보다 낮은 데만 보인다 · 뭍 속 낮은 들은 reach 가 끈다):
           ① 물가 — 물머리에 붙은 흰 띠(수심 0.3~0.6 m 안). 물이 밀려올 때(vRise > 0) 두껍고 짙다가 빠질 때 성긴 레이스로 풀리며 바다 쪽으로 끌리는 줄이 된다.
           ② 부서지는 물결 — 고요한 수심(−bed) 1.7 m 안에서 수심 0.55 m 마다 하나씩 뭍 쪽으로 밀려오는 흰 띠(6.3 초마다 — 큰 너울의 주기).
              앞머리가 가장 짙고 지나간 자리로 갈수록 성겨진다 · 바닷가를 따라 부서지는 구간과 안 부서지는 구간이 갈린다(거품 텍스처 B 칸의 큰 얼룩).
           ③ 지나간 자리의 성긴 레이스.
           ④ 바다 벼랑 · 시스택 밑 — 깊은 물에 곧게 선 바위에 물결이 부딪혀 이는 흰 물.
         모양은 거품 결 텍스처(uFoam — 96-foam.js: 거품 막의 그물 · 칸 · 덩이를 고르게 편 값)를 덮는 몫(cov)으로 문턱 지어 낸다 — 짙은 거품이
         성겨질 때 큰 방울 속부터 비고 · 막의 그물이 남고 · 마디만 남다 사라진다(실제 거품이 꺼지는 차례). 결은 물머리와 같이 뭍 쪽으로 움직인다 */
      float fa=0.0, fd=0.72;
      if(uRiver>0.5){
        float surf=0.5+0.5*sin(uWT*0.9+sin(vWW.x*0.07)*2.0+sin(vWW.z*0.05)*2.0);
        float lace=texture2D(uNz,vWW.xz/2.3+vec2(uWT*0.013,0.0)).r*0.6+texture2D(uNz,vWW.xz/0.83+vec2(0.0,uWT*0.021)).g*0.4;
        float fringe=smoothstep(0.34+0.22*surf,0.02,d)*smoothstep(0.34,0.60,lace+0.22*surf);
        vec2 fdr=normalize(Ng.xz+vec2(1e-4));                             // 물이 흘러내리는 쪽(수면 법선이 눕는 쪽)
        float rapid=max(smoothstep(0.05,0.22,1.0-Ng.y),uRapK*smoothstep(0.025,0.09,1.0-Ng.y));   // 물길이 가파를수록 · 판 15 는 급류(기울기 0.3~0.45)도 희게
        vec2 fu=vec2(dot(vWW.xz,fdr)*0.30-uWT*0.55,dot(vWW.xz,vec2(-fdr.y,fdr.x))*1.5);
        float streak=texture2D(uNz,fu).b*0.65+texture2D(uNz,fu*2.3+0.4).a*0.35;
        fa=max(fringe*0.55,rapid*smoothstep(0.50,0.72,streak)*smoothstep(0.04,0.20,d))*0.8;
      }else{
        float Db=max(0.0,-bed);                                           // 고요한 물의 깊이(오르내리는 수면을 뺀 것)
        float rk;                                                              // 물에 선 바위(시스택 · 기둥 · 벼랑의 큰 바위)의 물가까지 m(seaRockField)
        { vec2 rg=(vWW.xz/uGrid.y+uGrid.x*0.5)*2.0; vec4 a=texture2D(uRockD,(rg+0.5)/(uGrid.x*2.0)); rk=min(a.r,a.g)*25.5-8.0;
          if(rk<10.0){ vec2 i=floor(rg), f=rg-i;                               // 바위 곁만 — 네 점마다 제 꼴을 고른 뒤 섞는다(고른 뒤 안 섞으면 칸 모서리를 따라 거품이 네모나게 잘린다)
            rk=mix(mix(rockAt(i),rockAt(i+vec2(1,0)),f.x),mix(rockAt(i+vec2(0,1)),rockAt(i+vec2(1,1)),f.x),f.y); } }
        if((Db<2.4||bB.r*64.0-60.0>-10.0||rk<7.0)&&reach>0.0){                 // 얕은 물 · 뭍이나 바위 곁(흐린 바닥이 얕다 · 바위가 7 m 안)만 — 먼바다는 안 센다
          vec2 tb=vec2(1.0/uGrid.x,0.0);
          vec2 gB=vec2(texture2D(uBedB,ubB+tb.xy).r-texture2D(uBedB,ubB-tb.xy).r,texture2D(uBedB,ubB+tb.yx).r-texture2D(uBedB,ubB-tb.yx).r)*(32.0/uGrid.y);
          float gl=length(gB); vec2 sh=gB/max(gl,1e-4), al=vec2(-sh.y,sh.x);   // 뭍 쪽(흐린 바닥이 오르는 쪽) · 바닷가를 따라
          float rise=clamp(vRise*1.6,-1.0,1.0), up=max(rise,0.0), dn=max(-rise,0.0);
          float cS=(1.0-smoothstep(0.0,0.30+0.30*up,d))*(0.50+0.42*up);                                 // ①
          float bu=0.0, cB=0.0, cR=0.0;
          if(Db<1.75){                                                                                    // ② · ③ — 부서지는 띠는 고요한 수심 1.7 m 안에만
            float brk=texture2D(uFoam,vWW.xz/173.0+vec2(uWT*0.0021,uWT*0.0013)).b;
            float jn=texture2D(uNz,vWW.xz/2.1+vec2(uWT*0.021,-uWT*0.013)).r;                            // 물머리가 곧은 금이 아니게 — 앞머리를 잘게 흔든다
            bu=fract(Db/0.55+uWT*0.159+(brk-0.5)*0.6+(jn-0.5)*0.12);
            float env=smoothstep(1.7,1.05,Db)*smoothstep(0.04,0.22,Db)*(0.30+0.70*smoothstep(0.30,0.70,brk));
            cB=max(pow(1.0-bu,2.6),smoothstep(0.93,1.0,bu)*0.92)*env; cR=0.20*env*pow(1.0-bu,0.6); }  // 앞머리는 짧게 차오른다(곧은 금으로 잘리지 않게)
          /* ④ 벼랑 밑 — 깊은 물에 곧게 선 바위(바다 벼랑 · 시스택)에 물결이 부딪혀 이는 흰 물(뭍 쪽 2.5 m · 6 m 안에 수면 위로 솟은 땅 · 기둥) · 물이 오를 때 짙다.
             땅의 벽은 흐린 바닥이 가파른 데(gl > 0.12 — 완만한 모래 턱은 0.03~0.06)에서만 잰다 */
          float cW=0.0, wW=smoothstep(1.4,2.6,Db);
          if(wW>0.0&&gl>0.12){ float e1=elevAt(vWW.xz+sh*2.5), e2=elevAt(vWW.xz+sh*6.0);              // 땅의 벽
            cW=max(smoothstep(vWW.y-0.6,vWW.y+0.6,e1)*0.75,smoothstep(vWW.y-0.6,vWW.y+0.6,e2)*0.32)*(0.45+0.55*up)*wW; }
          if(rk<7.0) cW=max(cW,max(smoothstep(4.0,0.9,rk)*0.80,smoothstep(7.0,2.0,rk)*0.38)*(0.45+0.55*up)*smoothstep(0.25,0.9,Db));   // 물에 선 바위 — 발치는 짙게 · 7 m 까지 성긴 레이스
          float cov0=max(max(cS,cB),max(cR,cW));
          if(cov0>0.015){                                                                                 // 덮을 것이 있을 때만 결을 읽는다(모래 턱의 대부분은 0)
            /* 결이 물머리를 따라 움직인다 — 부서지는 띠 안에서는 띠와 같이(한 주기에 7 m), 물가에서는 물가와 같이(수면 높이 ÷ 비탈) */
            float wB=smoothstep(0.15,0.45,Db), off=mix(mix(vWW.y*clamp(0.8/max(gl,0.03),3.0,22.0),bu*7.0,wB),vWW.y*3.0,wW);   // 벼랑 밑은 수면과 같이 오르내린다
            vec2 fq=vWW.xz-sh*off;
            /* 결 두 겹 — 9.5 m 와 3.1 m(서로 0.6 rad 돌려 되풀이 무늬가 겹쳐 보이지 않게) */
            float f1=texture2D(uFoam,fq/9.5+vec2(0.011,0.007)*uWT).r, f2=texture2D(uFoam,mat2(0.825,-0.565,0.565,0.825)*fq/3.1-vec2(0.017,-0.011)*uWT).g;
            /* 빠지는 물에 끌려 바다 쪽으로 길게 늘어선 줄 — 바닷가를 가로질러 늘인 결을 섞는다 */
            float sk=dn*(1.0-wB)*0.85;
            float f3=sk>0.0?texture2D(uFoam,vec2(dot(fq,al)/3.4,dot(fq,sh)/12.0+uWT*0.03)).r:0.5;
            fd=mix(f1+(f2-0.5)*0.32,f3+(f2-0.5)*0.22,sk);
            fd=fd*0.78+texture2D(uNz,fq/23.0+vec2(0.37,0.11)).r*0.22;                                   // 되풀이되지 않는 큰 결(잡음 텍스처를 다른 크기로) — 9.5 m 결이 바둑판으로 보이지 않게
            float pat=texture2D(uFoam,vWW.xz/61.0-vec2(uWT*0.0017,uWT*0.0011)).b;                       // 거품이 많은 데 · 적은 데(수십 m 얼룩)
            float cov=clamp(cov0*mix(0.60,1.30,pat),0.0,0.97), aa=0.09+clamp(foot*1.6,0.0,0.6);         // 가장자리는 조금 부드럽게(가까이서 결 한 칸이 화소 여럿이다) · 멀면 결이 뭉개진다 — 문턱을 넓혀 덮는 몫만 남긴다
            fa=smoothstep(1.0-cov-aa,1.0-cov+aa,fd)*smoothstep(0.02,0.08,cov)*smoothstep(0.0,0.025,d)*reach*mix(1.0,0.45,under);
            fa*=0.50+0.50*smoothstep(0.08,0.55,cov);                                                      // 성긴 레이스는 얇아 물이 비친다 · 짙은 거품은 하얗게 덮는다
          }
        }
      }
      col=mix(col,(uAmb+(uSkyZ+uSkyH)*0.18*step(uRiver,0.5)+uSunCol*max(uSunDir.y,0.0)*shM)*(0.80+0.14*fd),fa);   // 거품은 흰 알베도 0.8~0.94(짙은 데가 밝다) · 바다 거품은 그늘에서도 하늘빛을 받는다(벼랑 그늘의 흰 물이 물빛과 같이 검었다)
      /* 물가 — 지형 텍스처(쌍선형)와 땅 메시(삼각형)의 높이가 몇 cm 어긋나 물가가 삼각형 톱니로 보였다.
         알파를 0.06 m 부터 올려 메시와 만나는 금을 투명한 데로 밀고, 잔물결 잡음으로 물가를 굽이치게 한다 */
      float wig=sin(vWW.x*0.9+sin(vWW.z*0.7)*1.6)*sin(vWW.z*1.1+sin(vWW.x*0.5)*1.3)
               +0.5*sin(vWW.x*2.7-vWW.z*2.1+uWT*0.6);
      diffuseColor.a=smoothstep(0.03,0.55,d+wig*0.06);   // 물가를 넓게 녹인다
      if(uRiver<0.5){ diffuseColor.a=max(diffuseColor.a,fa*0.96)*mix(reach,1.0,under); if(diffuseColor.a<0.004) discard; }   // 얕은 물의 거품은 물이 비쳐도 희다 · 바닷물이 안 닿는 낮은 뭍엔 판을 안 그린다
      // 하천 판의 볼록한 모서리 — 판의 삼각형 끝이 땅 위에 세모로 드러나지 않게 녹인다(aEdge 0.25 → 0 · 0.5 이상 → 1)
      if(uRiver>0.5){
        diffuseColor.a*=mix(0.74,0.96,smoothstep(0.25,1.6,d));    // 얕은 개울은 바닥의 자갈·돌이 비친다(깊은 소는 거의 안 비친다)
        diffuseColor.a*=smoothstep(0.0,0.5,vEdge+wig*0.04);
        /* 강어귀 — 바닥이 바다 밑으로 내려간 데서는 하천 판을 바다 높이에서 녹여 없앤다(그 자리는 바닷물 판이 덮는다).
           두 판이 같은 높이에서 겹쳐 금이 서던 것이 사라진다 */
        diffuseColor.a*=mix(1.0,smoothstep(0.03,0.32,vWW.y+wig*0.03),smoothstep(0.0,-0.25,bed));
      }
      vec3 outgoingLight=col;`);
  };
  m.customProgramCacheKey=()=>'water';
  envPatch(m);   // cloudSh 를 붙인다 — 위 셰이더가 부르므로 LIGHT.refresh 를 기다리지 않는다
  return m;
}
/* **하구의 흙탕물 띠**(사용자 지적 — 강과 바다가 만나는 데서 초록 강물과 남색 바다가 칼로 자른 듯 금을 긋는다).
   실제 하구는 민물이 바닷물 위로 퍼져 나가며 흙탕물 띠(plume)가 수십~수백 m 에 걸쳐 옅어진다. 물길 칸(F.river)을 씨앗으로
   **바다 칸(물길 아님 · 표고 < 0.3)만 지나며** 거리를 재고(8방 두 번 쓸기 · 대각 √2), 몫 = exp(−거리/`PLUME_L` 칸)을 높이 텍스처의
   **알파 칸**(아무도 안 읽던 칸)에 0~255 로 담는다. 뭍은 0 · 몫 0.02 밑은 0. 물 셰이더가 이것으로 바닷물을 강물 쪽으로 섞는다(`plumeAt`).
   섬 생김새는 안 건드린다 — 그리는 쪽만 */
const PLUME_L=8;                                       // 칸 — 배율 2 섬 40 m · 6배 섬 120 m 에서 1/e
function riverPlume(){
  const px=waterElevTex&&waterElevTex.image.data; if(!px) return;
  const D=new Float32Array(N*N).fill(1e9), sea=i=>!F.river[i]&&F.elev[i]<0.3, R2=Math.SQRT2;
  for(let i=0;i<N*N;i++) if(F.river[i]) D[i]=0;
  for(let pass=0;pass<2;pass++){
    for(let z=1;z<N-1;z++) for(let x=1;x<N-1;x++){ const i=z*N+x; if(!sea(i)) continue;
      let d=D[i]; const a=D[i-1]+1, b=D[i-N]+1, c=D[i-N-1]+R2, e=D[i-N+1]+R2; if(a<d)d=a; if(b<d)d=b; if(c<d)d=c; if(e<d)d=e; D[i]=d; }
    for(let z=N-2;z>0;z--) for(let x=N-2;x>0;x--){ const i=z*N+x; if(!sea(i)) continue;
      let d=D[i]; const a=D[i+1]+1, b=D[i+N]+1, c=D[i+N+1]+R2, e=D[i+N-1]+R2; if(a<d)d=a; if(b<d)d=b; if(c<d)d=c; if(e<d)d=e; D[i]=d; }
  }
  let n=0;
  for(let i=0;i<N*N;i++){ let v=0;
    if(F.river[i]) v=1; else if(sea(i)&&D[i]<1e8){ v=Math.exp(-D[i]/PLUME_L); if(v<0.02) v=0; }
    px[i*4+3]=Math.round(v*255); if(v>0&&!F.river[i]) n++; }
  RIVER_PLUME.cells=n;
  waterElevTex.needsUpdate=true;
}
const RIVER_PLUME={cells:0};
/* 흐린 바닥(물 셰이더가 물빛에만 쓴다 — 위 'uBedB') — 표고를 −60~4 m 로 잘라 반경 BED_BLUR m 상자 흐림 두 번(≈ 가우스) ·
   8비트(0.25 m 눈금 · 직선 보간으로 읽는다). 섬을 지을 때 한 번 */
const BED_BLUR=45;
let bedBlurTex=null;
/* **바닷물이 닿는 데**(칸마다 0/255 · 2026-11-11 사용자 '거품이 뭍으로 올라온다') — 바닷물 판은 섬 전체를 덮는 한 장이라, 파도 마루(+0.6 m)보다 낮은
   뭍이면 바다에서 아무리 멀어도 마루마다 얇은 바닷물과 거품이 덮였다(CASTAWAY 6배 섬: 0~0.65 m 의 뭍 칸 1,395 · 그 가운데 물에서 45 m 넘게 먼 것 553).
   표고 0 밑(바다 · 뭍 속 웅덩이)에서 0.75 m 밑의 땅을 따라 SEA_REACH m 까지 + 한 칸 넓힌다(직선 보간으로 읽어 가장자리는 반 칸에 걸쳐 녹는다).
   물 셰이더(바닷물 판 알파 · 거품 — uBedB 의 G 칸)와 땅 셰이더(젖은 띠 · 물자국 — 지질도 uGeo 의 A 칸 · geolBuild)가 읽는다 */
const SEA_REACH=45;
function seaReachMask(){
  const h=F.elev, n=N*N, D=new Float32Array(n).fill(1e9), q=new Int32Array(n), M=new Uint8Array(n); let qe=0;
  for(let i=0;i<n;i++) if(h[i]<=0){ D[i]=0; q[qe++]=i; }
  for(let qs=0;qs<qe;qs++){ const i=q[qs], x=i%N, dn=D[i]+CELL; if(dn>SEA_REACH) continue;
    if(x>0&&D[i-1]>dn&&h[i-1]<0.75){ D[i-1]=dn; q[qe++]=i-1; }
    if(x<N-1&&D[i+1]>dn&&h[i+1]<0.75){ D[i+1]=dn; q[qe++]=i+1; }
    if(i>=N&&D[i-N]>dn&&h[i-N]<0.75){ D[i-N]=dn; q[qe++]=i-N; }
    if(i<n-N&&D[i+N]>dn&&h[i+N]<0.75){ D[i+N]=dn; q[qe++]=i+N; } }
  for(let z=0;z<N;z++) for(let x=0;x<N;x++){ const i=z*N+x; if(D[i]<1e9){ M[i]=255; continue; }
    for(let dz=-1;dz<=1&&!M[i];dz++) for(let dx=-1;dx<=1;dx++){ const xx=x+dx, zz=z+dz; if(xx>=0&&zz>=0&&xx<N&&zz<N&&D[zz*N+xx]<1e9){ M[i]=255; break; } } }
  return M;
}
/* **물에 선 바위의 물가까지의 거리**(2026-12-22 — 벼랑 밑에 흰 물이 거의 없었다) — 바닷가 기둥(COAST.cols 의 원)과 벼랑의 큰 바위(33-crags.js CRAG — 덩이 4,884 가운데
   833 이 바다에 선다). 큰 바위는 몸 막기 원이 그려진 꼴 속에 들고 둘러싼 상자는 모형보다 훨씬 넓어, **그려진 세모를 해수면(y 0)에서 자른 금**으로 잰다.
   부호 있는 거리(바깥 + · 바위 속 −)를 SEA_ROCK_SC 배 촘촘한 격자(칸 5.3 m)에 담는다 — 직선 보간이 금 위에서 0 이 되게(부호가 없으면 두 칸 사이의 금이 3~7 m 로 읽힌다).
   바위 속인지는 칸에서 위로 쏜 선이 만나는 면의 방향을 더해(밖을 보는 면 +1 · 들어가는 면 −1) 가린다 — 밑이 열린 모형도 된다.
   **덩이는 단계마다 꼴이 다르다**(촘촘한 꼴 ↔ 성긴 꼴의 물가가 10 m 까지 어긋난다 · 덩이 반지름이 110 m 까지라 26 m 앞의 벽도 성긴 꼴이다) → 두 꼴을 따로 재어
   R 촘촘 · G 성긴 꼴, B · A 에 그 덩이가 든 작은 칸(CRAG.S)의 가운데까지(2 m 눈금)를 담고, 물 셰이더가 updateCrags 와 같은 거리로 고른다(uRockN).
   그리는 쪽만 — 섬 · 몸 · 저장은 그대로 */
const SEA_ROCK_SC=2, SEA_ROCK_R=12, SEA_ROCK_IN=8;
const SEA_ROCK={tex:null, none:null, n:0, cut:0, ms:0, max:0};
async function seaRockField(){
  const T0=performance.now(), n=N*SEA_ROCK_SC, c=CELL/SEA_ROCK_SC, H=n/2, R=SEA_ROCK_R, gi=v=>v/c+H;
  const D=[new Float32Array(n*n).fill(R),new Float32Array(n*n).fill(R)], own=new Float32Array(n*n).fill(R), px=new Uint8Array(n*n*4);      // [촘촘 · 성긴] · 가장 가까운 덩이까지
  const lo=v=>Math.max(0,Math.ceil(v)), hi=v=>Math.min(n-1,Math.floor(v));
  SEA_ROCK.n=SEA_ROCK.cut=SEA_ROCK.max=0;
  if(typeof COAST!=='undefined') for(const q of COAST.cols){ if(q.t!==undefined&&q.t<=0.3) continue; const r=q.r+R;
    for(let gz=lo(gi(q.z-r));gz<=hi(gi(q.z+r));gz++) for(let gx=lo(gi(q.x-r));gx<=hi(gi(q.x+r));gx++){ const d=Math.hypot((gx-H)*c-q.x,(gz-H)*c-q.z)-q.r, i=gz*n+gx; if(d<D[0][i]) D[0][i]=d; if(d<D[1][i]) D[1][i]=d; } }
  /* 물에 닿나 — 덩이의 발자리에 바다 바닥이 있나(격자점마다) */
  const wet=(x0,x1,z0,z1)=>{ const g=v=>Math.round(clamp(v/CELL+N/2,0,N-1)); for(let z=g(z0);z<=g(z1);z++) for(let x=g(x0);x<=g(x1);x++) if(F.elev[z*N+x]<-0.15) return true; return false; };
  const side=(ax,az,bx,bz,px,pz)=>(az>pz)!==(bz>pz)&&px<(bx-ax)*(pz-az)/(bz-az)+ax;
  const M=new THREE.Matrix4(), Q=new THREE.Quaternion(), E=new THREE.Euler(), P=[0,0,0,0], S=CRAG.tiles.size?cragShapes():null, F_=CRAG.F;
  let t1=performance.now();
  for(const t of CRAG.tiles.values()){ const B=t.b; for(let o=0;o<B.length;o+=F_){
    const X=B[o], Y=B[o+1], Z=B[o+2], rx=B[o+3], ry=B[o+4], rz=B[o+5], br=Math.max(rx,ry,rz)*1.75;
    if(Y-br>0||Y+br<0) continue;
    if(performance.now()-t1>10){ SEA_ROCK.max=Math.max(SEA_ROCK.max,performance.now()-t1); await breathe(); t1=performance.now(); }        // 짓는 동안 화면이 멎지 않게 나눠 잰다
    E.set(B[o+6],B[o+7],B[o+8]); M.makeRotationFromQuaternion(Q.setFromEuler(E)); const e=M.elements;
    const ox=(Math.floor(X/CRAG.S)+0.5)*CRAG.S, oz=(Math.floor(Z/CRAG.S)+0.5)*CRAG.S;       // 덩이가 든 작은 칸의 가운데(cragSubs)
    for(let lod=0;lod<2;lod++){
      const sh=S[B[o+9]][B[o+10]][lod?0:1], sp=sh.pos, si=sh.idx, nv=sp.length/3, V=new Float32Array(nv*3);
      let x0=1e9, x1=-1e9, y0=1e9, y1=-1e9, z0=1e9, z1=-1e9;
      for(let a=0;a<nv*3;a+=3){ const x=sp[a]*rx, y=sp[a+1]*ry, z=sp[a+2]*rz, wx=e[0]*x+e[4]*y+e[8]*z+X, wy=e[1]*x+e[5]*y+e[9]*z+Y, wz=e[2]*x+e[6]*y+e[10]*z+Z;
        V[a]=wx; V[a+1]=wy; V[a+2]=wz; if(wx<x0) x0=wx; if(wx>x1) x1=wx; if(wy<y0) y0=wy; if(wy>y1) y1=wy; if(wz<z0) z0=wz; if(wz>z1) z1=wz; }
      if(y0>=0||y1<=0||!wet(x0,x1,z0,z1)) continue;
      SEA_ROCK.n+=1-lod;
      const gx0=lo(gi(x0-R)), gx1=hi(gi(x1+R)), gz0=lo(gi(z0-R)), gz1=hi(gi(z1+R)), w=gx1-gx0+1, h=gz1-gz0+1; if(w<1||h<1) continue;
      const L=new Float32Array(w*h).fill(R*R), I=new Int16Array(w*h);                      // 금까지의 거리² · 위로 쏜 선의 셈
      for(let q=0;q<si.length;q+=3){ const a=si[q]*3, b=si[q+1]*3, d=si[q+2]*3, ya=V[a+1], yb=V[b+1], yd=V[d+1];
        if(ya<=0&&yb<=0&&yd<=0) continue;
        const ax=V[a], az=V[a+2], bx=V[b], bz=V[b+2], dx=V[d], dz=V[d+2], ar=(bx-ax)*(dz-az)-(bz-az)*(dx-ax);
        if(ar!==0) for(let gz=lo(gi(Math.min(az,bz,dz))), ge=hi(gi(Math.max(az,bz,dz)));gz<=ge;gz++) for(let gx=lo(gi(Math.min(ax,bx,dx))), gf=hi(gi(Math.max(ax,bx,dx)));gx<=gf;gx++){
          const qx=(gx-H)*c, qz=(gz-H)*c;
          if((side(ax,az,bx,bz,qx,qz)!==side(bx,bz,dx,dz,qx,qz))===side(dx,dz,ax,az,qx,qz)) continue;       // 세 변을 홀수 번 지나야 안이다(이웃 세모와 겹쳐 세지 않는다)
          const u=((qx-ax)*(dz-az)-(qz-az)*(dx-ax))/ar, v=((bx-ax)*(qz-az)-(bz-az)*(qx-ax))/ar;
          if(ya+(yb-ya)*u+(yd-ya)*v>0) I[(gz-gz0)*w+gx-gx0]+=ar<0?1:-1; }
        if(ya>0&&yb>0&&yd>0) continue;
        let k=0; for(let j=0;j<3;j++){ const m=j===0?a:j===1?b:d, r=j===0?b:j===1?d:a, p=V[m+1], s=V[r+1]; if((p>0)!==(s>0)&&k<4){ const f=p/(p-s); P[k++]=V[m]+(V[r]-V[m])*f; P[k++]=V[m+2]+(V[r+2]-V[m+2])*f; } }
        if(k<4) continue;
        SEA_ROCK.cut++;
        const sx=P[0], sz=P[1], ux=P[2]-sx, uz=P[3]-sz, l2=ux*ux+uz*uz;
        for(let gz=lo(gi(Math.min(sz,P[3])-R)), ge=hi(gi(Math.max(sz,P[3])+R));gz<=ge;gz++) for(let gx=lo(gi(Math.min(sx,P[2])-R)), gf=hi(gi(Math.max(sx,P[2])+R));gx<=gf;gx++){
          const px=(gx-H)*c-sx, pz=(gz-H)*c-sz, f=l2>0?clamp((px*ux+pz*uz)/l2,0,1):0, qx=px-ux*f, qz=pz-uz*f, d2=qx*qx+qz*qz, i=(gz-gz0)*w+gx-gx0; if(d2<L[i]) L[i]=d2; } }
      const G=D[lod];
      for(let gz=0;gz<h;gz++) for(let gx=0;gx<w;gx++){ const i=gz*w+gx, r=Math.sqrt(L[i]), d=I[i]>0?-r:r, j=(gz+gz0)*n+gx+gx0;
        if(d<G[j]) G[j]=d;
        if(d<own[j]){ own[j]=d; px[j*4+2]=Math.round(clamp((ox-(gx+gx0-H)*c)/2+128,0,255)); px[j*4+3]=Math.round(clamp((oz-(gz+gz0-H)*c)/2+128,0,255)); } } } } }
  for(let i=0;i<n*n;i++){ px[i*4]=Math.round(clamp((D[0][i]+SEA_ROCK_IN)*10,0,255)); px[i*4+1]=Math.round(clamp((D[1][i]+SEA_ROCK_IN)*10,0,255)); }
  if(SEA_ROCK.tex) SEA_ROCK.tex.dispose();
  const tx=SEA_ROCK.tex=new THREE.DataTexture(px,n,n,THREE.RGBAFormat,THREE.UnsignedByteType);
  tx.magFilter=tx.minFilter=THREE.LinearFilter; tx.needsUpdate=true;
  WATER_U.uRockD.value=tx; WATER_U.uRockN.value=CRAG.MID+CRAG.S*0.71; SEA_ROCK.ms=performance.now()-T0;
}
/* 재기 전 · 재는 동안의 값 — 어디나 멀다(빈 텍스처는 0 = 바위 속으로 읽혀 온 바다가 흰 물이 된다) */
function seaRockNone(){
  if(!SEA_ROCK.none){ SEA_ROCK.none=new THREE.DataTexture(new Uint8Array([255,255,128,128]),1,1,THREE.RGBAFormat,THREE.UnsignedByteType); SEA_ROCK.none.needsUpdate=true; }
  WATER_U.uRockD.value=SEA_ROCK.none;
}
function buildBedBlur(){
  const r=Math.max(1,Math.round(BED_BLUR/CELL)), a=new Float32Array(N*N), b=new Float32Array(N*N);
  for(let i=0;i<N*N;i++) a[i]=clamp(F.elev[i],-60,4);
  const box=(src,dst,horiz)=>{ for(let o=0;o<N;o++){ let sum=0, n=0;
      const at=k=>horiz?src[o*N+k]:src[k*N+o];
      for(let k=0;k<=r&&k<N;k++){ sum+=at(k); n++; }
      for(let k=0;k<N;k++){ const idx=horiz?o*N+k:k*N+o; dst[idx]=sum/n;
        const add=k+r+1, rem=k-r; if(add<N){ sum+=at(add); n++; } if(rem>=0){ sum-=at(rem); n--; } } } };
  for(let pass=0;pass<2;pass++){ box(a,b,true); box(b,a,false); }
  const px=new Uint8Array(N*N*4);
  const M=seaReachMask();                                    // G 바닷물이 닿는 데(seaReachMask) · B 는 비었다(물에 선 바위는 제 텍스처 uRockD — seaRockField)
  for(let i=0;i<N*N;i++){ px[i*4]=Math.round(clamp((a[i]+60)/64,0,1)*255); px[i*4+1]=M[i]; px[i*4+3]=255; }
  if(bedBlurTex) bedBlurTex.dispose();
  bedBlurTex=new THREE.DataTexture(px,N,N,THREE.RGBAFormat,THREE.UnsignedByteType);
  bedBlurTex.magFilter=bedBlurTex.minFilter=THREE.LinearFilter; bedBlurTex.needsUpdate=true;
  WATER_U.uBedB.value=bedBlurTex;
}
function buildWaterElev(){
  if(waterElevTex) waterElevTex.dispose();
  /* 실수 텍스처는 그래픽 장치에 따라 못 읽는다(헤드리스에선 0 이 나와 물이 온통 거품이었다).
     높이를 −100~200 m 로 16비트에 담아 8비트 두 칸(R 위·G 아래)에 나눠 넣는다 — 3 mm 눈금 */
  const px=new Uint8Array(N*N*4);
  for(let i=0;i<N*N;i++){
    const v=Math.round(clamp((F.elev[i]+100)/1200,0,1)*65535);   // −100~1100 m(6배 섬의 산은 340 m 를 넘는다 — 예전 200 m 에서 잘렸다) · 눈금 1.8 cm
    px[i*4]=v>>8; px[i*4+1]=v&255; px[i*4+3]=255;
    px[i*4+2]=RELIEF.on&&RELIEF.G?RELIEF.G[i]:0;      // B 땅의 거칠기(10-worldgen.js — 덧판이 프랙털의 비로 쓴다)
  }
  waterElevTex=new THREE.DataTexture(px,N,N,THREE.RGBAFormat,THREE.UnsignedByteType);
  waterElevTex.magFilter=waterElevTex.minFilter=THREE.NearestFilter;
  waterElevTex.needsUpdate=true;
  WATER_U.uElev.value=waterElevTex; WATER_U.uGrid.value.set(N,CELL);
}
let oceanBase=null;
const WSURF={h:null, e:null, q:null};
/* 눈에 보이는 하천 수면의 높이 — 하천 판의 그 삼각형((x,z)·(x,z+1)·(x+1,z) / 나머지)을 그대로 푼다.
   판이 없거나, 판이 거의 투명한 둘레(가장자리 몫 0.2 아래 — 물 셰이더가 0→0.5 에서 알파를 녹인다)면 null */
function riverSurfAt(wx,wz){
  const W=WSURF; if(!W.h) return null;
  const gx=wx/CELL+N/2, gz=wz/CELL+N/2, x=Math.floor(gx), z=Math.floor(gz);
  if(x<0||z<0||x>=N-1||z>=N-1) return null;
  const i=z*N+x; if(!W.q[i]) return null;
  const fx=gx-x, fz=gz-z, H=W.h, E=W.e;
  let h, e;
  if(fx+fz<=1){ h=H[i]+(H[i+1]-H[i])*fx+(H[i+N]-H[i])*fz; e=E[i]+(E[i+1]-E[i])*fx+(E[i+N]-E[i])*fz; }
  else{ const j=i+N+1, u=1-fx, v=1-fz; h=H[j]+(H[i+N]-H[j])*u+(H[i+1]-H[j])*v; e=E[j]+(E[i+N]-E[j])*u+(E[i+1]-E[j])*v; }
  return e<0.2?null:h;
}
/* 바다 수면의 높이 — 물 셰이더가 바닷물 판을 오르내리게 하는 긴 파도 셋(wv(0~2))과 같은 식 · 같은 시계 */
function seaSurfAt(wx,wz){
  const t=WATER_U.uTime.value;
  return 0.30*Math.sin(0.10134*(0.9394*wx+0.3429*wz)-0.9971*t)+0.20*Math.sin(0.16982*(0.8525*wx-0.5227*wz)-1.2907*t)
        +0.10*Math.sin(0.29920*(0.3624*wx+0.9320*wz)-1.7132*t);
}
/* 그 자리의 물 — {wl 수면 높이, river 민물인가}. 물이 없으면 wl 은 땅보다 낮게 나온다(바다 0) */
function waterAt(wx,wz,gy){
  const rs=riverSurfAt(wx,wz);
  if(rs!==null&&rs>0.05&&rs>gy+0.05) return {wl:rs,river:true};
  return {wl:0,river:false};
}
function buildWater(){
  if(!ocean){
    // 굵은 파도(파장 21~62 m)만 정점을 움직이므로 격자는 15 m 면 된다
    /* **가까이는 촘촘하게, 멀리는 성기게** — 예전엔 고른 격자(칸 30 m)였다. 파도는 파장 62·37·21 m 라 칸 하나에 파도가 하나씩
       들어가 수면이 굵은 세모로 꺾여 일렁였고(사용자 지적: 수면이 이상하다), 눈에 보이는 물가가 파도 식과 몇 m 씩 어긋났다
       (물가 거품이 제자리에 안 섰다). 정점 수는 그대로 두고 자리를 가운데로 몰았다: 가운데 0.6 m · 40 m 에서 4 m · 100 m 에서 8 m ·
       끝(3 km)에서 90 m. 판은 사람을 따라다니되 4 m 눈금에 맞춰 옮긴다(45-sky.js) — 먼바다의 파도는 정점 셰이더가 눕힌다 */
    const g=new THREE.PlaneGeometry(2,2,220,220); g.rotateX(-Math.PI/2);
    { const P=g.attributes.position.array, HW=WORLD*0.85, A=0.02;
      for(let i=0;i<P.length;i+=3){ const u=P[i], v=P[i+2]; P[i]=HW*(A*u+(1-A)*u*u*u); P[i+2]=HW*(A*v+(1-A)*v*v*v); }
      g.attributes.position.needsUpdate=true; g.computeBoundingSphere(); }
    oceanBase=Float32Array.from(g.attributes.position.array);
    ocean=new THREE.Mesh(g,waterMat(false));
    ocean.userData.lightRole='recv';
    scene.add(ocean);
  }
  buildWaterElev();
  buildBedBlur(); seaRockNone();
  if(!WATER_U.uFoam.value&&typeof foamTex==='function') WATER_U.uFoam.value=foamTex();   // 바다 거품의 결(96-foam.js) — 섬을 처음 지을 때 한 번(덮개 뒤에서)
  // 하천 수면 — 하도 셀 위에 얇은 판을 덮어 물길이 눈에 보이게 한다
  if(riverMesh){ scene.remove(riverMesh); riverMesh.geometry.dispose(); }
  // 정점 수위 = 그 격자점을 공유하는 하도 셀들의 평균.
  // 이웃한 사각형이 같은 모서리 높이를 쓰게 되므로 계단이 사라지고 하나로 이어진다.
  /* **그리는 수위**(RL) — 섬을 지을 때의 수위(F.wlev)를 그대로 그리면 강어귀에서 수면이 **제 둑보다 높게**, 바다 위 1 m 넘게
     떠 있었다(사용자 지적: 수면이 이상하다 — 강바닥은 해수면 밑으로 파였는데 수위는 파이기 전 땅을 따라가서다). 물은 가장 낮은
     둑보다 높이 설 수 없다:
       ① 칸마다 물길이 아닌 이웃(둑) 가운데 가장 낮은 것보다 3 cm 낮게 누른다 — 강어귀에선 둑이 바다라 해수면까지 내려간다
       ② 그 '내린 몫'을 물길을 따라 위로 퍼뜨린다 — 어귀에서 해수면에 닿고 위로 갈수록 서서히 제 수위로 돌아간다
       ③ 그래도 뭍에선 바닥보다 6 cm 는 높게(여울이 마르지 않게). 해수면까지 내려간 칸은 바다다 — 판을 안 깐다.
     섬의 생김새(F.wlev · 자원 배치)는 건드리지 않는다 — 그리는 판과 그 판을 읽는 놀이 쪽(riverSurfAt)만 바뀐다 */
  /* **층층 대지 섬(판 11)은 바다에 닿는 강어귀에서만 내린다**(2026-11-08 사용자 사진 — 호수 바닥에서 올려다보면 수면이 구멍 났고 · 물목 둘레에 짙은 물 판이
     비스듬히 떴고 · 강이 뚝 끊겼다). 폭포 마루의 둑은 아래 대지(수십 m 밑)라 그 '내릴 몫'이 물길을 거슬러 호수까지 번져, 수면이 바닥 6 cm 위로 꺼지고
     칸마다 3 m 넘게 기울어 판이 빠졌다. 폭포 마루는 물살 판(36-falls.js)이 덮는다 · 호수 칸은 늘 호수 수면 그대로 */
  const plW=typeof PLAT!=='undefined'&&PLAT.on, lakeM=plW?PLAT.lakeM:null, lakeL=plW?PL_LAKE*CELL/GCELL:0;
  WATER_U.uLakeY.value=plW?lakeL:-1e4; WATER_U.uRapK.value=plW&&plMoreRivers()?1:0;
  /* 판 15 — 바다로 떨어지는 폭포의 입술 둘레는 강어귀처럼 수위를 내리지 않는다(벼랑 발치의 바다가 '둑'이 되어 입술 앞 강물이 3~6 m 꺼졌다) */
  const seaLip=new Uint8Array(N*N); if(plW&&typeof FALLS!=='undefined') for(const f of FALLS.list){ if(!f.v2||!f.sea) continue; const R=f.w*0.8+CELL*2;
    for(let gz=Math.max(1,Math.floor((f.z0-R)/CELL+N/2));gz<=Math.min(N-2,Math.ceil((f.z0+R)/CELL+N/2));gz++) for(let gx=Math.max(1,Math.floor((f.x0-R)/CELL+N/2));gx<=Math.min(N-2,Math.ceil((f.x0+R)/CELL+N/2));gx++)
      if(Math.hypot((gx+0.5-N/2)*CELL-f.x0,(gz+0.5-N/2)*CELL-f.z0)<R) seaLip[IDX(gx,gz)]=1; }
  const RL=new Float32Array(N*N), DD=new Float32Array(N*N), rcells=[];
  for(let z=1;z<N-1;z++) for(let x=1;x<N-1;x++){ const i=IDX(x,z); if(!F.river[i]) continue;
    let bank=1e9;                                      // 가장 낮은 둑 — 둑이 바다면 해수면(0)으로 친다
    for(let dz=-1;dz<=1;dz++) for(let dx=-1;dx<=1;dx++){ const j=i+dz*N+dx; if(F.river[j]) continue; if(plW&&F.elev[j]>0.3) continue; const b=Math.max(F.elev[j],0); if(b<bank) bank=b; }
    DD[i]=seaLip[i]?0:Math.max(0,F.wlev[i]-(bank-0.03)); rcells.push(i); }   // DD — 지을 때의 수위에서 얼마나 내려야 하나
  /* 내린 몫을 물길을 따라 퍼뜨린다 — 한 칸 갈 때마다 10 cm 씩 덜 내린다(어귀의 1 m 내림이 50 m 쯤에 걸쳐 풀린다).
     수위 자체가 아니라 '내린 몫'을 퍼뜨리므로 산골짜기의 가파른 물길은 제 깊이를 그대로 지킨다 */
  for(let pass=0;pass<24;pass++){ let ch=0;
    for(let q=0;q<rcells.length;q++){ const i=pass&1?rcells[rcells.length-1-q]:rcells[q]; let hi=0;
      for(let dz=-1;dz<=1;dz++) for(let dx=-1;dx<=1;dx++){ const j=i+dz*N+dx; if(j!==i&&F.river[j]&&DD[j]>hi) hi=DD[j]; }
      if(hi-0.10>DD[i]+1e-4&&!seaLip[i]){ DD[i]=hi-0.10; ch++; } }
    if(!ch) break; }
  if(lakeM) for(const i of rcells) if(lakeM[i]) DD[i]=0;
  for(const i of rcells){
    RL[i]=F.wlev[i]-DD[i];
    if(lakeM&&lakeM[i]){ RL[i]=lakeL; continue; }
    if(F.elev[i]>0.25) RL[i]=Math.max(RL[i],Math.min(F.wlev[i],F.elev[i]+0.06));   // 뭍의 물길은 바닥이 드러나지 않게
  }
  const wet=j=>F.river[j]&&RL[j]>0.02;                 // 해수면 아래로 내려간 물길 칸은 바다가 덮는다
  riverPlume();
  const vw=(x,z)=>{
    let sm=0,n=0;
    for(let d=0;d<4;d++){
      const xx=x-(d&1), zz=z-((d>>1)&1);
      if(xx<0||zz<0||xx>=N||zz>=N) continue;
      const j=IDX(xx,zz);
      if(wet(j)){ sm+=RL[j]; n++; }
    }
    return n?sm/n:null;
  };
  const tris=[], edg=[];
  /* 가장자리 값 — 이 격자점을 둘러싼 네 칸 중 물길 몫(0~1). 셰이더가 0→0.5 사이에서 알파를 녹인다.
     **판을 물길 밖으로 한 칸 더 깐다**(둘레 칸) — 물길 칸만 깔면 판이 끝나는 둑에서 물이 아직 깊어
     알파가 1 인 채로 끊겨 칸 모양 계단·세모가 그대로 보였다. 바깥 둘레 점은 0 이라 한 칸(2.5 m)에 걸쳐 스러진다 */
  const inner=(x,z)=>{ let n=0; for(let d=0;d<4;d++){ const xx=x-(d&1), zz=z-((d>>1)&1);
    if(xx>=0&&zz>=0&&xx<N&&zz<N&&wet(IDX(xx,zz))) n++; } return n/4; };
  // 둘레 점의 수위 — 가까운(4×4 칸) 물길 칸 수위의 평균
  /* **물길이 아닌 격자점은 늘 땅 밑으로 묻는다**(2026-11-04 사용자 사진 — 둑에 짙은 물 판이 비스듬히 떠 검은 쐐기 · 네모가 섰다). 예전엔 물길 칸에
     닿은 둑의 격자점이 그 물길의 수위를 그대로 받아, 둑이 수위보다 낮은 데(비탈을 비껴 흐르는 물길 · 폭포 밑)에서 판이 땅 위로 2~4 m 떴다 */
  const vw2=(x,z)=>{ const v=vw(x,z); if(v!==null){ const i=IDX(x,z); return wet(i)?v:Math.min(v,F.elev[i]+0.15); } let sm=0,n=0;   // 둑 격자점은 땅보다 15 cm 위까지만 — 판이 이어지고(물이 조각나지 않게) 둑에서 얕아져 스러진다(예전 땅 밑 5 cm 는 물이 네모 조각으로 끊겼다 — 2026-11-04 사용자 사진) let sm=0,n=0;
    for(let zz=z-2;zz<=z+1;zz++) for(let xx=x-2;xx<=x+1;xx++){
      if(xx<0||zz<0||xx>=N||zz>=N) continue; const j=IDX(xx,zz); if(wet(j)){ sm+=RL[j]; n++; } }
    /* 둘레 점은 **그 자리 땅 밑으로 한 뼘 묻는다** — 낮은 둑에선 판이 땅 위로 떠서 칸 모양대로 곧게 끊겼다(물가가 네모났다).
       이제 판이 둑으로 가며 땅속으로 들어가 물가가 '수심 0' 인 금으로 굽이친다. 강어귀에선 바다 밑으로 들어가 바닷물에 이어진다 */
    return n?Math.min(sm/n,F.elev[IDX(x,z)]-0.05):null; };
  const nearRiver=(x,z)=>{ for(let dz=-1;dz<=1;dz++) for(let dx=-1;dx<=1;dx++){ const xx=x+dx, zz=z+dz;
    if(xx>=0&&zz>=0&&xx<N&&zz<N&&wet(IDX(xx,zz))) return true; } return false; };
  /* **물의 영역은 그려진 판이 정한다**(사용자 지적: 얕은 물에 앉기만 해도 물속 화면이 됐다). 예전엔 놀이 쪽이 물 높이를
     '둘레 네 칸 가운데 가장 높은 수위'(waterLevelAt)로 어림했다 — 비탈진 하천에선 눈에 보이는 수면보다 1 m 넘게 높게 나와
     무릎 깊이에서도 헤엄·물속 화면이 걸렸다. 판을 짓는 김에 격자점의 수위(h) · 가장자리 몫(e) · 판이 깔린 칸(q)을 적어 두고,
     `riverSurfAt` 이 그 삼각형을 그대로 풀어 **눈에 보이는 수면**을 돌려준다 */
  WSURF.h=new Float32Array(N*N); WSURF.e=new Float32Array(N*N); WSURF.q=new Uint8Array(N*N);
  /* **폭포 자리의 칸**(판 11 — 2026-11-09 사용자 '폭포 강 버그가 그대로다'): 턱 문턱을 섬 배율만큼(12.75 m) 올리자 여울은 이어졌지만,
     폭포 입술~소 사이에서 3~12 m 떨어지는 칸이 다시 비스듬한 물 판으로 깔려 벼랑 앞 허공에 짙은 물 판이 섰다(예전 '검은 세모').
     그 칸은 물살 판(36-falls.js fallsBuildPl)이 덮으므로 폭포 둘레만 예전 문턱(3 m)으로 — 입술에서 소까지의 띠(물살 폭 + 칸 하나) */
  const fallC=new Uint8Array(N*N);
  if(plW&&typeof FALLS!=='undefined') for(const f of FALLS.list){ if(!f.pl) continue;
    const ax=f.x0, az=f.z0, bx=f.x1, bz=f.z1, ab=Math.hypot(bx-ax,bz-az)||1, R=f.w*0.6+CELL*1.2;
    const gx0=Math.max(0,Math.floor((Math.min(ax,bx)-R)/CELL+N/2)), gx1=Math.min(N-1,Math.ceil((Math.max(ax,bx)+R)/CELL+N/2));
    const gz0=Math.max(0,Math.floor((Math.min(az,bz)-R)/CELL+N/2)), gz1=Math.min(N-1,Math.ceil((Math.max(az,bz)+R)/CELL+N/2));
    for(let gz=gz0;gz<=gz1;gz++) for(let gx=gx0;gx<=gx1;gx++){ const px=(gx+0.5-N/2)*CELL, pz=(gz+0.5-N/2)*CELL;
      const t=clamp(((px-ax)*(bx-ax)+(pz-az)*(bz-az))/(ab*ab),0,1), d=Math.hypot(px-ax-(bx-ax)*t,pz-az-(bz-az)*t); if(d<R) fallC[IDX(gx,gz)]=1; } }
  for(let z=0;z<N-1;z++) for(let x=0;x<N-1;x++){
    if(!nearRiver(x,z)) continue;
    const a=vw2(x,z), b=vw2(x,z+1), c=vw2(x+1,z), d=vw2(x+1,z+1);
    if(a===null||b===null||c===null||d===null) continue;
    /* **턱을 건너는 칸은 안 깐다**(사용자 지적: 폭포 둘레에 검은 세모가 허공에 떠 있다) — 저수지와 소처럼 수위가 크게 다른 물길이
       맞닿으면 격자점 평균이 둘 사이를 비스듬한 판으로 이어, 벼랑 앞 허공에 깊은 물(짙은 빛 · 알파 1)이 섰다. 한 칸에서 3 m 넘게
       떨어지는 것은 폭포다 — 물살 판(36-falls.js)이 덮는다 */
    if(Math.max(a,b,c,d)-Math.min(a,b,c,d)>(plW&&!fallC[IDX(x,z)]?3.0*CELL/GCELL:3.0)) continue;   // 판 11 — 칸이 섬 배율만큼 커서(4.25 배면 10.6 m) 가파른 여울도 3 m 넘게 떨어져 판이 빠지고 계단처럼 끊겼다(2026-11-08 사용자 '폭포가 부서진다')
    const X=(x-N/2)*CELL, Z=(z-N/2)*CELL, S=CELL;
    { const i=IDX(x,z); WSURF.q[i]=1; WSURF.h[i]=a; WSURF.h[i+N]=b; WSURF.h[i+1]=c; WSURF.h[i+N+1]=d; }
    tris.push(X,a,Z, X,b,Z+S, X+S,c,Z,
              X+S,c,Z, X,b,Z+S, X+S,d,Z+S);
    let ea=inner(x,z), eb=inner(x,z+1), ec=inner(x+1,z), ed=inner(x+1,z+1);
    /* 판 11 — 땅 밑에 묻힌 격자점은 녹이지 않는다: 물가는 판과 땅이 만나는 금이 된다(녹이면 칸 모양대로 톱니가 섰다 — 2026-11-08 사용자 사진 · 호수 물가) */
    if(plW){ const bur=(e,xx,zz,v)=>(v<=F.elev[IDX(xx,zz)]+0.02?Math.max(e,0.5):e); ea=bur(ea,x,z,a); eb=bur(eb,x,z+1,b); ec=bur(ec,x+1,z,c); ed=bur(ed,x+1,z+1,d); }
    edg.push(ea,eb,ec, ec,eb,ed);
    { const i=IDX(x,z); WSURF.e[i]=ea; WSURF.e[i+N]=eb; WSURF.e[i+1]=ec; WSURF.e[i+N+1]=ed; }
  }
  if(tris.length){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(tris),3));
    // 수면은 거의 수평이므로 법선을 전부 위로 고정한다.
    // 면마다 법선을 계산하면 미세한 기울기 차이가 각진 무늬로 드러난다.
    /* 법선 — 수위의 기울기를 격자점마다(이웃 점과의 차이로) 재서 준다. 같은 격자점은 같은 법선이라 면마다 각지지 않고
       매끈하게 이어진다. 예전엔 전부 위(0,1,0)로 못박아 셰이더가 비탈진 물길을 수평면으로 알았다 */
    const nrm=new Float32Array(tris.length), ncache=new Map();
    const wAt=(x,z,fb)=>{ const v=vw2(x,z); return v===null?fb:v; };
    for(let i=0;i<tris.length;i+=3){
      const gx=Math.round(tris[i]/CELL+N/2), gz=Math.round(tris[i+2]/CELL+N/2), key=gx*4096+gz;
      let n3=ncache.get(key);
      if(!n3){
        const w0=tris[i+1];
        const dx=(wAt(gx+1,gz,w0)-wAt(gx-1,gz,w0))/(2*CELL), dz=(wAt(gx,gz+1,w0)-wAt(gx,gz-1,w0))/(2*CELL);
        const l=Math.hypot(dx,1,dz); n3=[-dx/l,1/l,-dz/l]; ncache.set(key,n3);
      }
      nrm[i]=n3[0]; nrm[i+1]=n3[1]; nrm[i+2]=n3[2];
    }
    g.setAttribute('normal',new THREE.BufferAttribute(nrm,3));
    g.setAttribute('aEdge',new THREE.BufferAttribute(new Float32Array(edg),1));
    g.computeBoundingSphere();
    riverMesh=new THREE.Mesh(g,waterMat(true));
    riverMesh.userData.lightRole='recv';
    scene.add(riverMesh);
  }else riverMesh=null;
}

/* 자원 프롭 — 종류별 InstancedMesh 하나씩이라 드로우콜이 10여 개로 끝난다 */
const COLLIDERS=[];                    // {x,z,r} 나무·바위 충돌체
