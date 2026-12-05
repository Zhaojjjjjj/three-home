import * as THREE from 'three';
import {canvasTexture} from './surfaces.js';

const panoramaColor=`uniform sampler2D panorama;
  vec3 panoramaColor(vec3 ray){
    vec3 color=texture2D(panorama,vec2(atan(ray.z,ray.x)*0.15915494+0.5,asin(clamp(ray.y,-1.,1.))*0.31830989+0.5)).rgb;
    return mix(vec3(dot(color,vec3(.21,.72,.07))),color,.66)*vec3(.42,.46,.51);
  }`;

function panoramaBackdrop(photo) {
  const geometry=new THREE.SphereGeometry(70,48,24);
  const material=new THREE.ShaderMaterial({uniforms:{panorama:{value:photo}},side:THREE.BackSide,depthWrite:false,toneMapped:false,
    vertexShader:`varying vec3 roomPosition;
      void main(){roomPosition=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`${panoramaColor}
      varying vec3 roomPosition;
      void main(){gl_FragColor=vec4(panoramaColor(normalize(roomPosition)),1.);
      #include <colorspace_fragment>
      }`});
  const backdrop=new THREE.Mesh(geometry,material);backdrop.name='panorama-backdrop';backdrop.renderOrder=-2;return backdrop;
}

function warehouseFloorTexture() {
  let seed=1937;
  const random=()=>{seed=(seed*16807)%2147483647;return(seed-1)/2147483646;};
  const texture=canvasTexture(512,512,(g,w,h)=>{
    g.fillStyle='#85837d';g.fillRect(0,0,w,h);
    for(let i=0;i<1100;i++){
      const tone=random()>.5?'rgba(239,235,222,.055)':'rgba(42,43,41,.045)';
      g.fillStyle=tone;g.fillRect(random()*w,random()*h,.7+random()*3,.7+random()*2.5);
    }
    for(let i=0;i<90;i++){
      const x=random()*w,y=random()*h,size=4+random()*30;
      const stain=g.createRadialGradient(x,y,0,x,y,size);
      stain.addColorStop(0,`rgba(57,55,49,${.018+random()*.027})`);stain.addColorStop(1,'rgba(57,55,49,0)');
      g.fillStyle=stain;g.fillRect(x-size,y-size,size*2,size*2);
    }
    g.strokeStyle='rgba(45,46,44,.34)';g.lineWidth=4;g.strokeRect(2,2,w-4,h-4);
    g.strokeStyle='rgba(234,230,217,.18)';g.lineWidth=1.5;g.strokeRect(5,5,w-10,h-10);
  },true);
  texture.wrapS=THREE.RepeatWrapping;texture.wrapT=THREE.RepeatWrapping;
  texture.repeat.set(50,50);texture.anisotropy=8;texture.needsUpdate=true;
  return texture;
}

export async function createStudio(scene,renderer) {
  const resolve=name=>new URL(`../assets/${name}`,import.meta.url);
  const [photo,bytes]=await Promise.all([
    new THREE.TextureLoader().loadAsync(resolve('warehouse.webp').href),
    fetch(resolve('warehouse-radiance.bin')).then(response=>{if(!response.ok)throw new Error('无法读取机库光照');return response.arrayBuffer();})
  ]);
  if(bytes.byteLength!==512*256*8)throw new Error('机库光照数据不完整');
  photo.colorSpace=THREE.SRGBColorSpace;photo.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const radiance=new THREE.DataTexture(new Uint16Array(bytes),512,256,THREE.RGBAFormat,THREE.HalfFloatType);
  radiance.flipY=true;radiance.mapping=THREE.EquirectangularReflectionMapping;radiance.needsUpdate=true;
  const generator=new THREE.PMREMGenerator(renderer);
  scene.environment=generator.fromEquirectangular(radiance).texture;generator.dispose();radiance.dispose();
  const backdrop=panoramaBackdrop(photo);
  backdrop.rotation.y=-.43;scene.environmentRotation.y=backdrop.rotation.y;scene.add(backdrop);
  scene.background=new THREE.Color('#414240');scene.environmentIntensity=.95;renderer.toneMappingExposure=1.03;
  const key=new THREE.DirectionalLight('#fff1d6',1.65);key.position.set(-3.4,6.3,3.65);key.castShadow=true;scene.add(key,key.target);
  key.shadow.mapSize.set(2048,2048);Object.assign(key.shadow.camera,{left:-4,right:4,top:5,bottom:-4,near:.2,far:18});
  key.shadow.bias=-.0002;key.shadow.normalBias=.006;key.shadow.radius=2.5;
  const rim=new THREE.DirectionalLight('#c9dbf3',.73);rim.position.set(3.1,4.7,-3.2);scene.add(rim);
  const floorMaterial=new THREE.MeshStandardMaterial({map:warehouseFloorTexture(),roughness:.96,metalness:.015});
  floorMaterial.name='warehouse-floor';
  floorMaterial.onBeforeCompile=shader=>{
    shader.uniforms.panorama={value:photo};
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 floorPosition;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nfloorPosition=(modelMatrix*vec4(position,1.)).xyz;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>\n${panoramaColor}\nvarying vec3 floorPosition;`)
      .replace('#include <tonemapping_fragment>',`#include <tonemapping_fragment>
        vec3 ray=normalize(floorPosition-cameraPosition);
        ray.xz=mat2(cos(.43),-sin(.43),sin(.43),cos(.43))*ray.xz;
        float distanceFade=smoothstep(18.,55.,length(floorPosition.xz-cameraPosition.xz));
        gl_FragColor.rgb=mix(gl_FragColor.rgb,panoramaColor(ray),distanceFade);`);
  };
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(300,300),floorMaterial);
  floor.name='world-floor';floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;floor.renderOrder=-1;scene.add(floor);
  const shadow=canvasTexture(128,128,(context,width,height)=>{
    const falloff=context.createRadialGradient(width/2,height/2,0,width/2,height/2,width/2);
    falloff.addColorStop(0,'rgba(10,12,13,.72)');falloff.addColorStop(.47,'rgba(15,17,19,.38)');falloff.addColorStop(1,'rgba(20,22,24,0)');
    context.fillStyle=falloff;context.fillRect(0,0,width,height);
  });
  const contact=new THREE.Mesh(new THREE.PlaneGeometry(2.55,1.7),new THREE.MeshBasicMaterial({map:shadow,transparent:true,depthWrite:false}));
  contact.rotation.x=-Math.PI/2;contact.position.y=.002;scene.add(contact);
  return {key,contact,backdrop};
}
