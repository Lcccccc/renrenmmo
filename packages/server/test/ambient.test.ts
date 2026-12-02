import {describe,it,expect} from 'vitest';
import {emptyMap, MONSTER_AMBIENT, REGULAR_MONSTER_KINDS,TICK_MS} from '@mmo/shared';
import {World} from '../src/world';
const conn={send(){}};
describe('怪物日常活动',()=>{
 for(const kind of REGULAR_MONSTER_KINDS) it(`${kind} 在活动圈内走停且不消耗掉落随机数`,()=>{
  let draws=0;
  const w=new World(emptyMap(256,42),()=>{draws++;return .5});
  const id=w.spawnMonster(100.5,100.5,kind);
  w.join('观察者',conn,0,{x:120.5,z:100.5});
  let moved=false,paused=false,last=0;
  for(let t=TICK_MS;t<=120_000;t+=TICK_MS){
   w.tick(t);const m=w.getMonster(id)!;
   const d=Math.hypot(m.x-100.5,m.z-100.5);
   expect(d).toBeLessThanOrEqual(MONSTER_AMBIENT[kind].radius+1e-6);
   if(d>.5)moved=true;
   if(moved&&!m.moving)paused=true;
   expect(w.monsterPathfinds-last).toBeLessThanOrEqual(2);last=w.monsterPathfinds;
  }
  expect(moved).toBe(true);expect(paused).toBe(true);expect(draws).toBe(0);
 });
 it('无人时不启动路线，观察者出现后活动并能切换追击',()=>{
  const w=new World(emptyMap(256,4)),id=w.spawnMonster(100.5,100.5);
  for(let t=50;t<=10_000;t+=50)w.tick(t);
  expect(w.monsterPathfinds).toBe(0);
  w.join('观察者',conn,0,{x:120.5,z:100.5});
  for(let t=10050;t<=20_000;t+=50)w.tick(t);
  const m=w.getMonster(id)!;
  expect(Math.hypot(m.x-100.5,m.z-100.5)).toBeGreaterThan(0);
  w.join('靠近者',conn,20_000,{x:m.x+2,z:m.z});
  for(let t=20050;t<=20500;t+=50)w.tick(t);
  expect(w.getMonster(id)!.ai).toBe('chase');
 });
 it('固定种子的路线可以复现',()=>{
  const run=()=>{const w=new World(emptyMap(256,7)),id=w.spawnMonster(100.5,100.5,'demon');w.join('观察者',conn,0,{x:120.5,z:100.5});const points=[];for(let t=50;t<=30_000;t+=50){w.tick(t);points.push(w.getMonster(id));}return points;};
  expect(run()).toEqual(run());
 });
});
it('120只怪同时活动时预算受控且不会走出出生圈',()=>{
 const w=new World(emptyMap(256,19));
 const entries=Array.from({length:120},(_,i)=>{const x=50+(i%12)*1.5,z=50+Math.floor(i/12)*1.5;return {id:w.spawnMonster(x,z),x,z}});
 w.join('远处观察者',conn,0,{x:90,z:50});let previous=0;
 for(let t=50;t<=30_000;t+=50){w.tick(t);expect(w.monsterPathfinds-previous).toBeLessThanOrEqual(2);previous=w.monsterPathfinds;for(const e of entries){const m=w.getMonster(e.id)!;expect(Math.hypot(m.x-e.x,m.z-e.z)).toBeLessThanOrEqual(6.000001)}}
 expect(w.monsterPathfinds).toBeGreaterThan(120);
});
it('安全区旁的日常路线始终留在保护区外',()=>{
 const w=new World(emptyMap(256,17)),id=w.spawnMonster(145.5,128.5,'demon');
 w.join('安全区观察者',conn,0,{x:135.5,z:128.5});
 for(let t=50;t<=60_000;t+=50){w.tick(t);const m=w.getMonster(id)!;expect(w.inSafeZone(m.x,m.z)).toBe(false);expect(m.ai).not.toBe('chase')}
});
