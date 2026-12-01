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

// ---------- Đạo cụ dựng sẵn (vũ khí, đồ vật) ----------
// Mỗi hàm dựng theo mét, trục dài X, chuôi ở đầu -X. buildProps chuẩn hoá về hộp 1×1×1 rồi co giãn theo size của vật.
function propMats(spec) {
  const accent = new THREE.Color(spec.color || '#8892a0');
  const woodTex = tex('wood');
  return {
    steel: new THREE.MeshStandardMaterial({ map: tex('metal'), color: '#dfe5ea', metalness: .92, roughness: .22 }),
    dark: new THREE.MeshStandardMaterial({ color: '#2a2420', roughness: .85 }),
    gold: new THREE.MeshStandardMaterial({ color: '#c9a24a', metalness: .9, roughness: .3 }),
    gun: new THREE.MeshStandardMaterial({ color: '#2b2e33', metalness: .55, roughness: .45 }),
    wood: new THREE.MeshStandardMaterial({ map: woodTex, color: '#d9b48a', roughness: .7 }),
    accent: new THREE.MeshStandardMaterial({ color: accent, roughness: .55 }),
    glass: new THREE.MeshStandardMaterial({ color: accent, roughness: .08, metalness: .1, transparent: true, opacity: .7 }),
    stone: new THREE.MeshStandardMaterial({ map: tex('stone'), color: accent.clone().lerp(new THREE.Color('#ffffff'), .4), roughness: .95 }),
    black: new THREE.MeshStandardMaterial({ color: '#0d0f12', roughness: .25, metalness: .3 }),
  };
}
const SHAPE_BUILDERS = (() => {
  const box = (g, m, x0, x1, y0, y1, z0, z1) => { const o = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), m); o.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); g.add(o); return o; };
  const rodX = (g, m, x0, x1, r, y = 0, z = 0, seg = 16) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, x1 - x0, seg), m); o.rotation.z = Math.PI / 2; o.position.set((x0 + x1) / 2, y, z); g.add(o); return o; };
  const rodY = (g, m, y0, y1, r, x = 0, z = 0, r2 = r, seg = 16) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, y1 - y0, seg), m); o.position.set(x, (y0 + y1) / 2, z); g.add(o); return o; };
  const ball = (g, m, r, x, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), m); o.position.set(x, y, z); g.add(o); return o; };
  // tấm phẳng trong mặt XY từ đường viền, dày `t` theo Z
  const plate = (g, m, pts, t, bevel = 0) => { const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))); const geo = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1 }); geo.translate(0, 0, -t / 2); const o = new THREE.Mesh(geo, m); g.add(o); return o; };
  const curve = (x0, x1, y0, y1, sag, n = 16) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + sag * Math.sin(Math.PI * t * .9)]; });
  const lathe = (g, m, prof, seg = 28) => { const o = new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg), m); g.add(o); return o; };
  return {
    sword(g, M) { ball(g, M.gold, .024, .012); rodX(g, M.dark, .02, .22, .016); box(g, M.gold, .22, .245, -.1, .1, -.015, .015);
      plate(g, M.steel, [[.245, -.024], [.9, -.02], [1, 0], [.9, .02], [.245, .024]], .007, .0015); },
    saber(g, M) { ball(g, M.gold, .02, .01); rodX(g, M.dark, .015, .24, .016); rodX(g, M.gold, .24, .255, .045, 0, 0, 24);
      const lo = curve(.255, 1.05, -.03, .01, -.03), hi = curve(1.05, .255, .03, .03, -.05).slice(1); plate(g, M.steel, [...lo, ...hi], .006, .0015); },
    katana(g, M) { rodX(g, M.dark, 0, .27, .017); rodX(g, M.gold, .27, .28, .04, 0, 0, 24);
      const lo = curve(.28, 1.02, -.014, .02, -.035), hi = curve(1.02, .28, .016, .014, -.03).slice(1); plate(g, M.steel, [...lo, ...hi], .006, .001); },
    dagger(g, M) { ball(g, M.gold, .014, .008); rodX(g, M.dark, .01, .11, .012); box(g, M.gold, .11, .122, -.04, .04, -.01, .01);
      plate(g, M.steel, [[.122, -.016], [.27, -.01], [.32, 0], [.27, .01], [.122, .016]], .005, .001); },
    knife(g, M) { box(g, M.wood, 0, .12, -.012, .012, -.01, .01); plate(g, M.steel, [[.12, -.012], [.25, -.014], [.3, .012], [.12, .014]], .003, .0005); },
    spear(g, M) { rodX(g, M.wood, 0, 1.9, .015); rodX(g, M.gold, 1.88, 1.92, .02); plate(g, M.steel, [[1.92, 0], [1.97, -.035], [2.15, 0], [1.97, .035]], .01, .002);
      const t = new THREE.Mesh(new THREE.ConeGeometry(.04, .09, 12), M.accent); t.rotation.z = Math.PI / 2; t.position.set(1.86, 0, 0); g.add(t); },
    staff(g, M) { rodX(g, M.wood, 0, 1.6, .019); rodX(g, M.dark, 0, .05, .021); rodX(g, M.dark, 1.55, 1.6, .021); },
    axe(g, M) { rodX(g, M.wood, 0, .7, .017); box(g, M.gun, .56, .66, -.03, .04, -.018, .018);
      plate(g, M.steel, [[.57, .04], [.66, .04], [.7, .12], [.68, .22], [.6, .2], [.58, .1]], .012, .002); },
    hammer(g, M) { rodX(g, M.wood, 0, .45, .016); box(g, M.gun, .42, .5, -.06, .1, -.04, .04); },
    pistol(g, M) { box(g, M.gun, 0, .2, .055, .09, -.015, .015); rodX(g, M.black, .19, .201, .006, .072);
      const grip = box(g, M.dark, -.015, .035, -.05, .06, -.016, .016); grip.rotation.z = .25; grip.position.x = .02;
      const tg = new THREE.Mesh(new THREE.TorusGeometry(.018, .003, 6, 16, Math.PI), M.gun); tg.rotation.z = Math.PI; tg.position.set(.07, .05, 0); g.add(tg); },
    rifle(g, M) { plate(g, M.wood, [[0, -.08], [0, .03], [.32, .04], [.32, -.01], [.12, -.03]], .04, .003);
      box(g, M.gun, .3, .62, -.015, .04, -.022, .022); rodX(g, M.gun, .62, 1.05, .01, .02); box(g, M.dark, .42, .47, -.1, -.015, -.012, .012);
      rodX(g, M.black, .38, .6, .018, .075); box(g, M.gun, .45, .5, .04, .06, -.008, .008); box(g, M.wood, .62, .85, -.01, .01, -.02, .02); },
    shotgun(g, M) { plate(g, M.wood, [[0, -.08], [0, .02], [.3, .03], [.3, -.01], [.1, -.03]], .04, .003); box(g, M.gun, .3, .42, -.02, .035, -.022, .022);
      rodX(g, M.gun, .42, 1.1, .012, .02, -.012); rodX(g, M.gun, .42, 1.1, .012, .02, .012); box(g, M.wood, .45, .72, -.015, .005, -.022, .022); },
    bow(g, M) { const pts = []; for (let i = 0; i <= 24; i++) { const t = i / 24, x = t * 1.3; pts.push(new THREE.Vector3(x, .26 * Math.sin(Math.PI * t), 0)); }
      g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, .012, 8), M.wood)); rodX(g, M.dark, .6, .7, .018, .26);
      rodX(g, new THREE.MeshStandardMaterial({ color: '#e8e2d6', roughness: .9 }), 0, 1.3, .0015); },
    shield(g, M) { const d = new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, .03, 48), M.accent); d.rotation.x = Math.PI / 2; g.add(d);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(.3, .012, 8, 48), M.steel); g.add(rim);
      const boss = new THREE.Mesh(new THREE.SphereGeometry(.07, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), M.steel); boss.rotation.x = Math.PI / 2; boss.position.z = .015; g.add(boss);
      box(g, M.dark, -.08, .08, -.015, .015, -.05, -.015); },
    bat(g, M) { const o = new THREE.Mesh(new THREE.CylinderGeometry(.035, .013, .85, 20), M.wood); o.rotation.z = -Math.PI / 2; o.position.x = .425; g.add(o); rodX(g, M.dark, 0, .02, .02); },
    chair(g, M) { box(g, M.wood, -.225, .225, .42, .46, -.225, .225); for (const [x, z] of [[-.2, -.2], [.2, -.2], [-.2, .2], [.2, .2]]) box(g, M.wood, x - .02, x + .02, 0, .42, z - .02, z + .02);
      box(g, M.wood, -.2, -.17, .46, .9, -.225, .225); box(g, M.wood, -.21, -.18, .6, .85, -.2, .2); },
    table(g, M) { box(g, M.wood, -.6, .6, .71, .75, -.35, .35); for (const [x, z] of [[-.55, -.3], [.55, -.3], [-.55, .3], [.55, .3]]) box(g, M.wood, x - .03, x + .03, 0, .71, z - .03, z + .03); },
    crate(g, M) { box(g, M.wood, -.3, .3, -.3, .3, -.3, .3); const s = .305, w = .04;
      for (const y of [-s + w / 2, s - w / 2]) for (const z of [-s + w / 2, s - w / 2]) box(g, M.dark, -s, s, y - w / 2, y + w / 2, z - w / 2, z + w / 2); },
    barrel(g, M) { lathe(g, M.accent, [[0, 0], [.27, 0], [.29, .44], [.27, .88], [0, .88]]); for (const y of [.15, .44, .73]) { const r = new THREE.Mesh(new THREE.TorusGeometry(y === .44 ? .29 : .282, .01, 6, 40), M.gun); r.rotation.x = Math.PI / 2; r.position.y = y; g.add(r); } },
    bottle(g, M) { lathe(g, M.glass, [[0, 0], [.04, 0], [.04, .18], [.016, .24], [.014, .3], [0, .3]]); },
    cup(g, M) { lathe(g, M.accent, [[0, 0], [.04, 0], [.045, .1], [.04, .1], [.036, .01], [0, .01]]); const h = new THREE.Mesh(new THREE.TorusGeometry(.025, .006, 8, 16), M.accent); h.position.set(.05, .05, 0); g.add(h); },
    phone(g, M) { const o = box(g, M.accent, -.0375, .0375, -.0775, .0775, -.0045, .0045); void o; box(g, M.black, -.034, .034, -.072, .072, .0045, .005); },
    book(g, M) { box(g, M.accent, -.08, .08, -.115, .115, -.0175, .0175); box(g, new THREE.MeshStandardMaterial({ color: '#efe8d8', roughness: .9 }), -.076, .078, -.111, .111, -.015, .015); },
    ball(g, M) { ball(g, M.accent, .11, 0); },
    rock(g, M) { const geo = new THREE.IcosahedronGeometry(.3, 2), p = geo.attributes.position, r = rng(17); for (let i = 0; i < p.count; i++) { const k = .8 + r() * .35; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * .7, p.getZ(i) * k * .85); } geo.computeVertexNormals(); g.add(new THREE.Mesh(geo, M.stone)); },
  };
})();
export const PROP_SHAPE_KEYS = Object.keys(SHAPE_BUILDERS);
function buildShape(spec) {
  const inner = new THREE.Group(); SHAPE_BUILDERS[spec.shape](inner, propMats(spec));
  const bb = new THREE.Box3().setFromObject(inner), size = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
  for (const k of ['x', 'y', 'z']) size[k] = Math.max(size[k], 1e-4);
  const norm = new THREE.Group(); norm.add(inner); inner.position.copy(c).multiplyScalar(-1); norm.scale.set(1 / size.x, 1 / size.y, 1 / size.z);
  const outer = new THREE.Group(); outer.add(norm); outer.userData.shape = spec.shape;
  outer.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  return outer;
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
    for (const m of this.props) { m.traverse(o => { if (o.isMesh) { o.geometry.dispose(); for (const x of [].concat(o.material)) x.dispose(); } }); this.propGroup.remove(m); }
    this.props = (objects || []).map(o => {
      if (SHAPE_BUILDERS[o.shape]) { const g = buildShape(o); this.propGroup.add(g); return g; }
      const m = new THREE.Mesh(new RoundedBoxGeometry(1, 1, 1, 3, .04), materialFor(o));
      m.castShadow = m.receiveShadow = true; this.propGroup.add(m); return m;
    });
  }
  updateProps(transforms) {
    transforms.forEach((tf, i) => {
      const m = this.props[i]; if (!m) return;
      m.position.fromArray(tf.pos); m.quaternion.set(tf.q[0], tf.q[1], tf.q[2], tf.q[3]); m.scale.fromArray(tf.size);
      const tx = m.isMesh && m.material.map; if (tx) { tx.repeat.set(Math.max(1, Math.round(Math.max(tf.size[0], tf.size[2]))), Math.max(1, Math.round(tf.size[1]))); }
    });
  }
}

