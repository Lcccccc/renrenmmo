// 打包独立槽位。图鉴维护的原型保留一副人体骨架、两张原画、工艺纹理和顶点色。
// 游戏为每个掉落子树保留所需骨骼及其祖先，穿戴时再按原骨名重绑。
// 七件共用一套 WebP 颜色与表面图集，换装与图标烘焙共用 UV。
import assert from 'node:assert/strict';
import sharp from 'sharp';

const SIZE = 1536, H = 1024, PAD = 64, TOTAL = H * 2 + PAD;
const SRC = ['RRA_Panel', 'RRA_Turn', 'RRA_Inlay'];
const SCALARS = { SCALAR:1, VEC2:2, VEC3:3, VEC4:4, MAT4:16 };
const ARRAY = { 5120:Int8Array, 5121:Uint8Array, 5122:Int16Array, 5123:Uint16Array, 5125:Uint32Array, 5126:Float32Array };
const weightSize = 255;
const clamp = x => Math.max(0, Math.min(1,x));

function parse(bytes) {
  const data = Buffer.from(bytes);
  assert(data.readUInt32LE(0) === 0x46546c67 && data.readUInt32LE(4) === 2 && data.readUInt32LE(8) === data.length);
  const end = 20 + data.readUInt32LE(12);
  assert(data.readUInt32LE(16) === 0x4e4f534a && data.readUInt32LE(end+4) === 0x004e4942);
  const json = JSON.parse(data.subarray(20,end).toString('utf8'));
  assert.equal(json.buffers.length,1);
  function view(i) {
    const v=json.bufferViews[i];
    assert((!v.byteStride || v.byteStride===4 || v.byteStride===8) && !v.buffer);
    const start=end+8+(v.byteOffset||0);
    assert(start>=end+8 && start+v.byteLength<=data.length);
    return data.subarray(start,start+v.byteLength);
  }
  function values(i) {
    const a=json.accessors[i], raw=view(a.bufferView), cls=ARRAY[a.componentType];
    assert(cls && SCALARS[a.type] && !a.sparse && !a.byteOffset);
    if(json.bufferViews[a.bufferView].byteStride) {
      if (cls===Int16Array) {
        // 离线图标烘焙直接取静止姿态，变换与蒙皮的逆绑定矩阵一致。
        const box=a.extras?.restBounds;
        assert(a.normalized && a.type==='VEC3' && raw.length===a.count*8);
        assert(box?.length===4 && box.every(Number.isFinite) && box[3]>0);
        const q=new Int16Array(raw.buffer,raw.byteOffset,raw.length/2);
        const xyz=new Float32Array(3*a.count);
        for(let j=0;j<a.count;j++)for(let c=0;c<3;c++)xyz[3*j+c]=box[c]+box[3]*q[4*j+c]/32767;
        return xyz;
      }
      assert(cls===Int8Array && a.normalized && a.type==='VEC3' && raw.length===a.count*4);
      const n=new Float32Array(3*a.count), q=new Int8Array(raw.buffer,raw.byteOffset,raw.length);
      for(let j=0;j<a.count;j++){
        const i=j*4,r=Math.hypot(q[i],q[i+1],q[i+2]);
        assert(r>0 && Math.abs(127-r)<1.05);
        for(let k=0;k<3;k++) n[j*3+k]=q[i+k]/r;
      }
      return n;
    }
    assert.equal(cls.BYTES_PER_ELEMENT*a.count*SCALARS[a.type],raw.length);
    return new cls(raw.buffer,raw.byteOffset,raw.length/cls.BYTES_PER_ELEMENT);
  }
  return { json, values, view };
}
function glb(json,chunks) {
  const bin=Buffer.concat(chunks), src=Buffer.from(JSON.stringify(json)), length=(src.length+3)&~3;
  const header=Buffer.alloc(28+length,32);
  header.write('glTF',0); header.writeUInt32LE(2,4); header.writeUInt32LE(header.length+bin.length,8);
  header.writeUInt32LE(length,12); header.write('JSON',16); src.copy(header,20);
  header.writeUInt32LE(bin.length,length+20); header.writeUInt32LE(0x004e4942,length+24);
  return Buffer.concat([header,bin]);
}
function encodeWeights(arr,o,out,k) {
  let sum=0;
  for(let i=0;i<4;i++) sum+=arr[o+i];
  assert(Math.abs(sum-1)<.00001);
  let acc=0,last=0;
  for(let i=0;i<4;i++) {
    acc+=arr[o+i]/sum;
    const n=Math.round(acc*weightSize);
    out[k+i]=n-last; last=n;
  }
  assert.equal(last,weightSize);
}
export async function packArmor(source, fit) {
  const { json:d,values,view }=parse(source);
  const sc=d.scenes[d.scene];
  assert.equal(sc.extras.design,fit.key);
  assert.equal(sc.extras.itemSet,fit.id);
  assert.deepEqual(d.materials.map(x=>x.name),SRC);
  const engraved=d.images.length===4;
  assert(engraved || d.images.length===2);
  assert.equal(d.skins.length,1);
  assert.equal(d.meshes.length,7);
  assert.equal(d.skins[0].joints.length,65);
  const inputs=d.images.map(im=>{
    assert(!im.uri && im.mimeType==='image/png');
    return view(im.bufferView);
  });
  for(const [i,input] of inputs.entries()){
    const meta=await sharp(input).metadata();
    assert(meta.width===(i===2?1152:i===3?288:SIZE) && meta.height===(i===3?256:H));
  }
  // 图鉴和 Blender 始终保留原画。运行时只带入 UV 实际用的区域，预留采样外沿。
  // 上排为前片与手臂，中间为表面纹理，底部为背片。若重新展 UV，也依实际范围自适应。
  const boxes=new Map(), mapped=new Map();
  for(const mesh of d.meshes)for(const pr of mesh.primitives){
    if(pr.material===2)continue;
    const region=pr.material===1?'back':mesh.name==='Armor_hands'?'sleeve':'front';
    const box=boxes.get(region)??{x:1,y:1,r:0,b:0,source:pr.material};
    boxes.set(region,box);
    mapped.set(pr,box);
    const uv=values(pr.attributes.TEXCOORD_0);
    for(let i=0;i<uv.length;i+=2){
      const u=clamp(uv[i]),v=clamp(uv[i+1]);
      assert(Number.isFinite(u)&&Number.isFinite(v));
      box.x=Math.min(box.x,u);box.r=Math.max(box.r,u);
      box.y=Math.min(box.y,v);box.b=Math.max(box.b,v);
    }
  }
  const images=[];
  for(const [key,b] of boxes){
    const [x,y,w,h]=key==='back'?[0,1536,1536,576]:key==='sleeve'?[896,0,640,512]:[0,0,896,512];
    const left=Math.max(0,Math.floor(SIZE*b.x)-27),top=Math.max(0,Math.floor(H*b.y)-27);
    const width=Math.min(SIZE,Math.ceil(SIZE*b.r)+27)-left,height=Math.min(H,Math.ceil(H*b.b)+27)-top;
    const dstW=Math.min(w,width),dstH=Math.min(h,height);
    const l=x+Math.round((w-dstW)/2),t=y+Math.round((h-dstH)/2);
    const input=await sharp(inputs[b.source]).extract({left,top,width,height})
      .resize(dstW,dstH,{fit:'fill'}).removeAlpha().png({compressionLevel:1}).toBuffer();
    images.push({input,left:l,top:t});
    b.map=(u,v)=>[(l+(clamp(u)*SIZE-left)*dstW/width)/SIZE,(t+(clamp(v)*H-top)*dstH/height)/TOTAL];
  }
  if(engraved)images.push({input:inputs[2],left:192,top:512});
  const inset=(u,v)=>[(192+1152*clamp(u))/SIZE,(512+H*clamp(v))/TOTAL];
  // 正常压缩时保留顶点位置和贴图纵横比，独立试穿页使用高分辨率。
  const surface=sharp({create:{width:SIZE,height:TOTAL,channels:3,background:'#ffffff'}}).composite(images).removeAlpha();
  const paint=fit.runtime ? sharp(await surface.raw().toBuffer(),{raw:{width:SIZE,height:TOTAL,channels:3}})
    .resize(1024,1408,{fit:'fill'}) : surface;
  const atlas=await paint.webp({quality:fit.runtime?89:94,effort:4,smartSubsample:true}).toBuffer();
  let length=0;
  const chunks=[];
  const out={asset:{version:'2.0',generator:'人人大陆 · 七部位装配'},scene:0,
    scenes:[{name:'Assembly',nodes:[],extras:sc.extras}],nodes:[],skins:[],meshes:[],
    extensionsRequired:['EXT_texture_webp'],extensionsUsed:['EXT_texture_webp'],
    samplers:d.samplers,textures:[{sampler:0,extensions:{EXT_texture_webp:{source:0}}}],
    materials:[{name:'RRA_Armor',doubleSided:true,pbrMetallicRoughness:{
      metallicFactor:fit.heavy ? .18 : .078,roughnessFactor:fit.heavy ? .47 : .55,baseColorTexture:{index:0}}}],
    bufferViews:[],accessors:[]};
  function buffer(raw,target) {
    const a={buffer:0,byteOffset:length,byteLength:raw.byteLength};
    if(target)a.target=target;
    chunks.push(Buffer.from(raw.buffer,raw.byteOffset,raw.byteLength));
    length+=raw.byteLength;
    const pad=(4-length%4)%4;
    if(pad){chunks.push(Buffer.alloc(pad));length+=pad;}
    return out.bufferViews.push(a)-1;
  }
  function acc(array,type,normalized=false,bounds=false) {
    const count=array.length/SCALARS[type];
    const componentType=Number(Object.keys(ARRAY).find(id=>array instanceof ARRAY[id]));
    assert(componentType&&count>0&&Number.isInteger(count));
    const data={bufferView:buffer(array,type==='MAT4'?null:type==='SCALAR'?34963:34962),componentType,type,count};
    if(normalized)data.normalized=true;
    if(bounds) {
      const max=[-Infinity,-Infinity,-Infinity],min=[Infinity,Infinity,Infinity];
      for(let i=0;i<array.length;i++){
        assert(Number.isFinite(array[i]));
        min[i%3]=Math.min(min[i%3],array[i]);max[i%3]=Math.max(max[i%3],array[i]);
      }
      Object.assign(data,{min,max});
    }
    return out.accessors.push(data)-1;
  }
  if(fit.runtime){
    for(const list of [out.extensionsUsed,out.extensionsRequired])list.push('KHR_mesh_quantization');
  }
  function positions(array, inverse) {
    // 每件装备独立取包围盒，同一套源模型可用于浮点高清版和紧凑的游戏版。
    // 将中心偏移和均匀缩放右乘到各自的逆绑定矩阵，不改变骨骼、权重和游戏动作。
    if(!fit.runtime)return acc(array,'VEC3',false,true);
    const count=array.length/3,packed=new Int16Array(4*count);
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(let i=0;i<array.length;i++){
      const c=i%3,v=array[i];assert(Number.isFinite(v));
      lo[c]=Math.min(lo[c],v);hi[c]=Math.max(hi[c],v);
    }
    const center=hi.map((v,c)=>(v+lo[c])*.5);
    const radius=Math.max(...hi.map((v,c)=>(v-lo[c])*.5));
    assert(radius>0 && radius/65534 < .00002,'位置误差预算超限');
    const min=[32767,32767,32767],max=[-32767,-32767,-32767];
    for(let i=0;i<count;i++)for(let c=0;c<3;c++){
      const v=Math.round(32767*(array[3*i+c]-center[c])/radius);
      assert(Math.abs(v)<=32767);
      packed[i*4+c]=v;min[c]=Math.min(min[c],v);max[c]=Math.max(max[c],v);
    }
    for(let m=0;m<inverse.length;m+=16)for(let k=m;k<m+4;k++){
      inverse[k+12]+=inverse[k]*center[0]+inverse[k+4]*center[1]+inverse[k+8]*center[2];
      for(let c=0;c<3;c++)inverse[k+4*c]*=radius;
    }
    const bufferView=buffer(packed,34962);
    out.bufferViews[bufferView].byteStride=8;
    return out.accessors.push({bufferView,componentType:5122,normalized:true,count,type:'VEC3',
      min,max,extras:{restBounds:[...center,radius]}})-1;
  }
  function surfaceNormals(array) {
    // 四字节对齐，方向向量保留三个有符号分量。
    if(!fit.runtime)return acc(array,'VEC3');
    const count=array.length/3, pad=new Int8Array(4*count);
    for(let i=0;i<count;i++){
      const nx=array[i*3],ny=array[i*3+1],nz=array[i*3+2];
      const norm=Math.hypot(nx,ny,nz);
      assert(Math.abs(norm-1)<.001,'法向量不完整');
      for(let k=0;k<3;k++)pad[i*4+k]=Math.round(127*array[i*3+k]/norm);
    }
    const bufferView=buffer(pad,34962);
    out.bufferViews[bufferView].byteStride=4;
    return out.accessors.push({bufferView,componentType:5120,normalized:true,count,type:'VEC3'})-1;
  }
  out.images=[{name:fit.key+'_Paint',mimeType:'image/webp',bufferView:buffer(atlas)}];
  // 粗糙度与金属度共用线性图。蓝色通道为金属度，绿色通道为粗糙度。
  // 与颜色图集保持精确的四分之一比例；游戏只缩小颜色图，不改变 UV。
  if (engraved) {
    const info=sharp({create:{width:SIZE/4,height:TOTAL/4,channels:3,
      background:{r:0,g:fit.heavy?134:152,b:fit.heavy?32:7}}})
      .composite([{input:inputs[3],left:48,top:128}]).removeAlpha();
    const finish=await info.webp({quality:89,effort:4,smartSubsample:true}).toBuffer();
    const pbr=out.materials[0].pbrMetallicRoughness;
    pbr.metallicFactor=1;
    pbr.roughnessFactor=1;
    pbr.metallicRoughnessTexture={index:1};
    out.images.push({name:fit.key+'_Finish',mimeType:'image/webp',bufferView:buffer(finish)});
    out.textures.push({sampler:0,extensions:{EXT_texture_webp:{source:1}}});
  }
  const skin=d.skins[0], joints=skin.joints;
  const ibm=values(skin.inverseBindMatrices);
  const parent=new Map();
  for(const [id,n] of d.nodes.entries())for(const c of n.children??[])parent.set(c,id);
  const used=new Set();
  for(const [slotNo,part] of fit.parts.entries()) {
    const name='Outfit_'+part.slot;
    assert(!used.has(name));used.add(name);
    const original=d.nodes.find(node=>node.name===name);
    assert(original && !original.children && original.skin===0 && original.extras.item===part.id);
    const prims=d.meshes[original.mesh].primitives;
    const total=prims.reduce((n,p)=>n+d.accessors[p.attributes.POSITION].count,0);
    const indexCount=prims.reduce((n,p)=>n+d.accessors[p.indices].count,0);
    assert(total>12 && total<=65535 && indexCount%3===0);
    const pos=new Float32Array(total*3), norm=new Float32Array(total*3);
    const tex=new Uint16Array(total*2),color=new Uint8Array(total*4).fill(255);
    const jts=new Uint8Array(total*4),weights=new Uint8Array(total*4),indices=new Uint16Array(indexCount);
    let a=0,b=0;
    const active=new Set([joints[0]]);
    for(const pr of prims){
      const att=pr.attributes, m=pr.material;
      const p=values(att.POSITION),n=values(att.NORMAL),w=values(att.WEIGHTS_0),j=values(att.JOINTS_0);
      const uv=att.TEXCOORD_0==null?null:values(att.TEXCOORD_0);
      const mapper=m===2?inset:mapped.get(pr).map;
      if(m===2)assert.equal(!!uv,engraved);
      const count=p.length/3;
      pos.set(p,a*3);norm.set(n,a*3);
      if(att.COLOR_0!=null)color.set(values(att.COLOR_0),a*4);
      for(let i=0;i<count;i++){
        const t=(i+a)*2, o=(i+a)*4;
        const [u,v]=uv?mapper(uv[i*2],uv[i*2+1]):[.5,.5];
        tex[t]=Math.round(65535*clamp(u));
        tex[t+1]=Math.round(65535*clamp(v));
        encodeWeights(w,i*4,weights,o);
        for(let k=0;k<4;k++){
          if(!weights[o+k])continue;
          const id=j[i*4+k];
          assert(id<joints.length);jts[o+k]=id;
          let idx=joints[id];
          while(idx!==undefined&&!active.has(idx)){active.add(idx);idx=parent.get(idx);}
        }
      }
      for(const ix of values(pr.indices)){assert(ix<count);indices[b++]=ix+a;}
      a+=count;
    }
    const group={name,children:[],extras:original.extras};
    out.scenes[0].nodes.push(out.nodes.push(group)-1);
    // 每组先分配稳定后缀，省略不用的关节也不会让加载器将不同的 spine_01 混淆。
    const ids=joints.filter(n=>active.has(n)), map=new Map(ids.map((n,i)=>[n,out.nodes.length+i]));
    const jointMap=new Map(ids.map((n,i)=>[joints.indexOf(n),i]));
    const inverse=new Float32Array(ids.length*16);
    assert.equal(ids[0],skin.skeleton);
    for(const [i,id] of ids.entries()){
      const old=d.nodes[id];
      const node={name:old.name+'_'+(slotNo+1),translation:old.translation,rotation:old.rotation,scale:old.scale};
      const children=(old.children??[]).filter(n=>active.has(n)).map(n=>map.get(n));
      if(children.length)node.children=children;
      assert.equal(out.nodes.push(node)-1,map.get(id));
      const k=joints.indexOf(id);
      inverse.set(ibm.subarray(k*16,k*16+16),i*16);
    }
    for(let i=0;i<jts.length;i++){
      const id=jointMap.get(jts[i]);assert(id!=null);jts[i]=id;
    }
    group.children.push(map.get(skin.skeleton));
    const attr={POSITION:positions(pos,inverse),NORMAL:surfaceNormals(norm),
      TEXCOORD_0:acc(tex,'VEC2',true),COLOR_0:acc(color,'VEC4',true),
      JOINTS_0:acc(jts,'VEC4'),WEIGHTS_0:acc(weights,'VEC4',true)};
    const mesh=out.meshes.push({name:'RRA_'+part.slot,primitives:[{attributes:attr,indices:acc(indices,'SCALAR'),material:0,mode:4}]})-1;
    const skinId=out.skins.push({skeleton:map.get(skin.skeleton),joints:ids.map(i=>map.get(i)),inverseBindMatrices:acc(inverse,'MAT4')})-1;
    group.mesh=mesh;
    group.skin=skinId;
  }
  out.buffers=[{byteLength:length}];
  assert.equal(used.size,7);
  return glb(out,chunks);
}

// 从实际穿戴的静态网格做正交投影。右、左臂在绑定姿态下相距近两米，
// 物品格只展示一只护肩和一只前臂。颜色来自深度测试后每个像素的 UV 和顶点色。
export async function armorIcons(bytes) {
  const {json,values,view} = parse(bytes);
  const {data,info} = await sharp(view(json.images[0].bufferView)).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const size=320, output={};
  assert.equal(info.channels,3);
  function project(slot,x,y,z) {
    const [yaw,pitch,roll]=({
      head:[-.44,.115,0],chest:[-.27,.08,0],shoulders:[-.64,.18,-.32],
      hands:[-.18,1.03,-.89],belt:[-.17,.36,0],legs:[-.29,.07,0],feet:[-.61,.18,0],
    })[slot];
    const a=x*Math.cos(yaw)+z*Math.sin(yaw);
    const b=z*Math.cos(yaw)-x*Math.sin(yaw);
    const h=y*Math.cos(pitch)-b*Math.sin(pitch);
    return [a*Math.cos(roll)-h*Math.sin(roll),h*Math.cos(roll)+a*Math.sin(roll),b*Math.cos(pitch)+y*Math.sin(pitch)];
  }
  for(const nodeId of json.scenes[0].nodes) {
    const node=json.nodes[nodeId];
    const slot=node.extras.slot;
    const prim=json.meshes[node.mesh].primitives[0];
    const A=prim.attributes, index=values(prim.indices);
    const pos=values(A.POSITION), normal=values(A.NORMAL), uv=values(A.TEXCOORD_0), col=values(A.COLOR_0);
    const ids=[],points=new Map();
    let dx=Infinity,dy=Infinity,xx=-Infinity,yy=-Infinity;
    for(let t=0;t<index.length;t+=3) {
      const i=index[t],j=index[t+1],k=index[t+2];
      if(slot==='shoulders' && pos[i*3]<0) continue;
      if(slot==='hands' && Math.max(pos[i*3],pos[j*3],pos[k*3])<.438)continue;
      ids.push(i,j,k);
      for(const v of [i,j,k]) {
        if(points.has(v)) continue;
        const [x,y,z]=project(slot,pos[v*3],pos[v*3+1],pos[v*3+2]);
        const [nx,ny,nz]=project(slot,normal[v*3],normal[v*3+1],normal[v*3+2]);
        const shade=Math.max(0,(-.38*nx+.54*ny+.75*nz));
        const edge=Math.pow(1-Math.abs(nz),3);
        const light=.736+.341*shade+.085*edge;
        const spec=31*Math.max(0,-.29*nx+.31*ny+.907*nz)**19;
        points.set(v,[x,y,z,uv[2*v]/65535,uv[2*v+1]/65535,light,spec,...[0,1,2].map(c=>Math.pow(col[v*4+c]/255,1/2.2))]);
        dx=Math.min(dx,x); xx=Math.max(xx,x); dy=Math.min(dy,y); yy=Math.max(yy,y);
      }
    }
    const scale=(size-36)/Math.max(xx-dx,yy-dy);
    for(const p of points.values()){
      p[0]=(p[0]-(dx+xx)/2)*scale+size/2;
      p[1]=((dy+yy)/2-p[1])*scale+size/2;
    }
    const depth=new Float32Array(size*size).fill(-Infinity);
    const pixels=Buffer.alloc(size*size*4);
    let drawn=0;
    for(let t=0;t<ids.length;t+=3) {
      const a=points.get(ids[t]),b=points.get(ids[t+1]),c=points.get(ids[t+2]);
      const x1=b[0]-a[0],x2=c[0]-a[0],y1=b[1]-a[1],y2=c[1]-a[1];
      const det=x1*y2-x2*y1;
      if(Math.abs(det)<1e-7)continue;
      const xmin=Math.floor(Math.min(a[0],b[0],c[0])), xmax=Math.ceil(Math.max(a[0],b[0],c[0]));
      const ymin=Math.floor(Math.min(a[1],b[1],c[1])), ymax=Math.ceil(Math.max(a[1],b[1],c[1]));
      for(let y=ymin;y<=ymax;y++)for(let x=xmin;x<=xmax;x++){
        const ux=x+.5-a[0], uy=y+.5-a[1];
        const v=(ux*y2-uy*x2)/det, w=(uy*x1-ux*y1)/det, u=1-v-w;
        if(Math.min(u,v,w)<-1e-8) continue;
        const at=y*size+x;
        const value=k=>a[k]*u+b[k]*v+c[k]*w;
        const z=value(2);
        if(z<=depth[at])continue;
        depth[at]=z;
        const s=Math.min(info.width-1,Math.floor(clamp(value(3))*info.width));
        const h=Math.min(info.height-1,Math.floor(clamp(value(4))*info.height));
        const uvIndex=(h*info.width+s)*3;
        if(!pixels[at*4+3])drawn++;
        for(let k=0;k<3;k++){
          const channel=data[uvIndex+k]*value(7+k);
          pixels[at*4+k]=Math.max(0,Math.min(255,Math.round(channel*value(5)+value(6))));
        }
        pixels[at*4+3]=255;
      }
    }
    assert(drawn>size*size*.036,slot+' 的图标为空');
    // 四邻域暗边，同一物件内不重复描边。
    for(let i=0;i<depth.length;i++){
      if(Number.isFinite(depth[i]))continue;
      let near=0;
      for(let t=1;t<=5&&!near;t++){
        for(const offset of [-t,t,size*t,-size*t]){
          if(Number.isFinite(depth[i+offset])){near=t;break;}
        }
      }
      if(near){
        pixels[i*4]=17; pixels[i*4+1]=15; pixels[i*4+2]=23; pixels[i*4+3]=Math.round(246-25*near);
      }
    }
    output[slot]=await sharp(pixels,{raw:{width:size,height:size,channels:4}})
      .resize(96,96).webp({lossless:true,effort:5}).toBuffer();
  }
  assert.equal(Object.keys(output).length,7);
  return output;
}
