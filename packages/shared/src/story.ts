import type { ItemId } from './items';
import type { Faction } from './villages';

export const STORY_TITLE = '裂隙余烬';
export const STORY_VOLUME = '卷一：回声旧世';
export const STORY_CLUE_IDS = ['patrol', 'water'] as const;
export type StoryClueId = typeof STORY_CLUE_IDS[number];
export interface StoryClue {
  id: StoryClueId;
  name: string;
  hint: string;
  discovery: string;
  model: ItemId;
}
export interface StoryContent {
  title: string;
  summary: string;
  briefing: Record<Faction, readonly string[]>;
  debrief: Record<Faction, readonly string[]>;
  clue?: StoryClue;
}

function huntChapter(title: string, summary: string, ending: string, directions?: Record<Faction, string>): StoryContent {
  return {
    title, summary,
    briefing: { stonewatch: [directions?.stonewatch ?? summary], tidebound: [directions?.tidebound ?? summary] },
    debrief: { stonewatch: [ending], tidebound: [ending] },
  };
}

/** 文本随章节解锁。回顾只能使用已完成章节，不能把整部故事一次显示给新角色。
 * 旧八章是初火台回响石保存的「卷一：回声旧世」，解释归桥城为何并城，并接上城心之井的新主线。
 */
export const STORY_CONTENT: readonly StoryContent[] = [
  {
    title: '林边警报', summary: '初火台的回响石亮起旧日画面：余烬之夜前，狼群曾反常地逼近两岸旧村。',
    briefing: {
      stonewatch: ['回响石里，灰脊狼曾逼近石溪旧村的村口。先跟着当年的记忆清理狼群，看看祖辈为何如此紧张。',
        '请清理八只灰脊狼，再到初火台外围查看旧巡逻记录。我们需要知道狼群为何突然靠近，也不能让城外流民贸然外出。'],
      tidebound: ['回响石里，晨渡旧村的渡口也接连遇见狼群，往来的旅人不敢出村。潮帆之下的每个家园都曾需要保护。',
        '请清理八只灰脊狼，并查看城郊留存的巡逻记录。那是两岸并城之前的记忆，也是归桥城如今仍要守住的警戒线。'],
    },
    debrief: {
      stonewatch: ['记忆暂时安定下来。旧巡逻记录显示，狼群的异常活动与河岸的变化相连。',
        '石溪先民失去过太多人，不能放任危险逼近家园。下一步去查看取水处，确认当年河水是否安全。'],
      tidebound: ['记忆里的旅人终于能走过旧渡口。巡逻记录把狼群的反常活动指向河岸。',
        '只驱赶野兽还不够，我们需要找到原因。下一步去检查旧水样，把线索留住，才能看懂余烬之夜前的预兆。'],
    },
    clue: { id: 'patrol', name: '旧巡逻记录', model: 'scroll', hint: '查看初火台外围留存的巡逻记录，查明狼群的异常动向。',
      discovery: '几次狼群逼近旧村的记录，都伴随着河岸附近的异常动静。巡逻者还记下了取水人对河水变浑的抱怨。' },
  },
  {
    title: '浑浊之水', summary: '回响石映出当年浑浊的河水与近郊软泥。调查污染，寻找它与两处遗境的联系。',
    briefing: {
      stonewatch: ['记忆中的取水人发现河水浑浊，旧村外也滋生了沼泽软泥。先祖们先把危险隔在村外。',
        '请清理十只沼泽软泥，检查初火台旁留存的浑浊水样。查清原因前，我们会提醒城中居民避开受污染的水源。'],
      tidebound: ['河水变浑和软泥滋生也许来自同一个原因。晨渡先民已经察觉，旧封印未必还能像过去那样保护河谷。',
        '请清理十只沼泽软泥，检查初火台旁留存的旧水样。我们会谨慎保存发现，不让探索的代价落到毫无准备的人身上。'],
    },
    debrief: {
      stonewatch: ['水中的异常沉积物，与东岸遗迹旧记录中的描述相似。危险正从过去封闭的地方向外扩散。',
        '先保护取水与补给，再调查旧商路上蔓延的孢子。我们必须阻止更多家园受到影响。'],
      tidebound: ['水样里的沉积物，与遗迹旧记录中的描述相似。封闭道路并不能让污染停下。',
        '我们会保留这份发现。旧商路又传来孢子蔓延的消息，下一步要查清异常如何扩散，两脉都不能置身事外。'],
    },
    clue: { id: 'water', name: '旧浑浊水样', model: 'wooden_bucket', hint: '检查初火台旁留存的浑浊水样，辨认污染的痕迹。',
      discovery: '水样静置后留下异常沉积物，其形态与遗迹旧记录的描述相似。污染并未停在河里，沿旧商路也出现了蔓延的迹象。' },
  },
  huntChapter('孢子的蔓延', '异变沿旧商路扩散，石溪与晨渡两处旧村都受到影响。', '沿商路扩散的孢子表明，异常已经越过河岸，两岸旧村面临共同的威胁。'),
  huntChapter('断粮的商路', '荒原蛮牛阻断补给，清理商路，了解旧日商人与铁匠的处境。', '补给的争夺曾加深两脉的矛盾，但工匠仍传承着相同的技艺，工坊手枪也是归桥城共同的来历。'),
  huntChapter('哨站余音', '城郊农田的旧路旁出现了游荡幽魂，或许能从它们身上找到失踪守军的线索。',
    '旧哨站的记录证明，石溪遗境与晨渡遗境的守军曾并肩守护这里。', {
      stonewatch: '从归桥城北门沿西岸旧路向北，经过西岸旧哨站继续向北，到城郊农田寻找游荡幽魂。',
      tidebound: '从归桥城北门沿东岸旧路向北，经过东岸遗迹以西的旧路，到城郊农田寻找游荡幽魂。',
    }),
  huntChapter('未归的守军', '面对未能归来的骷髅幽魂，查明灾变中守军的去向。', '灾变中的守军没有逃跑。他们为守住封印付出了生命，也给并城后的归桥城留下了最后的警讯。'),
  huntChapter('裂隙彼端', '裂隙恶魔显现，查清异常的源头。', '异常指向南三桥下苏醒的裂隙。石溪守望主张重新封闭，晨潮同盟希望研究修复之法，两脉在并城前后始终争论不休。'),
  huntChapter('余烬之夜', '回响石迎来最后一幕：灰潮吞没河岸，远古巨龙盘踞南三桥，两岸居民在余烬中退上中桥高台。', '巨龙与灰潮之役将两岸旧村封进石溪遗境、晨渡遗境，幸存者把中桥高台筑成归桥城，在初火台重燃第一堆火。回响石里的旧世到此为止，而城心之井的新波纹刚刚开始。'),
];

export function storyClue(chapter: number): StoryClue | undefined { return STORY_CONTENT[chapter]?.clue; }

export type StoryRequest =
  | { t: 'storyAccept'; chapter: number }
  | { t: 'storyInspect'; chapter: number; id: string }
  | { t: 'storyClaim'; chapter: number };
export type StoryErrorReason = 'bagFull' | 'unavailable' | 'moving' | 'outOfRange' | 'notReady';
export const STORY_ERRORS: Record<StoryErrorReason, string> = {
  bagFull: '请为导师发放的初始装备留出背包空格，骑士需要两格，其他职业需要一格。',
  unavailable: '当前无法进行这项剧情操作，请查看最新任务进度。', moving: '请站定后再操作。',
  outOfRange: '请走到对应地点附近，并确认中间没有障碍。', notReady: '请先完成本章的接令、讨伐与调查目标。',
};