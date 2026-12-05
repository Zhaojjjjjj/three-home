"""Browser tests for stable wheel detail ranges and static shadow semantics."""
import asyncio
import base64
import io
import json
import os

from playwright.async_api import async_playwright
from qa_output import TestOutput

URL = os.environ.get('VIEWER_URL', 'http://127.0.0.1:8000/')
OUT = None
CHROME = os.environ.get('CHROME', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')


def launch_options():
    return {'headless': os.environ.get('MOTION_HEADLESS', '1').lower() not in ('0', 'false'),
            'args': ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist',
                     '--use-gl=angle', '--use-angle=swiftshader'], 'executable_path': CHROME}


async def check():
    global OUT
    with TestOutput('DETAIL_OUT', 'detail') as output:
        OUT = output.path
        await _check()


async def _check():
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(**launch_options())
        try:
            page = await browser.new_page(viewport={'width': 1440, 'height': 900})
            await page.goto(URL, wait_until='domcontentloaded', timeout=30000)
            await page.wait_for_function('window.viewer && window.viewer.ready', timeout=30000)
            missing = await page.evaluate(r'''async () => {
              const missing=[];
              if(!viewer.rig.wheels[0].children.some(m=>m.geometry?.userData.detail))
                missing.push('production wheel has no selectable detail geometry');
              try { const module=await import('/src/detail.js');
                if(typeof module.createDetail!=='function')missing.push('createDetail export is missing');
              } catch(error) { missing.push('detail module is missing: '+error.message); }
              return missing;
            }''')
            if missing:
                raise AssertionError('; '.join(missing))
            metrics = await page.evaluate(r'''async () => {
              const assert=(condition,message)=>{if(!condition)throw new Error(message);};
              const {THREE,rig,materials}=viewer;
              viewer.pause(); viewer.reset({transform:1});
              const {makeParts,batchStatic}=await import('/src/parts.js');
              const parts=makeParts(materials);

              // Each shadow-flag pair needs its own merge bucket so batching
              // cannot silently turn a non-shadowing part into a shadow caster.
              const shadowRoot=new THREE.Group(),shadowGeo=new THREE.BoxGeometry(.1,.1,.1);
              const combos=[[false,false],[false,true],[true,false],[true,true]];
              for(const [cast,receive] of combos)for(let i=0;i<2;i++){
                const m=new THREE.Mesh(shadowGeo,materials.gunmetal);
                m.castShadow=cast;m.receiveShadow=receive;m.position.x=i*.2;
                shadowRoot.add(m);
              }
              batchStatic(shadowRoot);
              const actual=shadowRoot.children.map(m=>[m.castShadow,m.receiveShadow]);
              const key=p=>p.map(Boolean).join(':');
              assert(actual.length===4 && new Set(actual.map(key)).size===4 &&
                combos.every(pair=>actual.some(value=>key(value)===key(pair))),
                `batchStatic changed shadow semantics; expected four flag buckets, got ${JSON.stringify(actual)}`);

              const {createDetail}=await import('/src/detail.js');
              const wheel=rig.wheels[0];
              const tire=wheel.children.find(child=>child.isMesh && child.material===materials.rubber);
              assert(tire,'production wheel tire mesh not found');
              const sourceGeo=tire.geometry,detail=sourceGeo.userData.detail;
              assert(detail?.high && detail?.low,'production tire geometry has no high/low detail ranges');
              assert(sourceGeo.index,'detail wheel geometry must keep indexed draw ranges');
              const triCount=range=>range.count/3;
              const highTris=triCount(detail.high),lowTris=triCount(detail.low);
              assert(highTris>lowTris && lowTris>0,`expected fewer low triangles, high=${highTris} low=${lowTris}`);

              // Metadata and intervals survive merging in both quality ranges.
              const mergeRoot=new THREE.Group();
              for(let i=0;i<2;i++){
                const mesh=new THREE.Mesh(sourceGeo,tire.material);mesh.position.x=i*.8;mergeRoot.add(mesh);
              }
              batchStatic(mergeRoot);
              const merged=mergeRoot.children.find(child=>child.isMesh);
              const mergedDetail=merged?.geometry.userData.detail;
              assert(mergedDetail?.high && mergedDetail?.low,'batchStatic dropped LOD metadata');
              assert(triCount(mergedDetail.high)===highTris*2 && triCount(mergedDetail.low)===lowTris*2,
                `batched ranges lost source triangles: ${JSON.stringify({high:mergedDetail.high,low:mergedDetail.low})}`);

              // The high range remains byte-for-byte the original rotational
              // surfaces, not just a similarly sized replacement silhouette.
              const fixture=parts.wheel(new THREE.Group(),[0,0,0],.23,.16,'quality-fixture');
              const curve=[[.60,-.46],[.68,-.50],[.81,-.52],[.91,-.46],[.97,-.36],
                [1,-.29],[1,-.17],[.975,-.16],[.975,-.14],[1,-.13],[1,-.015],[.976,-.008],
                [.976,.008],[1,.015],[1,.13],[.975,.14],[.975,.16],[1,.17],[1,.29],
                [.97,.36],[.91,.46],[.81,.52],[.68,.50],[.60,.46]].map(([r,x])=>new THREE.Vector2(r*.23,x*.16));
              const referenceTire=new THREE.LatheGeometry(curve,60);referenceTire.rotateZ(Math.PI/2);
              const references=[referenceTire,new THREE.CylinderGeometry(.23*.605,.23*.605,.16*.48,48),
                new THREE.TorusGeometry(.23*.62,.23*.016,5,56),
                new THREE.TorusGeometry(.23*.82,.23*.007,5,56),
                new THREE.TorusGeometry(.23*.72,.23*.005,5,56),
                new THREE.CylinderGeometry(.23*.205,.23*.205,.16*.17,32),
                new THREE.CylinderGeometry(.23*.155,.23*.155,.16*.095,24)];
              for(const reference of references){
                const candidate=fixture.children.find(m=>{
                  const d=m.geometry?.userData.detail;if(!d||d.high.count!==reference.index.count)return false;
                  const p=m.geometry.getAttribute('position').array,r=reference.getAttribute('position').array;
                  return r.every((value,i)=>value===p[i]);
                });
                assert(candidate,`original high-quality ${reference.type} missing (${reference.index.count} indices)`);
                for(const name of ['position','normal','uv']){
                  const a=candidate.geometry.getAttribute(name).array,b=reference.getAttribute(name).array;
                  assert(b.every((value,i)=>value===a[i]),`high ${reference.type} ${name} changed`);
                }
                const g=candidate.geometry,d=g.userData.detail;
                assert(g.drawRange.start===d.high.start && g.drawRange.count===d.high.count,
                  'fresh geometry must begin at original high detail');
                assert(reference.index.array.every((value,i)=>value===g.index.array[d.high.start+i]),'high indices changed');
                assert(d.low.count<d.high.count && d.low.count>0,'rotational low range did not reduce triangles');
                reference.computeBoundingBox();reference.computeBoundingSphere();
                assert(g.boundingBox.min.distanceTo(reference.boundingBox.min)<1e-7 &&
                  g.boundingBox.max.distanceTo(reference.boundingBox.max)<1e-7,'detail packing changed original extents');
                assert(Math.abs(g.boundingSphere.radius-reference.boundingSphere.radius)<1e-7,'detail packing changed original radius');
                reference.dispose();
              }

              // A mixed batch repeats fixed geometry in both ranges without
              // losing either the fixed part or the reduced rotational surface.
              const mixedRoot=new THREE.Group(),fixed=new THREE.BoxGeometry(.1,.2,.3);
              const dynamic=new THREE.Mesh(sourceGeo,tire.material),stationary=new THREE.Mesh(fixed,tire.material);
              mixedRoot.add(dynamic,stationary);batchStatic(mixedRoot);
              const mixed=mixedRoot.children[0].geometry,mixedDetail=mixed.userData.detail;
              assert(mixed.index && mixedDetail,'mixed batch dropped indexed detail');
              assert(mixedDetail.high.count===detail.high.count+fixed.index.count &&
                mixedDetail.low.count===detail.low.count+fixed.index.count,'mixed batch lost constant geometry');
              const mergedIndices=merged.geometry.index.array;
              for(const range of [mergedDetail.high,mergedDetail.low])
                assert(range.start%3===0 && range.count%3===0 && range.start+range.count<=mergedIndices.length,
                  'merged draw range exceeds index storage');

              const geometry=sourceGeo,material=tire.material,parent=tire.parent,visible=tire.visible;
              const box=geometry.boundingBox.clone(),sphere=geometry.boundingSphere.clone();
              const wheelRadius=wheel.userData.radius,partMap=rig.partMap,partCount=partMap.length;
              const instanced=partMap.filter(part=>part.isInstancedMesh).map(part=>[part,part.count]);

              // Exercise a shared geometry with two live uses, then one hidden
              // close use. Only the largest visible projection may choose high.
              const scene=new THREE.Scene(),sharedA=new THREE.Mesh(geometry,material),sharedB=new THREE.Mesh(geometry,material);
              sharedA.position.set(0,0,-4);sharedB.position.set(0,0,-12);scene.add(sharedA,sharedB);
              const manager=createDetail(scene),camera=new THREE.PerspectiveCamera(36,1,.05,100);
              camera.position.set(0,0,0);camera.lookAt(0,0,-1);camera.updateMatrixWorld(true);scene.updateMatrixWorld(true);
              manager.refresh();
              const selected=()=>geometry.drawRange.start===detail.high.start?'high':
                geometry.drawRange.start===detail.low.start?'low':'unknown';
              manager.update(camera,900);
              assert(selected()==='high','near visible wheel use did not retain high detail');
              sharedA.visible=false;
              manager.update(camera,900);
              assert(selected()==='low','hidden near use incorrectly overrode the far visible use');
              sharedB.position.z=-6;
              scene.updateMatrixWorld(true);manager.update(camera,900);
              assert(selected()==='low','detail oscillated inside its hysteresis band');
              sharedB.position.z=-3.5;
              scene.updateMatrixWorld(true);
              assert(manager.update(camera,900)===true,'detail update must report a range change');
              assert(selected()==='high','high detail did not return above the hysteresis threshold');
              assert(manager.update(camera,900)===false,'unchanged detail must not invalidate shadows');

              sharedB.position.z=-12;
              const hiddenParent=new THREE.Group();scene.add(hiddenParent);hiddenParent.add(sharedA);
              hiddenParent.visible=false;sharedA.visible=true;sharedA.position.set(0,0,-1);
              manager.refresh();manager.update(camera,900);
              assert(selected()==='low','invisible ancestor allowed a near mesh to force high detail');
              hiddenParent.visible=true;sharedA.position.set(100,0,-.5);
              manager.update(camera,900);
              assert(selected()==='low','off-frustum near mesh forced high detail');
              sharedA.position.set(0,0,.7);manager.update(camera,900);
              assert(selected()==='low','near mesh behind camera forced high detail');
              hiddenParent.visible=false;

              // Use the middle of the actual pixel band, in both directions.
              const radius=geometry.boundingSphere.radius,scale=camera.projectionMatrix.elements[5]*900;
              sharedB.position.z=-(radius+radius*scale/140);manager.update(camera,900);
              assert(selected()==='low','low range flickered inside 120..160px hysteresis band');
              sharedB.position.z=-3;manager.update(camera,900);
              assert(selected()==='high','high range was not restored by a visible close use');
              sharedB.position.z=-(radius+radius*scale/140);manager.update(camera,900);
              assert(selected()==='high','high range flickered inside 120..160px hysteresis band');
              sharedB.position.z=-12;manager.update(camera,900);
              assert(selected()==='low','far projection did not return to low');
              sharedB.scale.setScalar(4);manager.update(camera,900);
              assert(selected()==='high','world scale was ignored in projected size');
              sharedB.scale.setScalar(1);manager.update(camera,900);
              assert(selected()==='low','world scale change was not observed');

              const added=new THREE.Mesh(geometry,material);added.position.set(0,0,-2);scene.add(added);
              manager.refresh();manager.update(camera,900);
              assert(selected()==='high','refresh did not discover a lazy new visible geometry use');
              scene.remove(added);manager.refresh();manager.update(camera,900);
              assert(selected()==='low','refresh retained a detached close use');

              // InstancedMesh must inspect every actual instance transform, not
              // its object origin or its aggregate bounding sphere. Count stays.
              const instanceScene=new THREE.Scene(),instances=new THREE.InstancedMesh(geometry,material,3);
              const matrix=new THREE.Matrix4(),instanceCount=instances.count,instanceBuffer=instances.instanceMatrix;
              instances.position.z=-50;instanceScene.add(instances);
              instances.setMatrixAt(0,matrix.makeTranslation(100,0,49.5));
              instances.setMatrixAt(1,matrix.makeTranslation(0,0,38));
              instances.setMatrixAt(2,matrix.makeTranslation(0,0,47));
              const instanceManager=createDetail(instanceScene);instanceManager.update(camera,900);
              assert(selected()==='high','last near visible instance did not preserve shared high range');
              instances.setMatrixAt(2,matrix.makeTranslation(100,0,49.5));
              instanceManager.update(camera,900);
              assert(selected()==='low','off-frustum near instances incorrectly overrode far visible instance');
              const hiddenInstances=new THREE.Group();instanceScene.add(hiddenInstances);hiddenInstances.add(instances);
              hiddenInstances.visible=false;instances.setMatrixAt(2,matrix.makeTranslation(0,0,47));
              instanceManager.update(camera,900);
              assert(selected()==='low','hidden instance ancestor affected shared detail');
              hiddenInstances.visible=true;
              const orthographic=new THREE.OrthographicCamera(-1,1,1,-1,.05,100);
              orthographic.updateMatrixWorld(true);instanceManager.update(orthographic,900);
              assert(selected()==='high','orthographic camera ignored projected wheel size');
              orthographic.zoom=.1;orthographic.updateProjectionMatrix();instanceManager.update(orthographic,900);
              assert(selected()==='low','orthographic zoom did not lower projected detail');
              assert(instances.count===instanceCount && instances.instanceMatrix===instanceBuffer,
                'detail selection replaced the instance buffer or count');
              sharedB.position.z=-3;manager.update(camera,900);

              // No object, material, geometry, visibility, sizing, list or
              // instanced-count substitution is allowed while changing ranges.
              assert(tire.geometry===geometry && tire.parent===parent && tire.material===material && tire.visible===visible,
                'detail update replaced or changed the production tire mesh');
              assert(rig.partMap===partMap && rig.partMap.length===partCount,'detail update changed partMap');
              assert(instanced.every(([mesh,count])=>mesh.count===count),'detail update changed InstancedMesh.count');
              assert(wheel.userData.radius===wheelRadius,'detail update changed wheel radius');
              geometry.computeBoundingBox();geometry.computeBoundingSphere();
              assert(box.min.distanceTo(geometry.boundingBox.min)<1e-6 && box.max.distanceTo(geometry.boundingBox.max)<1e-6,
                'detail update changed tire geometry bounds');
              assert(Math.abs(sphere.radius-geometry.boundingSphere.radius)<1e-6,'detail update changed tire bound radius');
              assert(geometry.drawRange.start===detail.high.start && geometry.drawRange.count===detail.high.count,
                'fixture test leaked its low range into the production mesh');
              return {highTris,lowTris,reduction:1-lowTris/highTris,batchedHighTris:triCount(mergedDetail.high),
                batchedLowTris:triCount(mergedDetail.low),shadowBuckets:actual.length,finalLevel:selected(),
                stablePartCount:partCount,instancedCount:instanced.length};
            }''')
            OUT.mkdir(parents=True, exist_ok=True)
            print('PASS: detail geometry contracts', json.dumps(metrics, sort_keys=True), flush=True)
            render_metrics = []
            for mode in ('robot', 'truck', 'cargo'):
                for distance in ('near', 'middle', 'far'):
                    result = await page.evaluate(r'''async ({mode,distance}) => {
                      const v=viewer,T=v.THREE,{createDetail}=await import('/src/detail.js');
                      v.pause();v.reset({transform:mode==='robot'?0:1});
                      if(mode==='cargo'){if(!v.freight.toggle())throw new Error('test coupling failed');v.freight.update(3);}
                      v.step(0);v.scene.updateMatrixWorld(true);
                      const bounds=new T.Box3().setFromObject(v.rig.group,true);
                      if(mode==='cargo')bounds.union(new T.Box3().setFromObject(v.freight.group,true));
                      const center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3());
                      const direction=new T.Vector3(1.22,.43,1).normalize();
                      const fit=Math.max(size.y,size.x/v.camera.aspect,size.z/v.camera.aspect)/
                        (2*Math.tan(T.MathUtils.degToRad(v.camera.fov/2)))+size.length()*.5;
                      const factor={near:.42,middle:1,far:2.2}[distance];
                      v.camera.position.copy(center).addScaledVector(direction,fit*factor);
                      v.camera.lookAt(center);v.camera.updateMatrixWorld(true);
                      const manager=createDetail(v.scene),geometries=new Set();
                      v.scene.traverse(m=>{if(m.geometry?.userData.detail)geometries.add(m.geometry);});
                      for(const g of geometries){const high=g.userData.detail.high;g.setDrawRange(high.start,high.count);}
                      const initial=v.rig.partMap.map(m=>({m,parent:m.parent,geometry:m.geometry,material:m.material,
                        visible:m.visible,count:m.isInstancedMesh?m.count:null}));
                      const render=refresh=>{
                        v.renderer.shadowMap.autoUpdate=false;v.renderer.shadowMap.needsUpdate=refresh;
                        v.renderer.render(v.scene,v.camera);
                        return {calls:v.renderer.info.render.calls,triangles:v.renderer.info.render.triangles};
                      };
                      const highRefresh=render(true),highReuse=render(false);
                      const highImage=v.renderer.domElement.toDataURL('image/png').split(',')[1];
                      const changed=manager.update(v.camera,v.renderer.domElement.clientHeight);
                      const selectedRefresh=render(true),selectedReuse=render(false);
                      const selectedImage=v.renderer.domElement.toDataURL('image/png').split(',')[1];
                      const fail=message=>{throw new Error(`${mode}/${distance}: ${message}`);};
                      if(initial.some(b=>b.m.parent!==b.parent||b.m.geometry!==b.geometry||b.m.material!==b.material||
                        b.m.visible!==b.visible||b.m.isInstancedMesh&&b.m.count!==b.count))fail('production identity changed');
                      if(selectedRefresh.calls!==highRefresh.calls||selectedReuse.calls!==highReuse.calls)fail('LOD changed draw calls');
                      if(distance!=='near' && !(selectedReuse.triangles<highReuse.triangles))fail('no actual submitted triangle saving');
                      if(manager.update(v.camera,v.renderer.domElement.clientHeight)!==false)fail('unchanged update dirtied shadows');
                      return {mode,distance,changed,highRefresh,highReuse,selectedRefresh,selectedReuse,
                        highGeometries:[...geometries].filter(g=>g.drawRange.start===g.userData.detail.high.start).length,
                        detailGeometries:geometries.size,highImage,selectedImage};
                    }''', {'mode': mode, 'distance': distance})
                    from PIL import Image, ImageChops, ImageStat
                    images = []
                    for kind in ('high', 'selected'):
                        image = Image.open(io.BytesIO(base64.b64decode(result.pop(kind + 'Image')))).convert('RGB')
                        assert max(ImageStat.Stat(image.resize((64, 64))).stddev) > 5, 'blank production capture'
                        image.save(OUT / f'{mode}-{distance}-{kind}.png')
                        images.append(image)
                    result['pixelMeanDifference'] = sum(ImageStat.Stat(ImageChops.difference(*images)).mean) / 3
                    render_metrics.append(result)
                    print('PASS: submitted detail', json.dumps(result, sort_keys=True), flush=True)
            closeup = await page.evaluate(r'''async () => {
              const v=viewer,T=v.THREE,{createDetail}=await import('/src/detail.js');
              v.pause();v.reset({transform:1});v.step(0);v.scene.updateMatrixWorld(true);
              const wheel=v.rig.wheels[5],center=wheel.getWorldPosition(new T.Vector3());
              v.camera.position.copy(center).add(new T.Vector3(1.05,.12,.12));
              v.camera.lookAt(center);v.camera.updateMatrixWorld(true);
              const manager=createDetail(v.scene);
              manager.update(v.camera,v.renderer.domElement.clientHeight);
              const tire=wheel.children.find(m=>m.material===v.materials.rubber),g=tire.geometry,d=g.userData.detail;
              if(g.drawRange.start!==d.high.start||g.drawRange.count!==d.high.count)
                throw new Error('focused production wheel failed to preserve original near quality');
              v.renderer.shadowMap.needsUpdate=true;v.renderer.render(v.scene,v.camera);
              return {image:v.renderer.domElement.toDataURL('image/png').split(',')[1],
                tireTriangles:g.drawRange.count/3,wheel:wheel.name};
            }''')
            from PIL import Image
            Image.open(io.BytesIO(base64.b64decode(closeup.pop('image')))).save(OUT / 'wheel-closeup.png')
            metrics['closeup'] = closeup
            metrics['renders'] = render_metrics
            (OUT / 'metrics.json').write_text(json.dumps(metrics, indent=2) + '\n')
        finally:
            await browser.close()


if __name__ == '__main__':
    asyncio.run(check())
