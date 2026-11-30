// Bối cảnh: ánh sáng, sàn, bầu trời, vật thể ams và hậu kỳ.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// ---------- Texture vẽ bằng canvas (không cần tải file) ----------
function canvasTexture(size, draw, repeat = 1) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function noise(ctx, n, base, spread, alpha, sizeMax, seed = 1) {
  const r = rng(seed); ctx.fillStyle = base; ctx.fillRect(0, 0, n, n);
  for (let i = 0; i < n * n / 40; i++) {
    const v = Math.floor((r() - .5) * spread); ctx.fillStyle = `rgba(${128 + v},${128 + v},${128 + v},${alpha})`;
    ctx.globalCompositeOperation = 'overlay';
    const s = 1 + r() * sizeMax; ctx.fillRect(r() * n, r() * n, s, s);
  }
  ctx.globalCompositeOperation = 'source-over';
}
const TEX = {
  concrete: () => canvasTexture(512, (g, n) => noise(g, n, '#8a8d90', 90, .35, 3, 7), 1),
  wood: () => canvasTexture(512, (g, n) => {
    const r = rng(3); g.fillStyle = '#7a5133'; g.fillRect(0, 0, n, n);
    for (let y = 0; y < n; y += 2) { g.fillStyle = `rgba(${60 + r() * 40},${35 + r() * 25},${20 + r() * 10},${.25 + r() * .25})`; g.fillRect(0, y + Math.sin(y * .05) * 3, n, 1 + r() * 2); }
    for (let x = 0; x < n; x += n / 4) { g.fillStyle = 'rgba(20,10,5,.5)'; g.fillRect(x, 0, 2, n); }
  }),
  metal: () => canvasTexture(256, (g, n) => { noise(g, n, '#9aa3ab', 40, .25, 1, 5); for (let y = 0; y < n; y++) { g.fillStyle = `rgba(255,255,255,${Math.random() * .05})`; g.fillRect(0, y, n, 1); } }),
  stone: () => canvasTexture(512, (g, n) => {
    noise(g, n, '#7d7a74', 110, .4, 4, 11);
    g.strokeStyle = 'rgba(40,38,35,.6)'; g.lineWidth = 3;
    for (let y = 0; y <= n; y += n / 4) { g.beginPath(); g.moveTo(0, y); g.lineTo(n, y); g.stroke(); const off = (y / (n / 4)) % 2 ? n / 4 : 0; for (let x = off; x <= n; x += n / 2) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + n / 4); g.stroke(); } }
  }),
  grass: () => canvasTexture(512, (g, n) => {
    const r = rng(9); g.fillStyle = '#4b6131'; g.fillRect(0, 0, n, n);
    for (let i = 0; i < 9000; i++) { const x = r() * n, y = r() * n; g.strokeStyle = `rgba(${70 + r() * 50},${95 + r() * 60},${35 + r() * 30},.6)`; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - .5) * 3, y - 2 - r() * 5); g.stroke(); }
  }, 1),
  tatami: () => canvasTexture(512, (g, n) => {
    g.fillStyle = '#b9a86f'; g.fillRect(0, 0, n, n); const r = rng(4);
    for (let y = 0; y < n; y += 3) { g.fillStyle = `rgba(90,80,40,${.1 + r() * .15})`; g.fillRect(0, y, n, 1); }
    g.fillStyle = '#2d3a2a'; g.fillRect(0, 0, n, 10); g.fillRect(0, n / 2, n, 10);
  }),
};
// Studio tròn 360°: sàn phẳng bán kính `floor`, cong bán kính `r`, rồi vách đứng cao `height`.
function makeCyc(floor, r, height) {
  const pts = [new THREE.Vector2(0.001, 0)];
  for (let i = 1; i <= 12; i++) pts.push(new THREE.Vector2(floor * i / 12, 0));
  for (let i = 1; i <= 24; i++) { const a = (i / 24) * Math.PI / 2; pts.push(new THREE.Vector2(floor + r * Math.sin(a), r - r * Math.cos(a))); }
  for (let i = 1; i <= 8; i++) pts.push(new THREE.Vector2(floor + r, r + (height - r) * i / 8));
  const g = new THREE.LatheGeometry(pts, 128);
  // UV phẳng theo XZ cho sàn để texture không bị kéo giãn
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), k = 1 + pos.getY(i) / (floor + r);
    uv.setXY(i, x / 40 * k + .5, z / 40 * k + .5);
  }
  g.computeVertexNormals();
  return g;
}
const texCache = {};
const tex = k => (texCache[k] ??= TEX[k]());

function materialFor(spec) {
  const text = `${spec.name || ''} ${spec.desc || ''}`.toLowerCase();
  const color = new THREE.Color(spec.color || '#8892a0');
  const pick = (re) => re.test(text);
  if (pick(/gỗ|wood|bàn|ghế|thùng|crate|cửa gỗ/)) return new THREE.MeshStandardMaterial({ map: tex('wood'), color: color.clone().lerp(new THREE.Color('#ffffff'), .55), roughness: .7 });
  if (pick(/sắt|thép|kim loại|metal|steel|iron|kiếm|sword|giáo/)) return new THREE.MeshStandardMaterial({ map: tex('metal'), color: '#cfd6dc', metalness: .9, roughness: .3 });
  if (pick(/đá|stone|gạch|brick|tường|wall|cột|pillar/)) return new THREE.MeshStandardMaterial({ map: tex('stone'), color: color.clone().lerp(new THREE.Color('#ffffff'), .5), roughness: .9 });
  return new THREE.MeshStandardMaterial({ map: tex('concrete'), color, roughness: .75 });
}

// ---------- Môi trường ----------
export const ENVIRONMENTS = {
  studio: 'Studio (phông xám, đèn 3 điểm)',
  dojo: 'Võ đường (sàn chiếu, đèn ấm)',
  day: 'Ngoài trời ban ngày',
  dusk: 'Hoàng hôn',
  night: 'Đêm trăng',
};

export class Stage {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envGroup = new THREE.Group(); this.scene.add(this.envGroup);
    this.props = []; this.propGroup = new THREE.Group(); this.scene.add(this.propGroup);
    this.focus = new THREE.Vector3(0, 1, 0);
    this.radius = 4;
  }

  setEnvironment(kind) {
    const { scene } = this;
    for (const o of [...this.envGroup.children]) { this.envGroup.remove(o); o.traverse(x => { x.geometry?.dispose(); }); }
    scene.environment?.dispose?.();
    scene.fog = null; scene.background = null;
    this.kind = kind;
    const add = o => (this.envGroup.add(o), o);
    const ground = (map, color, rough = .85, rep = 8) => {
      const t = tex(map).clone(); t.needsUpdate = true; t.repeat.set(rep, rep);
      const m = add(new THREE.Mesh(new THREE.CircleGeometry(60, 96), new THREE.MeshStandardMaterial({ map: t, color, roughness: rough })));
      m.rotation.x = -Math.PI / 2; m.receiveShadow = true; return m;
    };
    const sun = (color, intensity, pos) => {
      const l = add(new THREE.DirectionalLight(color, intensity));
      l.position.copy(pos); l.castShadow = true;
      l.shadow.mapSize.set(4096, 4096); l.shadow.bias = -0.0002; l.shadow.normalBias = 0.02; l.shadow.radius = 3;
      add(l.target); this.key = l; return l;
    };
    this.key = null;

    if (kind === 'day' || kind === 'dusk') {
      const sky = new Sky(); sky.scale.setScalar(90);   // nằm trong tầm xa của camera ams (far = 100)
      const u = sky.material.uniforms;
      const elev = kind === 'day' ? 38 : 4, az = kind === 'day' ? 140 : 250;
      u.turbidity.value = kind === 'day' ? 3 : 8; u.rayleigh.value = kind === 'day' ? 1.2 : 2.5;
      u.mieCoefficient.value = .005; u.mieDirectionalG.value = .8;
      const dir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elev), THREE.MathUtils.degToRad(az));
      u.sunPosition.value.copy(dir);
      const skyScene = new THREE.Scene(); skyScene.add(sky);
      scene.environment = this.pmrem.fromScene(skyScene, 0).texture;
      add(sky);
      ground('grass', kind === 'day' ? '#cfe0b0' : '#b39a80', .95, 14);
      const s = sun(kind === 'day' ? '#fff4e0' : '#ffb27a', kind === 'day' ? 3.2 : 2.2, dir.clone().multiplyScalar(30));
      add(new THREE.HemisphereLight(kind === 'day' ? '#bcd8ff' : '#ffc2a0', '#4b4030', kind === 'day' ? .6 : 1.1));
      scene.fog = new THREE.Fog(kind === 'day' ? '#c9dcef' : '#e0a58a', 25, 140);
      this.envIntensity = kind === 'day' ? .9 : 1.2;
      void s;
    } else if (kind === 'night') {
      scene.background = new THREE.Color('#05080f');
      scene.environment = this.pmrem.fromScene(new RoomEnvironment(), .04).texture;
      this.envIntensity = .08;
      ground('stone', '#59606b', .8, 10);
      sun('#9fb7ff', 1.4, new THREE.Vector3(-8, 14, -6));
      const lamp = add(new THREE.PointLight('#ffb15c', 40, 14, 2)); lamp.position.set(3, 2.6, 2.5); lamp.castShadow = true; lamp.shadow.mapSize.set(1024, 1024);
      add(new THREE.HemisphereLight('#22304a', '#05070a', .35));
      scene.fog = new THREE.FogExp2('#070b14', .045);
    } else if (kind === 'dojo') {
      scene.background = new THREE.Color('#1b130d');
      scene.environment = this.pmrem.fromScene(new RoomEnvironment(), .04).texture;
      this.envIntensity = .35;
      ground('tatami', '#ffffff', .9, 6);
      sun('#ffd9a8', 2.4, new THREE.Vector3(4, 9, 6));
      const fill = add(new THREE.DirectionalLight('#ffb070', .6)); fill.position.set(-6, 4, -2);
      add(new THREE.HemisphereLight('#ffe3c0', '#3a2a1c', .5));
      // vách gỗ phía sau
      const wallMat = new THREE.MeshStandardMaterial({ map: tex('wood'), color: '#d9b89a', roughness: .8 });
      for (const [x, z, ry] of [[0, -7, 0], [-8, 0, Math.PI / 2], [8, 0, -Math.PI / 2]]) {
        const w = add(new THREE.Mesh(new THREE.BoxGeometry(16, 5, .2), wallMat)); w.position.set(x, 2.5, z); w.rotation.y = ry; w.receiveShadow = true;
      }
      scene.fog = new THREE.Fog('#1b130d', 14, 40);
    } else { // studio
      scene.background = new THREE.Color('#2a2d33');
      scene.environment = this.pmrem.fromScene(new RoomEnvironment(), .04).texture;
      this.envIntensity = .45;
      // phông cong liền sàn (cyclorama): sàn → cung tròn → vách đứng
      const t = tex('concrete').clone(); t.needsUpdate = true; t.repeat.set(10, 10);
      const cove = add(new THREE.Mesh(makeCyc(16, 5, 22), new THREE.MeshStandardMaterial({ map: t, color: '#9a9ea6', roughness: .7, side: THREE.DoubleSide })));
      cove.receiveShadow = true;
      sun('#fff1e0', 2.6, new THREE.Vector3(5, 8, 6));
      const rim = add(new THREE.DirectionalLight('#9cc4ff', 1.6)); rim.position.set(-5, 5, -7);
      const fill = add(new THREE.DirectionalLight('#ffffff', .35)); fill.position.set(-6, 3, 5);
      scene.fog = new THREE.Fog('#2a2d33', 20, 60);
    }
    scene.environmentIntensity = this.envIntensity;
  }

  // Khung bóng đổ bám theo nhân vật để bóng luôn nét.
  fitShadow(center, radius) {
    if (!this.key) return;
    const l = this.key, cam = l.shadow.camera, r = Math.max(2.5, radius + 1);
    const dir = l.position.clone().sub(l.target.position).normalize();
    l.target.position.copy(center); l.position.copy(center).addScaledVector(dir, 30);
    cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 1; cam.far = 60; cam.updateProjectionMatrix();
  }

  // ---------- Vật thể ams ----------
  buildProps(objects) {
    for (const m of this.props) { m.geometry.dispose(); m.material.dispose(); this.propGroup.remove(m); }
    this.props = (objects || []).map(o => {
      const m = new THREE.Mesh(new RoundedBoxGeometry(1, 1, 1, 3, .04), materialFor(o));
      m.castShadow = m.receiveShadow = true; this.propGroup.add(m); return m;
    });
  }
  updateProps(transforms) {
    transforms.forEach((tf, i) => {
      const m = this.props[i]; if (!m) return;
      m.position.fromArray(tf.pos); m.quaternion.set(tf.q[0], tf.q[1], tf.q[2], tf.q[3]); m.scale.fromArray(tf.size);
      const tx = m.material.map; if (tx) { tx.repeat.set(Math.max(1, Math.round(Math.max(tf.size[0], tf.size[2]))), Math.max(1, Math.round(tf.size[1]))); }
    });
  }
}

