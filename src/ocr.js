/**
 * 版面块解析与题目切分
 * OCR 返回形如：
 * <PAGE><BLOCK>title[37, 73, 212, 147]<FORK>一、选择题
 * <BLOCK>text[36, 199, 512, 263]<FORK>1. 已知函数 ...
 */

const BLOCK_RE = /<BLOCK>([a-z]+)\[(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\]<FORK>([\s\S]*?)(?=<BLOCK>|<\/PAGE>|$)/g;

const QNUM_RE = /^\s*(?:第\s*(\d{1,3})\s*题|[(（](\d{1,3})[)）]|(\d{1,3})\s*[.．、,，)）]\s*|(\d{1,3})\s*$)/;

const TYPE_RULES = [
  { type: '选择题', re: /选择题|单选|多选|不定项|下列.*正确|选出/ },
  { type: '判断题', re: /判断题|判断对错|对错|正确与否|是否正确/ },
  { type: '填空题', re: /填空|填上|空白处|横线|____|＿+/ },
  { type: '解答题', re: /解答|证明|计算|求解|求证|推导|化简|求.{0,6}值|求.{0,6}解/ },
  { type: '简答题', re: /简答|论述|分析|说明理由|谈谈/ },
  { type: '应用题', re: /应用|实际|工程|行程|利润|方案/ },
];

const SUBJECT_RULES = [
  { subject: '数学', re: /函数|方程|数列|导数|三角|向量|几何|概率|不等式|集合|复数|抛物线|椭圆|双曲线|积分|排列组合|圆|角|边长|面积|体积/ },
  { subject: '物理', re: /力|速度|加速度|电路|电阻|电流|电压|能量|动量|电磁|磁场|电场|光|波|压强|浮力|功率|摩擦/ },
  { subject: '化学', re: /化学|元素|分子|离子|方程式|摩尔|氧化|还原|酸|碱|盐|有机|化合物|反应/ },
  { subject: '英语', re: /英语|单词|语法|填空.*word|阅读理解|完形|翻译|时态|从句|choose|blank/i },
  { subject: '语文', re: /语文|拼音|古诗|作者|阅读理解|修辞|病句|成语|文言文|作文/ },
  { subject: '生物', re: /细胞|遗传|基因|生物|光合|呼吸|酶|蛋白质|生态/ },
];

function detectType(text, sectionType) {
  if (sectionType) return sectionType;
  for (const r of TYPE_RULES) if (r.re.test(text)) return r.type;
  return '其他';
}

function detectSubject(text) {
  for (const r of SUBJECT_RULES) if (r.re.test(text)) return r.subject;
  return '通用';
}

/** 把 OCR 原文解析成版面块 */
export function parseBlocks(raw) {
  const clean = String(raw || '')
    .replace(/```(?:html|xml|markdown)?/gi, '')
    .replace(/<\/?PAGE>/g, '\n');
  const blocks = [];
  let m;
  BLOCK_RE.lastIndex = 0;
  while ((m = BLOCK_RE.exec(clean))) {
    const text = m[5].replace(/\s+$/, '').trim();
    if (!text) continue;
    blocks.push({
      type: m[1],
      box: [Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])],
      text,
    });
  }
  return blocks;
}

/** 把版面块合并成题目 */
export function groupQuestions(blocks) {
  const questions = [];
  let current = null;
  let sectionType = null;

  for (const b of blocks) {
    const text = b.text.trim();
    if (!text) continue;

    // 大题分组标题：一、选择题 / 二、填空题
    if (b.type === 'title' || /^[一二三四五六七八九十]+\s*[、.．]/.test(text)) {
      const hit = TYPE_RULES.find((r) => r.re.test(text));
      if (hit) sectionType = hit.type;
      if (current) {
        questions.push(current);
        current = null;
      }
      continue;
    }

    const qm = text.match(QNUM_RE);
    if (qm) {
      if (current) questions.push(current);
      current = {
        blocks: [b],
        number: qm[1] || qm[2] || qm[3] || qm[4] || '',
        text: text.replace(QNUM_RE, '').trim(),
      };
      continue;
    }

    if (current) {
      current.blocks.push(b);
      current.text += '\n' + text;
    } else if (b.type !== 'figure' && b.type !== 'table') {
      // 没有题号的孤立文字，也作为一道题
      current = { blocks: [b], number: '', text };
    }
  }
  if (current) questions.push(current);

  return questions
    .filter((q) => q.text.length >= 2)
    .map((q) => ({
      number: q.number,
      type: detectType(q.text, null) || '其他',
      subject: detectSubject(q.text),
      text: q.text.replace(/\s*\n\s*/g, '\n'),
      box: unionBox(q.blocks.map((b) => b.box)),
      blocks: q.blocks,
    }));
}

function unionBox(boxes) {
  if (!boxes.length) return [0, 0, 0, 0];
  const x1 = Math.min(...boxes.map((b) => b[0]));
  const y1 = Math.min(...boxes.map((b) => b[1]));
  const x2 = Math.max(...boxes.map((b) => b[2]));
  const y2 = Math.max(...boxes.map((b) => b[3]));
  return [x1, y1, x2, y2];
}

/** 单道题的艾宾浩斯复习计划：1 / 2 / 4 / 7 / 15 / 30 天 */
export const REVIEW_INTERVALS = [1, 2, 4, 7, 15, 30];
