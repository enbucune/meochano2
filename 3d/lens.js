// Hiệu ứng ống kính cho camera quay: xoá phông (DOF) và mờ chuyển động (motion blur) theo màn trập.
// Viết bằng GLSL cho WebGLRenderer r160 (TSL cần WebGPURenderer bản mới nên chưa dùng được ở đây).
//
// DOF: vòng nhoè (CoC) tính theo quang học thật từ tiêu cự (mm, đã có key), khẩu độ f/ và khoảng lấy nét
// (= khoảng cách từ camera tới điểm nhìn, cũng đã có key). Cảm biến full-frame cao 24mm như lensToFov.
// Motion blur: render nhiều mẫu thời gian trong khoảng màn trập rồi lấy trung bình, nên cả nhân vật
// lẫn camera đều nhoè đúng như máy quay phim. Ảnh trộn ở dạng HDR tuyến tính rồi mới tone map.
import * as THREE from 'three';

const SENSOR_H = 24; // mm, khớp với lensToFov trong core.js

const quadVS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// Bokeh một lượt (Dennis Gustafsson): lấy mẫu theo xoắn ốc vàng, mỗi mẫu tự so vòng nhoè của nó.
const dofFS = `
#include <packing>
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 texel;
uniform float cameraNear, cameraFar;
uniform float focusMM, focalMM, fstop, pxPerMM, maxBlur, weight;
varying vec2 vUv;
#define GOLDEN 2.39996323
#define RAD_SCALE 1.2
float viewZ(vec2 uv){ return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, cameraNear, cameraFar) * 1000.0; }
float cocPx(float z){
  float f = focalMM, S = max(focusMM, f * 1.01);
  float c = (f * f / fstop) * abs(z - S) / (z * (S - f));   // đường kính vòng nhoè trên cảm biến (mm)
  return min(c * pxPerMM * 0.5, maxBlur);                    // bán kính theo pixel
}
void main(){
  float cz = viewZ(vUv), cs = cocPx(cz);
  vec3 col = texture2D(tColor, vUv).rgb;
  if (maxBlur > 0.5) {
    float tot = 1.0, r = RAD_SCALE, ang = 0.0;
    for (int i = 0; i < 400; i++) {
      if (r >= maxBlur) break;
      vec2 tc = vUv + vec2(cos(ang), sin(ang)) * texel * r;
      vec3 sc = texture2D(tColor, tc).rgb;
      float sz = viewZ(tc), ss = cocPx(sz);
      if (sz > cz) ss = clamp(ss, 0.0, cs * 2.0);              // nền phía sau không loang đè lên vật nét phía trước
      float m = smoothstep(r - 0.5, r + 0.5, ss);
      col += mix(col / tot, sc, m); tot += 1.0;
      r += RAD_SCALE / r; ang += GOLDEN;
    }
    col /= tot;
  }
  gl_FragColor = vec4(col * weight, weight);
}`;

// Ảnh HDR đã trộn → tone map + chuyển màu ra màn hình theo cài đặt hiện tại của renderer.
const outFS = `
uniform sampler2D tAccum;
varying vec2 vUv;
void main(){
  vec4 a = texture2D(tAccum, vUv);
  gl_FragColor = vec4(a.rgb / max(a.a, 1e-4), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class LensFX {
  constructor(renderer) {
    this.renderer = renderer;
    const opt = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true };
    this.sceneRT = new THREE.WebGLRenderTarget(1, 1, opt);
    this.sceneRT.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.accumRT = new THREE.WebGLRenderTarget(1, 1, { ...opt, depthBuffer: false });
    this.dofMat = new THREE.ShaderMaterial({
      vertexShader: quadVS, fragmentShader: dofFS, depthTest: false, depthWrite: false, toneMapped: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: {
        tColor: { value: this.sceneRT.texture }, tDepth: { value: this.sceneRT.depthTexture }, texel: { value: new THREE.Vector2() },
        cameraNear: { value: .1 }, cameraFar: { value: 100 }, focusMM: { value: 3000 }, focalMM: { value: 35 }, fstop: { value: 2.8 },
        pxPerMM: { value: 45 }, maxBlur: { value: 0 }, weight: { value: 1 },
      },
    });
    this.outMat = new THREE.ShaderMaterial({ vertexShader: quadVS, fragmentShader: outFS, depthTest: false, depthWrite: false, uniforms: { tAccum: { value: this.accumRT.texture } } });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.dofMat); this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene(); this.quadScene.add(this.quad);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.size = new THREE.Vector2();
  }

  fit() {
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    if (!s.equals(this.size)) { this.size.copy(s); this.sceneRT.setSize(s.x, s.y); this.accumRT.setSize(s.x, s.y); }
    return s;
  }

  // samples: danh sách hàm, mỗi hàm đặt cảnh + camera về một thời điểm trong màn trập.
  // dof: null (tắt) hoặc { focus: mét, focal: mm, fstop }.
  render(scene, camera, samples, dof) {
    const r = this.renderer, s = this.fit(), u = this.dofMat.uniforms;
    const oldClear = r.getClearColor(new THREE.Color()), oldAlpha = r.getClearAlpha(), oldAuto = r.autoClear;
    r.autoClear = false;   // tự xoá từng đích, để các mẫu cộng dồn vào accumRT
    try { this._render(scene, camera, samples, dof, s, u, oldClear, oldAlpha); }
    finally { r.autoClear = oldAuto; r.setClearColor(oldClear, oldAlpha); }
  }

  _render(scene, camera, samples, dof, s, u, oldClear, oldAlpha) {
    const r = this.renderer;
    r.setRenderTarget(this.accumRT); r.setClearColor(0x000000, 0); r.clear(true, false, false);
    const w = 1 / samples.length;
    for (const place of samples) {
      dof = place() ?? dof;   // mỗi mẫu có thể trả về thông số ống kính của chính thời điểm đó
      r.setRenderTarget(this.sceneRT); r.setClearColor(oldClear, oldAlpha); r.clear(); r.render(scene, camera);
      u.texel.value.set(1 / s.x, 1 / s.y); u.cameraNear.value = camera.near; u.cameraFar.value = camera.far; u.weight.value = w;
      if (dof) {
        u.focusMM.value = dof.focus * 1000; u.focalMM.value = dof.focal; u.fstop.value = dof.fstop;
        u.pxPerMM.value = s.y / SENSOR_H; u.maxBlur.value = Math.round(s.y * .014);
      } else u.maxBlur.value = 0;
      this.quad.material = this.dofMat; r.setRenderTarget(this.accumRT); r.render(this.quadScene, this.quadCam);
    }
    this.quad.material = this.outMat; r.setRenderTarget(null); r.render(this.quadScene, this.quadCam);
  }
}
