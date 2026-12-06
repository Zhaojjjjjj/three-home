import * as THREE from 'three';

export function canvasTexture(width, height, draw, color = false) {
  const c=document.createElement('canvas');c.width=width;c.height=height;
  draw(c.getContext('2d'),width,height);
  const t=new THREE.CanvasTexture(c);
  if(color)t.colorSpace=THREE.SRGBColorSpace;
  t.anisotropy=4;return t;
}

export function disableFog(root) {
  root.traverse(object=>{
    if(!object.isMesh)return;
    const materials=Array.isArray(object.material)?object.material:[object.material];
    materials.forEach(material=>{material.fog=false;});
  });
}

export function createSurfaces() {
  let seed=3811;
  const random=()=>{seed=(seed*16807)%2147483647;return(seed-1)/2147483646;};
  const grain=canvasTexture(512,512,(g,w,h)=>{
    const img=g.createImageData(w,h);
    for(let i=0;i<img.data.length;i+=4){const v=170+Math.floor(random()*38);img.data.set([v,v,v,255],i);}g.putImageData(img,0,0);
    for(let i=0;i<850;i++){
      g.strokeStyle=`rgba(230,230,230,${.08+random()*.17})`;g.lineWidth=.3+random()*.65;
      const x=random()*w,y=random()*h;g.beginPath();g.moveTo(x,y);g.lineTo(x+random()*34,y+random()*2);g.stroke();
    }
  });
  const chipped=canvasTexture(512,512,(g,w,h)=>{
    g.fillStyle='#050505';g.fillRect(0,0,w,h);
    for(let i=0;i<600;i++){
      const edge=i%4,near=Math.pow(random(),2.5)*13;
      const x=edge<2?(edge===0?near:w-near):random()*w;
      const y=edge>=2?(edge===2?near:h-near):random()*h;
      g.fillStyle=`rgba(190,190,190,${.22+random()*.52})`;g.fillRect(x,y,1+random()*8,.4+random()*1.2);
    }
    for(let i=0;i<120;i++){
      g.fillStyle='rgba(100,100,100,.15)';g.fillRect(random()*w,random()*h,random()*12,.6);
    }
  });
  const albedo=canvasTexture(512,512,(g,w,h)=>{
    g.fillStyle='#f4f4f0';g.fillRect(0,0,w,h);
    for(let mark=0;mark<85;mark++){
      const x=random()*w,y=random()*h,size=random()*37+3;
      const stain=g.createRadialGradient(x,y,0,x,y,size);
      stain.addColorStop(0,`rgba(98,90,76,${.035+random()*.085})`);stain.addColorStop(1,'rgba(98,90,76,0)');
      g.fillStyle=stain;g.fillRect(x-size,y-size,size*2,size*2);
    }
    for(let scratch=0;scratch<510;scratch++){g.fillStyle=`rgba(70,68,61,${random()*.12})`;g.fillRect(random()*w,random()*h,.65+random()*13,.45+random()*.8);}
  },true);
  const abrasive=canvasTexture(512,256,(g,w,h)=>{
    g.fillStyle='#b5b5b5';g.fillRect(0,0,w,h);
    for(let stroke=0;stroke<4200;stroke++){
      const tone=Math.floor(58+random()*170);g.fillStyle=`rgba(${tone},${tone},${tone},.43)`;
      g.fillRect(random()*w,random()*h,2+random()*87,.4+random()*.9);
    }
  });
  const paint=(color,roughness=.43)=>{
    const material=new THREE.MeshPhysicalMaterial({color,metalness:.47,roughness,map:albedo,
      clearcoat:.69,clearcoatRoughness:.23,roughnessMap:grain,bumpMap:chipped,bumpScale:.00055,envMapIntensity:1});
    material.onBeforeCompile=shader=>{
      shader.uniforms.armorWear={value:chipped};
      shader.fragmentShader='uniform sampler2D armorWear;\n'+shader.fragmentShader;
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\nfloat wearAmount=texture2D(armorWear,vMapUv).r;\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.24,0.255,0.25),wearAmount*0.82);');
    };
    material.customProgramCacheKey=()=> 'armor-wear-v1';
    return material;
  };
  const metal=(color,roughness=.37)=>new THREE.MeshStandardMaterial({color,metalness:.94,roughness,roughnessMap:grain,bumpMap:grain,bumpScale:.0005,envMapIntensity:1.05});
  const glow=(color,strength)=>new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:strength,roughness:.26,metalness:.15});
  const lettering=(width,height,draw)=>new THREE.MeshStandardMaterial({map:canvasTexture(width,height,draw,true),alphaTest:.3,roughness:.67,metalness:.12});
  const glassTint=canvasTexture(512,384,(g,w,h)=>{
    const gradient=g.createLinearGradient(0,0,0,h);gradient.addColorStop(0,'#435354');gradient.addColorStop(.4,'#687a77');gradient.addColorStop(1,'#383f40');g.fillStyle=gradient;g.fillRect(0,0,w,h);
    for(let fleck=0;fleck<740;fleck++){
      const x=random()*w,y=random()*h;g.fillStyle=`rgba(189,183,161,${random()*.17})`;g.fillRect(x,y,.5+random(),.3+random()*2.5);
    }
    for(let line=0;line<4;line++){
      const inset=line*1.4+1;g.strokeStyle=`rgba(24,30,29,${.52-line*.105})`;g.lineWidth=1.5;g.strokeRect(inset,inset,w-2*inset,h-2*inset);
    }
  },true);
  const M={
    fleet:lettering(512,192,context=>{context.textAlign='center';context.fillStyle='#e3d1a8';context.font='italic bold 76px Georgia';context.fillText('Prime',256,85);context.fillRect(92,101,328,4);context.font='bold 31px sans-serif';context.fillText('M O T O R   W O R K S',256,145);}),
    plate:lettering(384,144,context=>{context.fillStyle='#c9b680';context.fillRect(0,0,384,144);context.strokeStyle='#302e26';context.lineWidth=6;context.strokeRect(6,6,372,132);context.fillStyle='#242823';context.textAlign='center';context.font='bold 19px sans-serif';context.fillText('INTERSTATE   •   APPORTIONED',192,31);context.font='bold 79px monospace';context.fillText('OP–379',192,115);}),
    tireScript:lettering(512,512,context=>{const word='STEEL  RADIAL      11 R 22.5';context.textAlign='center';context.fillStyle='#545657';context.font='bold 16px sans-serif';[...word].forEach((letter,index)=>{const angle=-.99+index*.077;context.save();context.translate(256+Math.sin(angle)*223,256-Math.cos(angle)*223);context.rotate(angle);context.fillText(letter,0,3);context.restore();});}),
    red:paint('#9f1718',.38),redShade:paint('#651920',.47),redEdge:paint('#cf3425',.39),
    blue:paint('#194795',.36),blueShade:paint('#142b54',.46),
    steel:metal('#9da3a6',.40),brushed:new THREE.MeshPhysicalMaterial({color:'#868c90',metalness:.91,roughness:.57,anisotropy:.46,roughnessMap:abrasive,bumpMap:abrasive,bumpScale:.00033}),chrome:metal('#c7cdcc',.22),
    gunmetal:metal('#363c40',.46),dark:metal('#1c2328',.58),
    rubber:new THREE.MeshStandardMaterial({color:'#16191b',metalness:.03,roughness:.91,bumpMap:grain,bumpScale:.003}),
    darkRubber:new THREE.MeshStandardMaterial({color:'#202426',metalness:.02,roughness:.97}),
    glass:new THREE.MeshPhysicalMaterial({color:'#637d80',map:glassTint,metalness:.035,roughness:.115,ior:1.46,specularIntensity:.65,clearcoat:.15,clearcoatRoughness:.065}),
    glassBlack:metal('#101b21',.18),
    glazing:new THREE.MeshPhysicalMaterial({color:'#324955',transparent:true,opacity:.61,metalness:.36,roughness:.10,clearcoat:1,ior:1.52,depthWrite:false}),
    upholstery:new THREE.MeshStandardMaterial({color:'#232525',roughness:.96,bumpMap:grain,bumpScale:.0014}),
    radiator:new THREE.MeshStandardMaterial({color:'#131b20',roughness:.74,metalness:.32}),
    eye:glow('#4ac8ff',1.25),amber:glow('#cb691d',.45),lamp:glow('#ffebca',1.1),tail:glow('#b91c12',.35),
    signalL:glow('#d76a16',.1),signalR:glow('#d76a16',.1),
    copper:metal('#98704b',.48),gold:metal('#b79b63',.36),wear:metal('#8e9393',.58),
  };
  for(const [name,material]of Object.entries(M))material.name=name;
  return M;
}
