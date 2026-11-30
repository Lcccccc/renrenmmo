import { ITEMS, ITEM_IDS } from '@mmo/shared';
import type { Faction, ItemId } from '@mmo/shared';
import stonewatch from './assets/stonewatch.svg';
import tidebound from './assets/tidebound.svg';

type UiIcon = ItemId | 'head' | 'chest' | 'hands' | 'mainHand' | 'offHand' | 'legs' | 'feet' | 'crest' | 'bag' | 'sound' | 'mute' | 'fist' | 'shop' | 'close' | 'skull' | 'settings' | 'chat';

export const FACTION_CRESTS: Record<Faction, string> = { stonewatch, tidebound };

export function factionCrest(faction: Faction): HTMLImageElement {
  const image = document.createElement('img');
  image.className = 'faction-crest';
  image.src = FACTION_CRESTS[faction];
  image.alt = '';
  return image;
}

/** 创建一枚来自本地 SVG 精灵图的图标。 */
export function uiIcon(name: UiIcon, extraClass = ''): SVGSVGElement {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.classList.add('ui-icon', `ui-icon-${name}`);
  if (extraClass) icon.classList.add(extraClass);
  icon.setAttribute('viewBox', name === 'crest' ? '0 0 64 64' : name === 'close' ? '0 0 24 24' : '0 0 32 32');
  icon.setAttribute('aria-hidden', 'true');
  icon.setAttribute('focusable', 'false');

  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `${import.meta.env.BASE_URL}ui/icons.svg#${name}`);
  icon.append(use);
  return icon;
}

// 图集按制作脚本中的物品顺序排布，保留原有金币、药水和青铜剑图标。
const atlasItems = ITEM_IDS.filter(id => !['gold', 'potion', 'sword'].includes(id));
export function itemIcon(item: ItemId): HTMLElement {
  const icon = document.createElement('span');
  icon.className = `item-icon ${item}`;
  const index = atlasItems.indexOf(item);
  if (index < 0) icon.append(uiIcon(item));
  else {
    const art = document.createElement('span');
    art.className = 'armory-art';
    art.style.backgroundPosition = `${(index % 10) * 100 / 9}% ${Math.floor(index / 10) * 25}%`;
    icon.append(art);
  }
  return icon;
}

export function itemNote(item: ItemId): string {
  const weapon = ITEMS[item].weapon;
  if (weapon) return `攻击力 +${weapon.damage}`;
  const def = ITEMS[item];
  if (def.heal) return `${item === 'bandage' ? '脱战站定后' : ''}恢复 ${def.heal} 点生命`;
  return [def.armor && `护甲 +${def.armor}`, def.regen && `脱战回复 +${def.regen}/秒`].filter(Boolean).join(' · ');
}

export function uiText(className: string, content: string): HTMLElement {
  const element = document.createElement('span');
  element.className = className;
  element.textContent = content;
  return element;
}
