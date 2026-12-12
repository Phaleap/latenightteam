// A tubular orbit, lit in world space and projected through a perspective camera.
const orbitMesh = [];
for (let i = 0; i < 128; i++) {
  const t = i * Math.PI / 64;
  const ring = [];
  for (let j = 0; j < 16; j++) {
    const a = j * Math.PI / 8;
    const tube = .062 + .021 * Math.cos(t * 2);
    const r = 1 + tube * Math.cos(a);
    ring.push([r * Math.cos(t), r * Math.sin(t), .24 * Math.sin(2*t) + tube * Math.sin(a)]);
  }
  orbitMesh.push(ring);
}

function drawOrbit(time, aimX, aimY) {
  const yaw = .38 + .17 * Math.sin(time * .00024) + aimX * .15;
  const pitch = 1.03 + .08 * Math.cos(time * .00019) + aimY * .12;
  const scale = Math.min(width * .43, height * .68);
  const projected = orbitMesh.map(ring => ring.map(([x,y,z]) => {
    const u = x*Math.cos(yaw) + z*Math.sin(yaw);
    const v = z*Math.cos(yaw) - x*Math.sin(yaw);
    const h = y*Math.cos(pitch) - v*Math.sin(pitch);
    const d = y*Math.sin(pitch) + v*Math.cos(pitch);
    const k = scale * 3.8 / (3.8 - d);
    return {x:width*.5 + (u*.94+h*.34)*k, y:height*.45 + (h*.94-u*.34)*k, d};
  }));
  const faces = [];
  projected.forEach((ring,i) => ring.forEach((p,j) => {
    const next = projected[(i+1)%projected.length];
    const n = (j+1)%ring.length;
    const q = next[j], r = ring[n];
    const ax=q.x-p.x, ay=q.y-p.y, az=(q.d-p.d)*scale;
    const bx=r.x-p.x, by=r.y-p.y, bz=(r.d-p.d)*scale;
    const nx=ay*bz-az*by, ny=az*bx-ax*bz, nz=ax*by-ay*bx;
    if (nz <= 0) return;
    const light = Math.max(0,(-nx*.35-ny*.79+nz*.5)/Math.hypot(nx,ny,nz));
    const shine = Math.pow(light,9);
    faces.push({points:[p,q,next[n],r], depth:p.d+q.d+r.d+next[n].d,
      color:'rgb('+[9+42*light+174*shine,25+65*light+148*shine,57+99*light+99*shine].map(Math.round).join(',')+')'});
  }));
  faces.sort((a,b)=>a.depth-b.depth);
  for (const face of faces) {
    sky.beginPath();
    face.points.forEach((p,i)=> i ? sky.lineTo(p.x,p.y) : sky.moveTo(p.x,p.y));
    sky.closePath();
    sky.fillStyle = sky.strokeStyle = face.color;
    sky.lineWidth = .65;
    sky.fill();
    sky.stroke();
  }
}
