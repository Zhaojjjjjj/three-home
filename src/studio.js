import * as THREE from 'three';
import {canvasTexture} from './surfaces.js';

function groundProjection(photo) {
  const geometry=new THREE.SphereGeometry(70,48,24);
  const material=new THREE.ShaderMaterial({uniforms:{panorama:{value:photo}},side:THREE.BackSide,depthWrite:false,toneMapped:false,
    vertexShader:`varying vec3 roomPosition;varying vec3 localEye;
      void main(){roomPosition=position;localEye=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform sampler2D panorama;varying vec3 roomPosition;varying vec3 localEye;
      vec3 photograph(vec3 ray){return texture2D(panorama,vec2(atan(ray.z,ray.x)*0.15915494+0.5,asin(ray.y)*0.31830989+0.5)).rgb;}
      void main(){vec3 ray=normalize(roomPosition-localEye),color=photograph(ray);
      if(ray.y<-.12){vec3 foot=localEye+ray*(-localEye.y/ray.y);
        vec3 projected=normalize(foot-vec3(0.,1.04,0.));
        float ground=smoothstep(.12,.32,-ray.y)*(1.-smoothstep(4.,11.,length(foot.xz)));
        color=mix(color,photograph(projected),ground);}
      gl_FragColor=vec4(mix(vec3(dot(color,vec3(.21,.72,.07))),color,.66)*vec3(.42,.46,.51),1.);
      #include <colorspace_fragment>
      }`});
  const backdrop=new THREE.Mesh(geometry,material);backdrop.renderOrder=-2;return backdrop;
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
  const backdrop=groundProjection(photo);
  backdrop.rotation.y=-.43;scene.environmentRotation.y=backdrop.rotation.y;scene.add(backdrop);
  scene.background=new THREE.Color('#414240');scene.environmentIntensity=.95;renderer.toneMappingExposure=1.03;
  const key=new THREE.DirectionalLight('#fff1d6',1.65);key.position.set(-3.4,6.3,3.65);key.castShadow=true;scene.add(key,key.target);
  key.shadow.mapSize.set(2048,2048);Object.assign(key.shadow.camera,{left:-4,right:4,top:5,bottom:-4,near:.2,far:18});
  key.shadow.bias=-.0002;key.shadow.normalBias=.006;key.shadow.radius=2.5;
  const rim=new THREE.DirectionalLight('#c9dbf3',.73);rim.position.set(3.1,4.7,-3.2);scene.add(rim);
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(300,300),new THREE.ShadowMaterial({opacity:.34,depthWrite:false}));
  floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;floor.renderOrder=-1;scene.add(floor);
  const shadow=canvasTexture(128,128,(context,width,height)=>{
    const falloff=context.createRadialGradient(width/2,height/2,0,width/2,height/2,width/2);
    falloff.addColorStop(0,'rgba(10,12,13,.72)');falloff.addColorStop(.47,'rgba(15,17,19,.38)');falloff.addColorStop(1,'rgba(20,22,24,0)');
    context.fillStyle=falloff;context.fillRect(0,0,width,height);
  });
  const contact=new THREE.Mesh(new THREE.PlaneGeometry(2.55,1.7),new THREE.MeshBasicMaterial({map:shadow,transparent:true,depthWrite:false}));
  contact.rotation.x=-Math.PI/2;contact.position.y=.002;scene.add(contact);
  return {key,contact,backdrop};
}
