import * as THREE from 'three';
import { COLLIDER_SPECS } from '../../../src/assets/vehicles/mega-rv/body/colliders.ts';
import { SH, zFrontAt } from '../../../src/assets/vehicles/mega-rv/body/layout.ts';
let worst=0;
for(const s of COLLIDER_SPECS){ if(!/Corner|Windshield|Transition|FrontBody_Lower|RearBody/.test(s.name)) continue;
 const q=new THREE.Quaternion(...s.quaternion); let w=-9;
 for(const sx of [-1,1])for(const sy of [-1,1])for(const sz of [-1,1]){const p=new THREE.Vector3(sx*s.halfExtents[0],sy*s.halfExtents[1],sz*s.halfExtents[2]).applyQuaternion(q).add(new THREE.Vector3(...s.center));
  const rear=s.purpose==='rear-body'; const R=rear?SH.Rr:SH.Rf;
  const zf=rear? -SH.zFront*-1*0 : zFrontAt(Math.min(2.925,Math.max(.38,p.y)));
  let sdf:number;
  if(rear){const zr=SH.zRear; const qx=Math.abs(p.x)-(SH.halfW-R), qz=(zr+R)-p.z; sdf=Math.hypot(Math.max(qx,0),Math.max(qz,0))-R+Math.min(Math.max(qx,qz),0)*0;}
  else{const qx=Math.abs(p.x)-(SH.halfW-R), qz=p.z-(zf-R); sdf=Math.hypot(Math.max(qx,0),Math.max(qz,0))-R;}
  w=Math.max(w,sdf);}
 console.log(s.name.padEnd(22),'外凸(m)',w.toFixed(3)); worst=Math.max(worst,w);}
console.log('worst',worst.toFixed(3));
