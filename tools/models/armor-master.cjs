// 从大师版打包器同步。渲染层共用同一组图标，保留每个独立的部件和关节。
const assert=require('node:assert/strict'),sharp=require('sharp'),{MeshoptSimplifier:S}=require('meshoptimizer');
sharp.concurrency(3);sharp.cache(false);
const { createHash } = require('node:crypto');
const swatches = new Map();
// 仅复用内容一致的纹样和材质，防止等长的试改贴图串到下一款。
const fingerprint = bytes => createHash('sha256').update(bytes).digest('hex');
async function finishImages(inputs,fit,images){
  const dims=[2048,1280,1024,512][fit.lod],height=dims*1.5;
  const sw=async (name,bytes,size,options={})=>{
    const id=name+'_'+size+'_'+fingerprint(bytes);
    if(!swatches.has(id))swatches.set(id,await sharp(bytes).resize(size,size,{fit:'fill',...options}).removeAlpha().toColourspace('srgb').png({compressionLevel:1}).toBuffer());
    return swatches.get(id);
  };
  const res=fit.lod,stretch=dims/2048;
  const sub=await Promise.all(images.map(async i=>{
    const meta=await sharp(i.input).metadata();
    return {input:await sharp(i.input).resize(Math.round(meta.width*stretch),Math.round(meta.height*stretch),{fit:'fill'}).removeAlpha().png({compressionLevel:1}).toBuffer(),left:Math.round(i.left*stretch),top:Math.round(i.top*stretch)}
  }));
  const paint=await sharp({create:{width:dims,height,channels:3,background:'#f4f3f1'}})
    .composite([...sub,{input:await sw('paint',inputs[2],dims),left:0,top:dims/4}]).removeAlpha().webp({quality:[94,90,87,82][res],effort:3,smartSubsample:true}).toBuffer();
  const W=[1024,640,512,256][res],D=[1536,768,512,0][res];
  const id='MR'+W+'_'+fit.heavy+'_'+fingerprint(inputs[3]);
  if(!swatches.has(id)){
    const info=sharp({create:{width:W,height:W*1.5,channels:3,background:{r:255,g:fit.heavy?127:159,b:fit.heavy?31:5}}}).composite([{input:await sw('finish',inputs[3],W),left:0,top:W/4}]).removeAlpha();
    swatches.set(id,await info.webp({quality:91,smartSubsample:true,effort:3}).toBuffer());
  }
  const normalKey=D ? 'norm'+D+'_'+fingerprint(fit.relief) : null;
  if(D&&!swatches.has(normalKey)){
    const normal=sharp({create:{width:D,height:D*1.5,channels:3,background:{r:128,g:128,b:255}}}).composite([{input:await sw('bump',fit.relief,D),left:0,top:D/4}]).removeAlpha();
    swatches.set(normalKey,await normal.webp({quality:95,smartSubsample:true,effort:3}).toBuffer());
  }
  return [paint,swatches.get(id),swatches.get(normalKey)];
}
// 按位置合并 UV 接缝两侧的保护标记，保住吊坠、连接环和袖边。最远一档整组移除细小镶嵌。
function retain(pos,ix,level,fit,slot){
  const count=pos.length/3,parent=Uint32Array.from({length:count},(_,i)=>i),locks=new Uint8Array(count),map=new Map();
  const rep=i=>{while(parent[i]!==i)i=parent[i]=parent[parent[i]];return i};
  for(let i=0;i<count;i++){
    const k=pos[i*3]+','+pos[i*3+1]+','+pos[i*3+2];
    if(map.has(k))parent[i]=map.get(k);else map.set(k,i);
  }
  for(let i=0;i<ix.length;i+=3){
    const q=rep(ix[i]);parent[rep(ix[i+1])]=q;parent[rep(ix[i+2])]=q;
  }
  const boxes=new Map();
  for(let i=0;i<count;i++){
    const j=rep(i);
    if(!boxes.has(j))boxes.set(j,{v:[],low:[i,i,i],high:[i,i,i]});
    const b=boxes.get(j);
    b.v.push(i);
    for(let k=0;k<3;k++){
      if(pos[i*3+k]<pos[b.low[k]*3+k])b.low[k]=i;
      if(pos[i*3+k]>pos[b.high[k]*3+k])b.high[k]=i;
    }
  }
  const cut=new Set(),hero=fit.key.slice(0,3)
  for(const [idx,b] of boxes){
    const ext=[0,1,2].map(k=>pos[b.high[k]*3+k]-pos[b.low[k]*3+k]),L=Math.max(...ext),axis=ext.indexOf(L);
    const absX=Math.max(Math.abs(pos[b.high[0]*3]),Math.abs(pos[b.low[0]*3]));
    const high=pos[b.high[1]*3+1],low=pos[b.low[1]*3+1];
    const scales=hero==='MK7'&&slot==='shoulders'&&(absX>(fit.sex==='F'?.359:.403)||pos[b.high[2]*3]>.101&&high>1.591&&L>.08);
    const jewel=hero==='CM2'&&slot==='head'&&low<1.731;
    const protect=(slot==='head'&&L>.109||scales||jewel);
    if(level>=2&&!protect&&L<(level===3?.0181:.0041)){cut.add(idx);continue}
    if(scales||jewel){
      if(L<.046)for(let k=0;k<b.v.length;k+=3)locks[b.v[k]]=1;
      else for(let k=0;k<b.v.length;k+=6)locks[b.v[k]]=1;
    }
    if(L>(level===3?.062:.017)||protect){
      for(let k=0;k<3;k++){
        if(k!==axis&&ext[k]>.023&&level===3&&!protect)continue;
        locks[b.low[k]]=1;locks[b.high[k]]=1
      }
      if(protect||((slot==='chest'||slot==='legs'||slot==='feet')&&L>.158)){
        const step=protect?Math.max(9,Math.ceil(b.v.length/34)):27;
        for(let k=0;k<b.v.length;k+=step)locks[b.v[k]]=1
      }
    }
  }
  const keep=[];
  for(let j=0;j<ix.length;j+=3)if(!cut.has(rep(ix[j])))keep.push(ix[j],ix[j+1],ix[j+2])
  return {locks,source:new Uint32Array(keep)}
}

function optimize(pos,norm,tex,color,joints,wt,ix,fit,slot){
  const level=fit.lod;
  let indices=Uint32Array.from(ix);
  if(level){
    const pass=fit.squeeze||0;
    const featured=['shoulders','chest','legs'].includes(slot);
    const pressure=level===2?Math.max(0,pass-1)*(featured?.84:1.46):0;
    const keep=[1,.79,Math.max(.365,.535-.042*pressure),.192][level]+(slot==='head'?(level===1?.07:level===2?.059:.034):0);
    const limit=[0,.00133,.00326+.00137*pressure,featured?.0086:.0106][level];
    const total=pos.length/3;
    const a=new Float32Array(10*total);
    for(let i=0;i<total;i++){
      for(let j=0;j<3;j++)a[10*i+j]=norm[i*3+j];
      a[10*i+3]=tex[i*2]/65535;a[10*i+4]=tex[i*2+1]/65535;
      for(let j=0;j<3;j++)a[10*i+5+j]=color[4*i+j]/255;
      let bone=0,sq=0;
      for(let j=0;j<4;j++){const k=joints[4*i+j];bone+=wt[i*4+j]/255*Math.cos(k*1.621);sq+=wt[i*4+j]/255*Math.sin(k*1.621)}
      a[10*i+8]=bone;a[10*i+9]=sq;
    }
    const tolerance=[1,1.6,.824,.363][level];
    const weights=[.028,.028,.028,.116,.116,.019,.019,.019,.116,.116].map(v=>v*tolerance)
    const {locks,source}=retain(pos,indices,level,fit,slot);
    const [out,err]=S.simplifyWithAttributes(source,pos,3,a,10,weights,locks,3*Math.round(keep*indices.length/3),limit,(level===2&&pass&&(pass>3||!featured)||level===3&&!featured)?['Permissive','Regularize']:['Regularize']);
    if(out.length>30)indices=out;
  }
  // 镜像接缝的两侧各自保持原有的 UV 朝向。
  const picked=new Map(),li=[],faces=[],dir=[];
  for(let i=0;i<indices.length;i+=3){
    const [p,q,r]=[indices[i],indices[i+1],indices[i+2]];
    const det=(tex[q*2]-tex[p*2])*(tex[r*2+1]-tex[p*2+1])-(tex[r*2]-tex[p*2])*(tex[q*2+1]-tex[p*2+1]);
    const neg=det<0;
    if(p===q||q===r||r===p)continue;
    for(let k=0;k<3;k++){
      const j=indices[i+k],key=2*j+Number(neg);
      let a=picked.get(key);
      if(a===undefined){a=li.length;picked.set(key,a);li.push(j);dir.push(neg)}
      faces.push(a)
    }
  }
  const copy=(src,stride)=>{const arr=new src.constructor(li.length*stride);for(let k=0;k<li.length;k++)for(let i=0;i<stride;i++)arr[k*stride+i]=src[li[k]*stride+i];return arr};
  const P=copy(pos,3),N=copy(norm,3),U=copy(tex,2),I=li.length>65535?new Uint32Array(faces):new Uint16Array(faces)
  // 简化后若纹理三角形退化，拆出最后一个顶点重建局部 UV。
  const data={P,N,U,C:copy(color,4),J:copy(joints,4),W:copy(wt,4),I};
  return referencedOnly(fixMaps(data),fit.runtime)
}
function fixMaps(data){
  const {I,U}=data,extra=[],patched=[];
  // 镜像区已经拆分。为零面积纹理面另开一块 UV，尽量保留相距最远的两个原始采样点。
  for(let i=0;i<I.length;i+=3){
    const a=2*I[i],b=2*I[i+1],c=2*I[i+2];
    if((U[b]-U[a])*(U[c+1]-U[a+1])!==(U[c]-U[a])*(U[b+1]-U[a+1]))continue;
    const xy=[[U[a],U[a+1]],[U[b],U[b+1]],[U[c],U[c+1]]]
    let first=0,mx=0
    for(let k=0;k<3;k++){
      const q=xy[k],r=xy[(k+1)%3],len=(q[0]-r[0])**2+(q[1]-r[1])**2
      if(len>mx){mx=len;first=k}
    }
    if(mx<16){
      const x=Math.max(12,Math.min(65520,U[a])),y=Math.max(12,Math.min(65520,U[a+1]))
      patched.push(x-4,y-4,x+9,y-4,x-4,y+9)
    }else{
      const p=xy[first],q=xy[(first+1)%3],r=xy[(first+2)%3]
      const len=Math.sqrt(mx)
      let dx=Math.round(-(q[1]-p[1])*12/len),dy=Math.round((q[0]-p[0])*12/len)
      if(r[0]+dx<0||r[0]+dx>65535||r[1]+dy<0||r[1]+dy>65535){dx=-dx;dy=-dy}
      r[0]=Math.max(0,Math.min(65535,r[0]+dx));r[1]=Math.max(0,Math.min(65535,r[1]+dy))
      if((q[0]-p[0])*(r[1]-p[1])===(q[1]-p[1])*(r[0]-p[0])){
        if(q[1]!==p[1])r[0]+=r[0]>32?-7:7
        else r[1]+=r[1]>32?-7:7
      }
      for(const t of xy)patched.push(t[0],t[1])
    }
    for(let j=0;j<3;j++){
      extra.push(I[i+j]);I[i+j]=U.length/2+extra.length-1
    }
  }
  if(extra.length){
    assert(U.length/2+extra.length<65535||I.BYTES_PER_ELEMENT===4)
    for(const [key,stride] of Object.entries({P:3,N:3,U:2,C:4,J:4,W:4})){
      const old=data[key],arr=new old.constructor(old.length+extra.length*stride);arr.set(old);
      for(let i=0;i<extra.length;i++)for(let j=0;j<stride;j++)arr[old.length+i*stride+j]=old[extra[i]*stride+j]
      data[key]=arr
    }
    data.U.set(patched,U.length)
  }
  return data
}
function referencedOnly(data,runtime){
  // 按 positions() 的量化精度估算退化面，避免铆钉末端收成直线后在远景简化时留下孤立权重。
  for(let pass=0;pass<5;pass++){
    const {P,I}=data,tot=P.length/3,remap=new Int32Array(tot).fill(-1)
    let pos=P
    if(runtime){
      const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity]
      for(let i=0;i<P.length;i++) {let j=i%3;low[j]=Math.min(low[j],P[i]);high[j]=Math.max(high[j],P[i])}
      const center=high.map((v,c)=>(v+low[c])*.5),radius=Math.max(...high.map((v,c)=>(v-low[c])*.5))
      pos=new Int16Array(P.length)
      for(let i=0;i<P.length;i++)pos[i]=Math.round(32767*(P[i]-center[i%3])/radius)
    }
    let at=0
    const emitted=new Set()
    for(let j=0;j<I.length;j+=3){
      const a=I[j],b=I[j+1],c=I[j+2],x=a*3,y=b*3,z=c*3
      const u=pos[y]-pos[x],v=pos[y+1]-pos[x+1],w=pos[y+2]-pos[x+2]
      const f=pos[z]-pos[x],g=pos[z+1]-pos[x+1],h=pos[z+2]-pos[x+2]
      if(u*g===v*f && v*h===w*g && u*h===w*f)continue
      // 部件简化到只余两个面时，二者可能共用全部三个顶点。
      const first=Math.min(a,b,c),last=Math.max(a,b,c)
      const id=(first*tot+(a+b+c-first-last))*tot+last
      if(emitted.has(id))continue
      emitted.add(id)
      I[at++]=a;I[at++]=b;I[at++]=c
      remap[a]=remap[b]=remap[c]=0
    }
    let count=0
    for(let i=0;i<tot;i++)if(remap[i]===0)remap[i]=count++
    data.I=I.subarray(0,at)
    if(count===tot)return data
    for(const [key,stride] of Object.entries({P:3,N:3,U:2,C:4,J:4,W:4})){
      const old=data[key],arr=new old.constructor(count*stride)
      for(let i=0;i<tot;i++)if(remap[i]!==-1)for(let j=0;j<stride;j++)arr[remap[i]*stride+j]=old[i*stride+j]
      data[key]=arr
    }
    for(let i=0;i<at;i++)I[i]=remap[I[i]]
    if(!runtime)return data
  }
  throw Error('防具位置量化后的包围盒未收敛')
}
function tangents({P,N,U,I},compact){
  const count=P.length/3,T=new Float32Array(count*3),sign=new Int8Array(count);
  for(let i=0;i<I.length;i+=3){
    const a=I[i],b=I[i+1],c=I[i+2];
    const s=U[2*b]-U[2*a],t=U[2*c]-U[2*a],u=U[2*b+1]-U[2*a+1],v=U[2*c+1]-U[2*a+1];
    const det=s*v-t*u;
    const x=(v*(P[3*b]-P[3*a])-u*(P[3*c]-P[3*a]))/det;
    const y=(v*(P[3*b+1]-P[3*a+1])-u*(P[3*c+1]-P[3*a+1]))/det;
    const z=(v*(P[3*b+2]-P[3*a+2])-u*(P[3*c+2]-P[3*a+2]))/det;
    const r=Math.hypot(x,y,z)||1;
    for(const k of [a,b,c]){T[3*k]+=x/r;T[3*k+1]+=y/r;T[3*k+2]+=z/r;sign[k]=det>0?1:-1}
  }
  const arr=compact?new Int8Array(count*4):new Float32Array(count*4);
  for(let i=0;i<count;i++){
    const k=i*3,nx=N[k],ny=N[k+1],nz=N[k+2];
    const d=(T[k]*nx+T[k+1]*ny+T[k+2]*nz)/(nx*nx+ny*ny+nz*nz);
    let x=T[k]-d*nx,y=T[k+1]-d*ny,z=T[k+2]-d*nz;
    if(Math.hypot(x,y,z)<.0001){if(Math.abs(nx)<.71){x=0;y=nz;z=-ny}else{x=-nz;y=0;z=nx}}
    const r=Math.hypot(x,y,z);
    for(const [j,value] of [x/r,y/r,z/r,sign[i]||1].entries())arr[i*4+j]=compact?Math.round(value*127):value;
  }
  return arr;
}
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
async function packArmor(source, fit) {
  const { json:d,values,view }=parse(source);
  const sc=d.scenes[d.scene];
  assert.equal(sc.extras.design,fit.key);
  assert.equal(sc.extras.itemSet,fit.id);
  assert.deepEqual(d.materials.map(x=>x.name),SRC);
  const engraved=d.images.length===4;
  assert(engraved, '大师版需要正背原画、纹样和线性材质共四张源贴图');
  assert.equal(d.skins.length,1);
  assert.equal(d.meshes.length,7);
  assert.equal(d.skins[0].joints.length,65);
  const inputs=d.images.map(im=>{
    assert(!im.uri && im.mimeType==='image/png');
    return view(im.bufferView);
  });
  for(const [i,input] of inputs.entries()){
    const meta=await sharp(input).metadata();
    assert(meta.width===(i===2?2304:i===3?1152:SIZE) && meta.height===(i===3?1152:i===2?2304:H));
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
    const [x,y,w,h]=key==='back'?[0,2560,2048,512]:key==='sleeve'?[1144,0,904,512]:[0,0,1144,512];
    const left=Math.max(0,Math.floor(SIZE*b.x)-27),top=Math.max(0,Math.floor(H*b.y)-27);
    const width=Math.min(SIZE,Math.ceil(SIZE*b.r)+27)-left,height=Math.min(H,Math.ceil(H*b.b)+27)-top;
    const dstW=Math.min(w,width),dstH=Math.min(h,height);
    const l=x+Math.round((w-dstW)/2),t=y+Math.round((h-dstH)/2);
    const input=await sharp(inputs[b.source]).extract({left,top,width,height})
      .resize(dstW,dstH,{fit:'fill'}).removeAlpha().png({compressionLevel:1}).toBuffer();
    images.push({input,left:l,top:t});
    b.map=(u,v)=>[(l+(clamp(u)*SIZE-left)*dstW/width)/2048,(t+(clamp(v)*H-top)*dstH/height)/3072];
  }
  const inset=(u,v)=>[clamp(u),(512+2048*clamp(v))/3072];
  const [atlas,finish,relief]=await finishImages(inputs,fit,images);
  let length=0;
  const chunks=[];
  const out={asset:{version:'2.0',generator:'人人大陆 · 大师版分级防具'},scene:0,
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
  const mat=out.materials[0],pbr=mat.pbrMetallicRoughness;
  Object.assign(pbr,{metallicFactor:1,roughnessFactor:1,metallicRoughnessTexture:{index:1}});
  mat.occlusionTexture={index:1,strength:.84};
  if(relief)mat.normalTexture={index:2,scale:fit.lod===0?.735:.65};
  for(const [blob,lab] of [[finish,'ORM'],[relief,'Normal']])if(blob){
    const i=out.images.length;
    out.images.push({name:fit.key+'_'+lab,mimeType:'image/webp',bufferView:buffer(blob)});
    out.textures.push({sampler:0,extensions:{EXT_texture_webp:{source:i}}});
  }
  out.scenes[0].extras.edition='大师版';
  out.scenes[0].extras.lod=fit.lod;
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
    const surf=optimize(pos,norm,tex,color,jts,weights,indices,fit,part.slot);
    const attr={POSITION:positions(surf.P,inverse),NORMAL:surfaceNormals(surf.N),
      TEXCOORD_0:acc(surf.U,'VEC2',true),COLOR_0:acc(surf.C,'VEC4',true),
      JOINTS_0:acc(surf.J,'VEC4'),WEIGHTS_0:acc(surf.W,'VEC4',true)};
    if(relief)attr.TANGENT=acc(tangents(surf,fit.runtime),'VEC4',fit.runtime);
    const mesh=out.meshes.push({name:'RRA_'+part.slot,primitives:[{attributes:attr,indices:acc(surf.I,'SCALAR'),material:0,mode:4}]})-1;
    const skinId=out.skins.push({skeleton:map.get(skin.skeleton),joints:ids.map(i=>map.get(i)),inverseBindMatrices:acc(inverse,'MAT4')})-1;
    group.mesh=mesh;
    group.skin=skinId;
  }
  out.buffers=[{byteLength:length}];
  assert.equal(used.size,7);
  return glb(out,chunks);
}



async function packMaster(source,fit,normal,lod=2){
  await S.ready;
  assert(Number.isInteger(lod)&&lod>=0&&lod<=3);
  let squeeze=0,bytes;
  do {bytes=await packArmor(source,{...fit,sex:fit.key[3],lod,relief:normal,runtime:lod!==0,squeeze:squeeze++})}
  while(lod===2&&bytes.length>=3*1024**2&&squeeze<8);
  return bytes;
}
function approvedIcons(workshop,spec){
  return Object.fromEntries(Object.entries(spec.items).map(([slot,id])=>[slot,workshop.icons[id]]));
}
module.exports={packMaster,approvedIcons};
