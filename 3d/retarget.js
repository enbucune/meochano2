// Chuyển chuyển động của khung xương ams (71 khớp) sang nhân vật Mixamo (glb/fbx).
// Cách làm: ams cho hướng thế giới của từng khớp (fk). Ở tư thế nghỉ ams, mọi khớp có hướng = đơn vị
// (đứng thẳng, tay buông, lòng bàn tay quay ra sau, nhìn +Z). Ta đưa xương Mixamo về đúng tư thế nghỉ đó
// một lần (M), rồi mỗi frame: hướng thế giới xương = hướng ams × M. Sau đó IK hai đoạn cho chân/tay
// để cổ chân, cổ tay rơi đúng toạ độ ams (giữ khoá chân và điểm chạm của đòn đánh).
import * as THREE from 'three';

const V3 = THREE.Vector3, QT = THREE.Quaternion;
const AMS_LEG = 0.88;      // hông → cổ chân trong ams
const AMS_ANKLE = 0.06;    // cổ chân cách sàn khi đứng

export const boneKey = n => n.replace(/^.*?mixamorig\d*[:_]?/i, '').replace(/[^A-Za-z0-9]/g, '');
const qa = a => new QT(a[0], a[1], a[2], a[3]);
const va = a => new V3(a[0], a[1], a[2]);

function worldQ(o) { return o.getWorldQuaternion(new QT()); }
function worldP(o) { return o.getWorldPosition(new V3()); }
function setWorldQ(bone, W) {
  const pw = worldQ(bone.parent).invert();
  bone.quaternion.copy(pw.multiply(W));
  bone.updateMatrixWorld(true);
}
// Xoay sao cho cặp (p, s) trùng cặp (P, S). p, P là trục chính; s, S chỉ định hướng xoắn.
function frameRotation(p, s, P, S) {
  const basis = (a, b) => {
    const x = a.clone().normalize();
    const z = new V3().crossVectors(x, b).normalize();
    const y = new V3().crossVectors(z, x);
    return new THREE.Matrix4().makeBasis(x, y, z);
  };
  const m = basis(P, S).multiply(basis(p, s).transpose());
  return new QT().setFromRotationMatrix(m);
}
const ortho = (v, axis) => v.clone().addScaledVector(axis, -v.dot(axis) / axis.lengthSq()).normalize();

/**
 * Chuẩn bị một nhân vật Mixamo để nhận chuyển động ams.
 * @param {THREE.Object3D} model  scene của glb/fbx (chưa scale, chưa xoay)
 * @param {object} opts  amsRig: mảng RIG của core.js ams ([tên, cha, offset]);
 *   matchProportions (mặc định true): dời từng khớp Mixamo về đúng vị trí khớp ams ở tư thế nghỉ,
 *   để đầu, vai, khuỷu, cổ tay, háng, gối, cổ chân trùng khớp ams (lưới sẽ co giãn theo).
 */
export function createRig(model, opts = {}) {
  const wrap = new THREE.Group();
  wrap.add(model);
  const bones = {};
  let skinned = null;
  model.traverse(o => {
    if (o.isBone) { const k = boneKey(o.name); if (!bones[k]) bones[k] = o; }
    if (o.isSkinnedMesh) { skinned ??= o; o.frustumCulled = false; }
  });
  const need = ['Hips', 'Spine', 'Neck', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'];
  const missing = need.filter(k => !bones[k]);
  if (missing.length) throw new Error('Không phải khung xương Mixamo, thiếu: ' + missing.join(', '));
  // Về đúng bind pose (thường là T-pose) trước khi đo.
  model.traverse(o => { if (o.isSkinnedMesh) o.skeleton.pose(); });
  wrap.updateMatrixWorld(true);

  const B = k => bones[k];
  const chest = B('Spine1') ? 'Spine1' : 'Spine';
  const sides = [['L', 'Left'], ['R', 'Right']];
  const map = [['hips', 'Hips'], ['spine', 'Spine'], ...(chest !== 'Spine' ? [['chest', chest]] : []), ['neck', 'Neck'], ['head', 'Head']];
  for (const [s, S] of sides) {
    if (B(S + 'Shoulder')) map.push([s + '_clavicle', S + 'Shoulder']);
    map.push([s + '_shoulder', S + 'Arm'], [s + '_forearm', S + 'ForeArm'], [s + '_wrist', S + 'Hand'],
      [s + '_hip', S + 'UpLeg'], [s + '_knee', S + 'Leg'], [s + '_ankle', S + 'Foot']);
    if (B(S + 'ToeBase')) map.push([s + '_toe2_0', S + 'ToeBase']);
  }

  // ---- Đo ở bind pose ----
  const bindWorld = new Map();
  for (const [, k] of map) bindWorld.set(k, worldQ(B(k)));
  const handTip = S => B(S + 'HandMiddle1') || B(S + 'HandIndex1');
  // Hướng lòng bàn tay ở bind: T-pose / A-pose của Mixamo có lòng bàn tay úp xuống (-Y).
  const palmLocal = {}, fwdLocal = {}, upLocal = {};
  for (const [, S] of sides) {
    for (const k of [S + 'Arm', S + 'ForeArm', S + 'Hand']) {
      const b = B(k), child = k.endsWith('Hand') ? handTip(S) : B(k.endsWith('Arm') && !k.endsWith('ForeArm') ? S + 'ForeArm' : S + 'Hand');
      const dir = child ? worldP(child).sub(worldP(b)) : new V3(S === 'Left' ? 1 : -1, 0, 0);
      const palm = ortho(new V3(0, -1, 0), dir.normalize());
      palmLocal[k] = palm.applyQuaternion(worldQ(b).invert());
    }
    for (const k of [S + 'UpLeg', S + 'Leg']) fwdLocal[k] = new V3(0, 0, 1).applyQuaternion(worldQ(B(k)).invert());
    // Bắp tay: giữ trục gập khuỷu tự nhiên (hướng lên ở T-pose → hướng ra ngoài khi tay buông).
    { const b = B(S + 'Arm'), dir = worldP(B(S + 'ForeArm')).sub(worldP(b)).normalize();
      upLocal[S + 'Arm'] = ortho(new V3(0, 1, 0), dir).applyQuaternion(worldQ(b).invert()); }
  }

  // ---- Đưa về tư thế nghỉ của ams ----
  const DOWN = new V3(0, -1, 0), BACK = new V3(0, 0, -1), FWD = new V3(0, 0, 1);
  const alignTo = (k, childBone, sLocal, P, S) => {
    const b = B(k); if (!b || !childBone) return;
    const W = worldQ(b), p = worldP(childBone).sub(worldP(b)), s = sLocal.clone().applyQuaternion(W);
    setWorldQ(b, frameRotation(p, s, P, S).multiply(W));
  };
  for (const [, S] of sides) {
    // bắp tay không xoắn (trục khuỷu = trục X của ams); cẳng tay và bàn tay mang phần úp lòng bàn tay ra sau
    alignTo(S + 'Arm', B(S + 'ForeArm'), upLocal[S + 'Arm'], DOWN, new V3(S === 'Left' ? 1 : -1, 0, 0));
    alignTo(S + 'ForeArm', B(S + 'Hand'), palmLocal[S + 'ForeArm'], DOWN, BACK);
    alignTo(S + 'Hand', handTip(S), palmLocal[S + 'Hand'], DOWN, BACK);
    alignTo(S + 'UpLeg', B(S + 'Leg'), fwdLocal[S + 'UpLeg'], DOWN, FWD);
    alignTo(S + 'Leg', B(S + 'Foot'), fwdLocal[S + 'Leg'], DOWN, FWD);
    setWorldQ(B(S + 'Foot'), bindWorld.get(S + 'Foot'));            // bàn chân giữ phẳng như bind
    if (B(S + 'ToeBase')) setWorldQ(B(S + 'ToeBase'), bindWorld.get(S + 'ToeBase'));
  }
  wrap.updateMatrixWorld(true);

  // ---- Lưu tư thế nghỉ đã căn ----
  const allBones = [];
  model.traverse(o => { if (o.isBone) allBones.push(o); });
  const rest = new Map(allBones.map(b => [b, { q: b.quaternion.clone(), p: b.position.clone() }]));
  const order = b => { let d = 0; for (let o = b; o; o = o.parent) d++; return d; };
  const mapped = map.map(([ams, k]) => ({ ams, bone: B(k), key: k, M: worldQ(B(k)) }))
    .sort((a, b) => order(a.bone) - order(b.bone));

  // Ngón tay: gập quanh trục vuông góc với ngón, hướng về lòng bàn tay (ở tư thế nghỉ lòng tay nhìn -Z).
  // Ngón cái: gập chéo qua lòng bàn tay (hướng về đốt giữa ngón trỏ/giữa), và đốt gốc có thêm động tác
  // "áp" (opposition) xoay quanh trục dọc bàn tay về phía lòng tay — dùng giá trị Z của finger0 trong ams.
  const fingers = [];
  const FN = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
  for (const [s, S] of sides) FN.forEach((name, f) => {
    const thumb = name === 'Thumb';
    const palmTarget = (() => {
      const a = B(`${S}HandIndex2`) || B(`${S}HandIndex1`), m = B(`${S}HandMiddle2`) || B(`${S}HandMiddle1`);
      if (!a || !m) return null;
      const handLen = worldP(a).distanceTo(worldP(B(S + 'Hand')));
      return worldP(a).add(worldP(m)).multiplyScalar(.5).addScaledVector(BACK, handLen * .25);
    })();
    for (let seg = 0; seg < 3; seg++) {
      const b = B(`${S}Hand${name}${seg + 1}`), c = B(`${S}Hand${name}${seg + 2}`);
      if (!b) continue;
      const dir = c ? worldP(c).sub(worldP(b)).normalize() : DOWN.clone();
      let axisW;
      if (thumb && palmTarget) {
        const toPalm = palmTarget.clone().sub(worldP(b)).normalize();
        axisW = new V3().crossVectors(dir, toPalm);
        if (axisW.lengthSq() < 1e-6) axisW = new V3().crossVectors(dir, BACK);
      } else axisW = new V3().crossVectors(dir, BACK);
      if (axisW.lengthSq() < 1e-6) continue;
      axisW.normalize();
      const inv = worldQ(b).invert();
      // xoè: quanh pháp tuyến lòng bàn tay; xoắn: quanh trục ngón. Đổi dấu tay phải để hai tay đối xứng.
      const mirror = S === 'Right' ? -1 : 1;
      const entry = { bone: b, ams: `${s}_finger${f}_${seg}`, axis: axisW.clone().applyQuaternion(inv),
        spread: BACK.clone().multiplyScalar(mirror).applyQuaternion(inv), twist: dir.clone().multiplyScalar(mirror).applyQuaternion(inv) };
      if (thumb && seg === 0 && c) {
        // trục áp = trục dọc bàn tay; chọn chiều sao cho đầu ngón cái đi về phía lòng tay (-Z)
        const hand = B(S + 'Hand'), long = handTip(S) ? worldP(handTip(S)).sub(worldP(hand)).normalize() : DOWN.clone();
        const tip = worldP(c).sub(worldP(b));
        const test = tip.clone().applyAxisAngle(long, .3);
        const sign = test.z < tip.z ? 1 : -1;
        entry.oppAxis = long.multiplyScalar(sign).applyQuaternion(worldQ(b).invert());
      }
      fingers.push(entry);
    }
  });

  // ---- Tỉ lệ và độ cao ----
  const len = (a, b) => worldP(B(a)).distanceTo(worldP(B(b)));
  const legLen = (len('LeftUpLeg', 'LeftLeg') + len('LeftLeg', 'LeftFoot') + len('RightUpLeg', 'RightLeg') + len('RightLeg', 'RightFoot')) / 2;
  const scale = AMS_LEG / legLen;
  const box = new THREE.Box3().setFromObject(model, true);
  const floorY = Number.isFinite(box.min.y) ? box.min.y : 0;
  const ankleY = (worldP(B('LeftFoot')).y + worldP(B('RightFoot')).y) / 2 - floorY;
  const lift = ankleY * scale - AMS_ANKLE;                      // bù độ cao cổ chân khác ams
  const midUp = worldP(B('LeftUpLeg')).add(worldP(B('RightUpLeg'))).multiplyScalar(.5);
  const hipsOffset = worldP(B('Hips')).sub(midUp).multiplyScalar(scale);   // hông Mixamo so với khớp háng
  const height = (box.max.y - floorY) * scale;
  wrap.scale.setScalar(scale);
  wrap.updateMatrixWorld(true);

  // ---- Khớp tỉ lệ ams: đặt mỗi khớp Mixamo đúng vị trí khớp ams ở tư thế nghỉ ----
  let matched = false;
  if (opts.amsRig && opts.matchProportions !== false) {
    const P = {};
    for (const [n, par, off] of opts.amsRig) P[n] = par ? P[par].clone().add(va(off)) : va(off);
    // Đặt một xương tới vị trí thế giới mong muốn (giữ nguyên hướng).
    const place = (bone, pos) => { if (!bone) return; bone.parent.updateWorldMatrix(true, false); bone.position.copy(bone.parent.worldToLocal(pos.clone())); bone.updateMatrixWorld(true); };
    const at = k => B(k) && worldP(B(k));
    // 1) Hông: giữ khoảng cách tự nhiên của Mixamo từ khớp háng lên xương Hips (tránh bóp méo xương chậu).
    const nat = {}; for (const k of ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'LeftUpLeg', 'RightUpLeg']) if (B(k)) nat[k] = worldP(B(k));
    const natMid = nat.LeftUpLeg.clone().add(nat.RightUpLeg).multiplyScalar(.5);
    const amsMid = P.L_hip.clone().add(P.R_hip).multiplyScalar(.5);
    place(B('Hips'), amsMid.clone().add(nat.Hips.clone().sub(natMid)));
    // 2) Háng, gối, cổ chân đúng ams (cổ chân cao thêm `lift` để đế giày chạm sàn).
    for (const [s, S] of sides) { place(B(S + 'UpLeg'), P[s + '_hip']); place(B(S + 'Leg'), P[s + '_knee']); place(B(S + 'Foot'), P[s + '_ankle'].clone().add(new V3(0, lift, 0))); }
    // 3) Cột sống: cổ về đúng ams, các đốt giữa giãn đều theo tỉ lệ tự nhiên (không dồn một chỗ).
    place(B('Spine'), P.spine);
    // Spine1 trùng khớp ngực ams (điểm xoay phải trùng thì đầu/vai mới bám đúng khi gập người);
    // Spine2 nằm giữa ngực và cổ theo tỉ lệ tự nhiên của model.
    if (chest !== 'Spine') place(B(chest), P.chest);
    if (B('Spine2') && chest === 'Spine1') {
      const f = nat.Spine2.clone().sub(nat.Spine1).length() / Math.max(1e-6, nat.Neck.clone().sub(nat.Spine1).length());
      place(B('Spine2'), P.chest.clone().lerp(P.neck, f));
    }
    place(B('Neck'), P.neck);
    place(B('Head'), P.head);
    // 4) Tay: vai, khuỷu, cổ tay đúng ams (xương đòn giữ chỗ tự nhiên trên ngực).
    for (const [s, S] of sides) { place(B(S + 'Arm'), P[s + '_shoulder']); place(B(S + 'ForeArm'), P[s + '_elbow']); place(B(S + 'Hand'), P[s + '_wrist']); }
    for (const b of allBones) rest.get(b).p.copy(b.position);
    hipsOffset.copy(worldP(B('Hips')).sub(P.hips));   // Hips so với khớp hông ams, theo khung nghỉ
    matched = true;
  }

  const limbs = sides.flatMap(([s, S]) => [
    { kind: 'leg', a: B(S + 'UpLeg'), b: B(S + 'Leg'), c: B(S + 'Foot'), end: s + '_ankle' },
    { kind: 'arm', a: B(S + 'Arm'), b: B(S + 'ForeArm'), c: B(S + 'Hand'), end: s + '_wrist' },
  ]);
  const endMap = new Map(mapped.map(m => [m.bone, m]));

  return { wrap, model, bones, skinned, mapped, fingers, rest, scale, lift, hipsOffset, height, limbs, endMap, matched };
}

const _q = new QT(), _q2 = new QT(), _v = new V3();
function twoBone(a, b, c, target) {
  const A = worldP(a), Bp = worldP(b), C = worldP(c);
  const l1 = A.distanceTo(Bp), l2 = Bp.distanceTo(C);
  const toT = target.clone().sub(A), dist = toT.length();
  if (dist < 1e-6 || l1 < 1e-6 || l2 < 1e-6) return;
  const u = toT.divideScalar(dist);
  const d = THREE.MathUtils.clamp(dist, Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4);
  const pole = Bp.clone().sub(A); pole.addScaledVector(u, -pole.dot(u));
  if (pole.lengthSq() < 1e-10) return;
  pole.normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const Bd = A.clone().addScaledVector(u, along).addScaledVector(pole, h), Cd = A.clone().addScaledVector(u, d);
  const turn = (bone, from, to) => {
    _q.setFromUnitVectors(from.normalize(), to.normalize());
    setWorldQ(bone, _q2.copy(_q).multiply(worldQ(bone)));
  };
  turn(a, Bp.clone().sub(A), Bd.clone().sub(A));
  const B2 = worldP(b), C2 = worldP(c);
  turn(b, C2.sub(B2), Cd.sub(B2));
}

// Xương ForeArm của Mixamo bắt đầu ngay tại khuỷu. Nếu nó nhận cả độ xoắn (khuỷu Y + cẳng tay) thì nếp khuỷu
// xoay theo mỗi lần lật cổ tay, mặt trong / mặt ngoài khuỷu đổi chỗ. Nên: hướng nếp khuỷu = vai × gập X của khuỷu
// (bản lề), còn độ xoắn chỉ nhận một phần ở xương cẳng tay; phần còn lại nằm ở bàn tay (Hand lấy hướng cổ tay ams).
const FOREARM_TWIST = 0.35;
const _e = new THREE.Euler();
function forearmQ(w, s, local) {
  const sh = w.q[s + '_shoulder'], fq = w.q[s + '_forearm'], el = local(s + '_elbow');
  if (!sh || !Array.isArray(el)) return qa(fq);
  const crease = qa(sh).multiply(new QT().setFromEuler(_e.set(el[0] * Math.PI / 180, 0, 0)));
  const twist = crease.clone().invert().multiply(qa(fq));          // phần xoắn + nghiêng còn lại so với bản lề
  return crease.multiply(new QT().slerp(twist, FOREARM_TWIST));
}

/**
 * Đặt tư thế cho nhân vật từ kết quả fk của ams.
 * w = { pos: {khớp: [x,y,z]}, q: {khớp: [x,y,z,w]} } (toạ độ thế giới, đã gồm khoá chân).
 * fingerCurl(tênKhớp) → [x, y, z] (độ) của khớp ngón tay ams, hoặc chỉ số gập X.
 * opts.ikLegs / opts.ikArms: kéo cổ chân / cổ tay về đúng toạ độ ams.
 */
export function applyPose(rig, w, fingerCurl, opts = {}) {
  for (const [b, r] of rig.rest) { b.quaternion.copy(r.q); b.position.copy(r.p); }
  rig.wrap.updateMatrixWorld(true);

  const lift = new V3(0, rig.lift, 0);
  // Hông: đặt sao cho khớp háng Mixamo trùng khớp háng ams.
  const hips = rig.bones.Hips;
  const target = va(w.pos.hips).add(rig.hipsOffset.clone().applyQuaternion(qa(w.q.hips)));
  if (!rig.matched) target.add(lift);
  hips.parent.updateWorldMatrix(true, false);
  hips.position.copy(hips.parent.worldToLocal(target));

  for (const m of rig.mapped) {
    const q = w.q[m.ams]; if (!q) continue;
    const fa = /^([LR])_forearm$/.exec(m.ams);
    if (fa) { setWorldQ(m.bone, forearmQ(w, fa[1], fingerCurl).multiply(m.M)); continue; }
    setWorldQ(m.bone, qa(q).multiply(m.M));
  }
  for (const f of rig.fingers) {
    const r = fingerCurl(f.ams); if (!r) continue;
    const num = typeof r === 'number', curl = num ? r : r[0], tw = num ? 0 : r[1] || 0, z = num ? 0 : r[2] || 0, R = Math.PI / 180;
    if (f.oppAxis) { if (z) f.bone.quaternion.multiply(_q.setFromAxisAngle(f.oppAxis, Math.abs(z) * R)); }   // ngón cái: Z = áp vào lòng tay
    else if (z && f.spread) f.bone.quaternion.multiply(_q.setFromAxisAngle(f.spread, z * R));              // ngón khác: Z = xoè
    if (tw && f.twist) f.bone.quaternion.multiply(_q.setFromAxisAngle(f.twist, tw * R));
    if (curl) f.bone.quaternion.multiply(_q.setFromAxisAngle(f.axis, curl * R));
  }
  rig.wrap.updateMatrixWorld(true);

  for (const L of rig.limbs) {
    if (L.kind === 'leg' ? opts.ikLegs === false : opts.ikArms === false) continue;
    if (rig.matched && L.kind === 'leg') continue;   // đã khớp tỉ lệ: FK chân đã đúng, IK chỉ làm lệch gối
    const endM = rig.endMap.get(L.c);
    const t = va(w.pos[L.end]); if (L.kind === 'leg' || !rig.matched) t.add(lift);
    twoBone(L.a, L.b, L.c, t);
    if (endM) setWorldQ(L.c, qa(w.q[endM.ams]).multiply(endM.M));   // giữ hướng bàn chân/bàn tay
  }
}
