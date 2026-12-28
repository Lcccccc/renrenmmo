// 由图鉴配方生成游戏发布物。模型、图标和装配索引一起校验，一起提交。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { materialBatch } from './material-store.mjs';
import master from './armor-master.cjs';

const { packMaster, approvedIcons } = master;

const game = fileURLToPath(new URL('../../',import.meta.url));
const viewer = path.resolve(process.env.MATERIAL_VIEWER || path.join(game,'../renrenmmo-3dview'));
const { sourceDir, registryFile, sha, readRegistry, readWorkshop, readSource, readPlan, jsonOf, normalize } =
  await import(pathToFileURL(path.join(viewer,'scripts/armor/registry.mjs')));
const { armorVariants, armorSlots, armorModel, armorIcon, fittingBodies } =
  await import(pathToFileURL(path.join(viewer,'server/armor-files.js')));
const validator = createRequire(path.join(viewer,'package.json'))('gltf-validator');
const check = process.argv.includes('--check');
const i = process.argv.indexOf('--output');
if (i >= 0 && (!process.argv[i+1] || process.argv[i+1].startsWith('--'))) throw Error('--output 需要独立客户端目录');
const registry = readRegistry(game);
const workshop = readWorkshop(registry);
const batch = materialBatch(sourceDir,[viewer]);
const output = name => batch.output(i < 0 ? new URL('../../packages/client/'+name+'/',import.meta.url) : path.join(process.argv[i+1],name));
const pub = output('public'), client = output('src');
const catalog = {directory:'armor-v1',bodies:{},sets:[]};
const hashes = new Map();
const emit = (dest,name,data) => {
  assert(!hashes.has(name),'重复文件 '+name);
  if (check) assert(fs.readFileSync(dest.file(name)).equals(data),'请重新生成 '+name);
  else dest.write(name,data);
  hashes.set(name,sha(data));
};
const asJSON = obj => Buffer.from(JSON.stringify(obj,null,2)+'\n');
const recipeSha256 = sha(normalize(fs.readFileSync(registryFile)));
const packed = [];
const inspect = async (file,bytes) => {
  const valid = await validator.validateBytes(new Uint8Array(bytes),{maxIssues:20});
  assert(!valid.issues.numErrors,'GLB 错误 '+file+' '+JSON.stringify(valid.issues.messages));
  assert(bytes.length < 3*1024*1024,'超过单件 3 MiB 限制 '+file);
  return valid;
};
for (const file of fittingBodies) {
  const bytes = readSource(registry,file);
  await inspect(file,bytes);
  const name = catalog.directory+'/'+file;
  const obj = jsonOf(bytes);
  catalog.bodies[file.includes('_regular_')?'regular':'superhero'] = file;
  emit(pub,'models/'+name,bytes);
  packed.push({ output:name, source:file, sourceSha256:registry.sources[file], sha256:sha(bytes),
    clips:obj.animations.length, bytes:bytes.length });
}

async function prepare(set,g) {
  const key = set.code+g, plan = readPlan(key), input = key+'.glb';
  const source = readSource(registry,input);
  const bytes = await packMaster(source,{key,id:set.id,parts:plan.parts,heavy:/[WK]/.test(key[1])},workshop.normal);
  const name = catalog.directory+'/'+armorModel(set.code,armorVariants[g]);
  const valid = await inspect(name,bytes);
  assert.equal(valid.issues.numWarnings,0);
  const obj = jsonOf(bytes);
  assert.deepEqual(obj.scenes[0].nodes.map(n=>obj.nodes[n].extras.item),armorSlots.map(k=>set.items[k]));
  assert.equal(obj.skins.length,7);
  assert.equal(obj.meshes.length,7);
  assert(obj.meshes.every(m=>m.primitives.length===1));
  assert.equal(obj.scenes[0].extras.heightHeelCM,plan.height);
  const icons = g==='M' ? approvedIcons(workshop,set) : {};
  return {bytes,icons,entry:{output:name, source:input,sourceSha256:registry.sources[input], sha256:sha(bytes),
    triangles:valid.info.totalTriangleCount, bytes:bytes.length}};
}
for (const set of registry.sets) {
  const results = await Promise.all(Object.keys(armorVariants).map(g=>prepare(set,g)));
  for (const {bytes,icons,entry} of results) {
    emit(pub,'models/'+entry.output,bytes);
    packed.push(entry);
    for (const [slot,data] of Object.entries(icons)) {
      assert(armorSlots.includes(slot) && data.length>250);
      emit(pub,'ui/'+armorIcon(set.code,slot),data);
    }
  }
  const {code,id,role,items,face,hair,heel} = set;
  catalog.sets.push({code,id,role,items,face,hair,heel});
}
assert.equal(hashes.size,106+364);
emit(client,'armorCatalog.json',asJSON(catalog));
const icons = Object.fromEntries([...hashes].filter(([name])=>name.startsWith('ui/')));
const motion = Buffer.from(normalize(fs.readFileSync(path.join(viewer,'src/lib/armorMotion.ts'))));
emit(client,'armorMotion.ts',motion);
const focus = Buffer.from(normalize(fs.readFileSync(path.join(viewer,'src/lib/armorFocus.ts'))));
emit(client,'armorFocus.ts',focus);
const manifest = {version:1, recipeSha256, motionSha256:sha(motion), focusSha256:sha(focus), catalogSha256:hashes.get('armorCatalog.json'), assets:packed, icons};
emit(pub,'models/armor-v1-manifest.json',asJSON(manifest));
if (!check) batch.commit();
console.log(check?'已核对':'已生成',catalog.sets.length,'套防具，',packed.length,'个模型，',Object.keys(icons).length,'件图标，最大模型',Math.max(...packed.map(p=>p.bytes)),'字节');
