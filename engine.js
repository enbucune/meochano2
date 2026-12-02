import * as T from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
import {TransformControls} from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/controls/TransformControls.js';
import {APP_VERSION,HAND_PRESETS,presetAngles,presetChannels,isPresetTrack,fingerJoints,sample,migrate,validate,optimize,stringifyProject,actorTracks,footLock,fullReport,RIG,objectName,easeValue,attachAt,fk,evalPose,V,propTransform,jointLimit,cameraLens,lensToFov,DEFAULT_LENS} from './core.js?v=0.25';
import {makeBVH,makeGLB,makeFlowPack,zipStore,poseKeypoints,drawOpenPose,cameraAt,frameTimes} from './exporters.js?v=0.25';
import {POSES,MOTIONS,listMotions,applyPose,mirrorPose,applyMotion,extractClip,moveKeys,scaleRange,deleteFrames,addNote,makePrompt,runCommands,catalog,inspect,bakeProject,addObject,removeObject,duplicateObject,makeAiBrief,stringifyBrief,grabObject,releaseObject,dropObject,snapToHand,propHolds,HOLD_JOINTS,newLibrary,normLibrary,libPut,mergeLibrary,capturePose,useLibMotion,PROP_SHAPES} from './library.js?v=0.25.1';
const $=id=>document.getElementById(id), rad=Math.PI/180;
const scene=new T.Scene();scene.background=new T.Color(0x182332);const grid=new T.GridHelper(12,24);scene.add(grid);const renderer=new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});renderer.setPixelRatio(1);$('view').append(renderer.domElement);const camera=new T.PerspectiveCamera(42,1,.05,100);
const sphere=new T.SphereGeometry(1,14,10), cylinder=new T.CylinderGeometry(1,1,1,10), cube=new T.BoxGeometry(1,1,1);let project, actors=[], props=[], time=0, playing=false, az=0, recording=false;
function mesh(geo,mat,parent,x,y,z,sx,sy,sz){let m=new T.Mesh(geo,mat);m.position.set(x,y,z);m.scale.set(sx,sy,sz);parent.add(m);return m}
function actor(spec){let root=new T.Group();scene.add(root);root.position.fromArray(spec.position);root.rotation.y=(spec.yaw||0)*rad;let joints={},mat=new T.MeshBasicMaterial({color:spec.color});
 // Subtle alternating tints keep the character identity while distinguishing adjacent digits.
 const digitMats=new Map(), jointMat=new T.MeshBasicMaterial({color:mat.color.clone().lerp(new T.Color(0xffffff),.18)});
 function digitMat(n){let m=n.match(/^[LR]_(finger|toe)(\d+)_\d+$/);if(!m)return null;let key=Number(m[2])%2;if(!digitMats.has(key))digitMats.set(key,new T.MeshBasicMaterial({color:key?mat.color.clone().multiplyScalar(.53):mat.color.clone().lerp(new T.Color(0xffffff),.32)}));return digitMats.get(key)}
 function j(n,p,x,y,z,r=.035){let g=new T.Group();g.position.set(x,y,z);p.add(g);joints[n]=g;let dm=digitMat(n);let ball=mesh(sphere,dm||jointMat,g,0,0,0,r,r,r);ball.userData.joint=n;if(p!==root&&!/_(finger|toe)\d+_0$/.test(n)){let v=new T.Vector3(x,y,z),l=v.length();if(l>0){let b=mesh(cylinder,dm||mat,p,x/2,y/2,z/2,r*.7,l,r*.7);b.userData.joint=n;b.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),v.normalize())}}return g}let h=j('hips',root,0,.94,0),s=j('spine',h,0,.2,0),c=j('chest',s,0,.23,0),n=j('neck',c,0,.19,0),head=j('head',n,0,.12,0);mesh(sphere,mat,head,0,.06,0,.11,.14,.10);mesh(cube,mat,c,0,-.08,0,.32,.25,.15);for(let side of ['L','R']){let k=side==='L'?1:-1,cl=j(side+'_clavicle',c,k*.12,.08,0),sh=j(side+'_shoulder',cl,k*.08,0,0),el=j(side+'_elbow',sh,0,-.29,0),fo=j(side+'_forearm',el,0,-.13,0),wr=j(side+'_wrist',fo,0,-.13,0);mesh(cube,mat,wr,0,-.045,0,.09,.10,.035);for(let f=0;f<5;f++){let p=wr;for(let b=0;b<3;b++)p=j(`${side}_finger${f}_${b}`,p,b===0?(f-2)*.019:0,b===0?-.09:-.025,0,.009)}let th=j(side+'_hip',h,k*.11,0,0),kn=j(side+'_knee',th,0,-.44,0),ft=j(side+'_ankle',kn,0,-.44,0);mesh(cube,mat,ft,0,-.025,.07,.11,.06,.19);for(let f=0;f<5;f++){let p=ft;for(let b=0;b<2;b++)p=j(`${side}_toe${f}_${b}`,p,b===0?(f-2)*.02:0,0,b===0?.16:.025,.009)}}return {root,joints,spec}}

// Screen-space object contours: shared mask pass (no added pickable geometry).
const outlinePalette=['#48ddff','#ff9d55','#84ed83','#bf9aff','#ff83c8','#a5c9ff','#f2ed78','#63e7bd','#ffb7a0','#a6a8ff','#d7ec9f','#eb9aff'];
const outlineColor=i=>outlinePalette[i%outlinePalette.length];
const colorRT=new T.WebGLRenderTarget(1,1,{minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false,colorSpace:T.SRGBColorSpace});
const maskRT=new T.WebGLRenderTarget(1,1,{minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false});
const maskMaterials=new Map(), maskBackground=new T.Color(0x000000);
let outlineEntries=[], edgeEntries=[];
function maskMaterial(id,flag){let key=id+':'+flag;if(!maskMaterials.has(key))maskMaterials.set(key,new T.ShaderMaterial({uniforms:{code:{value:new T.Vector3((id%256)/255,Math.floor(id/256)/255,flag/255)}},vertexShader:'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',fragmentShader:'uniform vec3 code; void main(){gl_FragColor=vec4(code,1.0);}',toneMapped:false}));return maskMaterials.get(key)}
const quadScene=new T.Scene(), quadCamera=new T.OrthographicCamera(-1,1,1,-1,0,1);
const glPalette=outlinePalette.map((hex,i)=>{let c=new T.Color(hex);return `if(n==${i}.0)return vec3(${c.r.toFixed(6)},${c.g.toFixed(6)},${c.b.toFixed(6)});`}).join('\n');
const outlineFX=new T.ShaderMaterial({depthTest:false,depthWrite:false,toneMapped:false,uniforms:{base:{value:colorRT.texture},mask:{value:maskRT.texture},pixel:{value:new T.Vector2(1,1)},showEdges:{value:1},showParts:{value:1}},vertexShader:'varying vec2 vUV; void main(){vUV=uv; gl_Position=vec4(position.xy,0.0,1.0);}',fragmentShader:`
 varying vec2 vUV; uniform sampler2D base,mask; uniform vec2 pixel; uniform float showEdges; uniform float showParts;
 vec3 readMask(vec2 uv){return floor(texture2D(mask,uv).rgb*255.0+0.5);}
 float ident(vec3 v){return v.g;}
 vec3 accent(float id){float n=mod(id-1.0,${outlinePalette.length}.0); ${glPalette} return vec3(1.0);}
 void main(){vec3 c=readMask(vUV);float id=ident(c);vec3 candidate=c;bool edge=false;bool partEdge=false;bool selectionEdge=false;float flag=0.0;
 // Object ID (green) separates silhouettes. Part ID (red) separates visible joints and phalanges.
 // Draw internal edges one-sided so a 2px finger is not entirely swallowed by outlines.
 for(int y=-2;y<=2;y++){for(int x=-2;x<=2;x++){if(x==0&&y==0)continue;vec3 n=readMask(vUV+vec2(float(x),float(y))*pixel);float ni=ident(n);
 bool different=abs(id-ni)>0.5;bool jointDifferent=abs(c.b-n.b)>0.5;
 if(abs(x)<=1 && abs(y)<=1){
   if(different){edge=true;if(id==0.0&&ni>0.0)candidate=n;}
   if(!different && id>0.0 && c.r>n.r && abs(x)+abs(y)==1)partEdge=true;
 }
 if((different||jointDifferent)&&max(c.b,n.b)>0.0){selectionEdge=true;flag=max(flag,max(c.b,n.b));}
 }}
 vec3 rgb=texture2D(base,vUV).rgb;
 if(partEdge && showParts>0.5)rgb=mix(rgb,vec3(.018,.027,.043),.88);
 // Outside silhouette only: do not paint over small fingers at their outer edges.
 if(edge && showEdges>0.5 && id==0.0 && ident(candidate)>0.0)rgb=candidate.r>=128.0?vec3(.018,.027,.043):accent(ident(candidate));
 if(edge && showEdges>0.5 && id>0.0 && !partEdge){
   // Retain the base color on the visible surface (including 1px-wide fingers).
   rgb=mix(rgb,accent(id),.13);
 }
 if(selectionEdge)rgb=flag>1.5?vec3(1.0,0.12,0.55):vec3(1.0,0.82,0.045);
 gl_FragColor=vec4(rgb,1.0);
 #include <colorspace_fragment>
 }`});
quadScene.add(new T.Mesh(new T.PlaneGeometry(2,2),outlineFX));
const boxEdges=new T.EdgesGeometry(cube);
function clearOutlines(){for(let e of edgeEntries){e.line.removeFromParent();e.line.material.dispose()}edgeEntries=[];outlineEntries=[];for(let m of maskMaterials.values())m.dispose();maskMaterials.clear()}
function initOutlines(){let id=0;for(let a of actors){let i=++id,part=0,digit=127;a.root.traverse(o=>{if(o.isMesh){let n=/_(finger|toe)\d+_\d+$/.test(o.userData.joint||'')?++digit:++part;outlineEntries.push({mesh:o,actor:a.spec.id,id:i*256+n,material:o.material})}})}props.forEach((o,index)=>{let i=++id;outlineEntries.push({mesh:o,index,id:i*256+1,material:o.material});let line=new T.LineSegments(boxEdges,new T.LineBasicMaterial({color:outlineColor(i-1),transparent:true,opacity:.8,depthTest:true,depthWrite:false}));line.raycast=()=>{};o.add(line);edgeEntries.push({line,index})});renderLegend()}
function renderLegend(){let el=$('legend');el.replaceChildren();let entries=[...actors.map((a,i)=>({label:a.spec.name?`${a.spec.id} · ${a.spec.name}`:a.spec.id,index:i,active:selected?.actor===a.spec.id})),...props.map((o,i)=>({label:objectName(project.objects[i],i),index:actors.length+i,active:selected?.kind==='object'&&selected.index===i}))];for(let e of entries){let row=document.createElement('div'),dot=document.createElement('span'),name=document.createElement('span');row.className='legendRow'+(e.active?' chosen':'');dot.className='swatch';dot.style.background=outlineColor(e.index);name.textContent=e.label;row.append(dot,name);el.append(row)}}
function renderOutlined(){let show=$('showOutlines').checked, parts=$('showParts').checked, active=recording?null:selected;for(let e of edgeEntries)e.line.visible=show;
 if(!show&&!parts&&!active){renderer.render(scene,camera);return;}
 renderer.setRenderTarget(colorRT);renderer.render(scene,camera);
 const prevBackground=scene.background;scene.background=maskBackground;grid.visible=false;for(let e of edgeEntries)e.line.visible=false;
 try{for(let e of outlineEntries){let actorSelected=active?.actor!=null&&e.actor===active.actor,objectSelected=active?.kind==='object'&&e.index===active.index;let flag=actorSelected||objectSelected?1:0;if(actorSelected&&active.kind==='joint'&&(e.mesh.userData.joint?e.mesh.userData.joint===active.name:e.mesh.parent===active.g))flag=2;e.mesh.material=maskMaterial(e.id,flag)}renderer.setRenderTarget(maskRT);renderer.render(scene,camera)}finally{for(let e of outlineEntries)e.mesh.material=e.material;for(let e of edgeEntries)e.line.visible=show;grid.visible=true;scene.background=prevBackground;renderer.setRenderTarget(null)}
 outlineFX.uniforms.showEdges.value=show?1:0;outlineFX.uniforms.showParts.value=parts?1:0;renderer.render(quadScene,quadCamera);
}

function load(p){if(!p||!Array.isArray(p.characters)||!Array.isArray(p.tracks)||!Number.isFinite(p.duration)||p.duration<=0||!Number.isFinite(p.fps)||p.fps<=0)throw Error('JSON không hợp lệ');p=migrate(p);let report=validate(p);if(report.errors.length){showReport(report);throw Error('JSON có '+report.errors.length+' lỗi · xem mục Kiểm tra dữ liệu')}clearOutlines();for(let a of actors){scene.remove(a.root);let mats=new Set();a.root.traverse(o=>{if(o.isMesh)mats.add(o.material)});mats.forEach(m=>m.dispose())}for(let o of props){scene.remove(o);o.material.dispose()}selected=null;draft.clear();camDraft=null;clipboard=null;$('pastePose').disabled=true;revision++;project=p;project.cameraKeys=(p.cameraKeys||[]).sort((a,b)=>a[0]-b[0]);$('duration').value=p.duration;$('time').step=1/p.fps;actors=p.characters.map(actor);props=(p.objects||[]).map(o=>mesh(cube,new T.MeshBasicMaterial({color:o.color||'#64748b'}),scene,...o.position,...o.size));initOutlines();$('time').max=p.duration;time=0;playing=false;$('selection').textContent='Camera';$('selection').classList.remove('selected');$('info').textContent=`${actors.length} nhân vật · ${actors.reduce((n,a)=>n+Object.keys(a.joints).length,0)} khớp\n${p.fps} FPS · ${p.duration}s · schema v${p.schemaVersion}`;showReport(report);refreshMarkers();invalidate();}
// v0.12: track -> node bindings are cached (rebuilt only when tracks/actors change).
let bindCache=null;
function bindings(){let tr=project.tracks;if(bindCache&&bindCache.tracks===tr&&bindCache.len===tr.length&&bindCache.actors===actors)return bindCache.list;let byId=new Map(actors.map(a=>[a.spec.id,a])),presets=[],list=[];
 for(let t of tr){let a=byId.get(t.actor);if(!a)continue;if(isPresetTrack(t)){presets.push({preset:t,a});continue}if(t.joint==='$root'){if(['x','y','z','yaw'].includes(t.axis))list.push({t,root:a.root,yaw:t.axis==='yaw'})}else{let g=a.joints[t.joint];if(g&&['x','y','z'].includes(t.axis))list.push({t,g})}}
 bindCache={tracks:tr,len:tr.length,actors,list:[...presets,...list]};return bindCache.list}
function poseTracks(t=time){for(let a of actors){a.root.position.fromArray(a.spec.position);a.root.rotation.set(0,(a.spec.yaw||0)*rad,0);for(let g of Object.values(a.joints))g.rotation.set(0,0,0);}for(let b of bindings()){if(b.preset){let ch=presetChannels(b.preset);for(let k in ch){let [j,ax]=k.split('.'),g=b.a.joints[j];if(g)g.rotation[ax]=sample(ch[k],t)*rad}}else if(b.root){if(b.yaw)b.root.rotation.y=sample(b.t.keys,t)*rad;else b.root.position[b.t.axis]=sample(b.t.keys,t)}else b.g.rotation[b.t.axis]=sample(b.t.keys,t)*rad}}
// v0.12: render on demand (idle = no GPU work), important on Mac M1 8GB.
let dirty=true;const invalidate=()=>{dirty=true};for(let ev of ['pointerdown','pointerup','input','change','keydown','keyup','wheel','click'])window.addEventListener(ev,invalidate,{capture:true,passive:true});window.addEventListener('pointermove',()=>{if(drag||gizmo?.object||dotDrag||railDrag)dirty=true},{passive:true});window.addEventListener('resize',invalidate);document.addEventListener('visibilitychange',invalidate);
// Camera xem (viewCam) tách khỏi camera quay (cameraKeys + camDraft): xoay xem thoải mái, phát/tua không bị kéo về,
// không bao giờ ghi keyframe. Bật "Camera quay" (phím 0) mới chỉnh góc máy thật.
let shotView=false, viewCam=null;
// Khoá bộ phận: giữ bàn chân / bàn tay đứng yên trong không gian khi chỉnh cả người (chỉ để chỉnh, không lưu vào JSON).
const pins=new Map(), pinGeo=new T.SphereGeometry(.05,16,12);
let selected=null, draft=new Map(), camDraft=null, history=[], future=[], clipboard=null, revision=0;
const canvas=renderer.domElement, ray=new T.Raycaster(), pointer=new T.Vector2();
let objCache=null;function objectTrack(i,axis){let tr=project.tracks;if(!objCache||objCache.tracks!==tr||objCache.len!==tr.length){let m=new Map();for(let t of tr)if(t.joint==='$root'&&t.actor.startsWith('@object:')&&!m.has(t.actor+'|'+t.axis))m.set(t.actor+'|'+t.axis,t);objCache={tracks:tr,len:tr.length,m}}return objCache.m.get('@object:'+i+'|'+axis)}
function applyDraft(){for(let [g,v] of draft){g.position.copy(v.p);g.rotation.copy(v.r);g.scale.copy(v.s)}}
function cameraState(t=time){let k=project.cameraKeys;return k.length?[...[1,2,3,5,6,7].map((i,j)=>sample(k.map(v=>[v[0],v[i]??[0,15,5,0,1,0][j],v[4]]),t)),cameraLens(k,t)]:[0,15,5,0,1,0,DEFAULT_LENS]}
function setLens(mm){let f=lensToFov(mm);if(Math.abs(camera.fov-f)>1e-5){camera.fov=f;camera.updateProjectionMatrix()}}
// Camera state: [azimuth°, elevation°, distance, targetX, targetY, targetZ].
// Free navigation changes both position and target; old camera keys remain compatible.
function cameraBasis(state){let a=state[0]*rad,e=state[1]*rad;return {back:[Math.sin(a)*Math.cos(e),Math.sin(e),Math.cos(a)*Math.cos(e)],right:[Math.cos(a),0,-Math.sin(a)],up:[-Math.sin(a)*Math.sin(e),Math.cos(e),-Math.cos(a)*Math.sin(e)]}}
function cameraPosition(state){return cameraBasis(state).back.map((v,i)=>state[i+3]+v*state[2])}
function translateCamera(state,vector,amount){for(let i=0;i<3;i++)state[i+3]+=vector[i]*amount;return state}
function turnCamera(state,dx,dy,free=false){let eye=free?cameraPosition(state):null;state[0]-=dx*.35;state[1]=Math.max(-89.5,Math.min(89.5,state[1]+dy*.35));if(eye){let {back}=cameraBasis(state);for(let i=0;i<3;i++)state[i+3]=eye[i]-back[i]*state[2]}return state}
function panCamera(state,dx,dy,height){let {right,up}=cameraBasis(state),speed=2*state[2]*Math.tan(camera.fov/2*rad)/Math.max(1,height);translateCamera(state,right,-dx*speed);translateCamera(state,up,dy*speed);return state}
function viewState(){return shotView||recording?(camDraft||cameraState()):(viewCam||(viewCam=cameraState().slice()))}
function cameraForEdit(){if(!shotView)return viewState();playing=false;if(selected&&$('tool').value==='camera')select(null);return camDraft||(camDraft=cameraState())}
function shotForEdit(){setShotView(true);return cameraForEdit()}
function setCam(st){if(shotView)camDraft=st;else viewCam=st}
function syncSteps(){$('stepMotion')?.classList.toggle('on',!shotView);$('stepCam')?.classList.toggle('on',shotView)}
function setShotView(on){on=!!on;if(shotView===on)return;shotView=on;syncSteps();if(project)refreshMarkers();{let sc=$('segScope');if(sc?.options.length){if(on)sc.value='@camera';else if(sc.value==='@camera')sc.value='all'}}if(on)playing=false;let b=$('shotViewBtn');if(b)b.classList.toggle('on',on);document.body.classList.toggle('shotview',on);$('status').textContent=on?'🎥 Đang nhìn qua camera quay · chỉnh góc máy sẽ lưu keyframe camera · 0 để về camera xem':'Camera xem · xoay thoải mái, không ghi keyframe · 0 để nhìn qua camera quay';invalidate()}
function evaluate(t=time){pose(t);props.forEach((o,i)=>{let spec=project.objects[i];o.position.fromArray(spec.position);o.rotation.set(0,0,0);o.scale.fromArray(spec.size);for(let axis of ['x','y','z'])for(let [prefix,field,m] of [['p','position',1],['r','rotation',rad],['s','scale',1]]){let tr=objectTrack(i,prefix+axis);if(tr)o[field][axis]=sample(tr.keys,t)*m}});}
// v0.13 foot lock: planted feet stay fixed; FK values are kept so K never bakes the IK result.
const fkRot=new Map();
function pose(t=time){poseTracks(t);fkRot.clear();for(let a of actors){let e=actorTracks(project,a.spec.id);if(!e.contacts.L&&!e.contacts.R)continue;let local={pos:a.root.position.toArray(),yaw:a.root.rotation.y/rad,rot:{}};for(let [n,g] of Object.entries(a.joints))local.rot[n]=[g.rotation.x/rad,g.rotation.y/rad,g.rotation.z/rad];let ch=footLock(project,a.spec.id,t,local);for(let j in ch){let g=a.joints[j];fkRot.set(g,g.rotation.clone());g.rotation.set(ch[j][0]*rad,ch[j][1]*rad,ch[j][2]*rad)}}}
function draw(){evaluate();applyDraft();applyPins();if(actors.map(a=>a.spec.id).join(',')!==pinsKey)renderPins();let state=viewState();camera.position.fromArray(cameraPosition(state));camera.lookAt(state[3],state[4],state[5]);setLens(state[6]);camera.updateMatrixWorld(true);(globalThis.__amsP3D?.on?globalThis.__amsP3D.render():renderOutlined());renderGuides();renderGizmo();$('time').value=time;$('clock').textContent=`${time.toFixed(2)}s / ${project.duration}s`;$('play').textContent=playing?'❚❚ Dừng':'▶ Phát'; $('cursor').style.left=(time/project.duration*100)+'%';updateActiveMarker();}
function resize(){let w=$('view').clientWidth,h=$('view').clientHeight;if(w<1||h<1)return;if(recordSize){renderer.setPixelRatio(1);renderer.setSize(recordSize[0],recordSize[1],false);w=recordSize[0];h=recordSize[1]}else{let ratio=$('detailResolution').checked?Math.max(1,Math.min(1.5,1920/w,1080/h)):1;renderer.setPixelRatio(ratio);renderer.setSize(w,h)}let size=renderer.getDrawingBufferSize(new T.Vector2());colorRT.setSize(size.x,size.y);maskRT.setSize(size.x,size.y);outlineFX.uniforms.pixel.value.set(1/size.x,1/size.y);camera.aspect=w/h;camera.updateProjectionMatrix();invalidate()}$('detailResolution').onchange=resize;new ResizeObserver(resize).observe($('view'));let last=0;function tick(now){requestAnimationFrame(tick);if(!project)return;let dt=Math.min(.1,(now-(last||now))/1000);last=now;if(!(playing||recording||held.size||dirty))return;dirty=false;navigateKeyboard(dt);if(playing){time+=dt*(recording?1:Number($('speed').value));if(!recording&&$('loopSel').checked){let ts=selTimes();if(ts.length>1&&time>=ts.at(-1))time=ts[0]}if(time>=project.duration){time=recording?project.duration:0;if(recording){playing=false;rec.stop()}}}draw()}requestAnimationFrame(tick);function save(blob,name){let a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}$('download').onclick=()=>{let {project:out,report}=optimize(project);save(new Blob([stringifyProject(out)],{type:'application/json'}),'project.json');$('status').textContent=`Đã xuất JSON tối ưu: ${report.keysBefore} → ${report.keysAfter} key, ${report.tracksBefore} → ${report.tracksAfter} track (chuyển động giữ nguyên)`};$('upload').onchange=async e=>{try{load(JSON.parse(await e.target.files[0].text()));history=[];future=[];autoSave()}catch(err){$('status').textContent=err.message}};let rec;$('record').onclick=()=>{if(recording)return;try{let mime=['video/webm;codecs=vp9','video/webm','video/mp4'].find(x=>MediaRecorder.isTypeSupported(x));if(!mime)throw Error('Trình duyệt không hỗ trợ ghi video');recordSize=VIDEO_SIZES[$('videoSize').value]||null;resize();rec=new MediaRecorder(renderer.domElement.captureStream(project.fps),{mimeType:mime});let chunks=[];rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};rec.onstop=()=>{recording=false;$('detailResolution').disabled=false;recordSize=null;resize();if($('withPrompt').checked)save(new Blob([makePrompt(project,{aspect:aspectLabel()})],{type:'text/plain'}),'prompt.txt');save(new Blob(chunks,{type:mime}),mime.includes('mp4')?'preview.mp4':'preview.webm');$('status').textContent='Đã xuất video'};held.clear();draft.clear();camDraft=null;time=0;recording=true;$('detailResolution').disabled=true;playing=true;rec.start();$('status').textContent='Đang ghi video theo thời gian thực'}catch(e){recording=false;recordSize=null;resize();$('detailResolution').disabled=false;$('status').textContent=e.message}}; 
function seek(t){if(!project||!Number.isFinite(t))return;time=Math.max(0,Math.min(project.duration,t));playing=false;draft.clear();camDraft=null;draw();refreshMarkers()}
function snapshot(){revision++;history.push(JSON.stringify(project));if(history.length>30)history.shift();future=[]}
let commitPrior=0;
function trackDefault(actor,joint,axis){if(actor.startsWith('@object:')){let o=project.objects[Number(actor.slice(8))],i='xyz'.indexOf(axis[1]);return axis[0]==='p'?o.position[i]:axis[0]==='s'?o.size[i]:0}let a=actors.find(a=>a.spec.id===actor);if(joint==='$root')return axis==='yaw'?(a.spec.yaw||0):a.spec.position['xyz'.indexOf(axis)];return 0}
function put(actor,joint,axis,v){let tr=project.tracks.find(t=>t.actor===actor&&t.joint===joint&&t.axis===axis);if(!tr){tr={actor,joint,axis,keys:[]};project.tracks.push(tr);if(frameOf(time)>0){let base=trackDefault(actor,joint,axis);tr.keys.push([0,base,'hold']);if(frameOf(commitPrior)>0)tr.keys.push([commitPrior,base,'hold'])}}let t=Math.min(project.duration,Math.round(time*project.fps)/project.fps);tr.keys=tr.keys.filter(k=>!atFrame(k[0],t));tr.keys.push([t,v,easeChoice()]);tr.keys.sort((a,b)=>a[0]-b[0])}
function select(s){selected=s;$('selection').textContent=s?.label||'Camera';$('selection').classList.toggle('selected',!!s);renderLegend();refreshMarkers()}
// One shared timeline. Existing sparse agent tracks remain unchanged until edited.
const frameOf=t=>Math.round(t*project.fps);
const atFrame=(a,b)=>frameOf(a)===frameOf(b);
let markerButtons=new Map(), markerOptions=new Map();
// Hai lớp key tách riêng: 'm' = chuyển động (nhân vật + vật thể/bối cảnh), 'c' = camera quay.
const LAYER_NAME={m:'chuyển động',c:'camera'},LAYER_LIB={m:'motion',c:'camera'};
function keyTimes(layer){let a=layer!=='c'?project.tracks.flatMap(t=>t.keys.map(k=>k[0])):[],b=layer!=='m'?project.cameraKeys.map(k=>k[0]):[];return [...new Set([...a,...b])].sort((x,y)=>x-y)}
function activeLayer(){return shotView?'c':'m'}
function updateActiveMarker(){if(!project)return;let f=frameOf(time),on=['m','c'].map(l=>markerButtons.get(l+f)).filter(Boolean),last=updateActiveMarker.last||[];if(on.length!==last.length||on.some((b,i)=>b!==last[i])){last.forEach(b=>b.classList.remove('active'));on.forEach(b=>b.classList.add('active'));updateActiveMarker.last=on;let o=markerOptions.get(f);$('markers').value=o?.value??''}let L=activeLayer();$('delKey').disabled=recording||!markerButtons.has(L+f);$('delKey').title=`Xoá key ${LAYER_NAME[L]} tại mốc này (Delete)`;$('allKey').disabled=recording;$('camKey').disabled=recording}
function refreshMarkers(){if(!project)return;markerButtons.clear();markerOptions.clear();$('dots').replaceChildren();$('markers').replaceChildren();
 for(let L of ['m','c'])for(let t of keyTimes(L)){let f=frameOf(t);if(markerButtons.has(L+f))continue;let b=document.createElement('button'),nm=L==='c'?'Key camera ':'Key chuyển động ';b.className='dot own '+(L==='c'?'cam':'motion');b.style.left=Math.min(100,t/project.duration*100)+'%';b.title=nm+t.toFixed(2)+'s · Chuột phải để xoá';b.setAttribute('aria-label',nm+t.toFixed(2)+' giây');b.onclick=e=>{if(dotDragged){dotDragged=false;return}if(e.shiftKey){toggleSel(L,f);return}seek(t)};b.onpointerdown=e=>dotDown(e,L,f);if(selLayer===L&&selFrames.has(f))b.classList.add('sel');b.oncontextmenu=e=>{e.preventDefault();deleteKey(t,L)};$('dots').append(b);markerButtons.set(L+f,b)}
 let all=new Map();for(let L of ['m','c'])for(let t of keyTimes(L)){let f=frameOf(t),e=all.get(f)||{t,ls:new Set()};e.ls.add(L);all.set(f,e)}
 for(let [f,{t,ls}] of [...all].sort((a,b)=>a[0]-b[0])){let o=document.createElement('option');o.value=t;o.textContent=t.toFixed(2)+'s'+(ls.has('m')?' ◆':'')+(ls.has('c')?' 🎥':'');$('markers').append(o);markerOptions.set(f,o)}
 updateActiveMarker.last=null;updateActiveMarker();renderNotes();updateSelInfo()}
function deleteKey(t=time,L=activeLayer()){if(!project||recording)return;if(!keyTimes(L).some(k=>atFrame(k,t))){$('status').textContent=`Không có key ${LAYER_NAME[L]} tại mốc này`;return}snapshot();if(L==='m'){for(let tr of project.tracks)tr.keys=tr.keys.filter(k=>!atFrame(k[0],t));project.tracks=project.tracks.filter(tr=>tr.keys.length)}else project.cameraKeys=project.cameraKeys.filter(k=>!atFrame(k[0],t));seek(t);autoSave();$('status').textContent=`Đã xoá key ${LAYER_NAME[L]} tại ${t.toFixed(2)}s · Có thể hoàn tác`}
function saveCamera(){let t=Math.min(project.duration,Math.round(time*project.fps)/project.fps),[a,e,d,x,y,z,lens]=camDraft||cameraState();if(!project.cameraKeys.length&&frameOf(t)>0){project.cameraKeys.push([0,0,15,5,'hold',0,1,0]);if(frameOf(commitPrior)>0)project.cameraKeys.push([commitPrior,0,15,5,'hold',0,1,0])}project.cameraKeys=project.cameraKeys.filter(k=>!atFrame(k[0],t));project.cameraKeys.push([t,a,e,d,easeChoice(),x,y,z,+(lens??DEFAULT_LENS).toFixed(2)]);project.cameraKeys.sort((a,b)=>a[0]-b[0])}
function saveNode(s){let g=s.g;if(s.kind==='joint'){let src=fkRot.has(g)&&!draft.has(g)?fkRot.get(g):g.rotation;for(let axis of ['x','y','z'])put(s.actor,s.name,axis,src[axis]/rad)}else if(s.kind==='actor'){for(let axis of ['x','y','z'])put(s.actor,'$root',axis,g.position[axis]);put(s.actor,'$root','yaw',g.rotation.y/rad)}else{for(let axis of ['x','y','z'])for(let [prefix,field,m] of [['p','position',1],['r','rotation',1/rad],['s','scale',1]])put('@object:'+s.index,'$root',prefix+axis,g[field][axis]*m)}}
// which: 'm' = chỉ key chuyển động (nhân vật + vật thể), 'c' = chỉ key camera, bỏ trống = lưu phần vừa chỉnh
// (tư thế/vật thể → key chuyển động, góc máy → key camera; chưa chỉnh gì thì theo lớp đang làm: camera quay → camera).
function commit(which){if(!project||recording)return;let doM,doC;if(which==='m'||which==='c'){doM=which==='m';doC=which==='c'}else{doM=draft.size>0;doC=!!camDraft;if(!doM&&!doC){if(activeLayer()==='c')doC=true;else doM=true}}
 playing=false;time=Math.min(project.duration,Math.max(0,time));draw();snapshot();let prior=L=>keyTimes(L).filter(k=>frameOf(k)<frameOf(time)).at(-1)||0;
 if(doM){commitPrior=prior('m');for(let a of actors){saveNode({kind:'actor',actor:a.spec.id,g:a.root});let ph=presetHands(a.spec.id);for(let [name,g] of Object.entries(a.joints)){let f=/^([LR])_finger/.exec(name);if(f&&ph.has(f[1])&&!draft.has(g)&&!project.tracks.some(t=>t.actor===a.spec.id&&t.joint===name))continue;saveNode({kind:'joint',actor:a.spec.id,name,g})}}props.forEach((g,index)=>saveNode({kind:'object',index,g}));draft.clear()}
 if(doC){commitPrior=prior('c');saveCamera();camDraft=null}
 let keepDraft=new Map(draft),keepCam=camDraft;seek(Math.min(project.duration,Math.round(time*project.fps)/project.fps));if(keepDraft.size||keepCam){keepDraft.forEach((v,g)=>draft.set(g,v));camDraft=keepCam;draw()}autoSave();
 $('status').textContent=`Đã lưu key ${[doM&&'chuyển động',doC&&'camera'].filter(Boolean).join(' + ')} tại ${time.toFixed(2)}s`+(keepDraft.size?' · tư thế vừa chỉnh chưa lưu (◆)':keepCam?' · góc máy vừa chỉnh chưa lưu (🎥)':'')}
function pick(e){let hit=pickRay(e),r=canvas.getBoundingClientRect(),mx=e.clientX-r.left,my=e.clientY-r.top,best=null,bd=Infinity,v=new T.Vector3();for(let a of actors)for(let [name,g] of Object.entries(a.joints)){g.getWorldPosition(v).project(camera);if(v.z>1||v.z<-1)continue;let d=Math.hypot((v.x+1)/2*r.width-mx,(1-v.y)/2*r.height-my);if(d<bd){bd=d;best={a,name,g}}}
 if(best&&bd<=(hit?10:18)&&hit?.kind!=='object')return {kind:'joint',actor:best.a.spec.id,name:best.name,g:best.g,label:best.a.spec.id+' / '+best.name};return hit}
function pickRay(e){let r=canvas.getBoundingClientRect();pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);ray.setFromCamera(pointer,camera);let hits=ray.intersectObjects([...actors.map(a=>a.root),...props],true);if(!hits.length)return null;let o=hits[0].object;for(let i=0;i<props.length;i++)if(o===props[i])return {kind:'object',index:i,g:o,label:objectName(project.objects[i],i)};for(let a of actors){let hitName=o.userData.joint,hitJoint=a.joints[hitName];if(hitJoint){for(let g=o;g;g=g.parent)if(g===a.root)return {kind:'joint',actor:a.spec.id,name:hitName,g:hitJoint,label:a.spec.id+' / '+hitName}}for(let g=o;g;g=g.parent){if(g===a.root)return {kind:'actor',actor:a.spec.id,g,label:a.spec.id};for(let [name,j] of Object.entries(a.joints))if(g===j)return {kind:'joint',actor:a.spec.id,name,g,label:a.spec.id+' / '+name}}}return null}
let drag=null;canvas.style.touchAction='none';canvas.oncontextmenu=e=>e.preventDefault();canvas.onpointerdown=e=>{if(!project||recording)return;if(gizmo.object&&gizmo.axis)return;e.preventDefault();document.activeElement?.blur?.();let mode=$('tool').value;if(shotView||mode!=='camera')playing=false;if(mode!=='camera'&&e.button===0){let s=pick(e);if(s){if(mode==='ik')s=ikSelection(s);if(mode==='move'&&s.kind==='joint'){let a=actors.find(a=>a.spec.id===s.actor);s={kind:'actor',actor:s.actor,g:a.root,label:s.actor}}select(s)}else select(null)}else if(mode==='camera')select(null);drag={x:e.clientX,y:e.clientY,cam:mode==='camera'||e.button!==0||!selected,pan:e.button===2||e.button===1||e.shiftKey||$('cameraMode').value==='pan'};if(mode==='ik'&&!drag.cam&&selected){drag.ik=beginIK(selected,e)||beginBodyIK(selected,e);if(!drag.ik){$('status').textContent='IK: chọn tay, chân, khuỷu, gối, hông, cột sống, cổ, đầu hoặc vai';drag=null;return}}canvas.setPointerCapture(e.pointerId)};canvas.onpointerup=canvas.onpointercancel=()=>drag=null;
canvas.onpointermove=e=>{if(!drag)return;let dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;if(drag.cam){let state=cameraForEdit();if(drag.pan)panCamera(state,dx,dy,canvas.clientHeight);else turnCamera(state,dx,dy,$('cameraMode').value==='fly');invalidate()}else if(drag.ik){moveIK(drag.ik,e);invalidate()}else if(selected){let g=selected.g,mode=$('tool').value;if(mode==='move'){let v=new T.Vector3().setFromMatrixColumn(camera.matrixWorld,0).multiplyScalar(dx*.008).addScaledVector(new T.Vector3().setFromMatrixColumn(camera.matrixWorld,1),-dy*.008);g.position.add(v)}else if(mode==='scale'&&selected.kind==='object'){g.scale.multiplyScalar(Math.exp(-dy*.01))}else{let axis=$('axis').value;if(selected.kind==='actor')axis='y';g.rotation[axis]+=(dx-dy)*.012;clampJoint(g)}draft.set(g,{p:g.position.clone(),r:g.rotation.clone(),s:g.scale.clone()})}};
canvas.addEventListener('wheel',e=>{if(!project||recording)return;e.preventDefault();let state=cameraForEdit(),delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1);delta=Math.max(-300,Math.min(300,delta));if($('cameraMode').value==='fly'){translateCamera(state,cameraBasis(state).back,delta*.003*Math.max(1,state[2]))}else state[2]=Math.max(.15,Math.min(80,state[2]*Math.exp(delta*.0015)));invalidate()},{passive:false});
const held=new Set(),navKeys=new Set(['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','ShiftLeft','ShiftRight']);
function editingText(e){let el=e.target;return el?.isContentEditable||el?.matches?.('textarea,select,input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=file])')}
function togglePlay(){if(!project||recording)return;held.clear();draft.clear();camDraft=null;playing=!playing;if(playing&&time>=project.duration)time=0;draw()}
// Shortcuts share the same actions as the visible controls.
function setTool(mode){$('tool').value=mode;$('tool').onchange();$('status').textContent='Chế độ: '+$('tool').selectedOptions[0].textContent}
function setAxis(axis){$('axis').value=axis;$('status').textContent='Trục '+axis.toUpperCase()}
function jumpKey(direction){let f=frameOf(time),ks=keyTimes(activeLayer());let t=direction<0?ks.slice().reverse().find(k=>frameOf(k)<f):ks.find(k=>frameOf(k)>f);if(t!==undefined)seek(t);else $('status').textContent='Không còn keyframe theo hướng này'}
function nudgeSelected(direction,large){if(!selected)return;let g=selected.g,mode=$('tool').value,axis=$('axis').value;playing=false;if(mode==='rotate'){if(selected.kind==='actor')axis='y';g.rotation[axis]+=direction*(large?15:2)*rad;clampJoint(g)}else if(mode==='move'){if(selected.kind==='joint'){let a=actors.find(a=>a.spec.id===selected.actor);g=a.root;select({kind:'actor',actor:a.spec.id,g,label:a.spec.id})}g.position[axis]+=direction*(large?.1:.01)}else if(mode==='scale'&&selected.kind==='object'){g.scale[axis]=Math.max(.001,g.scale[axis]*Math.exp(direction*(large?.1:.02)))}else return;draft.set(g,{p:g.position.clone(),r:g.rotation.clone(),s:g.scale.clone()});draw()}
window.addEventListener('keydown',e=>{
 if(!project||recording||editingText(e)||e.altKey)return;
 let c=e.code,mod=e.ctrlKey||e.metaKey;
 if(mod){if(c==='KeyC'||c==='KeyV'){e.preventDefault();if(!e.repeat)(c==='KeyC'?copyPose:pastePose)();return}if(c==='KeyZ'||c==='KeyY'){e.preventDefault();if(!e.repeat)(c==='KeyY'||e.shiftKey?$('redo'):$('undo')).click()}return}
 const tools={Digit1:'camera',Digit2:'rotate',Digit3:'move',Digit4:'scale',Digit8:'ik'},axes={KeyX:'x',KeyY:'y',KeyZ:'z'},modes={Digit5:'orbit',Digit6:'pan',Digit7:'fly'};
 if(tools[c]||axes[c]||modes[c]){e.preventDefault();if(e.repeat)return;if(tools[c])setTool(tools[c]);else if(axes[c])setAxis(axes[c]);else{$('cameraMode').value=modes[c];$('cameraMode').onchange()}return}
 if(c==='KeyO'){e.preventDefault();if(!e.repeat)(e.shiftKey?clearPins():togglePinSelected());return}
 if(c==='Digit0'||c==='Numpad0'){e.preventDefault();if(!e.repeat)setShotView(!shotView);return}
 if(c==='Space'||e.key===' '){e.preventDefault();if(!e.repeat)togglePlay();return}
 if(c==='Delete'||c==='Backspace'){e.preventDefault();if(!e.repeat)(selFrames.size?deleteSelection():deleteKey());return}
 if(['KeyC','KeyV','KeyG','KeyT'].includes(c)){e.preventDefault();if(!e.repeat){if(c==='KeyC')copyPose();if(c==='KeyV')pastePose();if(c==='KeyG')$('ghost').checked=!$('ghost').checked;if(c==='KeyT')$('trail').checked=!$('trail').checked;}return}
 if(c==='KeyK'){e.preventDefault();if(!e.repeat)commit();return}
 if(c==='KeyJ'||c==='KeyL'){e.preventDefault();if(!e.repeat)jumpKey(c==='KeyJ'?-1:1);return}
 if(c==='Comma'||c==='Period'){e.preventDefault();seek(time+(c==='Comma'?-1:1)*(e.shiftKey?1:1/project.fps));return}
 if(c==='Home'||c==='End'){e.preventDefault();seek(c==='Home'?0:project.duration);return}
 if(c==='KeyH'){e.preventDefault();if(!e.repeat)$('homeCamera').click();return}
 if(c==='Escape'){e.preventDefault();select(null);held.clear();if(selFrames.size){selFrames.clear();refreshMarkers()}return}
 if(c==='KeyP'||c==='KeyM'||c==='KeyN'){e.preventDefault();if(!e.repeat)(c==='KeyP'?doApplyPose:c==='KeyM'?doMirror:doNote)();return}
 if($('tool').value!=='camera'){if(['ArrowLeft','ArrowDown','ArrowRight','ArrowUp'].includes(c)){e.preventDefault();nudgeSelected(c==='ArrowLeft'||c==='ArrowDown'?-1:1,e.shiftKey)}return}
 if(!navKeys.has(c))return;if(!c.startsWith('Shift'))e.preventDefault();held.add(c)
});
window.addEventListener('keyup',e=>held.delete(e.code));window.addEventListener('blur',()=>held.clear());document.addEventListener('visibilitychange',()=>held.clear());
function navigateKeyboard(dt){if(!project||recording||$('tool').value!=='camera'||!held.size)return;let n=(a,b)=>Number(held.has(a))-Number(held.has(b)),x=n('KeyD','KeyA')+n('ArrowRight','ArrowLeft'),y=n('KeyE','KeyQ'),z=n('KeyS','KeyW'),screenY=n('ArrowUp','ArrowDown');if(!(x||y||z||screenY))return;let state=cameraForEdit(),{right,up,back}=cameraBasis(state),speed=Math.max(.5,state[2]*.6)*dt*(held.has('ShiftLeft')||held.has('ShiftRight')?3:1);let v=right.map((r,i)=>r*x+back[i]*z+up[i]*screenY+(i===1?y:0)),len=Math.hypot(...v);if(len)translateCamera(state,v,speed/Math.max(1,len))}
$('cameraMode').onchange=()=>{ $('tool').value='camera';select(null);held.clear();$('navHint').textContent=({orbit:'Kéo trái để xoay quanh điểm nhìn. Kéo phải hoặc Shift + kéo để dịch điểm nhìn. Cuộn để zoom.',pan:'Kéo trái để dịch camera ngang/dọc. Cuộn để zoom. Đổi sang Xoay quanh điểm để xoay.',fly:'Kéo trái để đổi hướng nhìn tại vị trí hiện tại. WASD để đi tới/lùi/trái/phải, Q/E xuống/lên, cuộn để tiến/lùi.'})[$('cameraMode').value];$('cameraMode').blur()};
$('axis').onchange=()=> $('axis').blur();$('ease').onchange=()=> $('ease').blur();
$('clearPins').onclick=e=>{clearPins();e.currentTarget.blur()};
$('shotViewBtn')?.addEventListener('click',e=>{setShotView(!shotView);e.currentTarget.blur()});
$('homeCamera').onclick=()=>{if(!project||recording)return;let st=cameraForEdit();setCam([0,15,5,0,1,0,st[6]??DEFAULT_LENS]);draw()};
$('play').onclick=togglePlay;$('reset').onclick=()=>seek(0);$('time').oninput=()=>seek(+$('time').value);$('go').onclick=()=>seek(+$('seek').value);$('markers').onchange=()=>{if($('markers').value!=='')seek(+$('markers').value);$('markers').blur()};$('allKey').onclick=()=>commit('m');$('camKey').onclick=()=>commit('c');$('stepMotion').onclick=e=>{setShotView(false);e.currentTarget.blur()};$('stepCam').onclick=e=>{setShotView(true);e.currentTarget.blur()};syncSteps();$('tool').onchange=()=>{held.clear();if($('tool').value==='camera')select(null);$('tool').blur()};
$('delKey').onclick=()=>deleteKey();
function restore(from,to){if(!from.length)return;let t=time;to.push(JSON.stringify(project));load(JSON.parse(from.pop()));seek(t);autoSave()}$('undo').onclick=()=>restore(history,future);$('redo').onclick=()=>restore(future,history);
$('setDuration').onclick=()=>{let d=+$('duration').value,max=Math.max(0,...project.tracks.flatMap(t=>t.keys.map(k=>k[0])),...project.cameraKeys.map(k=>k[0]));if(d>=max&&d>=1&&d<=600){snapshot();project.duration=d;$('time').max=d;seek(time);autoSave()}else $('status').textContent='Thời lượng không hợp lệ hoặc cắt mất keyframe'};
$('agent').onclick=()=>{scene.updateMatrixWorld(true);let data={time,units:'meters/degrees',camera:camDraft||cameraState(),cameraPose:{position:cameraPosition(camDraft||cameraState()),target:(camDraft||cameraState()).slice(3,6),lensMM:(camDraft||cameraState())[6],fovDeg:+camera.fov.toFixed(2)},characters:actors.map(a=>({id:a.spec.id,...(a.spec.name?{name:a.spec.name}:{}),...(a.spec.desc?{desc:a.spec.desc}:{}),position:a.root.position.toArray(),joints:Object.fromEntries(Object.entries(a.joints).map(([n,g])=>[n,{position:g.getWorldPosition(new T.Vector3()).toArray(),rotation:g.rotation.toArray().slice(0,3).map(x=>x/rad)}]))})),objects:props.map((g,i)=>({index:i,name:objectName(project.objects[i],i),...(project.objects[i].desc?{desc:project.objects[i].desc}:{}),position:g.position.toArray(),rotation:g.rotation.toArray().slice(0,3).map(x=>x/rad),size:g.scale.toArray()}))};save(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),'position.json')};

// v0.11: IK is an editing operation; exported files still use existing FK tracks.
function worldPos(g){return g.getWorldPosition(new T.Vector3())}
function rememberNode(g){draft.set(g,{p:g.position.clone(),r:g.rotation.clone(),s:g.scale.clone()})}
function ikSelection(s){if(s.kind!=='joint')return s;let m=s.name.match(/^([LR])_(finger\d+_\d+|toe\d+_\d+|forearm)$/);if(!m)return s;let a=actors.find(a=>a.spec.id===s.actor),name=m[1]+'_'+(m[2].startsWith('toe')?'ankle':'wrist');return {...s,name,g:a.joints[name],label:s.actor+' / '+name}}
function cursorRay(e){let r=canvas.getBoundingClientRect();pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);ray.setFromCamera(pointer,camera);return ray.ray}
function beginIK(s,e){if(s.kind!=='joint')return null;let m=s.name.match(/^([LR])_(wrist|ankle|elbow|knee)$/);if(!m)return null;let a=actors.find(a=>a.spec.id===s.actor),leg=['ankle','knee'].includes(m[2]),j=a.joints,upper=j[m[1]+'_'+(leg?'hip':'shoulder')],mid=j[m[1]+'_'+(leg?'knee':'elbow')],end=s.g,one=end===mid;
 scene.updateMatrixWorld(true);let origin=worldPos(end),normal=camera.getWorldDirection(new T.Vector3()),plane=new T.Plane().setFromNormalAndCoplanarPoint(normal,origin),hit=cursorRay(e).intersectPlane(plane,new T.Vector3());if(!hit)return null;
 let start=worldPos(upper),middle=worldPos(mid),direction=origin.clone().sub(start).normalize(),bend=middle.clone().sub(start);bend.addScaledVector(direction,-bend.dot(direction));if(bend.lengthSq()<1e-8){bend.set(0,0,leg?1:-1).applyQuaternion(a.root.getWorldQuaternion(new T.Quaternion()));bend.addScaledVector(direction,-bend.dot(direction))}if(bend.lengthSq()<1e-8)bend.crossVectors(direction,new T.Vector3(1,0,0));if(bend.lengthSq()<1e-8)bend.set(0,1,0);
 return {upper,mid,end,one,plane,offset:origin.clone().sub(hit),bend:bend.normalize(),initialDirection:direction};}
function alignBone(g,from,to){if(from.lengthSq()<1e-12||to.lengthSq()<1e-12)return;let before=g.rotation.clone(),w=g.getWorldQuaternion(new T.Quaternion()),parent=g.parent.getWorldQuaternion(new T.Quaternion()),delta=new T.Quaternion().setFromUnitVectors(from.normalize(),to.normalize());g.quaternion.copy(parent.invert().multiply(delta).multiply(w));let next=g.rotation.clone();for(let ax of ['x','y','z'])next[ax]+=Math.round((before[ax]-next[ax])/(2*Math.PI))*2*Math.PI;g.rotation.copy(next);g.updateWorldMatrix(false,true)}
// ---- Giới hạn khớp: mọi thao tác xoay đều nằm trong biên độ thật của khớp (bảng LIMITS trong core.js) ----
const jointNameCache=new WeakMap();
function jointNameOfGroup(g){if(jointNameCache.has(g))return jointNameCache.get(g);let n=null;for(let a of actors)for(let [k,j] of Object.entries(a.joints))if(j===g)n=k;jointNameCache.set(g,n);return n}
// Một hướng có hai cách ghi Euler XYZ: (x,y,z) và (x+180°, 180°−y, z+180°). Chỉ chặn khi CẢ HAI cách đều ra ngoài biên độ;
// nếu cách thứ hai nằm trong biên độ thì đổi sang cách ghi đó (hướng khớp không đổi), tránh giật tay / chân sai chỗ.
function jointFit(g){let n=jointNameOfGroup(g);if(!n)return null;let lim={};for(let ax of ['x','y','z'])lim[ax]=jointLimit(n,ax);if(!lim.x&&!lim.y&&!lim.z)return null;
 const r=g.rotation,D=180/Math.PI,cands=[[r.x*D,r.y*D,r.z*D],[r.x*D+180,180-r.y*D,r.z*D+180]];
 const fit=(v,l)=>{if(!l)return {v,bad:0};let w=((v+180)%360+360)%360-180,opts=[v,w,w-360,w+360].filter(c=>c>=l[0]-1e-6&&c<=l[1]+1e-6);if(opts.length)return {v:opts.reduce((a,b)=>Math.abs(b-v)<Math.abs(a-v)?b:a),bad:0};
  let dist=b=>Math.abs(((w-b+180)%360+360)%360-180),c=dist(l[0])<=dist(l[1])?l[0]:l[1];return {v:c,bad:dist(c)}};
 let best=null;for(let c of cands){let f=['x','y','z'].map((ax,k)=>fit(c[k],lim[ax])),bad=f.reduce((s,o)=>s+o.bad,0);if(!best||bad<best.bad-1e-9)best={f,bad}}
 return {bad:best.bad,out:best.f.map(o=>o.v/D)}}
// độ vượt biên độ (độ) của khớp ở hướng hiện tại, 0 = hợp lệ
function limitBad(g){let f=jointFit(g);return f?f.bad:0}
function clampJoint(g){let f=jointFit(g);if(!f)return false;let r=g.rotation,out=f.out,ch=['x','y','z'].some((ax,k)=>Math.abs(out[k]-r[ax])>1e-9);
 if(ch){r.set(out[0],out[1],out[2]);g.updateWorldMatrix(false,true)}return ch}
// xoay g thêm một góc quanh trục thế giới, giữ Euler liền mạch
function turnWorld(g,axis,ang){let dq=new T.Quaternion().setFromAxisAngle(axis,ang),before=g.rotation.clone(),w=g.getWorldQuaternion(new T.Quaternion()),parent=g.parent.getWorldQuaternion(new T.Quaternion());g.quaternion.copy(parent.invert().multiply(dq).multiply(w));let next=g.rotation.clone();for(let ax of ['x','y','z'])next[ax]+=Math.round((before[ax]-next[ax])/(2*Math.PI))*2*Math.PI;g.rotation.copy(next);g.updateWorldMatrix(false,true)}
// Khuỷu / gối là bản lề: chỉ gập quanh trục X của chính nó, y = z = 0.
function isHinge(g){return /_(elbow|knee)$/.test(jointNameOfGroup(g)||'')}
function hingeToward(g,from,to,f){let r=g.rotation;r.y=0;r.z=0;g.updateWorldMatrix(false,true);let ax=new T.Vector3(1,0,0).applyQuaternion(g.getWorldQuaternion(new T.Quaternion())),a=from.clone().addScaledVector(ax,-from.dot(ax)),b=to.clone().addScaledVector(ax,-to.dot(ax));
 if(a.lengthSq()>1e-10&&b.lengthSq()>1e-10)r.x+=Math.atan2(new T.Vector3().crossVectors(a,b).dot(ax),a.dot(b))*f;g.updateWorldMatrix(false,true);clampJoint(g)}
// Khuỷu / gối đang khoá: chỉ gập bản lề cho đúng góc giữa bắp tay và hướng cẳng tay lúc khoá (dir), rồi xoay vai / háng
// quanh trục bắp tay để cẳng tay chỉ đúng hướng đó. Không ép hướng xoay 3D của khuỷu (tránh vặn khuỷu sai trục).
function aimHinge(upper,mid,child,dir){let A=worldPos(upper),B=worldPos(mid),u=B.clone().sub(A);if(u.lengthSq()<1e-10)return;u.normalize();
 let n=jointNameOfGroup(mid)||'',knee=/_knee$/.test(n),lim=jointLimit(n,'x')||(knee?[-10,160]:[-160,10]),th=Math.acos(Math.max(-1,Math.min(1,u.dot(dir))))*(180/Math.PI);
 th=Math.max(lim[0],Math.min(lim[1],knee?th:-th));mid.rotation.set(th*rad,0,0);mid.updateWorldMatrix(false,true);
 if(!upper||Math.abs(th)<.5)return;let f=worldPos(child).sub(worldPos(mid)),a=f.addScaledVector(u,-f.dot(u)),b=dir.clone().addScaledVector(u,-dir.dot(u));
 if(a.lengthSq()>1e-10&&b.lengthSq()>1e-10)turnWorld(upper,u,Math.atan2(new T.Vector3().crossVectors(a,b).dot(u),a.dot(b)))}
// Vai / háng vượt biên độ: xoay quanh trục (khớp trên → đích) — bàn tay / bàn chân vẫn đúng chỗ — tìm góc xoay nhỏ nhất
// làm khớp hợp lệ, thay vì kẹp từng trục Euler (kẹp kiểu đó làm tay lệch khỏi đích và giật).
function fitTwist(upper,u,maxAng=Math.PI){if(limitBad(upper)<.01)return true;if(u.lengthSq()<1e-10)return false;u=u.clone().normalize();const base=upper.rotation.clone(),at=ang=>{upper.rotation.copy(base);upper.updateWorldMatrix(false,true);if(ang)turnWorld(upper,u,ang);return limitBad(upper)<.01};
 for(let k=1;k*5*rad<=maxAng+1e-9;k++)for(let sg of [1,-1]){let hi=sg*k*5*rad;if(at(hi)){let lo=sg*(k-1)*5*rad;for(let i=0;i<8;i++){let m=(lo+hi)/2;if(at(m))hi=m;else lo=m}at(hi);return true}}
 at(0);return false}
// IK 2 đoạn kiểu bản lề: khuỷu / gối CHỈ gập quanh trục X của nó (khuỷu âm, gối dương, trong giới hạn, không gập ngược).
// Vai / háng ngắm chuỗi vào đích theo cung ngắn nhất, rồi xoay quanh trục chuỗi về hướng gập ik.bend. ik.bend được cập nhật
// sau mỗi lần giải (hướng khuỷu đi liền mạch theo tay, không bám một hướng cố định lúc bắt đầu kéo nên không vặn / lật bắp tay).
// Nếu tư thế vượt biên độ vai / háng và không xoay được về hợp lệ (hoặc phải lật bắp tay đột ngột khi tay còn sát chuột) thì giữ tư thế hợp lệ trước đó (tay dừng ở giới hạn, không giật).
function solveIK(ik,target){let {upper,mid,end,one}=ik;let A=worldPos(upper);const snap=[upper.rotation.clone(),mid.rotation.clone()],wasOk=limitBad(upper)<.01,far=worldPos(end).distanceTo(target)>.08;
 const finish=u=>{if(fitTwist(upper,u,wasOk&&!far?35*rad:Math.PI))return;if(wasOk){upper.rotation.copy(snap[0]);mid.rotation.copy(snap[1]);upper.updateWorldMatrix(false,true)}else clampJoint(upper)};
 if(one){let B=worldPos(mid),u=target.clone().sub(A);if(u.lengthSq()<1e-12)return;alignBone(upper,B.sub(A),u);finish(u);return}
 let nm=jointNameOfGroup(mid)||'',knee=/_knee$/.test(nm),lim=jointLimit(nm,'x')||(knee?[-10,160]:[-160,10]),d=target.distanceTo(A);
 mid.rotation.y=0;mid.rotation.z=0;
 const distAt=x=>{mid.rotation.x=x;mid.updateWorldMatrix(false,true);return worldPos(end).distanceTo(A)};
 let lo=0,hi=(knee?lim[1]:lim[0])*rad,x;
 if(d>=distAt(lo))x=lo;else if(d<=distAt(hi))x=hi;else{let a=lo,b=hi;for(let i=0;i<28;i++){let m=(a+b)/2;if(distAt(m)>d)a=m;else b=m}x=(a+b)/2}
 mid.rotation.x=x;mid.updateWorldMatrix(false,true);
 let C=worldPos(end);alignBone(upper,C.sub(A),target.clone().sub(A));
 let u=target.clone().sub(A);if(u.lengthSq()>1e-10&&Math.abs(x)>1e-3&&ik.bend){u.normalize();let kp=worldPos(mid).sub(A),pp=ik.bend.clone();kp.addScaledVector(u,-kp.dot(u));pp.addScaledVector(u,-pp.dot(u));
  if(kp.lengthSq()>1e-10&&pp.lengthSq()>1e-10){kp.normalize();pp.normalize();turnWorld(upper,u,Math.atan2(new T.Vector3().crossVectors(kp,pp).dot(u),kp.dot(pp)))}}
 finish(target.clone().sub(A));
 let w=worldPos(end).sub(A),kp=worldPos(mid).sub(A);if(w.lengthSq()>1e-10){w.normalize();kp.addScaledVector(w,-kp.dot(w));if(kp.lengthSq()>1e-8)ik.bend=kp.normalize()}}
// Khoá khớp: khớp nào cũng khoá được (vị trí + hướng trong không gian). Mỗi khớp khoá được giữ bằng cách xoay
// các khớp cha nằm giữa nó và khớp khoá gần nhất phía trên (khớp khoá phía trên coi như cố định).
const PIN_QUICK=[['L_wrist','Tay T'],['R_wrist','Tay P'],['L_ankle','Chân T'],['R_ankle','Chân P'],['L_elbow','Khuỷu T'],['R_elbow','Khuỷu P'],['L_knee','Gối T'],['R_knee','Gối P'],['head','Đầu'],['chest','Ngực'],['hips','Hông']];
const PIN_ALL=['hips','spine','chest','neck','head',...['L','R'].flatMap(s=>['clavicle','shoulder','elbow','forearm','wrist','hip','knee','ankle'].map(b=>s+'_'+b))];
function pinLabel(n){return PIN_QUICK.find(l=>l[0]===n)?.[1]||jointVN(n)}
// các khớp được phép xoay để giữ khớp n đúng chỗ (từ gốc ra ngọn)
function pinChain(n){let m=/^([LR])_(.+)$/.exec(n),s=m?.[1],b=m?m[2]:n,f;
 if(b==='wrist')return [s+'_shoulder',s+'_elbow'];if(b==='ankle')return [s+'_hip',s+'_knee'];
 if(b==='elbow')return [s+'_clavicle',s+'_shoulder'];if(b==='forearm')return [s+'_clavicle',s+'_shoulder',s+'_elbow'];if(b==='knee')return [s+'_hip'];if(b==='shoulder')return [s+'_clavicle'];
 if(n==='head')return ['spine','chest','neck'];if(n==='neck')return ['spine','chest'];if(n==='chest')return ['spine'];
 if((f=/^(finger|toe)(\d)_(\d)$/.exec(b))){let r=[];for(let k=0;k<+f[3];k++)r.push(`${s}_${f[1]}${f[2]}_${k}`);return r}
 return []}
function jointNameOf(a,g){for(let [n,j] of Object.entries(a.joints))if(j===g)return n;return null}
// tên các khớp tổ tiên của n, dừng ở khớp khoá gần nhất (không gồm khớp khoá đó)
function freeAncestors(a,n){let out=new Set();for(let g=a.joints[n]?.parent;g&&g!==a.root;g=g.parent){let k=jointNameOf(a,g);if(!k)break;if(pins.has(a.spec.id+'|'+k))break;out.add(k)}return out}
function isUnder(a,n,top){for(let g=a.joints[n];g&&g!==a.root;g=g.parent)if(g===a.joints[top])return true;return false}
function pinDepth(a,n){let d=0;for(let g=a.joints[n];g&&g!==a.root;g=g.parent)d++;return d}
function addPin(a,n){let k=a.spec.id+'|'+n;if(pins.has(k)||!a.joints[n])return false;scene.updateMatrixWorld(true);let g=a.joints[n],r=/finger|toe/.test(n)?.4:1,marker=new T.Mesh(pinGeo,new T.MeshBasicMaterial({color:0xff3b5c,depthTest:false,transparent:true,opacity:.85}));marker.scale.setScalar(r);marker.renderOrder=1000;marker.position.copy(worldPos(g));scene.add(marker);
 pins.set(k,{actor:a.spec.id,end:n,pos:worldPos(g),q:g.getWorldQuaternion(new T.Quaternion()),marker,solved:null});return true}
function dropPin(k){let p=pins.get(k);if(!p)return;scene.remove(p.marker);p.marker.material.dispose();pins.delete(k)}
function togglePin(actorId,end){if(!project||recording)return;let k=actorId+'|'+end,a=actors.find(a=>a.spec.id===actorId);if(!a)return;
 if(pins.has(k)){dropPin(k);$('status').textContent='Đã mở khoá '+pinLabel(end)+' của '+actorId}
 else if(addPin(a,end))$('status').textContent='📌 Đã khoá '+pinLabel(end)+' của '+actorId+' tại chỗ hiện tại · tua sang frame khác rồi chỉnh phần còn lại, K để lưu';
 renderPins();invalidate()}
function togglePinAll(actorId){if(!project||recording)return;let a=actors.find(a=>a.spec.id===actorId);if(!a)return;let all=PIN_ALL.every(n=>pins.has(actorId+'|'+n));
 if(all){for(let n of PIN_ALL)dropPin(actorId+'|'+n);$('status').textContent='Đã mở khoá cả người '+actorId}
 else{for(let n of PIN_ALL)addPin(a,n);$('status').textContent='📌 Đã khoá mọi khớp thân, tay, chân của '+actorId+' · chọn một khớp và chỉnh: khớp đó cùng các khớp con đi theo, phần còn lại đứng yên'}
 renderPins();invalidate()}
function togglePinSelected(){if(!selected||selected.kind!=='joint'){$('status').textContent='Chọn một khớp rồi bấm O để khoá / mở';return}togglePin(selected.actor,selected.name)}
function clearPins(){if(!pins.size)return;for(let k of [...pins.keys()])dropPin(k);renderPins();invalidate();$('status').textContent='Đã mở khoá tất cả bộ phận'}
const sameRot=(r,s)=>!!s&&Math.abs(r.x-s.x)<1e-6&&Math.abs(r.y-s.y)<1e-6&&Math.abs(r.z-s.z)<1e-6;
// Khoá khớp là ràng buộc cứng: khớp khoá luôn nằm đúng chỗ. Chạy sau applyDraft mỗi lần vẽ:
// 1) giải để mọi khớp khoá về đúng chỗ; 2) nếu thao tác vừa rồi (kéo người, xoay thân, IK…) làm khớp khoá không giữ được nữa
// thì lùi thao tác đó về đúng giới hạn (chia đôi giữa trạng thái hợp lệ gần nhất và trạng thái vừa thử).
// Xoay trực tiếp một khớp khoá chỉ đổi hướng của nó, vị trí khoá giữ nguyên.
const PIN_TOL=.003;let pinGood=null,pinGoodKey='';
function pinNodes(list){let s=new Set();for(let {a} of list){s.add(a.root);for(let g of Object.values(a.joints))s.add(g)}return [...s]}
function pinSnap(nodes){return new Map(nodes.map(g=>[g,{p:g.position.clone(),r:g.rotation.clone()}]))}
function pinRestore(snap){for(let [g,v] of snap){g.position.copy(v.p);g.rotation.copy(v.r)}scene.updateMatrixWorld(true)}
function pinMix(a,b,f){for(let [g,v] of a){let w=b.get(g);if(!w)continue;g.position.lerpVectors(v.p,w.p,f);g.rotation.set(v.r.x+(w.r.x-v.r.x)*f,v.r.y+(w.r.y-v.r.y)*f,v.r.z+(w.r.z-v.r.z)*f)}scene.updateMatrixWorld(true)}
function hingeChild(a,n){let m=/^([LR])_(elbow|knee)$/.exec(n);return m?a.joints[m[1]+(m[2]==='elbow'?'_forearm':'_ankle')]:null}
function pinAimOk(a,p,end){let hc=hingeChild(a,p.end);if(!hc)return end.getWorldQuaternion(new T.Quaternion()).angleTo(p.q)<.005;
 let want=hc.position.clone().normalize().applyQuaternion(p.q),got=worldPos(hc).sub(worldPos(end)).normalize();return want.dot(got)>.99999&&Math.abs(end.rotation.y)+Math.abs(end.rotation.z)<1e-6}
function solvePins(list){let worst=0,bad=null;
 for(let {p,a} of list){let end=a.joints[p.end];
  // hông khoá: dời gốc nhân vật để hông về đúng chỗ (cả người đứng yên)
  if(p.end==='hips'){let d=p.pos.clone().sub(worldPos(end));if(d.lengthSq()>1e-10){let inv=a.root.parent.matrixWorld.clone().invert(),w=a.root.getWorldPosition(new T.Vector3()).add(d);a.root.position.copy(w.applyMatrix4(inv));a.root.updateWorldMatrix(false,true)}}
  let cur=worldPos(end);if(!(cur.distanceTo(p.pos)<5e-4&&pinAimOk(a,p,end))){
   let free=freeAncestors(a,p.end),chain=pinChain(p.end).filter(n=>free.has(n)).map(n=>a.joints[n]).filter(Boolean),limb=/_(wrist|ankle)$/.test(p.end)&&chain.length===2;
   if(limb){let [upper,mid]=chain,A=worldPos(upper),B=worldPos(mid),dir=p.pos.clone().sub(A).normalize(),bend=B.clone().sub(A);bend.addScaledVector(dir,-bend.dot(dir));
    if(bend.lengthSq()<1e-8)bend.set(0,0,p.end.endsWith('ankle')?1:-1).applyQuaternion(a.root.getWorldQuaternion(new T.Quaternion()));
    solveIK({upper,mid,end,one:false,bend:bend.normalize(),initialDirection:dir},p.pos)}
   else if(chain.length)solveChain(chain,end,p.pos);
   let hc=hingeChild(a,p.end);
   if(hc){let sh=a.joints[p.end.replace(/_(elbow|knee)$/,m=>m==='_elbow'?'_shoulder':'_hip')];aimHinge(free.has(jointNameOfGroup(sh))?sh:null,end,hc,hc.position.clone().normalize().applyQuaternion(p.q))}
   else{let before=end.rotation.clone(),pq=end.parent.getWorldQuaternion(new T.Quaternion());end.quaternion.copy(pq.invert().multiply(p.q));let next=end.rotation.clone();for(let ax of ['x','y','z'])next[ax]+=Math.round((before[ax]-next[ax])/(2*Math.PI))*2*Math.PI;end.rotation.copy(next);end.updateWorldMatrix(false,true);clampJoint(end)}
   scene.updateMatrixWorld(true)}
  p.solved=end.rotation.clone();
  let miss=worldPos(end).distanceTo(p.pos);p.miss=miss;if(miss>worst){worst=miss;bad=p}}
 return {worst,bad}}
function applyPins(){if(!pins.size)return;for(let p of pins.values())p.marker.visible=!recording;if(playing||recording)return;scene.updateMatrixWorld(true);
 let list=[...pins.values()].map(p=>({p,a:actors.find(a=>a.spec.id===p.actor)})).filter(({p,a})=>{if(!a||!a.joints[p.end]){p.marker.visible=false;return false}return true});
 list.sort((x,y)=>pinDepth(x.a,x.p.end)-pinDepth(y.a,y.p.end));
 // xoay trực tiếp khớp khoá → nhận hướng mới, vị trí vẫn khoá
 for(let {p,a} of list){let g=a.joints[p.end],d=draft.get(g);if((d&&p.solved&&!sameRot(d.r,p.solved))||(drag?.ik&&(drag.ik.end===g||drag.ik.eff===g)))p.q=g.getWorldQuaternion(new T.Quaternion())}
 let key=time+'|'+revision+'|'+[...pins.keys()].join(',');if(key!==pinGoodKey||!draft.size){pinGoodKey=key;pinGood=null}
 let nodes=pinNodes(list),tried=pinSnap(nodes),r=solvePins(list),limit=pinGood?Math.max(PIN_TOL,pinGood.worst)+1e-4:Infinity,held=false;
 if(r.worst>limit){held=true;let lo=0,hi=1,best=null,bestR=null;
  for(let i=0;i<8;i++){let f=(lo+hi)/2;pinRestore(pinGood.snap);pinMix(pinGood.snap,tried,f);let rr=solvePins(list);if(rr.worst<=limit){lo=f;best=pinSnap(nodes);bestR=rr}else hi=f}
  pinRestore(best||pinGood.snap);r=bestR||{worst:pinGood.worst,bad:null};for(let {p,a} of list){p.solved=a.joints[p.end].rotation.clone();p.q=a.joints[p.end].getWorldQuaternion(new T.Quaternion());p.miss=worldPos(a.joints[p.end]).distanceTo(p.pos)}}
 pinGood={snap:pinSnap(nodes),worst:r.worst};
 // ghi vào draft những gì đã đổi để K lưu
 for(let g of nodes){let v=tried.get(g);if(draft.has(g)||!v.p.equals(g.position)||!sameRot(v.r,g.rotation))rememberNode(g)}
 for(let {p} of list)p.marker.material.color.setHex(p.miss>.008?0xffa31a:0xff3b5c);
 if(held)$('status').textContent='🔒 Khớp đang khoá giữ lại · không kéo xa hơn được · mở khoá khớp đó nếu muốn đi tiếp';
 else if(r.worst>.008&&r.bad)$('status').textContent=`📌 ${pinLabel(r.bad.end)} của ${r.bad.actor} lệch ${(r.worst*100).toFixed(1)} cm ở frame này (chuyển động có sẵn đi quá tầm) · chỉnh lại thân cho gần`}
let pinsKey='';
function renderPins(){let host=$('pinRows');if(!host)return;pinsKey=actors.map(a=>a.spec.id).join(',');host.replaceChildren();
 const btn=(label,on,title,fn)=>{let b=document.createElement('button');b.textContent=label;b.title=title;b.classList.toggle('on',on);b.onclick=()=>{fn();b.blur()};return b};
 for(let a of actors){let row=document.createElement('div');row.className='row pinrow';row.style.cssText='display:grid;margin-bottom:6px';let h=document.createElement('b');h.textContent=a.spec.id;h.style.gridColumn='1/-1';row.append(h);
  for(let [end,label] of PIN_QUICK){let on=pins.has(a.spec.id+'|'+end);row.append(btn(label,on,(on?'Mở khoá ':'Khoá ')+jointVN(end)+' của '+a.spec.id,()=>togglePin(a.spec.id,end)))}
  let all=PIN_ALL.every(n=>pins.has(a.spec.id+'|'+n));row.append(btn('Cả người',all,all?'Mở khoá mọi khớp của '+a.spec.id:'Khoá mọi khớp thân, tay, chân của '+a.spec.id,()=>togglePinAll(a.spec.id)));
  let extra=[...pins.values()].filter(p=>p.actor===a.spec.id&&!PIN_QUICK.some(q=>q[0]===p.end));
  if(extra.length&&!all)for(let p of extra)row.append(btn('✕ '+jointVN(p.end),true,'Mở khoá '+jointVN(p.end),()=>togglePin(a.spec.id,p.end)));
  else if(extra.length&&all){let n=extra.filter(p=>!PIN_ALL.includes(p.end));for(let p of n)row.append(btn('✕ '+jointVN(p.end),true,'Mở khoá '+jointVN(p.end),()=>togglePin(a.spec.id,p.end)))}
  host.append(row)}
 $('clearPins').disabled=!pins.size;$('pinTag').textContent=pins.size?pins.size+' đang khoá':'O';syncPinBtn()}
// Nút "Khoá khớp": chọn khớp nào thì bấm một lần là khoá / mở khoá khớp đó.
function syncPinBtn(){let j=selected?.kind==='joint'?selected:null,on=!!j&&pins.has(j.actor+'|'+j.name),name=j?jointVN(j.name):'';
 for(let [id,long] of [['pinSelBtn',false],['pinSelBtn2',true]]){let b=$(id);if(!b)continue;b.disabled=!j||recording;b.classList.toggle('on',on);
  let txt=!j?(long?'📌 Khoá khớp đang chọn (chọn một khớp trước)':'📌 Khoá khớp'):on?(long?'🔓 Mở khoá '+name+' của '+j.actor:'🔓 Mở khoá'):(long?'📌 Khoá '+name+' của '+j.actor:'📌 Khoá khớp');
  if(b.firstChild?.nodeType===3)b.firstChild.textContent=txt;else b.prepend(txt);b.title=j?(on?'Mở khoá ':'Khoá ')+name+' của '+j.actor+' (O)':'Chọn một khớp rồi bấm để khoá / mở khoá (O)'}}
for(let id of ['pinSelBtn','pinSelBtn2'])$(id)?.addEventListener('click',e=>{togglePinSelected();syncPinBtn();e.currentTarget.blur()});
// IK thân: hông (hoặc khớp háng) = kéo cả người; cột sống / ngực / cổ / đầu = uốn chuỗi cột sống; vai / xương đòn = nhún vai.
const SPINE_IK={spine:['chest',['spine']],chest:['chest',['spine']],neck:['neck',['spine','chest']],head:['head',['spine','chest','neck']]};
function beginBodyIK(s,e){let a=actors.find(a=>a.spec.id===s.actor);if(!a)return null;let n=s.kind==='actor'?'hips':s.name,m=/^([LR])_(clavicle|shoulder|hip)$/.exec(n||'');
 scene.updateMatrixWorld(true);let grab=s.kind==='actor'?a.root:s.g,origin=worldPos(grab),plane=new T.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new T.Vector3()),origin),hit=cursorRay(e).intersectPlane(plane,new T.Vector3());if(!hit)return null;
 if(n==='hips'||m?.[2]==='hip')return {plane,last:hit,root:a.root,label:a.spec.id+' (cả người)'};
 let spec=m?[m[1]+'_shoulder',['spine','chest',m[1]+'_clavicle']]:SPINE_IK[n];if(!spec)return null;let eff=a.joints[spec[0]],chain=spec[1].map(k=>a.joints[k]);if(!eff||chain.some(g=>!g))return null;
 return {plane,last:hit,eff,chain,goal:worldPos(eff)}}
function rotateToward(g,from,to,f){if(isHinge(g)){hingeToward(g,from,to,f);return}let full=new T.Quaternion().setFromUnitVectors(from,to),dq=new T.Quaternion().slerp(full,f),before=g.rotation.clone(),w=g.getWorldQuaternion(new T.Quaternion()),parent=g.parent.getWorldQuaternion(new T.Quaternion());g.quaternion.copy(parent.invert().multiply(dq).multiply(w));let next=g.rotation.clone();for(let ax of ['x','y','z'])next[ax]+=Math.round((before[ax]-next[ax])/(2*Math.PI))*2*Math.PI;g.rotation.copy(next);g.updateWorldMatrix(false,true);clampJoint(g)}
// CCD chia đều độ uốn cho các đốt (mỗi lượt chỉ xoay một nửa) để cột sống cong mềm, không gập ở một đốt.
function solveChain(chain,eff,goal){for(let it=0;it<16;it++){for(let i=chain.length-1;i>=0;i--){let g=chain[i],p=worldPos(g),from=worldPos(eff).sub(p),to=goal.clone().sub(p);if(from.lengthSq()<1e-10||to.lengthSq()<1e-10)continue;rotateToward(g,from.normalize(),to.normalize(),.5)}if(worldPos(eff).distanceTo(goal)<5e-4)break}}
function moveBodyIK(ik,e){let hit=cursorRay(e).intersectPlane(ik.plane,new T.Vector3());if(!hit)return;let d=hit.clone().sub(ik.last);ik.last=hit;
 if(ik.root){ik.root.position.add(d);ik.root.updateWorldMatrix(false,true);rememberNode(ik.root);$('status').textContent='IK · kéo '+ik.label+(pins.size?' · bộ phận đã khoá giữ nguyên':'')+' · K để lưu';return}
 ik.goal.add(d);solveChain(ik.chain,ik.eff,ik.goal);ik.chain.forEach(rememberNode);$('status').textContent='IK · '+selected.label+' · K để lưu toàn cảnh'}
function moveIK(ik,e){if(ik.root||ik.chain)return moveBodyIK(ik,e);let hit=cursorRay(e).intersectPlane(ik.plane,new T.Vector3());if(!hit)return;let target=hit.add(ik.offset);solveIK(ik,target);rememberNode(ik.upper);if(!ik.one)rememberNode(ik.mid);$('status').textContent='IK · '+selected.label+' · K để lưu toàn cảnh'}
// Copy the evaluated scene (including drafts), then paste as one normal all-scene keyframe.
function sceneNodes(){return [...actors.flatMap(a=>[a.root,...Object.values(a.joints)]),...props]}
function sceneSignature(){return JSON.stringify([actors.map(a=>[a.spec.id,Object.keys(a.joints)]),props.map((g,i)=>[project.objects[i].id??i,project.objects[i].size])])}
function copyPose(){if(!project||recording)return;playing=false;draw();clipboard={signature:sceneSignature(),nodes:sceneNodes().map(g=>({p:g.position.clone(),r:g.rotation.clone(),s:g.scale.clone()})),cam:[...(camDraft||cameraState())]};$('pastePose').disabled=false;$('status').textContent='Đã sao chép toàn cảnh tại '+time.toFixed(2)+'s · Tua rồi bấm V'}
function pastePose(){if(!project||recording||!clipboard)return;if(clipboard.signature!==sceneSignature()){$('status').textContent='Cảnh đã thay đổi, hãy sao chép lại';return}playing=false;let L=activeLayer();if(L==='c'){camDraft=clipboard.cam.slice();commit('c')}else{draft.clear();sceneNodes().forEach((g,i)=>draft.set(g,clipboard.nodes[i]));commit('m')}$('status').textContent=`Đã dán và lưu key ${LAYER_NAME[L]} tại ${time.toFixed(2)}s`}
$('copyPose').onclick=copyPose;$('pastePose').onclick=pastePose;for(let id of ['ghost','trail','ghostGap','speed'])$(id).onchange=()=>$(id).blur();
// One explicit recoverable local backup, never silently replaces the default project.
const backupKey='ai-motion-studio:'+location.pathname+':backup';
function backupInfo(){try{let raw=localStorage.getItem(backupKey);if(!raw){$('restoreBackup').disabled=true;return}let b=JSON.parse(raw);$('restoreBackup').disabled=false;$('backupStatus').textContent='Bản tự lưu: '+new Date(b.savedAt).toLocaleString('vi-VN');}catch(e){$('restoreBackup').disabled=true;$('backupStatus').textContent='Không đọc được bản tự lưu trên trình duyệt'}}
function autoSave(){try{localStorage.setItem(backupKey,JSON.stringify({savedAt:Date.now(),time,project}));backupInfo()}catch(e){$('backupStatus').textContent='Tự lưu thất bại (bộ nhớ trình duyệt). Hãy xuất JSON.'}}
$('restoreBackup').onclick=()=>{if(!project||recording)return;try{let b=JSON.parse(localStorage.getItem(backupKey));if(!b?.project)return;if(!confirm('Khôi phục bản tự lưu? Hãy xuất JSON hiện tại trước nếu cần giữ.'))return;snapshot();load(b.project);seek(b.time||0);$('status').textContent='Đã khôi phục bản tự lưu · Có thể hoàn tác'}catch(e){$('status').textContent='Không khôi phục được: '+e.message}};backupInfo();
// Lightweight helper lines in their own scene; excluded from mask and recording.
const guideScene=new T.Scene(), guideMaterials=[new T.LineBasicMaterial({color:0x52b9ff,transparent:true,opacity:.48,depthTest:false}),new T.LineBasicMaterial({color:0xffa04b,transparent:true,opacity:.48,depthTest:false}),new T.LineBasicMaterial({color:0xffdf6b,transparent:true,opacity:.9,depthTest:false})];let guideCache='';
function clearGuides(){for(let g of [...guideScene.children]){guideScene.remove(g);g.geometry.dispose()}}
function lineGuide(points,mat,segments=false){if(points.length<2)return;let geo=new T.BufferGeometry().setFromPoints(points);guideScene.add(segments?new T.LineSegments(geo,mat):new T.Line(geo,mat))}
function ghostPoints(){let points=[];for(let a of actors){if(selected?.actor&&selected.actor!==a.spec.id)continue;for(let [n,g] of Object.entries(a.joints)){if(/finger|toe/.test(n)||g.parent===a.root)continue;points.push(worldPos(g.parent),worldPos(g))}}return points}
function guidePoint(t){if(!selected)return new T.Vector3().fromArray(cameraPosition(cameraState(t)));return worldPos(selected.g)}
function renderGuides(){if(recording||playing||(!$('ghost').checked&&!$('trail').checked))return;let gap=Number($('ghostGap').value),key=[revision,time,selected?JSON.stringify([selected.kind,selected.actor,selected.name,selected.index]):'camera',$('ghost').checked,$('trail').checked,gap].join('|');if(key!==guideCache){guideCache=key;clearGuides();try{if($('ghost').checked){for(let [sign,mat] of [[-1,guideMaterials[0]],[1,guideMaterials[1]]]){let t=Math.max(0,Math.min(project.duration,time+sign*gap));if(t===time)continue;evaluate(t);scene.updateMatrixWorld(true);lineGuide(ghostPoints(),mat,true)}}if($('trail').checked){let lo=Math.max(0,time-1),hi=Math.min(project.duration,time+1),pts=[];for(let i=0;i<=24;i++){let t=lo+(hi-lo)*i/24;if(selected){evaluate(t);scene.updateMatrixWorld(true)}pts.push(guidePoint(t))}lineGuide(pts,guideMaterials[2])}}finally{evaluate();applyDraft();scene.updateMatrixWorld(true)}}if(guideScene.children.length){let old=renderer.autoClear;renderer.autoClear=false;renderer.clearDepth();renderer.render(guideScene,camera);renderer.autoClear=old}}
fetch('./project.json',{cache:'no-store'}).then(r=>r.json()).then(p=>load(p)).catch(e=>$('status').textContent=e.message);

// ---------- v0.12: version check, validator panel, JSON optimizer, hand presets ----------
{let meta=document.querySelector('meta[name=app-version]')?.content;if(meta!==APP_VERSION)$('status').textContent=`Cảnh báo: giao diện v${meta} nhưng engine v${APP_VERSION} · tải lại cứng (Cmd+Shift+R)`}
function showReport(r){let el=$('validation');if(!el)return;let lines=[...r.errors.map(m=>'✖ '+m),...r.warnings.map(m=>'⚠ '+m)];el.textContent=lines.length?lines.slice(0,60).join('\n')+(lines.length>60?`\n… còn ${lines.length-60} mục`:''):'✔ Dữ liệu hợp lệ';$('validationSummary').textContent=`Kiểm tra dữ liệu · ${r.errors.length} lỗi · ${r.warnings.length} cảnh báo`;$('validationBox').open=r.errors.length>0;if(r.errors.length)showTab('export')}
$('validateBtn').onclick=()=>{if(!project)return;let r=validate(project);showReport(r);$('validationBox').open=true;$('status').textContent=`Kiểm tra: ${r.errors.length} lỗi, ${r.warnings.length} cảnh báo`};
$('optimizeBtn').onclick=()=>{if(!project||recording)return;let t=time,{project:out,report}=optimize(project);if(report.keysAfter===report.keysBefore&&report.tracksAfter===report.tracksBefore){$('status').textContent='JSON đã gọn, không có key dư';return}snapshot();load(out);seek(t);autoSave();$('status').textContent=`Đã tối ưu: ${report.keysBefore} → ${report.keysAfter} key · Có thể hoàn tác`};
function presetHands(actorId){return new Set(project.tracks.filter(t=>t.actor===actorId&&isPresetTrack(t)).map(t=>t.joint[0]))}
for(let [k,v] of Object.entries(HAND_PRESETS)){let o=document.createElement('option');o.value=k;o.textContent=v.label;$('handPreset').append(o)}$('handPreset').value='relaxed';
function applyHandPreset(){if(!project||recording)return;let name=$('handPreset').value,s=selected;if(!s||!s.actor){$('status').textContent='Chọn nhân vật hoặc một khớp tay trước';return}let side=$('handSide').value,sides=side==='auto'?(/^([LR])_/.exec(s.name||'')?[s.name[0]]:['L','R']):side==='both'?['L','R']:[side];
 playing=false;snapshot();commitPrior=keyTimes('m').filter(k=>frameOf(k)<frameOf(time)).at(-1)||0;let a=actors.find(a=>a.spec.id===s.actor),t=Math.min(project.duration,Math.round(time*project.fps)/project.fps),ease=easeChoice();
 for(let sd of sides){let joints=fingerJoints(sd),explicit=project.tracks.some(tr=>tr.actor===a.spec.id&&joints.includes(tr.joint));
  if(explicit){let ang=presetAngles(name,sd);for(let j of joints)for(let ax of ['x','y','z'])put(a.spec.id,j,ax,ang[j][ax])}
  else{let tr=project.tracks.find(tr=>tr.actor===a.spec.id&&tr.joint===sd+'_hand'&&tr.axis==='preset');if(!tr){tr={actor:a.spec.id,joint:sd+'_hand',axis:'preset',keys:[]};if(frameOf(t)>0){tr.keys.push([0,'open','hold']);if(frameOf(commitPrior)>0)tr.keys.push([commitPrior,'open','hold'])}project.tracks.push(tr)}tr.keys=tr.keys.filter(k=>!atFrame(k[0],t));tr.keys.push([t,name,ease]);tr.keys.sort((x,y)=>x[0]-y[0])}
  for(let j of joints)draft.delete(a.joints[j])}
 revision++;refreshMarkers();autoSave();invalidate();$('status').textContent=`Preset "${HAND_PRESETS[name].label}" · ${a.spec.id} · tay ${sides.map(x=>x==='L'?'trái':'phải').join(' + ')} tại ${t.toFixed(2)}s`}
$('applyPreset').onclick=applyHandPreset;for(let id of ['handPreset','handSide'])$(id).onchange=()=>$(id).blur();

// ======================= v0.13 editor: gizmo, libraries, timeline ops, notes, report, export, agent API =======================
let recordSize=null;const VIDEO_SIZES={view:null,'1280x720':[1280,720],'720x1280':[720,1280],'1080x1080':[1080,1080],'1920x1080':[1920,1080]};
function aspectLabel(){let v=$('videoSize').value;return {'1280x720':'16:9','1920x1080':'16:9','720x1280':'9:16','1080x1080':'1:1'}[v]||'theo khung xem'}
function easeChoice(){let v=$('ease').value;if(v!=='bezier')return v;let n=$('bezier').value.split(',').map(Number);return n.length===4&&n.every(Number.isFinite)?`cubic-bezier(${n.join(',')})`:'smooth'}
$('ease').onchange=()=>{$('bezier').style.display=$('ease').value==='bezier'?'':'none';$('ease').blur()};
// --- XYZ gizmo on the selected joint / actor / object (separate scene: never in the mask pass or the video) ---
const gizmoScene=new T.Scene(),gizmo=new TransformControls(camera,canvas);gizmo.setSize(.75);gizmoScene.add(gizmo);let gizmoPrev=null;
gizmo.addEventListener('mouseDown',()=>{playing=false;gizmoPrev=gizmo.object?.rotation.clone()});
gizmo.addEventListener('objectChange',()=>{let g=gizmo.object;if(!g)return;if(gizmoPrev){let r=g.rotation;for(let ax of ['x','y','z'])r[ax]+=Math.round((gizmoPrev[ax]-r[ax])/(2*Math.PI))*2*Math.PI;gizmoPrev=r.clone()}if(selected?.kind==='object'&&$('tool').value==='scale')for(let ax of ['x','y','z'])g.scale[ax]=Math.max(.001,g.scale[ax]);if($('tool').value==='rotate'&&clampJoint(g))gizmoPrev=g.rotation.clone();rememberNode(g);$('status').textContent=(selected?.label||'')+' · K để lưu keyframe toàn cảnh';invalidate()});
gizmo.addEventListener('change',invalidate);
function syncGizmo(){let mode=$('tool').value,s=selected,show=!recording&&!playing&&s&&$('gizmoOn').checked&&((mode==='rotate')||(mode==='move'&&s.kind!=='joint')||(mode==='scale'&&s.kind==='object'));if(!show){if(gizmo.object)gizmo.detach();return}let m={rotate:'rotate',move:'translate',scale:'scale'}[mode];if(gizmo.mode!==m)gizmo.setMode(m);gizmo.setSpace(mode==='rotate'&&s.kind==='joint'?'local':'world');let yOnly=mode==='rotate'&&s.kind==='actor';gizmo.showX=!yOnly;gizmo.showZ=!yOnly;if(gizmo.object!==s.g)gizmo.attach(s.g)}
function renderGizmo(){syncGizmo();if(!gizmo.object)return;let old=renderer.autoClear;renderer.autoClear=false;renderer.clearDepth();renderer.render(gizmoScene,camera);renderer.autoClear=old}
// --- shared helpers ---
function afterEdit(msg){revision++;$('time').max=project.duration;$('duration').value=project.duration;refreshMarkers();autoSave();invalidate();if(msg)$('status').textContent=msg}
function needActor(){if(!selected?.actor){$('status').textContent='Chọn một nhân vật (bấm vào thân/khớp) trước';return null}return selected.actor}
function clearActorDraft(id){let a=actors.find(a=>a.spec.id===id);if(!a)return;draft.delete(a.root);for(let g of Object.values(a.joints))draft.delete(g)}
const nowT=()=>Math.min(project.duration,Math.round(time*project.fps)/project.fps);
// --- pose library ---
for(let [k,v] of Object.entries(POSES)){let o=document.createElement('option');o.value=k;o.textContent=v.label;$('poseSel').append(o)}
function doApplyPose(){if(!project||recording)return;let id=needActor();if(!id)return;playing=false;snapshot();try{applyPose(project,id,$('poseSel').value,nowT(),{ease:easeChoice(),ground:$('poseGround').checked});clearActorDraft(id);afterEdit(`Tư thế "${POSES[$('poseSel').value].label}" · ${id} tại ${nowT().toFixed(2)}s`)}catch(e){$('status').textContent=e.message}}
function doMirror(){if(!project||recording)return;let id=needActor();if(!id)return;playing=false;draw();let a=actors.find(a=>a.spec.id===id),rot={};for(let [n,g] of Object.entries(a.joints)){let r=fkRot.has(g)&&!draft.has(g)?fkRot.get(g):g.rotation;rot[n]=[r.x/rad,r.y/rad,r.z/rad]}snapshot();mirrorPose(project,id,nowT(),{rot,ease:easeChoice()});clearActorDraft(id);afterEdit(`Đã lật trái ↔ phải tư thế ${id} tại ${nowT().toFixed(2)}s`)}
$('applyPose').onclick=doApplyPose;$('mirrorPose').onclick=doMirror;$('poseSel').onchange=()=>$('poseSel').blur();
// --- motion library ---
function fillMotions(){let cur=$('motionSel').value;$('motionSel').replaceChildren();for(let [k,v] of Object.entries(listMotions(project))){let o=document.createElement('option');o.value=k;o.textContent=(v.builtIn?'':'★ ')+v.label;$('motionSel').append(o)}if(cur)$('motionSel').value=cur;if(!$('motionSel').value)$('motionSel').selectedIndex=0;motionParamsUI()}
function motionParamsUI(){let m=listMotions(project)[$('motionSel').value];let ps=new Set(m?.params||[]);for(let [id,p] of [['mDistanceL','distance'],['mDirectionL','direction'],['mHeightL','height'],['mSideL','side']])$(id).style.display=ps.has(p)?'':'none'}
$('motionSel').onchange=()=>{motionParamsUI();$('motionSel').blur()};
function doAddMotion(){if(!project||recording)return;let id=needActor();if(!id)return;playing=false;let name=$('motionSel').value,num=x=>{let v=parseFloat($(x).value);return Number.isFinite(v)?v:undefined},o={speed:num('mSpeed')||1,duration:num('mDuration'),distance:num('mDistance'),direction:num('mDirection')||0,height:num('mHeight'),side:$('mSide').value};
 snapshot();try{let r=applyMotion(project,id,name,nowT(),o);clearActorDraft(id);afterEdit(`＋ ${listMotions(project)[name].label} · ${id} · ${r.start.toFixed(2)}–${r.end.toFixed(2)}s (Space để xem, J/L nhảy key)`)}catch(e){history.pop();$('status').textContent=e.message}}
$('addMotion').onclick=doAddMotion;
// --- timeline: select / drag / copy / stretch keyframes ---
let selFrames=new Set(),selLayer='m',dotDragged=false,dotDrag=null,railDrag=null;const fr=t=>Math.round(t*project.fps);
function toggleSel(L,f){if(selLayer!==L){selFrames.clear();selLayer=L}selFrames.has(f)?selFrames.delete(f):selFrames.add(f);refreshMarkers()}
function selTimes(){return keyTimes(selLayer).filter(t=>selFrames.has(fr(t)))}
function updateSelInfo(){let ts=selTimes();$('selInfo').textContent=ts.length?`Đã chọn ${ts.length} mốc ${LAYER_NAME[selLayer]} (${ts[0].toFixed(2)}–${ts.at(-1).toFixed(2)}s)`:'Kéo trên thanh để chọn vùng keyframe';for(let id of ['scaleRange','pasteRange','deleteRange','saveClip'])$(id).disabled=!ts.length;$('saveClip').disabled||=selLayer==='c'}
function dotDown(e,L,f){if(e.button!==0||recording)return;e.stopPropagation();let frames=selLayer===L&&selFrames.has(f)?[...selFrames]:[f];dotDrag={x:e.clientX,L,frames,copy:e.altKey,moved:false,df:0,w:$('rail').clientWidth};window.addEventListener('pointermove',dotMove);window.addEventListener('pointerup',dotUp,{once:true})}
function dotMove(e){if(!dotDrag)return;let dx=e.clientX-dotDrag.x;if(!dotDrag.moved&&Math.abs(dx)<4)return;dotDrag.moved=true;dotDrag.df=Math.round(dx/dotDrag.w*project.duration*project.fps);for(let f of dotDrag.frames){let b=markerButtons.get(dotDrag.L+f);if(b)b.style.left=Math.max(0,Math.min(100,(f+dotDrag.df)/project.fps/project.duration*100))+'%'}$('status').textContent=`${dotDrag.copy?'Sao chép':'Dời'} ${dotDrag.frames.length} mốc ${dotDrag.df>=0?'+':''}${(dotDrag.df/project.fps).toFixed(2)}s (giữ Alt khi bấm để sao chép)`}
function dotUp(){window.removeEventListener('pointermove',dotMove);let d=dotDrag;dotDrag=null;if(!d?.moved)return;dotDragged=true;setTimeout(()=>dotDragged=false,0);if(!d.df){refreshMarkers();return}snapshot();moveKeys(project,d.frames,d.df/project.fps,{copy:d.copy,layer:LAYER_LIB[d.L]});selLayer=d.L;selFrames=new Set(d.frames.map(f=>f+d.df).filter(f=>f>=0));afterEdit(`${d.copy?'Đã sao chép':'Đã dời'} ${d.frames.length} mốc ${(d.df/project.fps).toFixed(2)}s · Có thể hoàn tác`);seek(Math.max(0,time))}
$('rail').addEventListener('pointerdown',e=>{if(e.button!==0||!project||recording||e.target.closest('.dot'))return;let r=$('rail').getBoundingClientRect();railDrag={x0:e.clientX,r,L:e.clientY>r.top+r.height/2?'c':'m'};$('railSel').style.display='none';window.addEventListener('pointermove',railMove);window.addEventListener('pointerup',railUp,{once:true})});
function railMove(e){if(!railDrag)return;let {x0,r}=railDrag,a=Math.max(r.left,Math.min(x0,e.clientX)),b=Math.min(r.right,Math.max(x0,e.clientX));if(b-a<4)return;Object.assign($('railSel').style,{display:'block',left:(a-r.left)+'px',width:(b-a)+'px',top:railDrag.L==='c'?'50%':'0',height:'50%'})}
function railUp(e){window.removeEventListener('pointermove',railMove);let d=railDrag;railDrag=null;$('railSel').style.display='none';if(!d)return;let {x0,r}=d,toT=x=>Math.max(0,Math.min(1,(x-r.left)/r.width))*project.duration;if(Math.abs(e.clientX-x0)<4){selFrames.clear();seek(toT(e.clientX));return}let t1=toT(Math.min(x0,e.clientX)),t2=toT(Math.max(x0,e.clientX));if(!e.shiftKey||selLayer!==d.L)selFrames.clear();selLayer=d.L;for(let t of keyTimes(d.L))if(t>=t1-1e-9&&t<=t2+1e-9)selFrames.add(fr(t));refreshMarkers()}
function deleteSelection(){let n=selFrames.size;if(!n)return;snapshot();deleteFrames(project,[...selFrames],{layer:LAYER_LIB[selLayer]});selFrames.clear();afterEdit(`Đã xoá ${n} mốc · Có thể hoàn tác`);seek(time)}
$('deleteRange').onclick=deleteSelection;
$('pasteRange').onclick=()=>{let ts=selTimes();if(!ts.length)return;let delta=nowT()-ts[0];if(Math.abs(delta)<1e-9){$('status').textContent='Tua tới mốc muốn dán trước';return}snapshot();moveKeys(project,ts.map(fr),delta,{copy:true,layer:LAYER_LIB[selLayer]});selFrames=new Set(ts.map(t=>fr(t+delta)));afterEdit(`Đã sao chép ${ts.length} mốc tới ${nowT().toFixed(2)}s`);seek(time)};
$('scaleRange').onclick=()=>{let ts=selTimes(),k=parseFloat($('scaleFactor').value);if(ts.length<2||!(k>0)){$('status').textContent='Chọn ≥ 2 mốc và hệ số > 0 (0.5 = nhanh gấp đôi)';return}snapshot();let r=scaleRange(project,ts[0],ts.at(-1),k,{layer:LAYER_LIB[selLayer]});selFrames=new Set(ts.map(t=>fr(ts[0]+(t-ts[0])*k)));afterEdit(`Đã co giãn ×${k} · các key phía sau dời ${r.shift>=0?'+':''}${r.shift.toFixed(2)}s`);seek(time)};
$('saveClip').onclick=()=>{if(selLayer==='c'){$('status').textContent='Đang chọn key camera · hãy chọn vùng trên hàng chuyển động';return}let id=needActor(),ts=selTimes();if(!id||ts.length<2){if(id)$('status').textContent='Chọn vùng ≥ 2 mốc';return}let name=prompt('Tên chuyển động (lưu vào thư viện của dự án):',id+'_clip');if(!name)return;snapshot();extractClip(project,id,ts[0],ts.at(-1),{name:name.trim(),label:name.trim()});fillMotions();$('motionSel').value=name.trim();afterEdit(`Đã lưu "${name}" (${(ts.at(-1)-ts[0]).toFixed(2)}s) vào thư viện chuyển động`)};
// --- notes (motion intent) ---
function renderNotes(){let el=$('notes');el.replaceChildren();el.classList.toggle('empty',!(project.notes||[]).length);for(let [i,n] of (project.notes||[]).entries()){let d=document.createElement('div');d.className='note';d.style.left=Math.min(100,n.t/project.duration*100)+'%';if(n.until!==undefined)d.style.width=Math.max(.6,(n.until-n.t)/project.duration*100)+'%';d.textContent=n.text;d.title=`${n.t.toFixed(2)}${n.until!==undefined?'–'+n.until.toFixed(2):''}s · ${n.text}\nBấm: tới · Nhấp đúp: sửa · Chuột phải: xoá`;d.style.top=(i%2)*15+'px';d.onclick=()=>seek(n.t);d.ondblclick=()=>{let t=prompt('Sửa ghi chú:',n.text);if(t==null)return;snapshot();n.text=t;afterEdit('Đã sửa ghi chú')};d.oncontextmenu=e=>{e.preventDefault();snapshot();project.notes.splice(i,1);afterEdit('Đã xoá ghi chú · Có thể hoàn tác')};el.append(d)}}
function doNote(){if(!project||recording)return;let ts=selTimes(),text=prompt('Ghi chú ý đồ tại '+nowT().toFixed(2)+'s (vd: A đấm thẳng, B né trái):');if(!text)return;snapshot();addNote(project,{t:ts.length>1?ts[0]:nowT(),until:ts.length>1?ts.at(-1):undefined,text,actor:selected?.actor});afterEdit('Đã thêm ghi chú')}
$('addNote').onclick=doNote;
// --- automatic check & AI report ---
function showFullReport(r){let el=$('validation');el.replaceChildren();let rows=[...r.validation.errors.map(m=>({sev:'error',message:m})),...r.validation.warnings.map(m=>({sev:'warning',message:m})),...r.motion.map(i=>({sev:i.severity,message:`${i.from?.toFixed?.(2)??''}${i.to!==undefined&&i.to!==i.from?'–'+i.to.toFixed(2):''}s ${i.message}`,fix:i.fix,i}))];
 if(!rows.length){el.textContent='✔ Không phát hiện lỗi chuyển động';}for(let row of rows.slice(0,120)){let d=document.createElement('div');d.className='issue '+row.sev;d.textContent=(row.sev==='error'?'✖ ':row.sev==='warning'?'⚠ ':'ℹ ')+row.message;if(row.fix)d.title='Cách sửa: '+row.fix;if(row.i?.from!==undefined)d.onclick=()=>{seek(row.i.from);let a=actors.find(a=>a.spec.id===row.i.actor);if(a)select({kind:'actor',actor:a.spec.id,g:a.root,label:a.spec.id})};el.append(d)}
 $('validationSummary').textContent=`Kiểm tra · ${r.summary.errors} lỗi · ${r.summary.warnings} cảnh báo`;$('validationBox').open=true;showTab('export')}
$('validateBtn').onclick=()=>{if(!project)return;let r=fullReport(project);showFullReport(r);$('status').textContent=`Kiểm tra chuyển động: ${r.summary.errors} lỗi, ${r.summary.warnings} cảnh báo · bấm từng dòng để tới chỗ lỗi`};
$('reportBtn').onclick=()=>{if(!project)return;let r=fullReport(project);showFullReport(r);save(new Blob([JSON.stringify(r,null,1)],{type:'application/json'}),'motion-report.json');$('status').textContent='Đã xuất motion-report.json · đưa cho Claude Code kèm project.json để tự sửa'};
$('promptBtn').onclick=()=>{if(!project)return;let txt=makePrompt(project,{aspect:aspectLabel()});save(new Blob([txt],{type:'text/plain'}),'prompt.txt');navigator.clipboard?.writeText(txt).catch(()=>{});$('status').textContent='Đã xuất prompt.txt (và chép vào clipboard)'};
for(let id of ['videoSize','gizmoOn','poseGround','mSide'])$(id).addEventListener('change',()=>{$(id).blur();invalidate()});
fillMotions();{let _load=load;load=function(p){_load(p);fillMotions();selFrames.clear();updateSelInfo()}}
// --- agent API in the browser console: same commands as the CLI ---
window.ams={version:APP_VERSION,catalog,get project(){return JSON.parse(JSON.stringify(project))},
 run(cmds){snapshot();let t=time,r=runCommands(project,Array.isArray(cmds)?cmds:[cmds]);load(r.project);seek(Math.min(t,project.duration));afterEdit('AI: đã chạy '+r.results.length+' lệnh');return r.results},
 report(){return fullReport(project)},prompt(o){return makePrompt(project,o)},brief(level='detailed'){return makeAiBrief(project,{level})},inspect(t=time){return inspect(project,t)},bake(o){return bakeProject(project,o)},load(json){snapshot();load(json);seek(0);autoSave()}};
$('bakeBtn').onclick=()=>{if(!project)return;$('status').textContent='Đang bake…';setTimeout(()=>{let {project:out,report}=bakeProject(project);save(new Blob([JSON.stringify(out)],{type:'application/json'}),'project-v011.json');$('status').textContent=`Đã xuất JSON chuẩn v0.11: ${report.keys} key, sai lệch tối đa ${report.maxJointError_mm} mm (ghi chú không có trong v0.11)`},20)};

// ======================= v0.14: manual editing comfort =======================
// Auto-key: every finished edit (gizmo, drag, IK, arrows, number fields, R) is saved as a whole-scene keyframe.
const pref=(k,v)=>{try{if(v===undefined)return localStorage.getItem('ams:'+k);localStorage.setItem('ams:'+k,v)}catch(e){return null}};
if(pref('autoKey')==='0')$('autoKey').checked=false;$('autoKey').onchange=()=>{pref('autoKey',$('autoKey').checked?'1':'0');$('autoKey').blur();$('status').textContent=$('autoKey').checked?'Auto-key BẬT: chỉnh xong là tự lưu keyframe':'Auto-key TẮT: nhớ bấm K để lưu'};
function autoCommit(){if(!project||recording||!$('autoKey').checked||(!draft.size&&!camDraft))return;let t=time;commit();$('status').textContent='✓ Đã tự lưu keyframe tại '+t.toFixed(2)+'s (Ctrl+Z để hoàn tác)'}
gizmo.addEventListener('mouseUp',()=>setTimeout(autoCommit,0));
canvas.addEventListener('pointerup',()=>{if(draft.size)setTimeout(autoCommit,0)});
let arrowTimer=null;window.addEventListener('keyup',e=>{if(/^Arrow/.test(e.code)&&$('tool').value!=='camera'&&draft.size){clearTimeout(arrowTimer);arrowTimer=setTimeout(autoCommit,250)}});
// --- quick joint picker ---
const GROUPS=[['Thân',j=>/^(hips|spine|chest|neck|head)$/.test(j)],['Tay trái',j=>/^L_(clavicle|shoulder|elbow|forearm|wrist)$/.test(j)],['Tay phải',j=>/^R_(clavicle|shoulder|elbow|forearm|wrist)$/.test(j)],['Chân trái',j=>/^L_(hip|knee|ankle)$/.test(j)],['Chân phải',j=>/^R_(hip|knee|ankle)$/.test(j)],['Ngón tay trái',j=>/^L_finger/.test(j)],['Ngón tay phải',j=>/^R_finger/.test(j)],['Ngón chân',j=>/_toe/.test(j)]];
const PARENT=Object.fromEntries(RIG.map(([n,p])=>[n,p])),CHILD={};for(let [n,p] of RIG)if(p&&!CHILD[p])CHILD[p]=n;
function syncPicker(){let el=$('jointPick'),s=selected;el.replaceChildren();if(!s?.actor&&s?.kind!=='object'){let o=document.createElement('option');o.textContent='— chọn nhân vật trên màn hình hoặc Tab —';o.value='';el.append(o);el.value='';return}
 if(s.kind==='object'){let o=document.createElement('option');o.textContent=s.label;el.append(o);return}
 let a=actors.find(a=>a.spec.id===s.actor),o=document.createElement('option');o.value='$root';o.textContent=s.actor+' · toàn thân (di chuyển / quay)';el.append(o);
 for(let [g,f] of GROUPS){let og=document.createElement('optgroup');og.label=g;for(let j of Object.keys(a.joints).filter(f)){let op=document.createElement('option');op.value=j;op.textContent=j;og.append(op)}el.append(og)}el.value=s.kind==='joint'?s.name:'$root'}
function pickJoint(actorId,name){let a=actors.find(a=>a.spec.id===actorId);if(!a)return;if(name==='$root'||!name)select({kind:'actor',actor:a.spec.id,g:a.root,label:a.spec.id});else select({kind:'joint',actor:a.spec.id,name,g:a.joints[name],label:a.spec.id+' / '+name});if($('tool').value==='camera')setTool('rotate');invalidate()}
$('jointPick').onchange=()=>{if(selected?.actor)pickJoint(selected.actor,$('jointPick').value);$('jointPick').blur()};
{let _sel=select;select=function(s){_sel(s);syncPicker();renderInspector()}}
// --- inspector: exact numbers for the selection (wheel = small step, Shift+wheel = big step) ---
function inspectorRows(){let s=selected;if(!s)return [];let g=s.g;const deg=(obj,ax)=>({get:()=>obj[ax]/rad,set:v=>{obj[ax]=v*rad},step:1,unit:'°'}),m=(obj,ax)=>({get:()=>obj[ax],set:v=>{obj[ax]=v},step:.01,unit:'m'});
 if(s.kind==='joint')return [['Xoay',['x','y','z'].map(ax=>({ax,...deg(g.rotation,ax)}))]];
 if(s.kind==='actor')return [['Vị trí',['x','y','z'].map(ax=>({ax,...m(g.position,ax)}))],['Hướng',[{ax:'yaw',...deg(g.rotation,'y')}]]];
 return [['Vị trí',['x','y','z'].map(ax=>({ax,...m(g.position,ax)}))],['Xoay',['x','y','z'].map(ax=>({ax,...deg(g.rotation,ax)}))],['Kích thước',['x','y','z'].map(ax=>({ax,...m(g.scale,ax),set:v=>{g.scale[ax]=Math.max(.01,v)}}))]]}
let inspInputs=[];
function renderInspector(){let el=$('inspector');el.replaceChildren();inspInputs=[];for(let [title,fields] of inspectorRows()){let lab=document.createElement('div');lab.className='inspTitle';lab.textContent=title;el.append(lab);for(let f of fields){let w=document.createElement('label');w.className='insp';w.textContent=f.ax.toUpperCase();let i=document.createElement('input');i.type='number';i.step=f.step;i.title=f.unit==='°'?'độ · cuộn chuột: ±1° (Shift ±10°)':'mét · cuộn chuột: ±1cm (Shift ±10cm)';
  const apply=v=>{if(!Number.isFinite(v)||!selected)return;playing=false;f.set(v);rememberNode(selected.g);invalidate();draw()};
  i.onchange=()=>{apply(parseFloat(i.value));autoCommit()};i.onkeydown=e=>{if(e.key==='Enter')i.blur()};
  i.addEventListener('wheel',e=>{e.preventDefault();let v=f.get()+(e.deltaY<0?1:-1)*f.step*(e.shiftKey?10:1);apply(+v.toFixed(4));i.value=+v.toFixed(f.unit==='°'?1:3);clearTimeout(i._t);i._t=setTimeout(autoCommit,400)},{passive:false});
  w.append(i);el.append(w);inspInputs.push([i,f])}}updateInspector()}
function updateInspector(){for(let [i,f] of inspInputs)if(document.activeElement!==i)i.value=+f.get().toFixed(f.unit==='°'?1:3)}
{let _draw=draw;draw=function(){_draw();updateInspector()}}
// --- keyboard: [ parent, ] child, Tab next character, R reset joint ---
window.addEventListener('keydown',e=>{if(!project||recording||editingText(e)||e.ctrlKey||e.metaKey||e.altKey||$('helpDlg').open)return;let c=e.code;
 if(c==='Tab'){e.preventDefault();if(!actors.length)return;let i=actors.findIndex(a=>a.spec.id===selected?.actor),n=actors[(i+(e.shiftKey?-1:1)+actors.length)%actors.length];pickJoint(n.spec.id,selected?.kind==='joint'?selected.name:'$root');return}
 if((c==='BracketLeft'||c==='BracketRight')&&selected?.actor){e.preventDefault();let cur=selected.kind==='joint'?selected.name:null,next=c==='BracketLeft'?(cur?PARENT[cur]:null):(cur?CHILD[cur]:'hips');pickJoint(selected.actor,next||'$root');return}
 if(c==='KeyR'&&selected){e.preventDefault();if(e.repeat)return;playing=false;let g=selected.g;if(selected.kind==='joint')g.rotation.set(0,0,0);else if(selected.kind==='object')g.rotation.set(0,0,0);else return;rememberNode(g);draw();$('status').textContent=selected.label+' về 0°';autoCommit()}},true);
// --- loop playback inside the selected key range ---
{let _toggle=togglePlay;togglePlay=function(){let ts=selTimes();if(!playing&&$('loopSel').checked&&ts.length>1&&(time<ts[0]||time>=ts.at(-1)))time=ts[0];_toggle()}}
$('play').onclick=()=>togglePlay();
// --- collapsible panels remember their state ---
for(let d of document.querySelectorAll('details[data-key]')){let v=pref('panel:'+d.dataset.key);if(v!==null)d.open=v==='1';d.addEventListener('toggle',()=>pref('panel:'+d.dataset.key,d.open?'1':'0'))}
syncPicker();
// checkboxes give focus back so Space / shortcuts keep working
for(let cb of document.querySelectorAll('input[type=checkbox]'))cb.addEventListener('change',()=>cb.blur());

// ======================= v0.15: UI shell (tabs, floating toolbar, help) =======================
function showTab(name){if(!document.querySelector(`.tab[data-tab="${name}"]`))name='edit';for(let b of document.querySelectorAll('.tabs button'))b.classList.toggle('on',b.dataset.tab===name);for(let t of document.querySelectorAll('.tab'))t.classList.toggle('on',t.dataset.tab===name);pref('tab',name)}
for(let b of document.querySelectorAll('.tabs button'))b.addEventListener('click',()=>{showTab(b.dataset.tab);b.blur()});
showTab(pref('tab')||'edit');
// floating toolbar drives the (hidden) tool / axis / camera selects, and mirrors keyboard changes
for(let b of document.querySelectorAll('[data-tool]'))b.addEventListener('click',()=>{if(recording)return;setTool(b.dataset.tool);b.blur();syncToolbar();invalidate()});
for(let b of document.querySelectorAll('[data-axis]'))b.addEventListener('click',()=>{setAxis(b.dataset.axis);b.blur();syncToolbar()});
for(let b of document.querySelectorAll('[data-cam]'))b.addEventListener('click',()=>{$('cameraMode').value=b.dataset.cam;$('cameraMode').onchange();b.blur();syncToolbar();invalidate()});
function syncToolbar(){let t=$('tool').value,a=$('axis').value,c=$('cameraMode').value;
 for(let b of document.querySelectorAll('[data-tool]'))b.classList.toggle('on',b.dataset.tool===t);
 for(let b of document.querySelectorAll('[data-axis]'))b.classList.toggle('on',b.dataset.axis===a);
 for(let b of document.querySelectorAll('[data-cam]'))b.classList.toggle('on',b.dataset.cam===c);
 $('axisSeg').classList.toggle('dim',t==='camera'||t==='ik');$('camSeg').classList.toggle('dim',t!=='camera')}
{let _d=draw;draw=function(){_d();syncToolbar()}}
window.addEventListener('keyup',syncToolbar);syncToolbar();
// help dialog
$('helpBtn').onclick=()=>{$('helpDlg').showModal();$('helpBtn').blur()};$('helpClose').onclick=()=>$('helpDlg').close();
$('helpDlg').addEventListener('click',e=>{if(e.target===$('helpDlg'))$('helpDlg').close()});
window.addEventListener('keydown',e=>{if(e.key==='?'&&!editingText(e)&&!$('helpDlg').open){e.preventDefault();$('helpDlg').showModal()}});
// full status text on hover (the bar truncates long messages)
new MutationObserver(()=>{$('status').title=$('status').textContent}).observe($('status'),{childList:true,characterData:true,subtree:true});
// context hint at the bottom of the viewport follows the active tool
const TOOL_HINT={rotate:'Bấm khớp để chọn · kéo vòng màu để xoay · chỉnh số chính xác ở cột phải',move:'Bấm nhân vật / vật thể · kéo mũi tên màu để di chuyển theo trục',scale:'Bấm vật thể · kéo khối màu để đổi kích thước',ik:'Kéo tay, chân, khuỷu, gối · kéo đầu / cổ / ngực / cột sống để uốn thân · kéo hông để dời cả người · vai để nhún vai'},CAM_HINT={orbit:'Kéo trái để xoay quanh điểm nhìn · kéo phải hoặc Shift + kéo để dịch · cuộn để zoom',pan:'Kéo để dịch camera ngang / dọc · cuộn để zoom',fly:'Kéo để đổi hướng nhìn · WASD đi, Q/E xuống/lên · cuộn để tiến/lùi'};
{let _s=syncToolbar;syncToolbar=function(){_s();let t=$('tool').value,h=t==='camera'?CAM_HINT[$('cameraMode').value]:TOOL_HINT[t];if(h&&$('navHint').textContent!==h)$('navHint').textContent=h}}
{let upd=()=>{let w=$('motionSel').value==='walk';$('motionHint').textContent=w?'Quãng đường âm = bước lùi, vẫn nhìn về phía trước.':'Chọn nhân vật trước. Chuyển động nối từ tư thế hiện tại, tự khoá chân và ghi chú.'};$('motionSel').addEventListener('change',upd);upd()}
syncToolbar();
// while the help dialog is open, shortcuts are paused and Esc only closes it
window.addEventListener('keydown',e=>{if(!$('helpDlg').open)return;if(e.key==='Escape'||e.key==='?'){e.preventDefault();$('helpDlg').close()}e.stopImmediatePropagation()},true);

// ======================= v0.16: named props =======================
// Name / description of the selected prop (one undo step per edit, autosaved, exported in JSON + prompt)
let objEditSnap=false;const selObj=()=>selected?.kind==='object'?selected.index:null;
function syncObjCard(){let i=selObj(),card=$('objCard');card.hidden=i==null;$('handCard').hidden=i!=null;$('jointPick').hidden=i!=null;$('jointCardTitle').textContent=i!=null?'Vị trí · xoay · kích thước':'Khớp';if(i==null)return;let o=project.objects[i];if(document.activeElement!==$('objName'))$('objName').value=objectName(o,i);if(document.activeElement!==$('objDesc'))$('objDesc').value=o.desc||'';$('objShape').value=PROP_SHAPES[o.shape]?o.shape:''}
function editObj(field,v){let i=selObj();if(i==null)return;if(!objEditSnap){snapshot();objEditSnap=true}let o=project.objects[i];if(field==='desc'){v=v.trim();if(v)o.desc=v;else delete o.desc}else o.name=v;renderLegend();renderLabels(true)}
function finishObjEdit(){let i=selObj();if(i!=null){let o=project.objects[i];if(!(o.name||'').trim())o.name=`Vật thể ${i+1}`;o.name=o.name.trim();selected.label=o.name;$('selection').textContent=o.name;syncObjCard();renderLegend();renderLabels(true)}if(objEditSnap){objEditSnap=false;autoSave();$('status').textContent='Đã lưu tên / mô tả vật thể · Ctrl+Z để hoàn tác'}}
$('objName').addEventListener('input',()=>editObj('name',$('objName').value));$('objDesc').addEventListener('input',()=>editObj('desc',$('objDesc').value));
for(let id of ['objName','objDesc']){$(id).addEventListener('change',finishObjEdit);$(id).addEventListener('blur',finishObjEdit)}
$('objName').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('objName').blur()}});
{let _sel=select;select=function(s){if(objEditSnap)finishObjEdit();_sel(s);syncObjCard();renderLabels(true)}}
// Legend: click a row to select that character / prop
{let _rl=renderLegend;renderLegend=function(){_rl();[...$('legend').children].forEach((row,k)=>{row.title='Bấm để chọn';row.onclick=()=>{if(recording)return;if(k<actors.length){let a=actors[k];select({kind:'actor',actor:a.spec.id,g:a.root,label:a.spec.id})}else{let i=k-actors.length;select({kind:'object',index:i,g:props[i],label:objectName(project.objects[i],i)});if($('tool').value==='camera')setTool('move')}invalidate()}})}}
// Floating name tags over props (DOM overlay: never captured in the recorded video)
let labelEls=[];
// Name tags: props (top of the box) and characters (above the head). DOM overlay → never in the recorded video.
function renderLabels(force){let box=$('labels');if(!project||!box)return;let show=$('showLabels').checked&&!recording;box.style.display=show?'':'none';if(!show)return;
 let n=props.length+actors.length;if(force||labelEls.length!==n){box.replaceChildren();labelEls=[];props.forEach((g,i)=>{let d=document.createElement('div');d.className='objLabel';d.style.setProperty('--c',outlineColor(actors.length+i));box.append(d);labelEls.push(d)});actors.forEach((a,k)=>{let d=document.createElement('div');d.className='objLabel charLabel';d.style.setProperty('--c',outlineColor(k));box.append(d);labelEls.push(d)})}
 let w=$('view').clientWidth,h=$('view').clientHeight,v=new T.Vector3(),c=new T.Vector3();
 const place=(d,anchorTop,anchorMid,text,tip,on)=>{if(d.textContent!==text)d.textContent=text;d.title=tip||'';let p=anchorTop.project(camera),m=anchorMid.project(camera),vis=m.z<1&&m.z>-1&&Math.abs(m.x)<1.05&&Math.abs(m.y)<1.05;d.style.display=vis?'':'none';if(!vis)return;
  let x=((p.z<1?p.x:m.x)+1)/2*w,y=(1-(p.z<1?p.y:m.y))/2*h;d.style.left=Math.min(w-60,Math.max(60,x)).toFixed(1)+'px';d.style.top=Math.min(h-4,Math.max(24,y)).toFixed(1)+'px';d.classList.toggle('on',!!on)};
 props.forEach((g,i)=>{g.getWorldPosition(c);v.copy(c);v.y+=Math.abs(g.scale.y)/2;place(labelEls[i],v.clone(),c.clone(),objectName(project.objects[i],i),project.objects[i].desc,selected?.kind==='object'&&selected.index===i)});
 actors.forEach((a,k)=>{a.joints.head.getWorldPosition(c);v.copy(c);v.y+=.24;let sp=a.spec;place(labelEls[props.length+k],v.clone(),c.clone(),sp.name?`${sp.id} · ${sp.name}`:sp.id,sp.desc,selected?.actor===sp.id)})}
{let _d=draw;draw=function(){_d();renderLabels()}}
$('showLabels').addEventListener('change',()=>{pref('labels',$('showLabels').checked?'1':'0');renderLabels(true);invalidate()});if(pref('labels')==='0')$('showLabels').checked=false;
{let _load=load;load=function(p){_load(p);renderLabels(true);syncObjCard()}}

// ======================= v0.17: add / duplicate / delete props, character names =======================
function rebuildScene(){let t=time;load(project);seek(Math.min(t,project.duration))}
function selectObjIndex(i){select({kind:'object',index:i,g:props[i],label:objectName(project.objects[i],i)});if($('tool').value==='camera'||$('tool').value==='ik')setTool('move')}
function doAddProp(key){let d=PROP_SHAPES[key];if(!d||!project||recording)return;playing=false;let st=viewState();snapshot();let i=addObject(project,{name:d.label,desc:d.desc,shape:key,color:d.color,size:d.size.slice(),position:[+st[3].toFixed(2),+(d.size[1]/2).toFixed(3),+st[5].toFixed(2)]});rebuildScene();selectObjIndex(i);setTool('move');showTab('edit');autoSave();$('status').textContent=`Đã thêm "${objectName(project.objects[i],i)}" · muốn cầm: chọn tay ở thẻ Cầm / thả, bấm ✊ Cầm rồi "Đặt khít vào lòng bàn tay"`}
function doAddObject(){if(!project||recording)return;playing=false;let st=viewState();snapshot();let i=addObject(project,{position:[+st[3].toFixed(2),.25,+st[5].toFixed(2)],size:[.5,.5,.5]});rebuildScene();selectObjIndex(i);setTool('move');showTab('edit');autoSave();$('status').textContent=`Đã thêm "${objectName(project.objects[i],i)}" · gõ tên ở tab Chỉnh, kéo mũi tên để đặt vị trí`;setTimeout(()=>{$('objName').focus();$('objName').select()},30)}
function doDuplicateObject(){let i=selObj();if(i==null||recording)return;playing=false;snapshot();let j=duplicateObject(project,i,time);rebuildScene();selectObjIndex(j);autoSave();$('status').textContent=`Đã nhân bản thành "${objectName(project.objects[j],j)}"`}
function doDeleteObject(){let i=selObj();if(i==null||recording)return;playing=false;let name=objectName(project.objects[i],i);snapshot();removeObject(project,i);rebuildScene();select(null);autoSave();$('status').textContent=`Đã xoá "${name}" · Ctrl+Z để hoàn tác`}
$('addObj').onclick=()=>{doAddObject();$('addObj').blur()};$('addObj2').onclick=doAddObject;$('dupObj').onclick=doDuplicateObject;
{let sel=$('objShape'),groups={};sel.append(new Option('Hộp',''));for(let [k,d] of Object.entries(PROP_SHAPES))(groups[d.group]??=[]).push([k,d]);
 for(let [g,items] of Object.entries(groups)){let og=document.createElement('optgroup');og.label=g;for(let [k,d] of items)og.append(new Option(d.label,k));sel.append(og)}
 sel.onchange=()=>{let i=selObj();if(i==null||recording)return;snapshot();let o=project.objects[i];if(sel.value)o.shape=sel.value;else delete o.shape;autoSave();invalidate();sel.blur();$('status').textContent='Đã đổi hình dáng · kích thước giữ nguyên, chỉnh bằng Co giãn nếu cần'};
 let host=$('propLib');for(let [g,items] of Object.entries(groups)){let h=document.createElement('div');h.className='proplabel';h.textContent=g;let grid=document.createElement('div');grid.className='propgrid';for(let [k,d] of items){let b=document.createElement('button');b.textContent=d.label;b.title=`Thêm ${d.label} (${d.size.map(v=>v.toFixed(2)).join('×')} m) tại điểm camera đang nhìn`;b.onclick=()=>{doAddProp(k);b.blur()};grid.append(b)}host.append(h,grid)}}$('delObj').onclick=doDeleteObject;
// Character display name / description (id stays the key used by tracks)
let charEditSnap=false;const selChar=()=>selected?.actor?project.characters.find(c=>c.id===selected.actor):null;
function syncCharCard(){let c=selChar();$('charCard').hidden=!c;if(!c)return;if(c.name&&selected){let t=`${c.id} · ${c.name}`+(selected.kind==='joint'?' / '+selected.name:'');if($('selection').textContent!==t)$('selection').textContent=t}$('charId').textContent='mã '+c.id;if(document.activeElement!==$('charName'))$('charName').value=c.name||'';if(document.activeElement!==$('charDesc'))$('charDesc').value=c.desc||''}
function editChar(field,v){let c=selChar();if(!c)return;if(!charEditSnap){snapshot();charEditSnap=true}v=field==='name'?v:v.trim();if(v.trim())c[field]=v;else delete c[field];renderLegend();renderLabels(true)}
function finishCharEdit(){let c=selChar();if(c&&typeof c.name==='string'){c.name=c.name.trim();if(!c.name)delete c.name}syncCharCard();if(charEditSnap){charEditSnap=false;autoSave();renderLegend();renderLabels(true);$('status').textContent='Đã lưu tên / mô tả nhân vật · Ctrl+Z để hoàn tác'}}
$('charName').addEventListener('input',()=>editChar('name',$('charName').value));$('charDesc').addEventListener('input',()=>editChar('desc',$('charDesc').value));
for(let id of ['charName','charDesc']){$(id).addEventListener('change',finishCharEdit);$(id).addEventListener('blur',finishCharEdit)}
$('charName').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('charName').blur()}});
{let _sel=select;select=function(s){if(charEditSnap)finishCharEdit();_sel(s);syncCharCard()}}
{let _load=load;load=function(p){_load(p);syncCharCard()}}

// ======================= v0.18: ai-brief.json =======================
if(pref('briefLevel'))$('briefLevel').value=pref('briefLevel');$('briefLevel').addEventListener('change',()=>pref('briefLevel',$('briefLevel').value));
$('briefBtn').onclick=()=>{if(!project||recording)return;playing=false;$('status').textContent='Đang tạo ai-brief.json…';$('briefBtn').disabled=true;setTimeout(()=>{try{let lv=$('briefLevel').value,b=makeAiBrief(project,{level:lv}),txt=stringifyBrief(b);save(new Blob([txt],{type:'application/json'}),'ai-brief.json');let kb=txt.length/1024,size=kb>1024?(kb/1024).toFixed(1)+' MB':Math.round(kb)+' KB';
 $('status').textContent=`Đã xuất ai-brief.json (${size}, ${b.beats.length} nhịp, ${b.trajectory.samples} mẫu)`+(kb>400?' · file lớn: AI chat giới hạn độ dài thì chọn mức Chuẩn':'')}catch(e){$('status').textContent='Không tạo được ai-brief: '+e.message}finally{$('briefBtn').disabled=false}},20)};

// ======================= v0.19: characters hold and release props =======================
const _hv=new T.Vector3(),_hq=new T.Quaternion(),_he=new T.Euler(),_ho=new T.Quaternion();
function applyAttachments(t){if(!project)return;props.forEach((g,i)=>{if(draft.has(g))return;let h=attachAt(project,i,t);if(!h)return;let a=actors.find(a=>a.spec.id===h.to),j=a?.joints[h.joint];if(!j)return;j.updateWorldMatrix(true,false);j.getWorldPosition(_hv);j.getWorldQuaternion(_hq);
 g.position.set(...h.offset).applyQuaternion(_hq).add(_hv);_ho.setFromEuler(_he.set(h.rot[0]*rad,h.rot[1]*rad,h.rot[2]*rad,'XYZ'));g.quaternion.copy(_hq).multiply(_ho)})}
{let _ad=applyDraft;applyDraft=function(){_ad();applyAttachments(time)}}
// moving / rotating a held prop changes the grip of the current hold (saved with the keyframe)
{let _c=commit;commit=function(which){let regrip=[];if(project&&which!=='c')props.forEach((g,i)=>{if(!draft.has(g))return;let h=attachAt(project,i,time);if(h)regrip.push({i,h,pos:g.getWorldPosition(new T.Vector3()),q:g.getWorldQuaternion(new T.Quaternion())})});_c(which);
 if(!regrip.length)return;for(let r of regrip){let a=actors.find(a=>a.spec.id===r.h.to),j=a?.joints[r.h.joint];if(!j)continue;j.updateWorldMatrix(true,false);let jp=j.getWorldPosition(new T.Vector3()),jq=j.getWorldQuaternion(new T.Quaternion()),inv=jq.clone().invert();
  let off=r.pos.clone().sub(jp).applyQuaternion(inv),rq=inv.multiply(r.q),e=new T.Euler().setFromQuaternion(rq,'XYZ'),tr=project.tracks.find(x=>x.actor==='@object:'+r.i&&x.axis==='attach'),k=tr?.keys.find(k=>Math.abs(k[0]-r.h.from)<1e-9);
  if(k)k[1]={...k[1],offset:off.toArray().map(v=>+v.toFixed(4)),rot:[e.x,e.y,e.z].map(v=>+(v/rad).toFixed(2))}}revision++;autoSave();invalidate();draw();$('status').textContent='Đã chỉnh kiểu cầm (áp dụng cho cả lần cầm này) · Ctrl+Z để hoàn tác'}}
// hold panel
function fillHoldWho(){let el=$('holdWho'),cur=el.value;el.replaceChildren();for(let a of actors)for(let [j,lab] of Object.entries(HOLD_JOINTS)){let o=document.createElement('option');o.value=a.spec.id+'|'+j;o.textContent=`${a.spec.name?a.spec.id+' · '+a.spec.name:a.spec.id} — ${lab}`;el.append(o)}if(cur&&[...el.options].some(o=>o.value===cur))el.value=cur}
function nearestHand(i){let g=props[i],v=g.getWorldPosition(new T.Vector3()),best=null,bd=Infinity;for(let a of actors)for(let j of ['R_wrist','L_wrist']){let d=a.joints[j].getWorldPosition(new T.Vector3()).distanceTo(v);if(d<bd){bd=d;best=a.spec.id+'|'+j}}return best}
function syncHoldCard(){let i=selObj();$('holdCard').hidden=i==null;if(i==null)return;fillHoldWho();let h=attachAt(project,i,time),holds=propHolds(project,i);
 if(h){let a=project.characters.find(c=>c.id===h.to);$('holdState').textContent=`Đang được ${a?.name?h.to+' · '+a.name:h.to} cầm (${HOLD_JOINTS[h.joint]||h.joint}) từ ${h.from.toFixed(2)}s`;$('holdWho').value=h.to+'|'+h.joint}
 else{$('holdState').textContent=holds.length?`Tự do lúc này · có ${holds.length} lần cầm: `+holds.map(x=>`${x.by} ${x.from.toFixed(1)}–${x.to.toFixed(1)}s`).join(', '):'Tự do (chưa ai cầm)';if(document.activeElement!==$('holdWho')){let n=nearestHand(i);if(n)$('holdWho').value=n}}
 $('releaseBtn').disabled=$('dropBtn').disabled=$('snapGripBtn').disabled=!h}
function holdAction(fn,msg){let i=selObj();if(i==null||recording)return;playing=false;if(draft.size)commit();snapshot();try{let r=fn(i);rebuildScene();selectObjIndex(i);autoSave();$('status').textContent=msg(r,i)}catch(e){history.pop();$('status').textContent=e.message}}
$('grabBtn').onclick=()=>holdAction(i=>{let [who,j]=$('holdWho').value.split('|');return grabObject(project,i,who,j,time,{handPreset:$('autoHand').checked?'auto':null})},(r,i)=>`✊ ${$('holdWho').selectedOptions[0].textContent} cầm "${objectName(project.objects[i],i)}" từ ${nowT().toFixed(2)}s`+(r.distanceM>.25?' · vật thể đang cách tay '+r.distanceM.toFixed(2)+' m: bấm "Đặt khít vào lòng bàn tay" nếu muốn':''));
$('releaseBtn').onclick=()=>holdAction(i=>releaseObject(project,i,time,{handPreset:$('autoHand').checked?'auto':null}),(r,i)=>`Đã thả "${objectName(project.objects[i],i)}" tại ${r.t.toFixed(2)}s · tua tới sau rồi kéo vật thể tới chỗ rơi (tự keyframe)`);
$('dropBtn').onclick=()=>holdAction(i=>dropObject(project,i,time),(r,i)=>`⤓ "${objectName(project.objects[i],i)}" rơi xuống sàn lúc ${r.landAt.toFixed(2)}s tại x=${r.landing[0]}, z=${r.landing[2]} · chỉnh lại keyframe tuỳ ý`);
$('snapGripBtn').onclick=()=>holdAction(i=>snapToHand(project,i,time),(r,i)=>`Đã đặt "${objectName(project.objects[i],i)}" khít vào lòng bàn tay · xoay vật thể nếu muốn đổi hướng`);
$('holdWho').addEventListener('change',()=>$('holdWho').blur());
{let _sel=select;select=function(s){_sel(s);syncHoldCard()}}
{let _sk=seek;seek=function(t){_sk(t);syncHoldCard()}}
{let _load=load;load=function(p){_load(p);syncHoldCard()}}

// ======================= v0.19: JSON panel (copy out / paste in) =======================
let jsonDirty=false;
function jsonInfo(msg,kind){let el=$('jsonInfo');el.textContent=msg;el.className='hint'+(kind?' '+kind:'')}
const jsonSize=t=>{let kb=new Blob([t]).size/1024;return kb>1024?(kb/1024).toFixed(1)+' MB':Math.max(1,Math.round(kb))+' KB'};
function fillJson(txt,label){$('jsonText').value=txt;jsonDirty=false;$('jsonText').scrollTop=0;jsonInfo(`${label} · ${jsonSize(txt)} · ${txt.split('\n').length} dòng`)}
function fillProject(){fillJson(stringifyProject(project),'Project hiện tại')}
function openJson(){if(!project)return;playing=false;if(!jsonDirty||!$('jsonText').value.trim())fillProject();$('jsonDlg').showModal();$('jsonText').focus();$('jsonText').setSelectionRange(0,0)}
$('jsonBtn').onclick=()=>{openJson();$('jsonBtn').blur()};$('jsonBtn2').onclick=openJson;$('jsonClose').onclick=()=>$('jsonDlg').close();
$('jsonDlg').addEventListener('click',e=>{if(e.target===$('jsonDlg'))$('jsonDlg').close()});
window.addEventListener('keydown',e=>{if(!$('jsonDlg').open)return;if(e.key==='Escape'){e.preventDefault();$('jsonDlg').close()}e.stopImmediatePropagation()},true);
$('jsonText').addEventListener('input',()=>{jsonDirty=true;jsonInfo('Đã sửa · bấm Kiểm tra hoặc Nạp vào cảnh')});
$('jsonFill').onclick=fillProject;
$('jsonFillBrief').onclick=()=>{jsonInfo('Đang tạo ai-brief…');setTimeout(()=>{try{fillJson(stringifyBrief(makeAiBrief(project,{level:$('briefLevel').value})),'ai-brief ('+$('briefLevel').selectedOptions[0].textContent.split('·')[0].trim()+')')}catch(e){jsonInfo(e.message,'err')}},20)};
$('jsonClear').onclick=()=>{$('jsonText').value='';jsonDirty=true;$('jsonText').focus();jsonInfo('Ô trống · dán JSON vào (Cmd/Ctrl+V)')};
$('jsonCopy').onclick=async()=>{let t=$('jsonText').value;if(!t.trim()){jsonInfo('Ô đang trống','err');return}try{await navigator.clipboard.writeText(t);jsonInfo(`✓ Đã sao chép ${jsonSize(t)} vào clipboard`,'ok')}catch(e){$('jsonText').focus();$('jsonText').select();let okc=false;try{okc=document.execCommand('copy')}catch(_){}jsonInfo(okc?`✓ Đã sao chép ${jsonSize(t)}`:'Trình duyệt chặn sao chép tự động · nội dung đã được bôi đen, bấm Cmd/Ctrl+C',okc?'ok':'err')}};
$('jsonPaste').onclick=async()=>{try{let t=await navigator.clipboard.readText();if(!t.trim()){jsonInfo('Clipboard trống','err');return}$('jsonText').value=t;jsonDirty=true;checkJson()}catch(e){$('jsonText').focus();$('jsonText').select();jsonInfo('Trình duyệt chặn đọc clipboard · bấm vào ô rồi Cmd/Ctrl+V','err')}};
function jsonKind(v){if(Array.isArray(v))return v.length&&v.every(x=>x&&typeof x.op==='string')?'commands':'unknown';if(v&&typeof v==='object'){if(Array.isArray(v.commands))return 'commands';if(v.format==='ai-motion-studio/ai-brief')return 'brief';if(Array.isArray(v.characters)&&Array.isArray(v.tracks))return 'project'}return 'unknown'}
function parseJsonBox(){let t=$('jsonText').value.trim();if(!t)throw Error('Ô đang trống · dán JSON vào trước');try{return JSON.parse(t)}catch(e){let m=/position (\d+)/.exec(e.message),where='';if(m){let pos=+m[1],before=t.slice(0,pos),line=before.split('\n').length,col=pos-before.lastIndexOf('\n');where=` (dòng ${line}, cột ${col})`;$('jsonText').focus();$('jsonText').setSelectionRange(pos,Math.min(t.length,pos+1))}throw Error('JSON sai cú pháp'+where+': '+e.message.replace(/ in JSON at position \d+.*$/,''))}}
function checkJson(){try{let v=parseJsonBox(),k=jsonKind(v);
 if(k==='project'){let r=validate(migrate(v));if(r.errors.length){jsonInfo(`Project có ${r.errors.length} lỗi: ${r.errors.slice(0,3).join(' · ')}`,'err');return null}jsonInfo(`✓ Project hợp lệ · ${v.characters.length} nhân vật, ${(v.objects||[]).length} vật thể, ${v.duration}s${r.warnings.length?' · '+r.warnings.length+' cảnh báo':''} · Nạp sẽ thay toàn bộ cảnh`,'ok');return {k,v}}
 if(k==='commands'){let cmds=Array.isArray(v)?v:v.commands,r=runCommands(project,cmds),bad=r.results.filter(x=>!x.ok);if(bad.length){jsonInfo(`${bad.length}/${cmds.length} lệnh lỗi: `+bad.slice(0,3).map(b=>`#${b.i} ${b.op}: ${b.error}`).join(' · '),'err');return null}jsonInfo(`✓ ${cmds.length} lệnh hợp lệ · Nạp sẽ áp vào cảnh hiện tại`,'ok');return {k,v:cmds,result:r.project}}
 if(k==='brief'){jsonInfo('Đây là ai-brief (để gửi AI đọc), không nạp vào cảnh được · dán project.json hoặc danh sách lệnh','err');return null}
 jsonInfo('Không nhận ra JSON này · cần project (có characters + tracks) hoặc danh sách lệnh [{"op":…}]','err');return null}catch(e){jsonInfo(e.message,'err');return null}}
$('jsonCheck').onclick=checkJson;
$('jsonApply').onclick=()=>{let c=checkJson();if(!c||recording)return;let t=time;snapshot();try{if(c.k==='project'){load(c.v);seek(0);$('status').textContent='Đã nạp project từ bảng JSON · Ctrl+Z để quay lại cảnh cũ'}else{load(c.result);seek(Math.min(t,project.duration));$('status').textContent=`Đã áp ${c.v.length} lệnh từ bảng JSON · Ctrl+Z để hoàn tác`}autoSave();jsonDirty=false;$('jsonDlg').close()}catch(e){history.pop();jsonInfo('Không nạp được: '+e.message,'err')}};
// ======================= v0.20: reference video / image over the viewport =======================
const ref={kind:null,url:null,name:'',tg:null};
function refPrefs(){try{return JSON.parse(pref('ref')||'{}')||{}}catch(e){return {}}}
function saveRefPrefs(){let o=refPrefs();o.opacity=+$('refOpacity').value;o.flip=$('refFlip').checked;if(ref.name){o.last=ref.name;o.files=o.files||{};delete o.files[ref.name];o.files[ref.name]={offset:+$('refOffset').value||0,rate:+$('refRate').value||1};let ks=Object.keys(o.files);while(ks.length>20)delete o.files[ks.shift()]}pref('ref',JSON.stringify(o))}
function refTarget(){return (+$('refOffset').value||0)+time*(+$('refRate').value||1)}
function refInfo(){let v=$('refVideo');if(!ref.kind){let last=refPrefs().last;$('refInfo').textContent=last?`Lần trước: ${last} · chọn lại file để dùng tiếp (giữ chỉnh lệch cũ).`:'Chưa có. Kéo thả file vào khung 3D cũng được.';return}
 $('refInfo').textContent=ref.kind==='image'?`Ảnh: ${ref.name}`:`${ref.name} · dài ${Number.isFinite(v.duration)?v.duration.toFixed(2)+'s':'…'} · đang hiện giây ${v.currentTime.toFixed(2)}${$('refLayer').classList.contains('out')?' (ngoài video)':''}`}
function syncRef(){let L=$('refLayer'),v=$('refVideo'),on=!!ref.kind&&$('refShow').checked&&!recording;if(L.hidden===on){L.hidden=!on;$('refBtn').classList.toggle('on',on)}if(ref.kind!=='video')return;if(!on){if(!v.paused)v.pause();ref.tg=null;return}
 let tg=refTarget(),d=v.duration,out=tg<0||(Number.isFinite(d)&&tg>d+1e-3);if(out!==L.classList.contains('out')){L.classList.toggle('out',out);refInfo()}if(out){if(!v.paused)v.pause();ref.tg=null;return}
 if(playing){let r=Math.min(16,Math.max(.0625,Number($('speed').value)*(+$('refRate').value||1)));if(Math.abs(v.playbackRate-r)>1e-6)v.playbackRate=r;if(v.paused){v.currentTime=tg;v.play().catch(()=>{})}else if(!v.seeking&&Math.abs(v.currentTime-tg)>.15)v.currentTime=tg;ref.tg=null}
 else{let was=!v.paused;if(was)v.pause();if(was||ref.tg==null||Math.abs(ref.tg-tg)>1e-4){ref.tg=tg;v.currentTime=tg}}}
{let _draw=draw;draw=function(...a){let r=_draw.apply(this,a);try{syncRef()}catch(e){}return r}}
// currentTime may lag right after pause/seek → re-check once the browser reports a settled frame
function refFix(){let v=$('refVideo');if(ref.kind!=='video'||playing||recording||!$('refShow').checked||v.seeking)return;let tg=refTarget();if(tg<0||tg>v.duration)return;if(Math.abs(v.currentTime-tg)>.002){ref.tg=tg;v.currentTime=tg}}
function refKind(f){return f.type.startsWith('video/')||/\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name)?'video':f.type.startsWith('image/')||/\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name)?'image':null}
function setRef(file){if(!file)return;let kind=refKind(file);if(!kind){$('status').textContent='Không phải video / ảnh: '+file.name;return}
 clearRef(true);ref.kind=kind;ref.name=file.name;ref.url=URL.createObjectURL(file);let L=$('refLayer');L.className=kind;L.classList.toggle('flip',$('refFlip').checked);
 let sv=refPrefs().files?.[file.name];$('refOffset').value=sv?sv.offset:0;$('refRate').value=sv?sv.rate:1;
 if(kind==='video'){let v=$('refVideo');v.onloadedmetadata=()=>{refInfo();syncRef()};v.onseeked=()=>{refInfo();refFix()};v.onpause=refFix;v.onerror=()=>{if(ref.kind==='video')$('status').textContent='Trình duyệt không mở được video này · thử .mp4 (H.264) hoặc .webm'};v.src=ref.url}else $('refImg').src=ref.url;
 $('refShow').disabled=false;$('refClear').disabled=false;for(let el of [$('refOffset'),$('refRate'),...document.querySelectorAll('[data-refnudge]')])el.disabled=kind!=='video';
 $('refShow').checked=true;saveRefPrefs();refInfo();syncRef();$('status').textContent=`Tham chiếu: ${file.name} · B ẩn/hiện · chỉnh độ đậm, lệch thời gian ở tab Cảnh`}
function clearRef(keep){let v=$('refVideo');v.pause();v.onerror=null;v.removeAttribute('src');v.load();$('refImg').removeAttribute('src');if(ref.url)URL.revokeObjectURL(ref.url);ref.kind=null;ref.url=null;ref.name='';ref.tg=null;$('refLayer').className='';$('refLayer').hidden=true;$('refBtn').classList.remove('on');
 if(!keep){$('refShow').checked=false;$('refShow').disabled=true;$('refClear').disabled=true;for(let el of [$('refOffset'),$('refRate'),...document.querySelectorAll('[data-refnudge]')])el.disabled=true;refInfo()}}
function toggleRef(){if(!ref.kind){$('refFile').click();return}$('refShow').checked=!$('refShow').checked;syncRef();$('status').textContent=$('refShow').checked?'Hiện tham chiếu':'Ẩn tham chiếu'}
$('refFile').onchange=e=>{setRef(e.target.files[0]);e.target.value=''};
$('refClear').onclick=()=>{clearRef();$('status').textContent='Đã bỏ tham chiếu'};
$('refShow').onchange=()=>syncRef();
$('refBtn').onclick=()=>{toggleRef();$('refBtn').blur()};
$('refOpacity').oninput=()=>{$('refLayer').style.opacity=$('refOpacity').value/100;saveRefPrefs()};
$('refFlip').onchange=()=>{$('refLayer').classList.toggle('flip',$('refFlip').checked);saveRefPrefs()};
for(let id of ['refOffset','refRate'])$(id).addEventListener('input',()=>{saveRefPrefs();syncRef()});
for(let b of document.querySelectorAll('[data-refnudge]'))b.onclick=()=>{let k=b.dataset.refnudge,f=1/(project?.fps||30),d=k==='-f'?-f:k==='+f'?f:+k;$('refOffset').value=+((+$('refOffset').value||0)+d).toFixed(4);saveRefPrefs();syncRef();b.blur()};
window.addEventListener('keydown',e=>{if(e.code!=='KeyB'||!project||recording||editingText(e)||e.ctrlKey||e.metaKey||e.altKey||$('helpDlg').open||$('jsonDlg').open)return;e.preventDefault();if(!e.repeat)toggleRef()});
{let o=refPrefs();if(o.opacity)$('refOpacity').value=o.opacity;$('refLayer').style.opacity=$('refOpacity').value/100;$('refFlip').checked=!!o.flip;clearRef()}
// drag & drop: video/image → reference · project .json → open · my-library.json → merge library. Never let the browser navigate away.
for(let ev of ['dragover','drop'])window.addEventListener(ev,e=>{if([...(e.dataTransfer?.types||[])].includes('Files'))e.preventDefault()});
{let vp=document.querySelector('.viewport'),depth=0,hasFiles=e=>[...(e.dataTransfer?.types||[])].includes('Files');
 vp.addEventListener('dragenter',e=>{if(!hasFiles(e))return;e.preventDefault();depth++;vp.classList.add('drop')});
 vp.addEventListener('dragover',e=>{if(hasFiles(e)){e.preventDefault();e.dataTransfer.dropEffect='copy'}});
 vp.addEventListener('dragleave',()=>{if(--depth<=0){depth=0;vp.classList.remove('drop')}});
 vp.addEventListener('drop',async e=>{e.preventDefault();depth=0;vp.classList.remove('drop');let f=e.dataTransfer.files[0];if(!f||recording)return;
  if(/\.json$/i.test(f.name)||f.type==='application/json'){try{let j=JSON.parse(await f.text());if(j?.type==='ams-my-library'){importLib(j);return}if(jsonKind(j)!=='project')throw Error(f.name+': không phải project JSON');snapshot();load(j);seek(0);autoSave();$('status').textContent=`Đã mở ${f.name} · Ctrl+Z để quay lại cảnh cũ`}catch(err){$('status').textContent=err.message}}else setRef(f)})}

// ======================= v0.20: personal library (poses + clips reused in every project) =======================
let myLib=newLibrary();try{let raw=localStorage.getItem('ams:mylib');if(raw)myLib=normLibrary(JSON.parse(raw))}catch(e){}
function saveMyLib(){try{localStorage.setItem('ams:mylib',JSON.stringify(myLib));return true}catch(e){$('status').textContent='Bộ nhớ trình duyệt đầy · bấm Xuất file để giữ thư viện rồi xoá bớt';return false}}
function editorRot(id){draw();let a=actors.find(a=>a.spec.id===id),rot={};for(let [n,g] of Object.entries(a.joints)){let r=fkRot.has(g)&&!draft.has(g)?fkRot.get(g):g.rotation;rot[n]=[r.x/rad,r.y/rad,r.z/rad]}return rot}
function fillPoses(){let S=$('poseSel'),cur=S.value;S.replaceChildren();let g=document.createElement('optgroup');g.label='Có sẵn';for(let [k,v] of Object.entries(POSES))g.append(new Option(v.label,k));S.append(g);
 let ks=Object.keys(myLib.poses);if(ks.length){let m=document.createElement('optgroup');m.label='★ Của anh';for(let k of ks)m.append(new Option('★ '+k,'my:'+k));S.append(m)}if(cur)S.value=cur;if(!S.value)S.selectedIndex=0}
doApplyPose=function(){if(!project||recording)return;let id=needActor();if(!id)return;playing=false;let v=$('poseSel').value,my=v.startsWith('my:'),pose=my?myLib.poses[v.slice(3)]:v,label=my?v.slice(3):POSES[v]?.label||v;if(!pose){$('status').textContent='Tư thế không còn trong thư viện';return}
 snapshot();try{applyPose(project,id,pose,nowT(),{ease:easeChoice(),ground:$('poseGround').checked});clearActorDraft(id);afterEdit(`Tư thế "${label}" · ${id} tại ${nowT().toFixed(2)}s`)}catch(e){history.pop();$('status').textContent=e.message}};
$('applyPose').onclick=()=>doApplyPose();
$('savePose').onclick=()=>{if(!project||recording)return;let id=needActor();if(!id)return;playing=false;let rot=editorRot(id),name=prompt('Tên tư thế (lưu vào thư viện của anh):','Tư thế '+(Object.keys(myLib.poses).length+1));if(!name?.trim())return;
 let n=libPut(myLib,'poses',name,capturePose(project,id,nowT(),{rot}));if(!saveMyLib()){delete myLib.poses[n];return}refreshMy();$('poseSel').value='my:'+n;$('status').textContent=`★ Đã lưu tư thế "${n}" · P để áp cho nhân vật khác`};
fillMotions=function(){let S=$('motionSel'),cur=S.value;S.replaceChildren();let gB=document.createElement('optgroup'),gP=document.createElement('optgroup'),gM=document.createElement('optgroup');gB.label='Có sẵn';gP.label='Trong cảnh này';gM.label='★ Của anh';
 for(let [k,v] of Object.entries(listMotions(project)))(v.builtIn?gB:gP).append(new Option(v.builtIn?v.label:'★ '+v.label,k));for(let k of Object.keys(myLib.motions))gM.append(new Option('★ '+k,'my:'+k));
 S.append(gB);if(gP.children.length)S.append(gP);if(gM.children.length)S.append(gM);if(cur)S.value=cur;if(!S.value)S.selectedIndex=0;motionParamsUI()};
{const _mpu=motionParamsUI;motionParamsUI=function(){let v=$('motionSel').value,my=v.startsWith('my:');if(my)for(let [id,on] of [['mDistanceL',0],['mDirectionL',1],['mHeightL',0],['mSideL',1]])$(id).style.display=on?'':'none';else _mpu();let custom=my||!listMotions(project)[v]?.builtIn,o=$('mSide').options;o[0].text=custom?'Gốc':'Phải';o[1].text=custom?'Lật trái↔phải':'Trái'}}
{const _add=doAddMotion;doAddMotion=function(){let S=$('motionSel'),v=S.value;if(!project||recording||!v.startsWith('my:'))return _add();let clip=myLib.motions[v.slice(3)];if(!clip){$('status').textContent='Đòn không còn trong thư viện';return}if(!needActor())return;
 let k=useLibMotion(project,clip,v.slice(3));fillMotions();S.value=k;try{_add()}finally{fillMotions();S.value=v;motionParamsUI()}};$('addMotion').onclick=()=>doAddMotion()}
$('saveClip').onclick=()=>{if(selLayer==='c'){$('status').textContent='Đang chọn key camera · hãy chọn vùng trên hàng chuyển động';return}let id=needActor(),ts=selTimes();if(!id||ts.length<2){if(id)$('status').textContent='Chọn vùng ≥ 2 mốc';return}let name=prompt('Tên đòn / chuyển động (lưu vào thư viện của anh, dùng cho mọi cảnh):','Đòn '+(Object.keys(myLib.motions).length+1));if(!name?.trim())return;name=name.trim();
 snapshot();let clip=extractClip(project,id,ts[0],ts.at(-1)),k=useLibMotion(project,clip,name),n=libPut(myLib,'motions',name,clip),ok=saveMyLib();if(!ok)delete myLib.motions[n];refreshMy();$('motionSel').value=ok?'my:'+n:k;motionParamsUI();afterEdit(`★ Đã lưu "${ok?n:k}" (${(ts.at(-1)-ts[0]).toFixed(2)}s)${ok?' vào thư viện của anh':' vào cảnh này'} · dùng lại ở tab Thư viện`)};
function libBtn(t,title,fn){let b=document.createElement('button');b.textContent=t;b.title=title;b.onclick=()=>{b.blur();fn()};return b}
function renderMyLib(){let box=$('myLib');box.replaceChildren();for(let kind of ['poses','motions'])for(let [k,v] of Object.entries(myLib[kind])){let row=document.createElement('div'),tag=document.createElement('small'),nm=document.createElement('span'),info=document.createElement('small');row.className='li';row.dataset.kind=kind;row.dataset.name=k;
  tag.textContent=kind==='poses'?'Tư thế':'Đòn';nm.textContent=k;nm.title=k;info.textContent=kind==='motions'?(+v.duration).toFixed(2)+'s':'';row.append(tag,nm,info,libBtn('Dùng','Áp cho nhân vật đang chọn tại mốc này',()=>useMy(kind,k)),libBtn('✎','Đổi tên',()=>renameMy(kind,k)),libBtn('✕','Xoá khỏi thư viện',()=>deleteMy(kind,k)));box.append(row)}
 let np=Object.keys(myLib.poses).length,nm=Object.keys(myLib.motions).length;$('myLibInfo').textContent=np+nm?`${np} tư thế · ${nm} đòn`:'Chưa có gì. Lưu tư thế ở trên, hoặc chọn vùng trên timeline rồi bấm ★ Lưu chuyển động.';$('myLibExport').disabled=!(np+nm)}
function refreshMy(){fillPoses();fillMotions();renderMyLib()}
function useMy(kind,k){if(kind==='poses'){$('poseSel').value='my:'+k;doApplyPose()}else{$('motionSel').value='my:'+k;motionParamsUI();doAddMotion()}}
function renameMy(kind,k){let n=prompt('Tên mới:',k);if(!n?.trim()||n.trim()===k)return;let item=myLib[kind][k];delete myLib[kind][k];let nn=libPut(myLib,kind,n,item);saveMyLib();refreshMy();$('status').textContent=`Đã đổi tên "${k}" → "${nn}"`}
function deleteMy(kind,k){if(!confirm(`Xoá "${k}" khỏi thư viện của anh? (cảnh đã dùng vẫn giữ nguyên)`))return;delete myLib[kind][k];saveMyLib();refreshMy();$('status').textContent=`Đã xoá "${k}" khỏi thư viện`}
function importLib(j){let r=mergeLibrary(myLib,j);if(!saveMyLib())return;refreshMy();$('status').textContent=`Đã nạp thư viện: thêm ${r.added}${r.same?` · ${r.same} đã có`:''}`}
$('myLibExport').onclick=()=>{save(new Blob([JSON.stringify(myLib)],{type:'application/json'}),'my-library.json');$('status').textContent='Đã xuất my-library.json · kéo thả vào app (hoặc Nạp file) để dùng lại'};
$('myLibFile').onchange=async e=>{let f=e.target.files[0];e.target.value='';if(!f)return;try{importLib(JSON.parse(await f.text()))}catch(err){$('status').textContent='Không nạp được: '+err.message}};
window.addEventListener('storage',e=>{if(e.key!=='ams:mylib')return;try{myLib=normLibrary(JSON.parse(e.newValue||'{}'))}catch(err){myLib=newLibrary()}refreshMy()});
// JSON panel also accepts a my-library file
{const _kind=jsonKind;jsonKind=v=>v?.type==='ams-my-library'?'library':_kind(v);
 const _check=checkJson;checkJson=function(){let v;try{v=parseJsonBox()}catch(e){jsonInfo(e.message,'err');return null}if(jsonKind(v)!=='library')return _check();try{let L=normLibrary(v);jsonInfo(`✓ Thư viện: ${Object.keys(L.poses).length} tư thế, ${Object.keys(L.motions).length} đòn · Nạp sẽ gộp vào thư viện của anh (cảnh không đổi)`,'ok');return {k:'library',v}}catch(e){jsonInfo(e.message,'err');return null}};
 $('jsonCheck').onclick=()=>checkJson();const _apply=$('jsonApply').onclick;$('jsonApply').onclick=()=>{let v;try{v=JSON.parse($('jsonText').value)}catch(e){return _apply()}if(jsonKind(v)!=='library')return _apply();if(checkJson()){importLib(v);jsonDirty=false;$('jsonDlg').close()}}}
Object.assign(window.ams,{myLib:()=>JSON.parse(JSON.stringify(myLib)),ref:()=>({kind:ref.kind,name:ref.name,target:refTarget(),shown:!$('refLayer').hidden,videoTime:$('refVideo').currentTime,paused:$('refVideo').paused})});
refreshMy();
// ======================= v0.21: exports for every pipeline — control video MP4, Google Flow pack, glTF / BVH =======================
let exporting=false;
{const _d=draw;draw=function(...a){if(exporting)return;return _d.apply(this,a)}}
const EXPORT_BTNS=['ctlBtn','flowBtn','glbBtn','bvhBtn','record'];
function exportRange(kind){if(kind!=='sel')return [0,project.duration];let ts=selTimes();if(ts.length<2)throw Error('Chọn vùng ≥ 2 mốc trên timeline trước (hoặc chọn Phạm vi "Cả cảnh")');return [ts[0],ts.at(-1)]}
function exportSize(){let s=VIDEO_SIZES[$('videoSize').value];if(s)return s.slice();return [Math.max(16,$('view').clientWidth&~1),Math.max(16,$('view').clientHeight&~1)]}
const safeName=s=>String(s).replace(/[^\p{L}\p{N}_-]+/gu,'_').slice(0,40)||'x';
async function withExport(size,fn){if(!project||recording)return;let prev=time;exporting=true;recording=true;playing=false;held.clear();draft.clear();camDraft=null;for(let id of EXPORT_BTNS)$(id).disabled=true;if(size){recordSize=size;resize()}
 try{return await fn()}catch(e){$('status').textContent='Không xuất được: '+(e?.message||e);console.warn(e);return null}finally{if(size){recordSize=null;resize()}exporting=false;recording=false;for(let id of EXPORT_BTNS)$(id).disabled=false;time=prev;draw()}}
function frameAt(t){time=t;evaluate();applyDraft();let st=cameraState(t);camera.position.fromArray(cameraPosition(st));camera.lookAt(st[3],st[4],st[5]);setLens(st[6]);camera.updateMatrixWorld(true)}
// depth: linear camera distance, near = white
const depthMat=new T.ShaderMaterial({uniforms:{near:{value:1},far:{value:10}},vertexShader:'varying float vz;void main(){vec4 mv=modelViewMatrix*vec4(position,1.0);vz=-mv.z;gl_Position=projectionMatrix*mv;}',fragmentShader:'uniform float near;uniform float far;varying float vz;void main(){float d=1.0-clamp((vz-near)/(far-near),0.0,1.0);gl_FragColor=vec4(vec3(d),1.0);}'});
const depthFloor=new T.Mesh(new T.PlaneGeometry(80,80).rotateX(-Math.PI/2),depthMat);depthFloor.raycast=()=>{};
function depthRange(t0,t1){let mn=Infinity,mx=-Infinity,see=(q,c,f)=>{let d=V.dot(V.sub(q,c.pos),f);if(d>0){mn=Math.min(mn,d);mx=Math.max(mx,d)}};
 for(let t of frameTimes(project,t0,t1)){let c=cameraAt(project,t),f=c.back.map(v=>-v);for(let a of project.characters){let w=fk(evalPose(project,a.id,t));for(let n of ['head','hips','L_wrist','R_wrist','L_ankle','R_ankle','L_toe2_1','R_toe2_1'])see(w.pos[n],c,f)}(project.objects||[]).forEach((o,i)=>see(propTransform(project,i,t).pos,c,f))}
 if(!Number.isFinite(mn))return [.5,12];return [Math.max(.05,mn-.4),mx+2.5]}
function renderDepth(){let bg=scene.background;scene.background=new T.Color(0);grid.visible=false;for(let e of edgeEntries)e.line.visible=false;scene.add(depthFloor);scene.overrideMaterial=depthMat;
 try{renderer.setRenderTarget(null);renderer.render(scene,camera)}finally{scene.overrideMaterial=null;depthFloor.removeFromParent();grid.visible=true;scene.background=bg;for(let e of edgeEntries)e.line.visible=$('showOutlines').checked}}
const poseCanvas=document.createElement('canvas');
function renderPose(W,H){let ctx=poseCanvas.getContext('2d'),v=new T.Vector3(),inv=camera.matrixWorldInverse,proj=q=>{v.set(q[0],q[1],q[2]).applyMatrix4(inv);if(v.z>-camera.near)return null;v.set(q[0],q[1],q[2]).project(camera);return [(v.x+1)/2*W,(1-v.y)/2*H]};
 drawOpenPose(ctx,project.characters.map(c=>poseKeypoints(fk(evalPose(project,c.id,time)))),proj,{width:W,height:H});return poseCanvas}
const MODE_LABEL={mannequin:'ma-nơ-canh',pose:'khung xương OpenPose',depth:'độ sâu'};
async function encodeVideo(mode,t0,t1,[W,H],tag=''){if(!window.isSecureContext)throw Error('xuất MP4 cần mở app qua https (GitHub Pages) hoặc localhost');if(typeof VideoEncoder==='undefined'||typeof VideoFrame==='undefined')throw Error('trình duyệt chưa hỗ trợ xuất MP4 (cần Chrome / Edge bản mới hoặc Safari 16.4+)');
 let mod;try{mod=await import('https://cdn.jsdelivr.net/npm/mp4-muxer@5.1.3/build/mp4-muxer.mjs')}catch(e){throw Error('không tải được bộ ghép MP4 (cần mạng)')}
 let fps=project.fps,bitrate=Math.max(2e6,Math.round(W*H*fps*.2)),pick=null;
 for(let [mc,codec] of [['avc','avc1.640028'],['avc','avc1.4d0028'],['avc','avc1.42e01f'],['vp9','vp09.00.40.08'],['av1','av01.0.08M.08']]){try{let s=await VideoEncoder.isConfigSupported({codec,width:W,height:H,bitrate,framerate:fps});if(s.supported){pick=[mc,codec];break}}catch(e){}}
 if(!pick)throw Error('không có bộ mã hoá video phù hợp với khung '+W+'×'+H);
 let target=new mod.ArrayBufferTarget(),muxer=new mod.Muxer({target,video:{codec:pick[0],width:W,height:H,frameRate:fps},fastStart:'in-memory'}),err=null,enc=new VideoEncoder({output:(c,m)=>muxer.addVideoChunk(c,m),error:e=>err=e});
 enc.configure({codec:pick[1],width:W,height:H,bitrate,framerate:fps,...(pick[0]==='avc'?{avc:{format:'avc'}}:{})});
 if(mode==='depth'){let r=depthRange(t0,t1);depthMat.uniforms.near.value=r[0];depthMat.uniforms.far.value=r[1]}if(mode==='pose'){poseCanvas.width=W;poseCanvas.height=H}
 let ts=frameTimes(project,t0,t1);for(let i=0;i<ts.length;i++){if(err)throw err;frameAt(ts[i]);let src=renderer.domElement;if(mode==='pose')src=renderPose(W,H);else if(mode==='depth')renderDepth();else renderOutlined();
  let fr=new VideoFrame(src,{timestamp:Math.round(i*1e6/fps),duration:Math.round(1e6/fps)});enc.encode(fr,{keyFrame:i%(fps*2)===0});fr.close();
  while(enc.encodeQueueSize>6)await new Promise(r=>setTimeout(r,2));if(i%8===0){$('status').textContent=`Đang xuất ${tag}${MODE_LABEL[mode]}: ${Math.round(i/ts.length*100)}%`;await new Promise(r=>setTimeout(r,0))}}
 await enc.flush();if(err)throw err;enc.close();muxer.finalize();return {data:new Uint8Array(target.buffer),codec:pick[1],frames:ts.length}}
$('ctlBtn').onclick=()=>{let mode=$('ctlMode').value,range;try{range=exportRange($('ctlRange').value)}catch(e){$('status').textContent=e.message;return}let size=exportSize();
 withExport(size,async()=>{let [t0,t1]=range,modes=mode==='all'?['mannequin','pose','depth']:[mode],files=[],info;
  for(let [k,m] of modes.entries()){let r=await encodeVideo(m,t0,t1,size,modes.length>1?`(${k+1}/3) `:'');files.push({name:`control-${m==='pose'?'openpose':m}.mp4`,data:r.data});info=r}
  if(files.length>1)save(new Blob([zipStore(files)],{type:'application/zip'}),'control-videos.zip');else save(new Blob([files[0].data],{type:'video/mp4'}),files[0].name);
  $('status').textContent=`Đã xuất ${files.map(f=>f.name).join(', ')} · ${size.join('×')} · ${info.frames} khung · ${(t1-t0).toFixed(2)}s · ${info.codec.startsWith('avc')?'H.264':info.codec}`})};
async function pngAt(t){frameAt(t);renderOutlined();let b=await new Promise(r=>renderer.domElement.toBlob(r,'image/png'));return new Uint8Array(await b.arrayBuffer())}
$('flowBtn').onclick=()=>{let range;try{range=exportRange($('flowRange').value)}catch(e){$('status').textContent=e.message;return}let size=exportSize();
 withExport(size,async()=>{let fp=makeFlowPack(project,{t0:range[0],t1:range[1],seg:+$('flowSeg').value,aspect:aspectLabel()}),files=[{name:'00-HUONG-DAN.txt',data:fp.readme},{name:'prompts.txt',data:fp.text}];
  for(let [i,f] of fp.frames.entries()){$('status').textContent=`Đang chụp khung ${i+1}/${fp.frames.length}…`;files.push({name:'khung/'+f.file,data:await pngAt(f.t)});await new Promise(r=>setTimeout(r,0))}
  save(new Blob([zipStore(files)],{type:'application/zip'}),'flow-pack.zip');$('status').textContent=`Đã xuất flow-pack.zip · ${fp.segments.length} đoạn, ${fp.frames.length} khung ${size.join('×')} · mở 00-HUONG-DAN.txt`})};
$('glbBtn').onclick=()=>{if(!project)return;try{let [W,H]=exportSize(),g=makeGLB(project,{aspect:W/H});save(new Blob([g],{type:'model/gltf-binary'}),'scene.glb');$('status').textContent=`Đã xuất scene.glb · ${(g.length/1024).toFixed(0)} KB · ${project.characters.length} nhân vật có xương, ${(project.objects||[]).length} vật thể, camera · Blender: File → Import → glTF 2.0`}catch(e){$('status').textContent='Không xuất được: '+e.message}};
$('bvhBtn').onclick=()=>{if(!project)return;try{let ids=project.characters.map(c=>c.id);if(!ids.length)throw Error('cảnh chưa có nhân vật');if(ids.length===1){save(new Blob([makeBVH(project,ids[0])],{type:'text/plain'}),safeName(ids[0])+'.bvh')}else save(new Blob([zipStore(ids.map(id=>({name:safeName(id)+'.bvh',data:makeBVH(project,id)})))],{type:'application/zip'}),'bvh.zip');
 $('status').textContent=`Đã xuất ${ids.length>1?'bvh.zip ('+ids.join(', ')+')':ids[0]+'.bvh'} · ${Math.round(project.duration*project.fps)+1} frame · Blender: File → Import → Motion Capture (.bvh)`}catch(e){$('status').textContent='Không xuất được: '+e.message}};
Object.assign(window.ams,{glb:()=>makeGLB(project),bvh:id=>makeBVH(project,id),flow:o=>makeFlowPack(project,o)});
// ======================= v0.22: readable graphics (toon shading, contact shadows, floor) + faster handling =======================
// --- Vietnamese joint names (ids stay the same in JSON)
const VN_BASE={hips:'Hông (gốc)',spine:'Lưng',chest:'Ngực',neck:'Cổ',head:'Đầu',clavicle:'Xương đòn',shoulder:'Vai',elbow:'Khuỷu tay',forearm:'Cẳng tay',wrist:'Cổ tay',hip:'Háng',knee:'Gối',ankle:'Cổ chân'},FINGER_VN=['cái','trỏ','giữa','áp út','út'];
function jointVN(n){let m=/^([LR])_(.+)$/.exec(n),side=m?(m[1]==='L'?' trái':' phải'):'',b=m?m[2]:n,f;if(f=/^finger(\d)_(\d)$/.exec(b))return `Ngón ${FINGER_VN[+f[1]]} đốt ${+f[2]+1}${side}`;if(f=/^toe(\d)_(\d)$/.exec(b))return `Ngón chân ${+f[1]+1} đốt ${+f[2]+1}${side}`;return (VN_BASE[b]||b)+side}
{const _sp=syncPicker;syncPicker=function(...a){let r=_sp.apply(this,a);for(let o of $('jointPick').options)if(o.value&&o.value!=='$root'&&o.textContent===o.value)o.textContent=`${jointVN(o.value)} · ${o.value}`;return r}}
{const cap=document.querySelector('.selhead .cap'),_sel=select;select=function(s,...a){let r=_sel.call(this,s,...a);syncPinBtn();cap.textContent=s?.kind==='joint'?'Đang chọn · '+jointVN(s.name):'Đang chọn';$('selection').title=$('selection').textContent;markOwnKeys();return r}}
syncPicker();
let hover=null,hoverEv=null,hoverRaf=0;
// --- lights + toon materials (3 tones), light follows the camera so every angle reads well
const hemi=new T.HemisphereLight(0xffffff,0x8c93a0,.62*Math.PI),keyLight=new T.DirectionalLight(0xffffff,.48*Math.PI);scene.add(hemi,keyLight);
const toonGrad=new T.DataTexture(new Uint8Array([70,160,255]),3,1,T.RedFormat);toonGrad.minFilter=toonGrad.magFilter=T.NearestFilter;toonGrad.generateMipmaps=false;toonGrad.needsUpdate=true;
scene.fog=new T.Fog(0x182332,13,40);
function applyShading(){let on=$('shade').checked,cache=new Map(),conv=m=>{if(!m)return m;if(on){if(!m.isMeshBasicMaterial)return m;if(!cache.has(m)){let t=new T.MeshToonMaterial({color:m.color.clone(),gradientMap:toonGrad,transparent:m.transparent,opacity:m.opacity});t.userData.basic=m;cache.set(m,t)}return cache.get(m)}return m.userData?.basic||m};
 for(let a of actors)a.root.traverse(o=>{if(o.isMesh)o.material=conv(o.material)});for(let o of props)o.material=conv(o.material)}
// --- floor, contact shadows, hover ring, IK handles: children of the grid so the outline mask pass and depth export skip them
const fx=new T.Group();grid.add(fx);
const floorMesh=new T.Mesh(new T.PlaneGeometry(200,200).rotateX(-Math.PI/2),new T.MeshBasicMaterial({color:0x1d2b3d}));floorMesh.position.y=-.004;floorMesh.raycast=()=>{};fx.add(floorMesh);
const blobTex=(()=>{let c=document.createElement('canvas');c.width=c.height=64;let g=c.getContext('2d'),r=g.createRadialGradient(32,32,2,32,32,31);r.addColorStop(0,'rgba(0,0,0,1)');r.addColorStop(.55,'rgba(0,0,0,.55)');r.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=r;g.fillRect(0,0,64,64);let t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;return t})();
const blobGeo=new T.PlaneGeometry(1,1).rotateX(-Math.PI/2);let blobs=[];
function blob(){let m=new T.Mesh(blobGeo,new T.MeshBasicMaterial({map:blobTex,color:0x000000,transparent:true,depthWrite:false,fog:false}));m.raycast=()=>{};m.renderOrder=1;fx.add(m);blobs.push(m);return m}
function buildFx(){for(let m of blobs){m.removeFromParent();m.material.dispose()}blobs=[];for(let a of actors)a.fx={L:blob(),R:blob(),hips:blob()};props.forEach(o=>o.userData.blob=blob())}
const tv=new T.Vector3(),tw=new T.Vector3(),tq=new T.Quaternion(),box=new T.Box3();
function updateShadows(){let on=$('floorFx').checked;floorMesh.visible=on;for(let m of blobs)m.visible=on;if(!on)return;
 for(let a of actors){if(!a.fx)continue;a.root.updateMatrixWorld(true);for(let s of ['L','R']){let g=a.joints[s+'_ankle'],m=a.fx[s];g.localToWorld(tv.set(0,-.025,.07));g.localToWorld(tw.set(0,-.025,.3));let sole=tv.y-.03,h=Math.max(0,sole),k=1+h*1.6,contact=sole<.015;
   m.position.set(tv.x,.003,tv.z);m.rotation.set(0,Math.atan2(tw.x-tv.x,tw.z-tv.z),0);m.scale.set(.2*k,1,.34*k);m.material.opacity=contact?.62:.42*Math.max(0,1-h/.9)}
  let hp=a.joints.hips.getWorldPosition(tv),hm=a.fx.hips;hm.position.set(hp.x,.002,hp.z);hm.scale.set(.75,1,.75);hm.material.opacity=.2*Math.max(0,Math.min(1,(2-hp.y)/1.1))}
 props.forEach(o=>{let m=o.userData.blob;if(!m)return;box.setFromObject(o);let sx=box.max.x-box.min.x,sz=box.max.z-box.min.z,low=Math.max(0,box.min.y);m.position.set((box.min.x+box.max.x)/2,.002,(box.min.z+box.max.z)/2);m.rotation.set(0,0,0);m.scale.set(sx*1.25+.05,1,sz*1.25+.05);m.material.opacity=.45*Math.max(0,1-low/1.2)})}
const ringGeo=new T.RingGeometry(.78,1,28),hoverRing=new T.Mesh(ringGeo,new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.95,depthTest:false,depthWrite:false,fog:false}));hoverRing.renderOrder=999;hoverRing.raycast=()=>{};hoverRing.visible=false;fx.add(hoverRing);
const IK_JOINTS=['L_wrist','R_wrist','L_ankle','R_ankle','L_elbow','R_elbow','L_knee','R_knee','hips','spine','chest','neck','head','L_shoulder','R_shoulder'],ikMatMain=new T.MeshBasicMaterial({color:0xffd166,transparent:true,opacity:.9,depthTest:false,depthWrite:false,fog:false}),ikMatPole=new T.MeshBasicMaterial({color:0x7ee0ff,transparent:true,opacity:.85,depthTest:false,depthWrite:false,fog:false});let ikRings=[];
function updateOverlays(){let ik=$('tool').value==='ik'&&!recording;while(ikRings.length<actors.length*IK_JOINTS.length){let m=new T.Mesh(ringGeo,ikRings.length%IK_JOINTS.length<4?ikMatMain:ikMatPole);m.renderOrder=998;m.raycast=()=>{};fx.add(m);ikRings.push(m)}
 ikRings.forEach((m,i)=>{let a=actors[Math.floor(i/IK_JOINTS.length)],j=IK_JOINTS[i%IK_JOINTS.length];m.visible=ik&&!!a;if(!m.visible)return;a.joints[j].getWorldPosition(m.position);m.quaternion.copy(camera.quaternion);let main=i%IK_JOINTS.length<4,d=camera.position.distanceTo(m.position);m.scale.setScalar((main?.022:.016)*d)});
 let h=hover?.g;hoverRing.visible=!!h&&!recording&&!drag;if(hoverRing.visible){h.getWorldPosition(hoverRing.position);hoverRing.quaternion.copy(camera.quaternion);let d=camera.position.distanceTo(hoverRing.position);hoverRing.scale.setScalar((hover.kind==='joint'?(/_(finger|toe)\d/.test(hover.name)?.008:.014):.03)*d)}}
{const _ro=renderOutlined;renderOutlined=function(...a){keyLight.position.set(-.55,.8,.65).applyQuaternion(camera.quaternion);try{updateShadows();updateOverlays()}catch(e){}return _ro.apply(this,a)}}
{const _init=initOutlines;initOutlines=function(...a){applyShading();buildFx();return _init.apply(this,a)}}
for(let [id,key] of [['shade','shade'],['floorFx','floorFx']]){let v=pref(key);if(v!==null)$(id).checked=v==='1';$(id).addEventListener('change',()=>{pref(key,$(id).checked?'1':'0');if(!project)return;if(id==='shade'){clearOutlines();initOutlines()}draw()})}
if(project){clearOutlines();initOutlines();draw()}
// --- hover: highlight the joint / object under the mouse + its name
function hoverLabel(s){if(s.kind==='joint'){let c=project.characters.find(c=>c.id===s.actor);return `${s.actor}${c?.name?' · '+c.name:''} — ${jointVN(s.name)}`}return s.label}
canvas.addEventListener('pointermove',e=>{if(drag||!project||recording||e.buttons)return;hoverEv=e;if(hoverRaf)return;hoverRaf=requestAnimationFrame(()=>{hoverRaf=0;let ev=hoverEv,mode=$('tool').value,s=null;if(!(gizmo.object&&gizmo.axis)){s=pick(ev);if(s&&mode==='ik')s=ikSelection(s);if(s&&mode==='move'&&s.kind==='joint')s={kind:'actor',actor:s.actor,g:actors.find(a=>a.spec.id===s.actor).root,label:s.actor}}
 let key=s?[s.kind,s.actor,s.name,s.index].join('|'):'';if(key!==(hover?[hover.kind,hover.actor,hover.name,hover.index].join('|'):'')){hover=s;invalidate()}let tip=$('hoverTip');canvas.style.cursor=s?'pointer':'';if(s){let r=canvas.getBoundingClientRect();tip.textContent=hoverLabel(s);tip.style.left=(ev.clientX-r.left)+'px';tip.style.top=(ev.clientY-r.top)+'px';tip.hidden=false}else tip.hidden=true})});
canvas.addEventListener('pointerleave',()=>{if(hover){hover=null;invalidate()}$('hoverTip').hidden=true;canvas.style.cursor=''});
canvas.addEventListener('pointerdown',()=>{$('hoverTip').hidden=true},true);
// --- timeline: second ticks + keys of the selected character / object stand out
function renderTicks(){let el=$('ticks');if(!project)return;let d=project.duration;if(el.dataset.d===String(d))return;el.dataset.d=d;el.replaceChildren();let minor=d<=4?.25:d<=12?.5:1,major=d<=20?1:5;
 for(let t=minor;t<d-1e-6;t+=minor){let i=document.createElement('i'),isMajor=Math.abs(t/major-Math.round(t/major))<1e-6;i.style.left=(t/d*100)+'%';if(isMajor){i.className='major';let b=document.createElement('b');b.textContent=Math.round(t)+'s';b.style.left=(t/d*100)+'%';el.append(b)}el.append(i)}}
function markOwnKeys(){if(!project)return;let s=selected,own=null;if(s?.actor){own=new Set();for(let tr of project.tracks)if(tr.actor===s.actor)for(let k of tr.keys)own.add(frameOf(k[0]))}else if(s?.kind==='object'){own=new Set();for(let tr of project.tracks)if(tr.actor==='@object:'+s.index)for(let k of tr.keys)own.add(frameOf(k[0]))}
 for(let [f,b] of markerButtons)b.classList.toggle('dim',!!own&&!own.has(f))}
{const _rm=refreshMarkers;refreshMarkers=function(...a){let r=_rm.apply(this,a);renderTicks();markOwnKeys();return r}}
refreshMarkers();
// --- F: frame the selection (nothing selected → whole scene)
function frameSelected(){if(!project||recording)return;if(shotView)playing=false;let st=viewState().slice(),c=new T.Vector3(),d;
 if(selected?.kind==='joint'){selected.g.getWorldPosition(c);d=/finger|wrist|toe|ankle/.test(selected.name)?1.3:1.9}
 else if(selected?.kind==='actor'){box.setFromObject(selected.g);box.getCenter(c);d=3.4}
 else if(selected?.kind==='object'){box.setFromObject(selected.g);box.getCenter(c);d=Math.max(1.4,box.getSize(tv).length()*2.2)}
 else{box.makeEmpty();for(let a of actors)box.expandByObject(a.root);for(let o of props)box.expandByObject(o);if(box.isEmpty())return;box.getCenter(c);d=Math.max(2.5,box.getSize(tv).length()*1.25)}
 if(shotView)cameraForEdit();setCam([st[0],st[1],+d.toFixed(3),+c.x.toFixed(3),+c.y.toFixed(3),+c.z.toFixed(3),st[6]??DEFAULT_LENS]);draw();$('status').textContent='F · camera nhìn vào '+(selected?selected.label:'cả cảnh')+(shotView?' (Auto-key sẽ lưu góc máy khi chỉnh tiếp · H về góc mặc định)':' · camera xem, không ghi keyframe')}
window.addEventListener('keydown',e=>{if(e.code!=='KeyF'||!project||recording||editingText(e)||e.ctrlKey||e.metaKey||e.altKey||$('helpDlg').open||$('jsonDlg').open)return;e.preventDefault();if(!e.repeat)frameSelected()});
Object.assign(window.ams,{hover:()=>hover&&{kind:hover.kind,actor:hover.actor,name:hover.name,label:$('hoverTip').textContent},frameSelected});
// stale hover after keys / wheel / playback → clear it (the mouse has not moved over a fresh target)
function clearHover(){if(hover){hover=null;invalidate()}$('hoverTip').hidden=true;canvas.style.cursor=''}
window.addEventListener('keydown',clearHover,true);canvas.addEventListener('wheel',clearHover,{passive:true});{const _tp=togglePlay;togglePlay=function(...a){clearHover();return _tp.apply(this,a)}}
// ======================= v0.23: smoother handling =======================
// Camera tool: a plain click on a joint / object selects it and switches to Rotate (drag still orbits)
CAM_HINT.orbit+=' · bấm khớp để chỉnh';
{let down=null;canvas.addEventListener('pointerdown',e=>{down={x:e.clientX,y:e.clientY,b:e.button,mode:$('tool').value,shift:e.shiftKey}},true);
 canvas.addEventListener('pointerup',e=>{let d=down;down=null;if(!d||!project||recording||d.mode!=='camera'||d.b!==0||d.shift||Math.hypot(e.clientX-d.x,e.clientY-d.y)>4)return;let s=pick(e);if(!s)return;setTool('rotate');select(s);invalidate();$('status').textContent=`Đã chọn ${s.label} · chuyển sang Xoay (2) · kéo vòng màu hoặc chữ X/Y/Z để chỉnh`},true)}
// Wheel over the timeline steps frames (Shift = 10 frames); trackpads accumulate small deltas
{let acc=0;const step=e=>{if(!project||recording)return;e.preventDefault();acc+=e.deltaY*(e.deltaMode===1?16:1);if(Math.abs(acc)<24)return;let n=Math.sign(acc)*(e.shiftKey?10:1);acc=0;let f=Math.round(time*project.fps)+n;seek(Math.max(0,Math.min(project.duration,f/project.fps)));$('status').textContent=`${time.toFixed(2)}s · frame ${Math.round(time*project.fps)} (lăn chuột: từng frame, Shift: 10)`};
 for(let id of ['rail','time','notes'])$(id).addEventListener('wheel',step,{passive:false})}
// Drag the X / Y / Z letter of a number field to scrub (½ step per px, Shift ×10, Alt ×0.1); release = auto-key
{const _ri=renderInspector;renderInspector=function(...a){let r=_ri.apply(this,a);for(let [i,f] of inspInputs){let w=i.parentElement;if(!w||w._scrub)continue;w._scrub=true;w.title=(f.unit==='°'?'Kéo ngang để xoay':'Kéo ngang để dời')+' · Shift nhanh ×10 · Alt chậm ×0.1';
  w.addEventListener('click',e=>{if(e.target===w)e.preventDefault()});// a click on the letter must not move focus into the field (shortcuts keep working)
  w.addEventListener('pointerdown',e=>{if(e.target!==w||e.button!==0||!selected||recording)return;e.preventDefault();let x0=e.clientX,v0=f.get(),moved=false;w.setPointerCapture(e.pointerId);w.classList.add('scrub');playing=false;
   const mv=ev=>{let dx=ev.clientX-x0;if(!moved&&Math.abs(dx)<2)return;moved=true;let k=ev.shiftKey?10:ev.altKey?.1:1,v=+(v0+dx*f.step*.5*k).toFixed(4);f.set(v);rememberNode(selected.g);i.value=+v.toFixed(f.unit==='°'?1:3);invalidate()};
   const up=()=>{w.removeEventListener('pointermove',mv);w.classList.remove('scrub');if(moved)autoCommit()};w.addEventListener('pointermove',mv);w.addEventListener('pointerup',up,{once:true});w.addEventListener('pointercancel',up,{once:true})})}return r}}

// ======================= 3D thật: nhân vật có skin + bối cảnh + bóng đổ, render ngay trong cảnh này =======================
// Đây là chế độ xem duy nhất: khung ams chạy ẩn làm bộ điều khiển (dữ liệu, IK, khoá chân),
// còn mọi thứ người dùng thấy và bấm (chọn khớp, vòng xoay XYZ, đánh dấu) bám theo xương của nhân vật 3D.
{
 const ENVS=[['studio','Studio'],['dojo','Võ đường'],['day','Ban ngày'],['dusk','Hoàng hôn'],['night','Đêm trăng']];
 let charKey='',on=true,lib=null,loading=null,stage=null,group3d=null,propKey='',exporting3d=false;
 const rigs=new Map(),templates=new Map(),assign=new Map();
  const markScene=new T.Scene(),markGeo=new T.SphereGeometry(1,20,14);
 const markSel=new T.Mesh(markGeo,new T.MeshBasicMaterial({color:0xffd84a,depthTest:false,depthWrite:false,toneMapped:false}));
 const markHov=new T.Mesh(markGeo,new T.MeshBasicMaterial({color:0x8fd8ff,transparent:true,opacity:.75,depthTest:false,depthWrite:false,toneMapped:false}));
 markScene.add(markSel,markHov);
 const _p=new T.Vector3(),_q=new T.Quaternion(),_s=new T.Vector3();
 // ---- thanh công cụ ----
 const css=document.createElement('style');css.textContent='#p3dBar{display:flex;gap:6px;align-items:center}#p3dBar select{max-width:130px}label:has(#showOutlines),label:has(#showParts){display:none}';document.head.append(css);
  const bar=document.createElement('div');bar.id='p3dBar';
 const envSel=document.createElement('select');envSel.title='Bối cảnh 3D';for(let [v,l] of ENVS)envSel.append(new Option(l,v));
 const charBox=document.createElement('span');charBox.style.cssText='display:flex;gap:4px';
 const file=document.createElement('input');file.type='file';file.accept='.glb,.fbx';file.hidden=true;
 const addBtn=document.createElement('button');addBtn.textContent='+ Nhân vật';addBtn.title='Nạp nhân vật Mixamo (.fbx "With Skin" hoặc .glb) cho nhân vật đang chọn';
 bar.append(envSel,charBox,addBtn,file);$('record').parentElement.before(bar);$('record').title='Xuất video 3D theo từng frame (khổ chọn ở tab Xuất)';
 const say=m=>{$('status').textContent=m};
 function renderChars(){charBox.replaceChildren();for(let a of actors){let s=document.createElement('select');s.title='Model của nhân vật '+a.spec.id;for(let m of templates.keys())s.append(new Option(a.spec.id+': '+m,m));s.append(new Option(a.spec.id+': Khối hình',BLOCK));s.value=assign.get(a.spec.id)||'Xbot';s.onchange=()=>{assign.set(a.spec.id,s.value);s.blur();invalidate()};charBox.append(s)}}
 // ---- nạp thư viện 3D (chỉ khi bật lần đầu) ----
 function prep(obj){obj.traverse(o=>{if(o.isMesh){o.castShadow=o.receiveShadow=true;o.frustumCulled=false}});return obj}
 function init(){return loading||(loading=(async()=>{say('Đang nạp 3D…');
  const [R,S,G,F,SU,LM]=await Promise.all([import('./3d/retarget.js?v=6'),import('./3d/stage.js?v=3'),import('three/addons/loaders/GLTFLoader.js'),import('three/addons/loaders/FBXLoader.js'),import('three/addons/utils/SkeletonUtils.js'),import('./3d/lens.js?v=1')]);
  lib={R,S,gltf:new G.GLTFLoader(),fbx:new F.FBXLoader(),SU};lens=new LM.LensFX(renderer);
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;
  stage=new S.Stage(renderer);group3d=new T.Group();group3d.visible=false;scene.add(group3d);group3d.add(stage.envGroup,stage.propGroup);
  setEnv(envSel.value,false);
  templates.set('Xbot',{object:prep((await lib.gltf.loadAsync('./3d/Xbot.glb')).scene),kind:'xbot'});
  renderChars();say('3D sẵn sàng · Trackpad: 2 ngón xoay, Shift+2 ngón dịch, chụm để zoom · nhấp đúp để đặt tâm xoay');invalidate()})().catch(e=>{loading=null;say('Không nạp được 3D: '+e.message);throw e}))}
 function envIntensity(root){let k=(stage?.envIntensity??1)*LS.amb;root.traverse(o=>{if(!o.isMesh)return;for(let m of [].concat(o.material))if(m&&'envMapIntensity' in m)m.envMapIntensity=k})}
 function setEnv(v,force=true){stage.setEnvironment(v);envDefaults(force);envIntensity(group3d);invalidate()}
 function tint(rig,spec,kind){rig.model.traverse(o=>{if(!o.isMesh)return;o.material=[].concat(o.material).map(m=>m.clone());if(o.material.length===1)o.material=o.material[0];if(kind!=='xbot')return;for(let m of [].concat(o.material)){let joint=/joint/i.test(m.name);m.color.set(joint?'#2a2e35':spec.color||'#cccccc');if(!joint)m.color.lerp(new T.Color('#ffffff'),.25);m.roughness=joint?.35:.5;m.metalness=joint?.7:.05}})}
 // Nhân vật khối hình: hộp gắn thẳng vào khớp của khung ams (không cần model), chỉ hiện khi vẽ 3D.
 const BLOCK='__block';
 function buildBlocks(a){if(a.blocks)return a.blocks;let mat=new T.MeshStandardMaterial({color:a.spec.color||'#9aa4b2',roughness:.55}),dark=new T.MeshStandardMaterial({color:'#2a2e35',roughness:.4,metalness:.3}),list=[];
  const add=(jn,geo,x,y,z,m)=>{let g=a.joints[jn];if(!g)return;let o=new T.Mesh(geo,m);o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;o.visible=false;o.raycast=()=>{};g.add(o);list.push(o)};
  const B=(jn,x,y,z,sx,sy,sz,m=mat)=>add(jn,new T.BoxGeometry(sx,sy,sz),x,y,z,m),S=(jn,r)=>add(jn,new T.SphereGeometry(r,16,12),0,0,0,dark);
  B('hips',0,.02,0,.3,.16,.18);B('spine',0,.11,0,.26,.2,.16);B('chest',0,.1,0,.36,.26,.2);B('neck',0,.06,0,.08,.12,.08,dark);B('head',0,.1,.01,.2,.24,.22);B('head',0,.1,.12,.05,.05,.03,dark);
  for(let s of ['L','R']){let k=s==='L'?1:-1;B(s+'_clavicle',k*.045,0,0,.09,.07,.09);S(s+'_shoulder',.06);B(s+'_shoulder',0,-.145,0,.1,.25,.1);S(s+'_elbow',.048);B(s+'_elbow',0,-.065,0,.085,.12,.085);B(s+'_forearm',0,-.065,0,.08,.13,.08);
   B(s+'_wrist',0,-.045,0,.085,.09,.035);for(let f=0;f<5;f++)for(let b=0;b<3;b++)B(`${s}_finger${f}_${b}`,0,-.0125,0,.017,.028,.017);
   S(s+'_hip',.065);B(s+'_hip',0,-.22,0,.14,.4,.14);S(s+'_knee',.055);B(s+'_knee',0,-.22,0,.11,.4,.11);S(s+'_ankle',.045);B(s+'_ankle',0,-.03,.05,.1,.06,.22)}
  a.blocks=list;a.blockMat=mat;return list}
 function rigFor(a){let name=templates.has(assign.get(a.spec.id))?assign.get(a.spec.id):'Xbot',key=name+'|'+a.spec.color,r=rigs.get(a.spec.id);if(r&&r.key===key)return r.rig;if(r){group3d.remove(r.rig.wrap)}
  let t=templates.get(name),rig;try{rig=lib.R.createRig(lib.SU.clone(t.object))}catch(e){say(a.spec.id+': '+e.message);assign.delete(a.spec.id);t=templates.get('Xbot');rig=lib.R.createRig(lib.SU.clone(t.object))}
  tint(rig,a.spec,t.kind);envIntensity(rig.wrap);group3d.add(rig.wrap);rigs.set(a.spec.id,{rig,key});return rig}
 // Xương 3D tương ứng với một khớp ams (để chọn, đặt vòng xoay, đánh dấu).
 function boneFor(rig,n){let b=rig.bones,m;if(!n)return null;
  if(n==='hips')return b.Hips;if(n==='spine')return b.Spine;if(n==='chest')return b.Spine1||b.Spine;if(n==='neck')return b.Neck;if(n==='head')return b.Head;
  if((m=/^([LR])_(\w+?)$/.exec(n))){let S=m[1]==='L'?'Left':'Right',j=m[2],f;
   if((f=/^finger(\d)_(\d)$/.exec(j)))return b[S+'Hand'+['Thumb','Index','Middle','Ring','Pinky'][+f[1]]+(+f[2]+1)]||b[S+'Hand'];
   if(/^toe/.test(j))return b[S+'ToeBase']||b[S+'Foot'];
   return b[S+{clavicle:'Shoulder',shoulder:'Arm',elbow:'ForeArm',forearm:'ForeArm',wrist:'Hand',hip:'UpLeg',knee:'Leg',ankle:'Foot'}[j]]||null}
  return null}
 function jointPos3D(actorId,n,out=new T.Vector3()){let r=rigs.get(actorId),b=r&&boneFor(r.rig,n);if(b)return b.getWorldPosition(out);let g=actors.find(a=>a.spec.id===actorId)?.joints[n];return g?g.getWorldPosition(out):null}
 // Tô sáng nhẹ nhân vật đang chọn / đang trỏ chuột.
 function glow(rig,level){if(rig.glow===level)return;rig.glow=level;let c=level===2?0x16324a:level===1?0x0b1824:0;rig.model.traverse(o=>{if(o.isMesh)for(let m of [].concat(o.material))if(m.emissive)m.emissive.setHex(c)})}
 function worldOf(a){let pos={},q={};for(let [n,g] of Object.entries(a.joints)){g.matrixWorld.decompose(_p,_q,_s);pos[n]=_p.toArray();q[n]=_q.toArray()}return {pos,q}}
 // ---- render ----
 function render3D(){if(!lib||!templates.has('Xbot')){renderOutlined();return}
  scene.updateMatrixWorld(true);
  let alive=new Set(),center=new T.Vector3(),n=0,hipsPts=[];
  const shownBlocks=[];
  for(let a of actors){if(assign.get(a.spec.id)===BLOCK){let r=rigs.get(a.spec.id);if(r){group3d.remove(r.rig.wrap);rigs.delete(a.spec.id)}buildBlocks(a);a.blockMat.color.set(a.spec.color||'#9aa4b2');let w=worldOf(a);alive.add(a.spec.id);center.add(_p.fromArray(w.pos.hips));hipsPts.push(w.pos.hips);n++;shownBlocks.push(...a.blocks);continue}
   let rig=rigFor(a),w=worldOf(a);alive.add(a.spec.id);lib.R.applyPose(rig,w,nm=>{let g=a.joints[nm];return g?[g.rotation.x/rad,g.rotation.y/rad,g.rotation.z/rad]:null});center.add(_p.fromArray(w.pos.hips));hipsPts.push(w.pos.hips);n++}
  for(let [id,r] of rigs)if(!alive.has(id)){group3d.remove(r.rig.wrap);rigs.delete(id)}
  let ak=[...alive].join(',');if(ak!==charKey){charKey=ak;renderChars()}
  for(let [id,r] of rigs)glow(r.rig,recording?0:selected?.actor===id?2:hover?.actor===id?1:0);
  let pk=JSON.stringify((project.objects||[]).map(o=>[o.name,o.desc,o.color,o.shape]));if(pk!==propKey){propKey=pk;stage.buildProps(project.objects);envIntensity(stage.propGroup)}
  stage.updateProps(props.map(o=>({pos:o.position.toArray(),q:o.quaternion.toArray(),size:o.scale.toArray()})));
  if(n){center.divideScalar(n);center.y=0;let r=1;for(let h of hipsPts)r=Math.max(r,Math.hypot(h[0]-center.x,h[2]-center.z)+1.2);stage.fitShadow(center,r)}
  const hidden=[];for(let a of actors)a.root.traverse(o=>{if(o.isMesh&&o.visible){o.visible=false;hidden.push(o)}});for(let o of props)if(o.visible){o.visible=false;hidden.push(o)}for(let o of shownBlocks)o.visible=true;
  const bg=scene.background,fog=scene.fog,env=scene.environment,tm=renderer.toneMapping,te=renderer.toneMappingExposure,gv=grid.visible,ac=renderer.autoClear;
  try{scene.background=stage.scene.background;scene.fog=stage.scene.fog;scene.environment=stage.scene.environment;grid.visible=false;group3d.visible=true;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=LS.exposure;applyLights(center);drawLens();
   // đánh dấu khớp đang chọn / đang trỏ trên thân 3D
   if(!recording){let sj=selected?.kind==='joint'?jointPos3D(selected.actor,selected.name,markSel.position):null,hj=hover?.kind==='joint'&&!(selected?.actor===hover.actor&&selected?.name===hover.name)?jointPos3D(hover.actor,hover.name,markHov.position):null;
    markSel.visible=!!sj;markHov.visible=!!hj;
    for(let m of [markSel,markHov])if(m.visible)m.scale.setScalar(Math.max(.012,camera.position.distanceTo(m.position)*.012));
    if(sj||hj){renderer.autoClear=false;renderer.toneMapping=T.NoToneMapping;renderer.render(markScene,camera)}}
  }finally{scene.overrideMaterial=null;scene.background=bg;scene.fog=fog;scene.environment=env;renderer.toneMapping=tm;renderer.toneMappingExposure=te;grid.visible=gv;group3d.visible=false;renderer.autoClear=ac;for(let o of hidden)o.visible=true;for(let o of shownBlocks)o.visible=false}}

 // ---- Ánh sáng (lưu trên trình duyệt) ----
 const LKEY='ams-3d-light',LDEF={exposure:1,keyI:1,az:null,el:null,keyColor:null,amb:1,rimI:0,rimColor:'#9cc4ff',soft:3};
 let LS={...LDEF,...(()=>{try{return JSON.parse(localStorage.getItem(LKEY))||{}}catch{return {}}})()};
 const saveL=()=>{try{localStorage.setItem(LKEY,JSON.stringify(LS))}catch{}};
 let rim=null,keyBase=null;
 function envDefaults(force=true){let k=stage.key;keyBase=k?{i:k.intensity,c:'#'+k.color.getHexString()}:null;
  if(k&&(force||LS.az==null)){let d=k.position.clone().sub(k.target.position).normalize();LS.az=Math.round(Math.atan2(d.x,d.z)/rad);LS.el=Math.round(Math.asin(d.y)/rad);LS.keyColor=keyBase.c}
  stage.envGroup.traverse(o=>{if(o.isLight&&o!==k&&o.userData.baseI==null)o.userData.baseI=o.intensity});syncPanel()}
 function applyLights(center){let k=stage.key;
  if(k&&keyBase){k.intensity=keyBase.i*LS.keyI;k.color.set(LS.keyColor||keyBase.c);let a=LS.az*rad,e=LS.el*rad;k.position.copy(k.target.position).add(new T.Vector3(Math.sin(a)*Math.cos(e),Math.sin(e),Math.cos(a)*Math.cos(e)).multiplyScalar(30));k.shadow.radius=LS.soft;k.shadow.blurSamples=Math.max(8,LS.soft*4)}
  stage.envGroup.traverse(o=>{if(o.isLight&&o!==k&&o.userData.baseI!=null)o.intensity=o.userData.baseI*LS.amb});
  if(!rim){rim=new T.DirectionalLight('#ffffff',0);group3d.add(rim,rim.target)}
  rim.intensity=LS.rimI;rim.color.set(LS.rimColor);let a=((LS.az??0)+180)*rad,e=35*rad;rim.target.position.copy(center||new T.Vector3());rim.position.copy(rim.target.position).add(new T.Vector3(Math.sin(a)*Math.cos(e)*20,Math.sin(e)*20,Math.cos(a)*Math.cos(e)*20))}
 const lightBtn=document.createElement('button');lightBtn.textContent='💡 Ánh sáng';lightBtn.title='Chỉnh đèn, phơi sáng, bóng đổ';
 const panel=document.createElement('div');panel.id='p3dLight';panel.hidden=true;
 css.textContent+='#p3dLight{position:fixed;top:52px;right:340px;z-index:50;width:260px;background:var(--panel);border:1px solid var(--line2);border-radius:8px;padding:10px 12px;display:grid;gap:7px;box-shadow:0 8px 24px #0008}#p3dLight label{display:grid;grid-template-columns:92px 1fr 38px;align-items:center;gap:6px;font-size:12px}#p3dLight input[type=range]{width:100%;height:auto;padding:0}#p3dLight input[type=color]{height:24px;padding:0 2px;width:100%}#p3dLight output{text-align:right;color:var(--muted);font-variant-numeric:tabular-nums}#p3dLight b{font-size:12px}';
 const FIELDS=[['exposure','Phơi sáng',.3,2.5,.05],['keyI','Đèn chính',0,3,.05],['az','Hướng đèn (°)',-180,180,1],['el','Độ cao đèn (°)',3,88,1],['keyColor','Màu đèn chính'],['amb','Sáng môi trường',0,3,.05],['rimI','Đèn viền',0,6,.1],['rimColor','Màu đèn viền'],['soft','Bóng mềm',1,10,.5]];
 const inputs={};
 panel.append(Object.assign(document.createElement('b'),{textContent:'Ánh sáng 3D'}));
 for(let [k,label,min,max,step] of FIELDS){let l=document.createElement('label'),i=document.createElement('input'),o=document.createElement('output');l.append(label,i);
  if(min==null){i.type='color'}else{i.type='range';i.min=min;i.max=max;i.step=step;l.append(o)}
  i.oninput=()=>{LS[k]=i.type==='color'?i.value:+i.value;o.textContent=i.type==='color'?'':(+i.value).toFixed(step<1?2:0);if(k==='amb')envIntensity(group3d);saveL();invalidate()};inputs[k]={i,o};panel.append(l)}
 const resetL=document.createElement('button');resetL.textContent='Về mặc định của bối cảnh';resetL.onclick=()=>{Object.assign(LS,LDEF);envDefaults();envIntensity(group3d);saveL();invalidate()};panel.append(resetL);
 function syncPanel(){for(let [k,{i,o}] of Object.entries(inputs)){let v=LS[k];if(v==null)continue;i.value=v;if(o)o.textContent=i.type==='color'?'':(+v).toFixed(+i.step<1?2:0)}}
 document.body.append(panel);
 lightBtn.onclick=()=>{panel.hidden=!panel.hidden;lightBtn.blur();syncPanel()};
 bar.insertBefore(lightBtn,addBtn);

 // ---- Ống kính: xoá phông + mờ chuyển động (chỉ khi nhìn qua camera quay và khi xuất video) ----
 // Lấy nét = khoảng cách camera → điểm nhìn, tiêu cự = ống kính: cả hai đã nằm trong key camera nên nét chạy theo key.
 const ZKEY='ams-3d-lens',ZDEF={dof:true,fstop:2.8,shift:0,mb:true,shutter:180,samples:8};
 let ZS={...ZDEF,...(()=>{try{return JSON.parse(localStorage.getItem(ZKEY))||{}}catch{return {}}})()};
 const saveZ=()=>{try{localStorage.setItem(ZKEY,JSON.stringify(ZS))}catch{}};
 let lens=null;
 const lensFor=st=>({focus:Math.max(.05,st[2]+ZS.shift),focal:st[6]??DEFAULT_LENS,fstop:ZS.fstop});
 // đặt lại xương 3D + vật thể theo khung ams vừa evaluate
 function repose(){scene.updateMatrixWorld(true);
  for(let a of actors){let r=rigs.get(a.spec.id);if(!r||assign.get(a.spec.id)===BLOCK)continue;lib.R.applyPose(r.rig,worldOf(a),nm=>{let g=a.joints[nm];return g?[g.rotation.x/rad,g.rotation.y/rad,g.rotation.z/rad]:null})}
  stage.updateProps(props.map(o=>({pos:o.position.toArray(),q:o.quaternion.toArray(),size:o.scale.toArray()})))}
 function placeCamera(st){camera.position.fromArray(cameraPosition(st));camera.lookAt(st[3],st[4],st[5]);setLens(st[6]);camera.updateMatrixWorld(true)}
 function lensActive(){return !!lens&&(shotView||recording)&&(ZS.dof||ZS.mb)}
 function blurActive(){return ZS.mb&&ZS.samples>1&&(recording||(!playing&&!draft.size&&!drag&&!pins.size))}
 function drawLens(){
  if(!lensActive()){renderer.setRenderTarget(null);renderer.render(scene,camera);return}
  const st=viewState(),dof=ZS.dof?lensFor(st):null;
  if(!blurActive()){lens.render(scene,camera,[()=>null],dof);return}
  const n=Math.round(ZS.samples),span=ZS.shutter/360/project.fps,keyed=!camDraft,camPos=camera.position.clone(),camQ=camera.quaternion.clone(),mm=st[6];
  const at=k=>Math.max(0,Math.min(project.duration,time+((k+.5)/n-.5)*span));   // màn trập mở đều quanh frame, tư thế key nằm giữa vệt nhoè
  const samples=[...Array(n)].map((_,k)=>()=>{let t=at(k);evaluate(t);applyDraft();applyPins();repose();
   if(!keyed)return dof;let s=cameraState(t);placeCamera(s);return ZS.dof?lensFor(s):null});
  try{lens.render(scene,camera,samples,dof)}
  finally{evaluate();applyDraft();applyPins();repose();camera.position.copy(camPos);camera.quaternion.copy(camQ);setLens(mm);camera.updateMatrixWorld(true)}}
 const lensBtn=document.createElement('button');lensBtn.textContent='🎞 Ống kính';lensBtn.title='Xoá phông và mờ chuyển động cho camera quay';
 const zpanel=document.createElement('div');zpanel.id='p3dLens';zpanel.hidden=true;
 css.textContent+='#p3dLens{position:fixed;top:52px;right:340px;z-index:50;width:280px;background:var(--panel);border:1px solid var(--line2);border-radius:8px;padding:10px 12px;display:grid;gap:7px;box-shadow:0 8px 24px #0008}#p3dLens label{display:grid;grid-template-columns:110px 1fr 44px;align-items:center;gap:6px;font-size:12px}#p3dLens label.chk{grid-template-columns:auto 1fr}#p3dLens input[type=range]{width:100%;height:auto;padding:0}#p3dLens output{text-align:right;color:var(--muted);font-variant-numeric:tabular-nums}#p3dLens b{font-size:12px}#p3dLens .hint{font-size:11px;color:var(--muted);line-height:1.4}';
 const zin={},zinfo=document.createElement('div');zinfo.className='hint';
 const ZFIELDS=[['dof','Xoá phông (DOF)'],['fstop','Khẩu độ f/',[1.4,2,2.8,4,5.6,8,11,16,22]],['shift','Dời nét (m)',-3,3,.05],['mb','Mờ chuyển động'],['shutter','Màn trập (°)',45,360,15],['samples','Số mẫu',2,16,1]];
 zpanel.append(Object.assign(document.createElement('b'),{textContent:'Ống kính camera quay'}));
 for(let [k,label,a,b,step] of ZFIELDS){let l=document.createElement('label'),i,o=document.createElement('output');
  if(typeof ZDEF[k]==='boolean'){i=document.createElement('input');i.type='checkbox';l.className='chk';l.append(i,label);i.onchange=()=>{ZS[k]=i.checked;saveZ();syncZ();invalidate()}}
  else if(Array.isArray(a)){i=document.createElement('select');for(let v of a)i.append(new Option('f/'+v,v));l.append(label,i);i.onchange=()=>{ZS[k]=+i.value;saveZ();syncZ();invalidate()}}
  else{i=document.createElement('input');i.type='range';i.min=a;i.max=b;i.step=step;l.append(label,i,o);i.oninput=()=>{ZS[k]=+i.value;saveZ();syncZ();invalidate()}}
  zin[k]={i,o};zpanel.append(l)}
 const resetZ=document.createElement('button');resetZ.textContent='Về mặc định';resetZ.onclick=()=>{ZS={...ZDEF};saveZ();syncZ();invalidate()};
 zpanel.append(zinfo,resetZ);
 function syncZ(){for(let [k,{i,o}] of Object.entries(zin)){let v=ZS[k];if(i.type==='checkbox')i.checked=!!v;else i.value=v;if(o)o.textContent=k==='shift'?(v>0?'+':'')+(+v).toFixed(2):String(v)}
  let st=project?(camDraft||cameraState()):null,f=st&&lensFor(st);
  zinfo.textContent=(f?`Đang lấy nét ở ${f.focus.toFixed(2)} m (điểm nhìn của camera${ZS.shift?' + dời nét':''}) · ống ${(+f.focal).toFixed(0)}mm f/${ZS.fstop}. `:'')+'Chỉ hiện khi nhìn qua camera quay (phím 0) và khi xuất video. Mờ chuyển động hiện khi dừng phát; lúc đang phát chỉ có xoá phông cho nhẹ máy.'}
 document.body.append(zpanel);
 lensBtn.onclick=()=>{zpanel.hidden=!zpanel.hidden;if(!zpanel.hidden)panel.hidden=true;lensBtn.blur();syncZ()};
 {const _lb=lightBtn.onclick;lightBtn.onclick=()=>{_lb();if(!panel.hidden)zpanel.hidden=true}}
 bar.insertBefore(lensBtn,addBtn);

 // ---- Camera dễ điều khiển hơn ----
 // Trackpad Mac: 2 ngón = xoay quanh, Shift + 2 ngón = dịch, chụm = zoom. Chuột: con lăn vẫn là zoom.
 $('view').addEventListener('wheel',e=>{if(!project||recording||$('cameraMode').value==='fly')return;
  let mouse=e.deltaX===0&&e.wheelDeltaY!==undefined&&e.wheelDeltaY!==0&&Math.abs(e.wheelDeltaY)%120===0;
  if(mouse&&!e.ctrlKey)return;   // để bộ zoom có sẵn xử lý
  e.preventDefault();e.stopPropagation();let state=cameraForEdit();
  if(e.ctrlKey)state[2]=Math.max(.15,Math.min(80,state[2]*Math.exp(e.deltaY*.01)));
  else if(e.shiftKey)panCamera(state,-e.deltaX,-e.deltaY,canvas.clientHeight);
  else turnCamera(state,-e.deltaX*.6,-e.deltaY*.6);
  invalidate()},{capture:true,passive:false});
 // Nhấp đúp: lấy chỗ nhấp (nhân vật / khớp / vật thể) làm tâm xoay camera.
 canvas.addEventListener('dblclick',e=>{if(!project||recording)return;let s=pick(e),p=new T.Vector3();
  if(s?.g){if(!(s.kind==='joint'&&jointPos3D(s.actor,s.name,p)))s.g.getWorldPosition(p);if(s.kind==='actor')p.y+=1}else{let r=canvas.getBoundingClientRect();ray3.setFromCamera(ptr3.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1),camera);if(!ray3.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),0),p))return}
  let state=cameraForEdit(),eye=cameraPosition(state);state[3]=p.x;state[4]=p.y;state[5]=p.z;let d=Math.hypot(eye[0]-p.x,eye[1]-p.y,eye[2]-p.z);state[2]=Math.max(.6,Math.min(d,6));
  let back=[eye[0]-p.x,eye[1]-p.y,eye[2]-p.z].map(v=>v/(d||1));state[1]=Math.asin(Math.max(-1,Math.min(1,back[1])))/rad;state[0]=Math.atan2(back[0],back[2])/rad;
  $('status').textContent='Tâm xoay camera: '+(s?.label||'mặt sàn')+' · F để lấy nét vùng đang chọn';invalidate()});
 globalThis.__amsP3D={get on(){return on},render:render3D};
 // Bấm trúng thân nhân vật 3D → chọn khớp ams gần điểm bấm nhất (đoạn xương khớp đó điều khiển).
 const ray3=new T.Raycaster(),ptr3=new T.Vector2(),segA=new T.Vector3(),segB=new T.Vector3(),cp=new T.Vector3(),seg=new T.Line3();
 const THICK=[[/^(hips|spine|chest)$/,.16],[/^head$|^neck$/,.11],[/shoulder$|clavicle$/,.065],[/elbow$|forearm$/,.055],[/wrist$/,.05],[/_hip$/,.09],[/knee$/,.07],[/ankle$/,.06]];
 const thick=n=>{if(/finger/.test(n))return .013;for(let [re,v] of THICK)if(re.test(n))return v;return .03};
 const sa=new T.Vector3(),sb=new T.Vector3();
 const PICK=[['hips','Hips','Spine'],['spine','Spine','Spine1'],['chest','Spine1','Neck'],['neck','Neck','Head'],['head','Head','HeadTopEnd'],
  ...['L','R'].flatMap(s=>{let S=s==='L'?'Left':'Right';return [[s+'_clavicle',S+'Shoulder',S+'Arm'],[s+'_shoulder',S+'Arm',S+'ForeArm'],[s+'_elbow',S+'ForeArm',S+'Hand'],[s+'_wrist',S+'Hand',S+'HandMiddle1'],[s+'_hip',S+'UpLeg',S+'Leg'],[s+'_knee',S+'Leg',S+'Foot'],[s+'_ankle',S+'Foot',S+'ToeBase'],
   ...['Thumb','Index','Middle','Ring','Pinky'].flatMap((F,f)=>[0,1,2].map(k=>[`${s}_finger${f}_${k}`,S+'Hand'+F+(k+1),S+'Hand'+F+(k+2)]))]})];
 function pick3D(e){let r=canvas.getBoundingClientRect(),mx=e.clientX-r.left,my=e.clientY-r.top,best=null;
  const toScreen=v=>{let p=v.clone().project(camera);return {x:(p.x+1)/2*r.width,y:(1-p.y)/2*r.height,z:p.z}};
  for(let a of actors){let rr=rigs.get(a.spec.id);if(!rr)continue;let b=rr.rig.bones,sc=rr.rig.wrap.scale.x;
   for(let [n,ka,kb] of PICK){let A0=b[ka],B0=b[kb];if(!A0||!a.joints[n])continue;A0.getWorldPosition(sa);if(B0)B0.getWorldPosition(sb);else sb.copy(sa).add(new T.Vector3(0,.18,0));
    if(n==='head'&&!b.HeadTopEnd)sb.copy(sa).add(new T.Vector3(0,.18,0));
    let A=toScreen(sa),B=toScreen(sb);if(A.z>1||B.z>1)continue;
    let dx=B.x-A.x,dy=B.y-A.y,L=dx*dx+dy*dy,u=L?Math.max(0,Math.min(1,((mx-A.x)*dx+(my-A.y)*dy)/L)):0,px=A.x+u*dx,py=A.y+u*dy,d=Math.hypot(mx-px,my-py);
    let mid=sa.clone().lerp(sb,u),dist=camera.position.distanceTo(mid),rad3=thick(n)*r.height/(2*dist*Math.tan(camera.fov*Math.PI/360));
    if(d>rad3+3)continue;let score=d/Math.max(1,rad3)+dist*.3;/* ưu tiên đoạn xương gần chỗ bấm nhất trên màn hình, độ sâu chỉ để phân xử */if(!best||score<best.score)best={score,dist,a,name:n}}}
  if(!best)return null;ray3.setFromCamera(ptr3.set(mx/r.width*2-1,-my/r.height*2+1),camera);let propHit=ray3.intersectObjects(props,false)[0];if(propHit&&propHit.distance<best.dist-.25)return null;
  return {kind:'joint',actor:best.a.spec.id,name:best.name,g:best.a.joints[best.name],label:best.a.spec.id+' / '+best.name}}
 // Vòng xoay XYZ đặt tại khớp của thân 3D (dữ liệu vẫn ghi vào khớp ams tương ứng).
 {const gUpd=gizmo.updateMatrixWorld;gizmo.updateMatrixWorld=function(force){gUpd.call(this,force);
   if(!lib||!this.object||selected?.kind!=='joint'||this.object!==selected.g)return;
   if(!jointPos3D(selected.actor,selected.name,this.worldPosition))return;
   this.eye.copy(this.cameraPosition).sub(this.worldPosition).normalize();T.Object3D.prototype.updateMatrixWorld.call(this,force)}}
 // Khi 3D đã sẵn sàng: chỉ chọn theo thân 3D hoặc vật thể; khung que ẩn không còn bắt chuột.
 {const basePick=pick;pick=function(e){if(lib&&templates.has('Xbot')){let s=pick3D(e);if(s)return s;let h=pickRay(e);return h?.kind==='object'?h:null}return basePick(e)}}
 // ---- bật / tắt ----
 init().then(()=>{renderChars();invalidate()}).catch(()=>{});
 // Động tác có sẵn của Xbot (idle, walk, run, agree, headShake + 2 tư thế), chuyển sẵn sang khớp ams.
 // Gộp vào "Thư viện của anh" một lần; xoá trong thư viện thì không tự thêm lại.
 (async()=>{const KEY='ams:xbotlib:v2';if(localStorage.getItem(KEY))return;try{let j=await (await fetch('./3d/xbot-motions.json?v=2')).json();for(let kind of ['poses','motions'])for(let k of Object.keys(myLib[kind]))if(/^Xbot · /.test(k))delete myLib[kind][k];let r=mergeLibrary(myLib,j);if(saveMyLib()){localStorage.setItem(KEY,'1');refreshMy();say(`Đã thêm ${r.added} động tác/tư thế Xbot vào Thư viện của anh (★ Xbot · …)`)}}catch(e){console.warn('Không nạp được động tác Xbot',e)}})();
 envSel.onchange=()=>{envSel.blur();if(stage)setEnv(envSel.value)};
 addBtn.onclick=()=>file.click();
 file.onchange=async()=>{let f=file.files[0];file.value='';if(!f||!lib)return;let name=f.name.replace(/\.(glb|fbx)$/i,''),url=URL.createObjectURL(f);say('Đang nạp '+f.name+'…');
  try{let obj=/\.fbx$/i.test(f.name)?await lib.fbx.loadAsync(url):(await lib.gltf.loadAsync(url)).scene;lib.R.createRig(lib.SU.clone(obj));templates.set(name,{object:prep(obj),kind:'custom'});
   let id=selected?.actor||actors[0]?.spec.id;if(id)assign.set(id,name);renderChars();invalidate();say(`Đã nạp "${name}" cho ${id}. Đổi ở ô chọn bên cạnh.`)}
  catch(e){say(f.name+': '+e.message)}finally{URL.revokeObjectURL(url)}};
 // ---- xuất video 3D theo từng frame (thay cho ghi màn hình khi đang bật 3D) ----
 let cancel=false;
 async function export3D(){if(exporting3d){cancel=true;return}if(!lib){say('3D đang nạp, thử lại sau giây lát');return}
  let [w,h]=VIDEO_SIZES[$('videoSize').value]||[1920,1080];w-=w%2;h-=h%2;exporting3d=true;cancel=false;$('record').textContent='■ Huỷ xuất 3D';
  let mb,out,src;
  try{mb=await import('https://cdn.jsdelivr.net/npm/mediabunny@1.66.5/+esm');
   let codec='avc',format=new mb.Mp4OutputFormat({fastStart:'in-memory'}),ext='mp4',mime='video/mp4';
   if(!(await mb.canEncodeVideo('avc',{width:w,height:h}))){codec='vp9';format=new mb.WebMOutputFormat();ext='webm';mime='video/webm'}
   playing=false;held.clear();draft.clear();camDraft=null;recording=true;recordSize=[w,h];resize();
   out=new mb.Output({format,target:new mb.BufferTarget()});src=new mb.CanvasSource(renderer.domElement,{codec,bitrate:mb.QUALITY_VERY_HIGH});out.addVideoTrack(src,{frameRate:project.fps});await out.start();
   let frames=Math.max(1,Math.round(project.duration*project.fps));
   for(let i=0;i<frames;i++){if(cancel){await out.cancel();say('Đã huỷ xuất video 3D');return}time=i/project.fps;draw();await src.add(i/project.fps,1/project.fps);if(i%5===0)say(`Đang xuất 3D ${w}×${h}: ${Math.round((i+1)/frames*100)}%`)}
   await out.finalize();let blob=new Blob([out.target.buffer],{type:mime});save(blob,`preview-3d-${w}x${h}.${ext}`);say(`Đã xuất video 3D ${w}×${h} (${(blob.size/1e6).toFixed(1)} MB)`)}
  catch(e){say('Lỗi xuất video 3D: '+e.message);console.error(e)}
  finally{exporting3d=false;recording=false;recordSize=null;resize();$('record').textContent='● Ghi video';draw()}}
 window.addEventListener('click',e=>{if(!e.target.closest?.('#record'))return;e.stopPropagation();e.preventDefault();export3D()},true);
 Object.assign(window.ams,{previs:{get on(){return on},debug:{gizmo,jointPos3D,camera,canvas,rigs,ik:{solveIK,clampJoint,togglePin,applyPins,get actors(){return actors}}},env:v=>{envSel.value=v;envSel.onchange()},ready:()=>init(),pickAt:(x,y)=>{let s=pick3D({clientX:x,clientY:y});return s&&s.label}}});
}

/* ======================= v0.24.7: thanh kéo cho khớp, nhân vật, vật thể, camera, chuyển động ======================= */
{
 const SPAN={full:null,'40':40,'10':10};let spanMode=pref('sliderSpan')||'full';if(!(spanMode in SPAN))spanMode='full';
 const fmt=(v,unit)=>+(+v).toFixed(unit==='°'?1:3);
 /* phạm vi gốc của một trường: góc khớp theo giới hạn sinh học, còn lại theo loại */
 function baseRange(kind,group,ax,name,v){
  if(kind==='joint'){let l=jointLimit(name,ax);return l?[l[0],l[1]]:[-180,180]}
  if(group==='Kích thước')return [.01,Math.max(5,Math.ceil(v*2))];
  if(group==='Hướng'||group==='Xoay')return [Math.floor((v-180)/90)*90,Math.ceil((v+180)/90)*90];
  if(ax==='y'&&kind!=='cam')return [Math.min(0,Math.floor(v-1)),Math.max(3,Math.ceil(v+2))];
  return [Math.floor(v-8),Math.ceil(v+8)]}
 /* chế độ mịn: thanh chỉ phủ ±N quanh giá trị lúc bắt đầu, nên mỗi pixel nhích rất ít */
 function windowRange(b,v,unit,fixed){let n=SPAN[spanMode];if(!n||fixed)return b;let w=unit==='°'?n:n/40;let lo=Math.max(b[0],v-w),hi=Math.min(b[1],v+w);if(hi-lo<1e-6){lo=b[0];hi=b[1]}return [lo,hi]}
 const sliders=[];
 function makeRow(host,label,f,meta,onLive,onDone){
  let row=document.createElement('div');row.className='slrow'+(label.length>2?' wide':'');let lab=document.createElement('span');lab.textContent=label;
  let r=document.createElement('input');r.type='range';let n=document.createElement('input');n.type='number';n.step=meta.step;
  let lim=document.createElement('div');lim.className='lim';let lo=document.createElement('span'),hi=document.createElement('span');lim.append(lo,hi);
  let s={r,n,f,meta,lo,hi,drag:false};
  const bounds=()=>{let v=f.get(),b=baseRange(meta.kind,meta.group,meta.ax,meta.name,v);if(meta.range)b=meta.range(v);let [a,c]=windowRange(b,v,meta.unit,meta.fixed);r.min=a;r.max=c;r.step=meta.fine;lo.textContent=fmt(a,meta.unit)+meta.unit;hi.textContent=fmt(c,meta.unit)+meta.unit;s.base=b};
  s.bounds=bounds;
  const live=v=>{if(!Number.isFinite(v))return;v=Math.max(s.base[0],Math.min(s.base[1],v));onLive(v);n.value=fmt(v,meta.unit);if(!s.drag)r.value=v};
  r.addEventListener('pointerdown',()=>{s.drag=true});
  r.addEventListener('input',()=>{s.drag=true;live(+r.value)});
  r.addEventListener('change',()=>{s.drag=false;onDone();bounds();r.value=f.get()});
  r.addEventListener('blur',()=>{s.drag=false});
  r.addEventListener('keydown',e=>{if(!/^Arrow(Left|Right|Up|Down)$/.test(e.key))return;e.preventDefault();e.stopPropagation();let d=(/Right|Up/.test(e.key)?1:-1)*meta.fine*(e.shiftKey?10:1);live(+(f.get()+d).toFixed(4));r.value=f.get();clearTimeout(s.t);s.t=setTimeout(()=>{onDone();bounds();r.value=f.get()},400)});
  n.onchange=()=>{live(parseFloat(n.value));onDone();bounds();r.value=f.get()};n.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter')n.blur()};
  row.append(lab,r,n,lim);host.append(row);bounds();r.value=f.get();n.value=fmt(f.get(),meta.unit);sliders.push(s);return s}
 function syncSliders(){for(let s of sliders){if(!s.r.isConnected||s.drag)continue;let v=s.f.get();if(document.activeElement!==s.r)s.bounds();if(document.activeElement!==s.n)s.n.value=fmt(v,s.meta.unit);s.r.value=v}}

 /* bảng thông số của đối tượng đang chọn: X/Y/Z giờ có thanh kéo + giới hạn hai đầu */
 const _ri=renderInspector;
 renderInspector=function(...a){let res=_ri.apply(this,a);let el=$('inspector');for(let i=sliders.length-1;i>=0;i--)if(!sliders[i].r.isConnected||sliders[i].host===el)sliders.splice(i,1);
  let rows=inspectorRows();if(!rows.length){el.classList.remove('sl');return res}
  el.replaceChildren();el.classList.add('sl');inspInputs=[];
  let s0=selected;
  let bar=document.createElement('div');bar.className='fine';bar.style.gridColumn='1/-1';bar.innerHTML='Độ mịn thanh <select><option value="full">Toàn dải</option><option value="40">±40° quanh vị trí</option><option value="10">±10° (rất mịn)</option></select>';
  let sel=bar.querySelector('select');sel.value=spanMode;sel.title='Thu hẹp dải của thanh quanh giá trị hiện tại để nhích chính xác hơn (vị trí: ±1 m / ±25 cm)';
  sel.onchange=()=>{spanMode=sel.value;pref('sliderSpan',spanMode);sel.blur();for(let s of sliders)if(s.r.isConnected){s.bounds();s.r.value=s.f.get()}};
  el.append(bar);
  for(let [title,fields] of rows){let lab=document.createElement('div');lab.className='inspTitle';lab.textContent=title;el.append(lab);
   for(let f of fields){let unit=f.unit,meta={kind:s0.kind,group:title,ax:f.ax,name:s0.name,unit,step:f.step,fine:unit==='°'?.1:.005};
    let s=makeRow(el,f.ax.toUpperCase(),f,meta,v=>{if(!selected)return;playing=false;f.set(v);rememberNode(selected.g);invalidate();draw()},()=>autoCommit());s.host=el;
    if(s0.kind==='joint'){s.r.title=`Giới hạn khớp ${f.ax.toUpperCase()}: ${s.base[0]}° → ${s.base[1]}°`}}}
  return res};
 const _ui=updateInspector;updateInspector=function(){_ui();syncSliders()};

 /* camera: luôn có thanh kéo, kể cả khi đang chọn khớp */
 const CAM=[['Ngang',0,'°',{range:v=>[Math.round(v)-180,Math.round(v)+180]}],['Dọc',1,'°',{range:()=>[-89.5,89.5],fixed:true}],['Xa',2,'m',{range:v=>[.3,Math.max(30,Math.ceil(v*1.5))],fixed:true}],['Tâm X',3,'m',{}],['Tâm Y',4,'m',{}],['Tâm Z',5,'m',{}],['Tiêu cự',6,'mm',{range:()=>[10,200],fixed:true,step:1,fine:.5}]];
 let camHost=$('camInsp');
 if(camHost){for(let [label,k,unit,extra] of CAM){let f={get:()=>project?(camDraft||cameraState())[k]:[0,15,5,0,1,0][k],set:v=>{let st=shotForEdit();st[k]=v}};
   let s=makeRow(camHost,label,f,{kind:'cam',group:'cam',ax:'xyz'[k-3]||'',unit,step:unit==='°'?1:.01,fine:unit==='°'?.1:.005,...extra},v=>{if(!project||recording)return;f.set(v);draw()},()=>autoCommit());s.host=camHost}
  /* nút tiêu cự hay dùng khi quay phim (khung 35mm) */
  let lensBar=document.createElement('div');lensBar.className='lensbar';
  for(let mm of [14,18,24,35,50,85,135]){let b=document.createElement('button');b.textContent=mm;b.title=`Ống kính ${mm}mm · góc dọc ${lensToFov(mm).toFixed(1)}°`;b.onclick=()=>{if(!project||recording)return;let st=shotForEdit();st[6]=mm;draw();autoCommit();b.blur()};lensBar.append(b)}
  let fovInfo=document.createElement('div');fovInfo.className='lim';fovInfo.style.cssText='display:block;margin:0;font-size:11px';
  camHost.append(lensBar,fovInfo);
  const tag=$('camTag');const _d=draw;draw=function(){_d();syncSliders();if(tag)tag.textContent=!shotView?'camera xem · 0 để nhìn qua':camDraft?'chưa lưu · K':'đang nhìn qua';let mm=project?(camDraft||cameraState())[6]:DEFAULT_LENS;fovInfo.textContent=`Ống ${(+mm).toFixed(1)}mm · góc dọc ${lensToFov(mm).toFixed(1)}° · ${mm<24?'góc rộng':mm<40?'tiêu chuẩn rộng':mm<70?'như mắt người':mm<110?'chân dung':'tele, nén hậu cảnh'}`;for(let b of lensBar.children)b.classList.toggle('on',Math.abs(+b.textContent-mm)<.3)}}

 /* thông số chuyển động: thêm thanh kéo dưới mỗi ô số */
 for(let [id,min,max,step] of [['mSpeed',.1,3,.05],['mDuration',.1,10,.05],['mDistance',0,10,.05],['mDirection',-180,180,1],['mHeight',0,2,.01]]){
  let n=$(id);if(!n)continue;let r=document.createElement('input');r.type='range';r.className='fsl';r.min=min;r.max=max;r.step=step;r.value=n.value||n.placeholder||min;r.setAttribute('aria-label',n.parentElement.firstChild.textContent.trim());
  r.oninput=()=>{n.value=r.value;n.dispatchEvent(new Event('input',{bubbles:true}))};r.onchange=()=>{n.dispatchEvent(new Event('change',{bubbles:true}));r.blur()};
  n.addEventListener('input',()=>{if(n.value!=='')r.value=n.value});n.after(r)}
 renderInspector();
}

// ---- Đoạn giữa 2 keyframe: chỉnh độ mượt (đường cong nhanh / chậm) và thời lượng ----
// Ease của một đoạn nằm ở key đích (key tại t1) của từng track, nên đổi đoạn = đổi ease của các key tại t1.
{
 const EASE_UI=[['smooth','Mượt'],['linear','Đều'],['easeIn','Tăng tốc'],['easeOut','Giảm tốc'],['easeInOut','Chậm–nhanh–chậm'],['strike','Lực đánh'],['overshoot','Nảy quá đà'],['hold','Giữ / cắt'],['cubic-bezier(0.9,0,0.9,0.15)','Khựng rồi lao'],['cubic-bezier(0.05,0.8,0.1,1)','Lao rồi khựng']];
 const BEZ_OF={smooth:[.4,0,.6,1],linear:[.33,.33,.67,.67],easeIn:[.55,0,.9,.35],easeOut:[.1,.65,.45,1],easeInOut:[.65,0,.35,1],strike:[.6,0,.95,.55],overshoot:[.34,1.56,.64,1],hold:[1,0,1,0]};
 const cv=$('segCurve'),ctx=cv.getContext('2d'),W=cv.width,H=cv.height,YMIN=-.35,YMAX=1.35,PAD=10;
 const px=x=>PAD+x*(W-2*PAD),py=y=>H-PAD-(y-YMIN)/(YMAX-YMIN)*(H-2*PAD),ux=X=>(X-PAD)/(W-2*PAD),uy=Y=>YMIN+(H-PAD-Y)/(H-2*PAD)*(YMAX-YMIN);
 let seg=null,segSig='',bez=null,dragH=-1,dragSnap=false;
 function segTimes(){let sc=$('segScope').value;if(sc==='@camera')return keyTimes('c');if(sc==='all')return keyTimes('m');return [...new Set(scopeTracks().flatMap(t=>t.keys.map(k=>k[0])))].sort((a,b)=>a-b)}
 function segment(){if(!project)return null;let ks=segTimes(),f=frameOf(time);let i=ks.findIndex(k=>frameOf(k)>f);if(i<0)i=ks.length-1;if(i<1)return null;return {t0:ks[i-1],t1:ks[i]}}
 function scopeTracks(){let sc=$('segScope').value;return project.tracks.filter(t=>t.axis!=='attach'&&t.axis!=='contact'&&(sc==='all'||sc===t.actor))}
 function useCam(){return $('segScope').value==='@camera'}
 function endKeys(){let out=[];if(!seg)return out;if($('segScope').value!=='@camera')for(let tr of scopeTracks()){let k=tr.keys.find(k=>atFrame(k[0],seg.t1));if(k)out.push({k,i:2})}if(useCam())for(let k of project.cameraKeys)if(atFrame(k[0],seg.t1))out.push({k,i:4});return out}
 function currentEase(){let c=new Map();for(let {k,i} of endKeys()){let e=k[i]||'smooth';c.set(e,(c.get(e)||0)+1)}return [...c.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0]||null}
 const easeName=e=>!e?'—':EASE_UI.find(x=>x[0]===e)?.[1]||(e.startsWith('cubic-bezier')?'Tuỳ chỉnh':e);
 function setEase(e,{save=true}={}){let ks=endKeys();if(!ks.length){$('status').textContent='Đoạn này không có key nào ở mốc cuối trong phạm vi đã chọn';return false}for(let {k,i} of ks){if(i===4){while(k.length<5)k.push(0);k[4]=e}else k[2]=e}revision++;if(save){autoSave();$('status').textContent=`Đoạn ${seg.t0.toFixed(2)}→${seg.t1.toFixed(2)}s: ${easeName(e)} · ${ks.length} key · Ctrl+Z để hoàn tác`}invalidate();return true}
 function drawCurve(e){ctx.clearRect(0,0,W,H);ctx.fillStyle='#0f1722';ctx.fillRect(0,0,W,H);ctx.strokeStyle='#2a3a4e';ctx.lineWidth=1;ctx.setLineDash([3,3]);for(let y of [0,1]){ctx.beginPath();ctx.moveTo(PAD,py(y));ctx.lineTo(W-PAD,py(y));ctx.stroke()}ctx.setLineDash([]);
  ctx.fillStyle='#8da0b6';ctx.font='10px system-ui';ctx.fillText('nhanh',W-PAD-30,PAD+8);ctx.fillText('thời gian →',PAD+2,H-2);
  if(!e)return;ctx.strokeStyle='#4cb3ff';ctx.lineWidth=2.5;ctx.beginPath();for(let s=0;s<=80;s++){let u=s/80,v=easeValue(u,e);s?ctx.lineTo(px(u),py(v)):ctx.moveTo(px(u),py(v))}ctx.stroke();
  // chấm = vị trí của từng frame: chấm thưa là nhanh, chấm dày là chậm
  let n=Math.max(2,Math.round((seg.t1-seg.t0)*project.fps));ctx.fillStyle='#ffe06b';for(let s=0;s<=n;s++){let u=s/n;ctx.beginPath();ctx.arc(px(u),py(easeValue(u,e)),1.8,0,7);ctx.fill()}
  bez=e.startsWith('cubic-bezier')?e.slice(13,-1).split(',').map(Number):(BEZ_OF[e]||BEZ_OF.smooth).slice();
  ctx.strokeStyle='#ff4d5e';ctx.lineWidth=1;for(let [ax,ay,hx,hy] of [[0,0,bez[0],bez[1]],[1,1,bez[2],bez[3]]]){ctx.beginPath();ctx.moveTo(px(ax),py(ay));ctx.lineTo(px(hx),py(hy));ctx.stroke();ctx.fillStyle='#ff4d5e';ctx.beginPath();ctx.arc(px(hx),py(hy),5,0,7);ctx.fill()}}
 function sync(force){let s=segment(),sc=$('segScope').value,sig=[s?.t0,s?.t1,revision,sc].join('|');if(!force&&sig===segSig)return;segSig=sig;seg=s;
  let card=$('segCard');for(let b of card.querySelectorAll('button,input'))b.disabled=!s||recording;
  if(!s){$('segInfo').textContent='Cần ít nhất 2 keyframe.';drawCurve(null);return}
  let e=currentEase();$('segInfo').textContent=`${s.t0.toFixed(2)}s → ${s.t1.toFixed(2)}s · ${(s.t1-s.t0).toFixed(2)}s · ${easeName(e)}${endKeys().length?'':' · không có key ở mốc cuối'}`;
  if(document.activeElement!==$('segDur'))$('segDur').value=(s.t1-s.t0).toFixed(2);
  for(let b of $('segEases').children)b.classList.toggle('on',b.dataset.e===e);drawCurve(e)}
 function fillScope(){let sel=$('segScope'),v=sel.value,opts=[['all','Chuyển động cả cảnh (nhân vật + vật thể)'],...actors.map(a=>[a.spec.id,'Chỉ nhân vật '+a.spec.id+(a.spec.name?' · '+a.spec.name:'')]),['@camera','🎥 Camera quay (key camera)']];
  if(sel.options.length===opts.length&&[...sel.options].every((o,i)=>o.value===opts[i][0]))return;sel.replaceChildren(...opts.map(([k,l])=>new Option(l,k)));sel.value=opts.some(o=>o[0]===v)?v:'all'}
 for(let [e,l] of EASE_UI){let b=document.createElement('button');b.textContent=l;b.dataset.e=e;b.onclick=()=>{if(!seg)return;snapshot();if(!setEase(e))history.pop();sync(true);b.blur()};$('segEases').append(b)}
 $('segScope').onchange=()=>{$('segScope').blur();sync(true)};
 const hit=ev=>{let r=cv.getBoundingClientRect();return [(ev.clientX-r.left)*W/r.width,(ev.clientY-r.top)*H/r.height]};
 cv.addEventListener('pointerdown',ev=>{if(!seg||!bez||recording)return;let [X,Y]=hit(ev),d0=Math.hypot(X-px(bez[0]),Y-py(bez[1])),d1=Math.hypot(X-px(bez[2]),Y-py(bez[3]));dragH=d0<=d1?0:1;if(Math.min(d0,d1)>40){dragH=-1;return}cv.setPointerCapture(ev.pointerId);dragSnap=false;ev.preventDefault()});
 cv.addEventListener('pointermove',ev=>{if(dragH<0)return;let [X,Y]=hit(ev),x=Math.min(1,Math.max(0,ux(X))),y=Math.min(YMAX,Math.max(YMIN,uy(Y)));bez[dragH*2]=+x.toFixed(3);bez[dragH*2+1]=+y.toFixed(3);if(!dragSnap){snapshot();dragSnap=true}if(setEase(`cubic-bezier(${bez.join(',')})`,{save:false})){segSig='';sync(true);draw()}});
 cv.addEventListener('pointerup',()=>{if(dragH<0)return;dragH=-1;if(dragSnap){autoSave();$('status').textContent=`Đoạn ${seg.t0.toFixed(2)}→${seg.t1.toFixed(2)}s: đường cong tuỳ chỉnh cubic-bezier(${bez.join(', ')}) · Ctrl+Z để hoàn tác`}});
 function retime(newDur){if(!seg||!(newDur>0))return;let k=newDur/(seg.t1-seg.t0);if(Math.abs(k-1)<1e-3)return;let pf=frameOf(time)-frameOf(seg.t0),t0=seg.t0;snapshot();let r=scaleRange(project,seg.t0,seg.t1,k,{layer:useCam()?'camera':'motion'});afterEdit(`Đoạn dài ${newDur.toFixed(2)}s · các key phía sau dời ${r.shift>=0?'+':''}${r.shift.toFixed(2)}s`);seek(Math.min(project.duration,t0+Math.max(0,pf)*k/project.fps))}
 $('segDur').addEventListener('change',()=>{let v=parseFloat($('segDur').value);if(v>0&&seg)retime(Math.max(1/project.fps,Math.round(v*project.fps)/project.fps));$('segDur').blur()});
 $('segFaster').onclick=e=>{if(seg)retime(Math.max(1/project.fps,Math.round((seg.t1-seg.t0)*.8*project.fps)/project.fps));e.currentTarget.blur()};
 $('segSlower').onclick=e=>{if(seg)retime(Math.round((seg.t1-seg.t0)*1.25*project.fps)/project.fps);e.currentTarget.blur()};
 $('segPlay').onclick=e=>{if(!seg)return;selLayer=useCam()?'c':'m';selFrames=new Set([frameOf(seg.t0),frameOf(seg.t1)]);refreshMarkers();$('loopSel').checked=true;let t0=seg.t0;seek(t0);togglePlay();e.currentTarget.blur();$('status').textContent='Đang phát lặp đoạn này · Space để dừng · bỏ tích Lặp vùng để phát tiếp'};
 const _draw=draw;draw=function(){_draw();if(!project)return;fillScope();if(!playing)sync()};
}
