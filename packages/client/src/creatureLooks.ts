import type { MonsterKind } from '@mmo/shared';
import catalog from './creatureLooks.json';

export interface CreatureLook {
  level: number;
  model?: string;
  scale: number;
  tone?: string;
  accent?: string;
  glow?: number;
}

export function creatureLook(kind: MonsterKind, level = 0): CreatureLook {
  const looks: CreatureLook[] = catalog[kind];
  for (let i = looks.length - 1; i > 0; i--) if (level >= looks[i]!.level) return looks[i]!;
  return looks[0]!;
}

export function creaturePortraitId(kind: MonsterKind, level?: number): string {
  const look = creatureLook(kind, level);
  return look === catalog[kind][0] ? kind : `${kind}-${look.level}`;
}
