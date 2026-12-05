import { describe, it, expect } from 'vitest';
import { cleanOcrPagesToArticle, MAX_ARTICLE_IMAGES } from '../articleOcr';
import { resolveGradioBaseUrl } from '../gradioRest';

describe('Camera Photo-to-Article OCR Cleaner', () => {
  it('resolves Hugging Face Space IDs directly to .hf.space URLs without extra API calls', () => {
    expect(resolveGradioBaseUrl('voidful/blackbear-asr-demo')).toBe(
      'https://voidful-blackbear-asr-demo.hf.space'
    );
    expect(resolveGradioBaseUrl('RapidAI/RapidOCRv3')).toBe(
      'https://rapidai-rapidocrv3.hf.space'
    );
  });
  it('enforces max 3 images constant', () => {
    expect(MAX_ARTICLE_IMAGES).toBe(3);
  });

  it('filters Malaysian textbook Pinyin ruby lines and page numbers across 3 pages', () => {
    const page1 = [
      { text: '游子吟', score: 0.99 },
      { text: 'cí mǔ shǒu zhōng xiàn', score: 0.96 },
      { text: '慈母手中线，', score: 0.99 },
      { text: 'yóu zǐ shēn shàng yī', score: 0.95 },
      { text: '游子身上衣。', score: 0.99 },
      { text: '- 12 -', score: 0.91 },
    ];
    const page2 = [
      { text: 'lín xíng mì mì féng', score: 0.94 },
      { text: '临行密密缝，', score: 0.99 },
      { text: '意恐迟迟归。', score: 0.98 },
      { text: '第 13 页', score: 0.95 },
    ];
    const page3 = [
      { text: '谁言寸草心，', score: 0.99 },
      { text: '报得三春晖。', score: 0.99 },
    ];

    const res = cleanOcrPagesToArticle([page1, page2, page3], {
      filterPinyin: true,
    });

    expect(res.suggestedTitle).toBe('游子吟');
    expect(res.content).toBe(
      ['慈母手中线，', '游子身上衣。', '临行密密缝，', '意恐迟迟归。', '谁言寸草心，', '报得三春晖。'].join('\n')
    );
  });

  it('merges hard-wrapped textbook prose lines cleanly', () => {
    const page1 = [
      { text: '匆匆', score: 0.99 },
      { text: '燕子去了，有再来的时候；杨柳枯了，有再青的', score: 0.99 },
      { text: '时候；桃花谢了，有再开的时候。', score: 0.99 },
    ];

    const res = cleanOcrPagesToArticle([page1]);
    expect(res.suggestedTitle).toBe('匆匆');
    expect(res.content).toBe(
      '燕子去了，有再来的时候；杨柳枯了，有再青的时候；桃花谢了，有再开的时候。'
    );
  });

  it('reconstructs all 6 paragraphs of sample1.jpeg (相信【记叙文】) accurately', () => {
    const sample1Lines = [
      '相信【记叙文】',
      '曾经，我是一尾在及格线边缘苦苦挣扎的小鱼，看不见',
      '大海的辽阔。数学，是我的“天敌”。每一次试卷发下来，',
      '那些鲜红的“×”就像一丛丛荆棘，扎得我抬不起头，也扎',
      '碎了我仅存的一点自信。我常常在心里叹气：也许，我真的',
      '不是读书的料',
      '妈妈察觉到了我的低落。一个静谧的夜晚，她轻轻推',
      '开我的房门，用温暖的手掌覆上我的手背，缓缓地说：“孩',
      '子，你要相信自己做得到。不是等做到了才相信，而是先相',
      '信了，才能做到。”她的声音像一颗石子投进我死寂的心',
      '湖，漾开一圈圈涟漪。我似懂非懂地点点头，心里悄悄埋下',
      '了一粒叫“相信”的种子',
      '我决定试一试。我给自己定下一个小目标：每天多做',
      '五道数学题。不会做的，就厚着脸皮去请教同学和老师。起',
      '初，五道题我要磨蹭整整一个小时，还错上三四道。每当我',
      '想放弃的时候，脑海里就会浮起妈妈那句话。于是，我咬咬',
      '牙，继续与那些数字搏斗。',
      '一个月后，月考如期而至。数学试卷发下来，我的心跳',
      '快得像擂鼓，手心沁出细密的汗珠。我深吸一口气，在心里',
      '对自己说：“我相信你。你一定可以。”然后一题一题认真',
      '地算。遇到不会的，我不再慌张跳过，而是努力回想做过的',
      '例题',
      '成绩公布那天，我数学考了78分！虽然对很多人来说',
      '不算什么，但对我而言，这是黑夜中突然点亮的烟火。总成',
      '绩排名出来，我竟然跃居全班第八。那一刻，我的眼眶热热',
      '的，泪水在里面打转。妈妈说得对，相信，真的可以做到。',
      '从那以后，我终于明白：相信，不是盲目乐观的空话，',
      '而是扎根于行动的力量，你相信什么，就会朝着那个方向奔',
      '跑如今，我依然会遇到难题，但我再也不怕了。因为我相',
      '信，每一份努力都会在某个转角，回馈你一个温暖的拥抱',
    ].map((text) => ({ text, score: 0.99 }));

    const res = cleanOcrPagesToArticle([sample1Lines]);
    expect(res.suggestedTitle).toBe('相信【记叙文】');

    const paragraphs = res.content.split('\n\n');
    expect(paragraphs.length).toBe(6);
    expect(paragraphs[0].startsWith('曾经，我是一尾')).toBe(true);
    expect(paragraphs[0].endsWith('不是读书的料。')).toBe(true);
    expect(paragraphs[1].startsWith('妈妈察觉到了我的低落')).toBe(true);
    expect(paragraphs[1].endsWith('了一粒叫“相信”的种子。')).toBe(true);
    expect(paragraphs[2].startsWith('我决定试一试')).toBe(true);
    expect(paragraphs[3].startsWith('一个月后，月考如期而至')).toBe(true);
    expect(paragraphs[3].endsWith('例题。')).toBe(true);
    expect(paragraphs[4].startsWith('成绩公布那天')).toBe(true);
    expect(paragraphs[4].endsWith('真的可以做到。')).toBe(true);
    expect(paragraphs[5].startsWith('从那以后，我终于明白')).toBe(true);
    expect(paragraphs[5].endsWith('回馈你一个温暖的拥抱。')).toBe(true);
  });
});
