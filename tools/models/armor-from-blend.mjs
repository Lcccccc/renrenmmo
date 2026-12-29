// 从已保存的 Blender 单款工程回读七个部件。批量核对只读，试改导出限仓库外新目录。
// 需要可信的图鉴仓库和其中的制作规则。Blender 不加载用户启动脚本或工程内置脚本。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { materialBatch } from './material-store.mjs';
import master from './armor-master.cjs';
import { armorIcons } from './armor-pack.mjs';

const { packMaster, approvedIcons } = master;

const { values: args } = parseArgs({options: {
  check:{type:'boolean'}, archive:{type:'string'}, key:{type:'string'}, blend:{type:'string'},
  output:{type:'string'}, blender:{type:'string'}, help:{type:'boolean'},
}});
if (args.help) {
  console.log('使用 Blender 5.3.1。可设置 BLENDER_BIN 和 MATERIAL_VIEWER。');
  console.log('核对归档  node tools/models/armor-from-blend.mjs --check --archive <防具大师版目录> [--key CM2F]');
  console.log('试改导出  node tools/models/armor-from-blend.mjs --key CM2F --blend <单款工程> --output <新目录>');
  process.exit(0);
}
const game = path.resolve(import.meta.dirname,'../..');
const client = path.join(game,'packages/client/public');
const viewer = path.resolve(process.env.MATERIAL_VIEWER || path.join(game,'../renrenmmo-3dview'));
const lib = file => import(pathToFileURL(path.join(viewer,file)));
const { keys, sha, readRegistry, readWorkshop, inspectSource, readPlan, jsonOf } = await lib('scripts/armor/registry.mjs');
const { armorVariants, armorSlots, armorModel, armorIcon } = await lib('server/armor-files.js');
const validator = createRequire(path.join(viewer,'package.json'))('gltf-validator');
const reg = readRegistry(game);
const workshop = readWorkshop(reg);
const variant = k => k[3] === 'M' ? '男' : '女';
const stem = p => p.key+'_'+p.name+'_'+variant(p.key);
if (args.key !== undefined) assert(keys.includes(args.key),'无此版型 '+args.key);
if (args.check) {
  assert(args.archive && !args.output && !args.blend,'核对需使用 --archive，不能指定输出');
} else {
  assert(args.key && args.blend && args.output && !args.archive,'试改需指定 --key、--blend、--output');
}
const archive = args.check ? fs.realpathSync(args.archive) : null;
function archived(plan,dir,extension) {
  const f = fs.realpathSync(path.join(archive,dir,plan.folder,stem(plan)+extension));
  const rel = path.relative(archive,f);
  assert(!path.isAbsolute(rel) && !rel.startsWith('..'+path.sep) && rel !== '..','超出归档目录');
  return f;
}
const jobs = Object.fromEntries((args.key ? [args.key] : keys).map(k => {
  const file = args.check ? archived(readPlan(k),'Blender','.blend') : fs.realpathSync(args.blend);
  assert(path.extname(file).toLowerCase()==='.blend' && fs.statSync(file).isFile(),'需要单款 .blend 文件');
  return [k,file];
}));
const batch = materialBatch(viewer,[game, ...(process.env.MATERIAL_ORIGINALS ? [process.env.MATERIAL_ORIGINALS] : [])]);
let output;
if (!args.check) {
  const destination = path.resolve(args.output);
  assert(!fs.lstatSync(destination,{throwIfNoEntry:false}),'请改用不存在的新目录');
  output = batch.output(destination);
}
async function validate(name,bytes) {
  const result = await validator.validateBytes(new Uint8Array(bytes),{maxIssues:8});
  assert(!result.issues.numErrors && !result.issues.numWarnings,name+' '+JSON.stringify(result.issues.messages));
  return result.info.totalTriangleCount;
}
async function convert(key, raw) {
  const plan = readPlan(key), code = key.slice(0,3), sex = armorVariants[key[3]];
  const spec = reg.sets.find(s=>s.code===code);
  assert.deepEqual(inspectSource(key,raw),{face:spec.face,hair:spec.hair});
  const original = reg.sources[key+'.glb'];
  const sourceHash = sha(raw);
  if (args.check) assert.equal(sourceHash,original,'单款工程与登记的制作源不同 '+key);
  const triangles = await validate(key,raw);
  const fit = {key,id:spec.id,parts:plan.parts,heavy:/[WK]/.test(key[1])};
  const hd = await packMaster(raw,fit,fs.readFileSync(path.join(temp,'relief.png')),0);
  const data = await packMaster(raw,fit,fs.readFileSync(path.join(temp,'relief.png')));
  for (const bytes of [hd,data]) {
    const current = await validate(key,bytes);
    if(bytes===hd) assert.equal(current,triangles);
    else assert(current>0 && current<=triangles,'无效的减面结果 '+key);
    const doc = jsonOf(bytes);
    assert.equal(doc.skins.length,7);
    assert.deepEqual(doc.scenes[0].nodes.map(i=>doc.nodes[i].extras.item),armorSlots.map(k=>spec.items[k]));
  }
  assert(data.length<3*1024*1024,'游戏模型超过 3 MiB '+key);
  const model = 'models/armor-v1/'+armorModel(code,sex);
  const icons = key[3]==='M' ? (sourceHash===original ? approvedIcons(workshop,spec) : await armorIcons(data)) : {};
  if (key[3]==='M') assert.deepEqual(Object.keys(icons).sort(),[...armorSlots].sort());
  if (args.check) {
    assert(fs.readFileSync(archived(plan,'GLB/近景','.glb')).equals(hd),'归档近景模型不一致 '+key);
    assert(fs.readFileSync(archived(plan,'GLB/游戏','.glb')).equals(data),'归档游戏模型不一致 '+key);
    assert(fs.readFileSync(path.join(client,model)).equals(data),'客户端模型不一致 '+key);
    for (const [slot,bytes] of Object.entries(icons)) {
      const icon = 'ui/'+armorIcon(code,slot);
      assert(fs.readFileSync(path.join(archive,'装备图标',code,spec.items[slot]+'.webp')).equals(bytes),'归档图标不一致 '+icon);
      assert(fs.readFileSync(path.join(client,icon)).equals(bytes),'客户端图标不一致 '+icon);
    }
  } else {
    const report = {
      key, id:spec.id, triangles, baselineSha256:original, changed:sourceHash!==original,
      rawSha256:sourceHash, previewSha256:sha(hd), clientSha256:sha(data), parts:plan.parts,
    };
    output.write('制作源/'+key+'.glb',raw);
    output.write('试穿/'+stem(plan)+'.glb',hd);
    output.write('客户端/'+model,data);
    for (const [slot,bytes] of Object.entries(icons)) output.write('客户端/ui/'+armorIcon(code,slot),bytes);
    output.write('转换记录.json',JSON.stringify(report,null,2)+'\n');
    console.log('试改',key,triangles,'个三角面，制作源'+(report.changed?'有改动':'与登记一致'));
  }
  return Object.keys(icons).length;
}
const parent = fs.realpathSync(os.tmpdir());
const temp = fs.mkdtempSync(path.join(parent,'renren-blend-'));
try {
  const plan = path.join(temp,'jobs.json');
  fs.writeFileSync(plan,JSON.stringify(jobs),{flag:'wx'});
  const loader = path.join(viewer,'scripts/armor/from-blend.py');
  execFileSync(args.blender || process.env.BLENDER_BIN || 'blender',[
    '--background','--factory-startup','--disable-autoexec','--python-exit-code','1','--threads','6',
    '--python',loader,'--',plan,
  ],{stdio:'inherit',windowsHide:true,env:{
    ...process.env,BLENDER_USER_CONFIG:path.join(temp,'config'),BLENDER_USER_EXTENSIONS:path.join(temp,'extensions'),
  }});
  let count = 0, icons = 0;
  for (const key of Object.keys(jobs)) {
    icons += await convert(key,fs.readFileSync(path.join(temp,key+'.glb')));
    if (++count % 12===0) console.log('已比对',count,'款');
  }
  if (output) {
    assert(!fs.lstatSync(path.resolve(args.output),{throwIfNoEntry:false}),'输出路径已存在');
    batch.commit();
    console.log('预览已写入',path.resolve(args.output),'，两仓和原件未改动。');
  } else console.log('工程回读通过',count,'款，',count*7,'个部件，',icons,'个共用图标');
} finally {
  assert(path.dirname(temp)===parent && path.basename(temp).startsWith('renren-blend-'));
  assert(!fs.lstatSync(temp).isSymbolicLink() && fs.realpathSync(temp)===temp);
  fs.rmSync(temp,{recursive:true,force:true});
}
