import * as THREE from 'three';
import {canvasTexture} from './surfaces.js';
import {createHangar} from './hangar.js';
import {createWorkshop} from './workshop.js';

async function loadEnvironment(scene,renderer,onFrame=()=>{}) {
  const response=await fetch(new URL('../assets/warehouse-radiance.bin',import.meta.url));
  if(!response.ok)throw new Error('无法读取机库光照');
  const bytes=await response.arrayBuffer();
  if(bytes.byteLength!==512*256*8)throw new Error('机库光照数据不完整');
  const radiance=new THREE.DataTexture(new Uint16Array(bytes),512,256,THREE.RGBAFormat,THREE.HalfFloatType);
  radiance.flipY=true;radiance.mapping=THREE.EquirectangularReflectionMapping;radiance.needsUpdate=true;
  const generator=new THREE.PMREMGenerator(renderer);
  try {
    scene.environment=generator.fromEquirectangular(radiance).texture;
  } finally {
    generator.dispose();
    radiance.dispose();
  }
  scene.environmentRotation.y=-.43;
  // Fade the environment light in instead of popping to full intensity.
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){scene.environmentIntensity=.95;return;}
  scene.environmentIntensity=0;
  const started=performance.now();
  const ramp=now=>{
    const k=Math.min((now-started)/900,1);
    scene.environmentIntensity=.95*(1-Math.pow(1-k,3));
    onFrame();
    if(k<1)requestAnimationFrame(ramp);
  };
  requestAnimationFrame(ramp);
}

export function createStudio(scene,renderer,onEnvironmentFrame) {
  const environmentReady=loadEnvironment(scene,renderer,onEnvironmentFrame).catch(error=>{
    console.warn('机库环境光加载失败，已启用备用照明',error);
    scene.add(new THREE.HemisphereLight('#fff1dd','#756f68',1.1));
  });
  renderer.toneMappingExposure=1.03;
  const hangar=createHangar(scene);
  const workshop=createWorkshop(scene);
  const key=new THREE.DirectionalLight('#fff1d6',1.65);key.position.set(-3.4,6.3,3.65);key.castShadow=true;scene.add(key,key.target);
  key.shadow.mapSize.set(2048,2048);Object.assign(key.shadow.camera,{left:-4,right:4,top:5,bottom:-4,near:.2,far:18});
  key.shadow.bias=-.0002;key.shadow.normalBias=.006;key.shadow.radius=2.5;
  const rim=new THREE.DirectionalLight('#c9dbf3',.73);rim.position.set(3.1,4.7,-3.2);scene.add(rim);
  const shadow=canvasTexture(128,128,(context,width,height)=>{
    const falloff=context.createRadialGradient(width/2,height/2,0,width/2,height/2,width/2);
    falloff.addColorStop(0,'rgba(10,12,13,.72)');falloff.addColorStop(.47,'rgba(15,17,19,.38)');falloff.addColorStop(1,'rgba(20,22,24,0)');
    context.fillStyle=falloff;context.fillRect(0,0,width,height);
  });
  const contact=new THREE.Mesh(new THREE.PlaneGeometry(2.55,1.7),new THREE.MeshBasicMaterial({map:shadow,transparent:true,depthWrite:false,fog:false}));
  contact.name='actor-contact-shadow';contact.rotation.x=-Math.PI/2;contact.position.y=.002;scene.add(contact);
  return {key,contact,hangar,workshop,environmentReady};
}
