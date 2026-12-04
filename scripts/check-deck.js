#!/usr/bin/env node
/*
  check-deck.js — HTML slides 交付前自动检查 + 截图 + PDF 导出（Playwright Chromium）
  ------------------------------------------------------------------------
  用法：
    node check-deck.js deck.html                          # 逐页检查（见下方「检查项」）
    node check-deck.js deck.html --pdf out.pdf            # 另外导出 PDF，并核对页数与页面尺寸
    node check-deck.js deck.html --pdf out.pdf --chunk 8  # 很大的 deck：8 页一段打印后合并（需 poppler 的 pdfunite）
    node check-deck.js deck.html --shots shots/           # 每页截图 shots/pNN.png + 总览拼图 shots/sheet.png
    node check-deck.js deck.html --audit                  # 版式体检明细：各页字号分布 / 底部余量 / 孤字 / 长行
    node check-deck.js deck.html --json                   # 机器可读输出（含全部明细）
  选项：
    --tolerance px   溢出 / 出界 / 压盖的容差（默认 0；压盖类检查最小按 1px 算）
    --slide sel      页选择器（默认 .slide）          --content sel   正文区选择器（默认 .content）
    --title sel      标题选择器（默认 h2）            --footer sel    页脚选择器（默认 .slide-footer）
    --min-font px    字号下限，低于则提示（默认 11）   --max-slack px  正文底部留白上限，超过则提示（默认 60）
    --sheet-cols N   总览拼图每行几页（默认 4）        --settle ms     页面加载后再等多久（默认 800）
    --basic          只做基础检查（溢出 / 出界 / 标题 / 讲稿 / 空页），跳过重叠、SVG、盒子、裁切与体检
  检查项（全部在「打印媒体」下进行：所有页纵向排列、每页 1280×720，与 PDF 导出完全一致）：
    ✗ 失败项：正文纵向 / 横向溢出；元素出界；文字互相压盖；正文压页脚；
              SVG 文字出图 / 出框 / 被连线穿过 / 互相压盖；文字溢出所在的卡片或格子；
              overflow:hidden 的子容器裁掉了内容；讲稿在屏幕模式可见；PDF 页数 ≠ 可见页数
    ! 提示项：标题多行；无讲稿；空页；SVG 文字离框边 < 3px；字号低于下限；底部留白超上限；孤字（末行只剩 1〜2 字）
  约定：
    - 每页是一个 .slide 元素，正文区是其中的 .content，讲稿是页内的 aside.notes（或 .notes）
    - 装饰性 SVG（背景弧线、照片蒙层等）加 data-decor 属性或 aria-hidden="true"，不参与检查；出血的装饰元素不算出界
    - 明确允许的小字（来源、脚注）加 class="nofloor"，不计入字号下限
    - 用别的模板时改选择器，例如 --slide section.slide --content .bd --title '.hd h1' --footer .ft
  依赖：node + playwright（npm i playwright && npx playwright install chromium）；pdfinfo / pdfunite（poppler）可选
  退出码：0 全部通过（提示项不算失败）；1 有失败项；2 运行错误
*/
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const { execFileSync, spawnSync } = require('child_process');

const argv = process.argv.slice(2);
const opt = { tolerance: 0, chunk: 0, slide: '.slide', content: '.content', title: 'h2', footer: '.slide-footer',
  minFont: 11, maxSlack: 60, sheetCols: 4, json: false, settle: 800, extra: true, audit: false };
const pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i], v = () => argv[++i];
  if (a === '--pdf') opt.pdf = v(); else if (a === '--shots') opt.shots = v();
  else if (a === '--chunk') opt.chunk = +v(); else if (a === '--tolerance') opt.tolerance = +v();
  else if (a === '--slide') opt.slide = v(); else if (a === '--content') opt.content = v();
  else if (a === '--title') opt.title = v(); else if (a === '--footer') opt.footer = v();
  else if (a === '--min-font') opt.minFont = +v(); else if (a === '--max-slack') opt.maxSlack = +v();
  else if (a === '--sheet-cols') opt.sheetCols = +v(); else if (a === '--settle') opt.settle = +v();
  else if (a === '--json') opt.json = true; else if (a === '--audit') opt.audit = true;
  else if (a === '--basic') opt.extra = false;
  else if (a === '--help' || a === '-h') { console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0]); process.exit(0); }
  else pos.push(a);
}
if (!pos[0]) { console.error('用法：node check-deck.js deck.html [--pdf out.pdf] [--shots dir] [--audit] [--json] …（--help 看全部选项）'); process.exit(2); }
const SRC = path.resolve(pos[0]);
if (!fs.existsSync(SRC)) { console.error('文件不存在：' + SRC); process.exit(2); }

let chromium;
try { ({ chromium } = require('playwright')); }
catch (e) { console.error('需要 playwright：npm i playwright && npx playwright install chromium'); process.exit(2); }

const has = cmd => spawnSync(cmd, ['-v'], { stdio: 'ignore' }).error === undefined;
const MIME = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.json': 'application/json' };

/* 本地静态服务器：根目录 = deck 所在目录；禁缓存，避免「改了没生效」；file:// 下 headless Chrome 会拒绝部分资源 */
function serve(root) {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const rel = decodeURIComponent(req.url.split('?')[0]);
      const f = path.join(root, rel);
      if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end(); }
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', MIME[path.extname(f).toLowerCase()] || 'application/octet-stream');
      fs.createReadStream(f).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

/* ====================== 在页面里执行的扫描函数（打印媒体下逐页测量） ====================== */
function scanDeck(o) {
  const T = Math.max(1, o.tol), MAXC = 52;
  const vis = el => { const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden'; };
  const R = el => el.getBoundingClientRect();
  const txt = s => (s || '').replace(/\s+/g, ' ').trim();
  const clip = (s, n) => txt(s).slice(0, n || 40);
  const DECOR = /\b(decor|deco|bg|pic|photo|arcs|grid|cluster|duo)\b/;
  const isDecor = svg => svg.hasAttribute('data-decor') || svg.getAttribute('aria-hidden') === 'true' || DECOR.test(svg.getAttribute('class') || '');
  const inNotes = el => !!el.closest('aside.notes, .notes');
  const inDecor = el => { const sv = el.closest('svg'); return (sv && isDecor(sv)) || !!el.closest('[data-decor]'); };   /* 出血的装饰图形（分节页弧线、照片蒙层）被 .slide 裁掉，不算出界 */
  const ownText = el => { let t = ''; el.childNodes.forEach(n => { if (n.nodeType === 3) t += n.textContent; }); return t.replace(/\s+/g, ''); };
  const lineBoxes = rg => [...rg.getClientRects()].filter(q => q.width > 0 && q.height > 0).map(q => ({ x: q.left, y: q.top, w: q.width, h: q.height }));
  const inter = (a, b) => { const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)); const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)); return ix * iy; };
  const tagOf = el => el.tagName.toLowerCase() + (el.getAttribute('class') ? '.' + String(el.getAttribute('class')).trim().split(/\s+/)[0] : '');
  const transparent = c => !c || c === 'transparent' || c === 'rgba(0, 0, 0, 0)';

  const slides = [...document.querySelectorAll(o.slide)].filter(s => !s.hidden && vis(s));
  return slides.map((s, i) => {
    const c = s.querySelector(o.content) || s;
    const r = R(s), cr = R(c);
    const issues = [];
    const push = (kind, level, text, px, unit) => issues.push({ kind, level, text: clip(text, 56), px: px == null ? null : Math.round(px), unit: unit || 'px' });

    /* 1. 溢出 / 出界 */
    const overflowY = Math.max(0, c.scrollHeight - c.clientHeight);
    let bleedB = 0, bleedR = 0, bleedEl = '';
    for (const el of s.querySelectorAll('*')) {
      if (!vis(el) || inNotes(el) || inDecor(el) || getComputedStyle(el).position === 'fixed') continue;
      const b = R(el); if (!b.width && !b.height) continue;
      const db = b.bottom - r.bottom, dr = b.right - r.right;
      if (db > bleedB) { bleedB = db; bleedEl = tagOf(el); }
      if (dr > bleedR) bleedR = dr;
    }
    const overflowX = Math.min(Math.max(0, s.scrollWidth - s.clientWidth), Math.round(bleedR));   /* 横向溢出只算非装饰元素 */
    /* 2. 标题行数（标题换行会把正文往下顶，是溢出的常见根因） */
    const h = s.querySelector(o.title);
    let titleLines = 1;
    if (h && vis(h)) { const cs = getComputedStyle(h); const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3; titleLines = Math.max(1, Math.round(R(h).height / lh)); }
    /* 3. 讲稿 / 空页 */
    const notes = s.querySelector('aside.notes, .notes');
    const plain = (s.innerText || '').replace(/\s+/g, '');
    const th = h || s.querySelector('h1, .name');
    const row = { page: i + 1, title: clip((th && th.textContent) || plain.slice(0, 24), 40),
      overflowY, overflowX, bleedBottom: Math.round(bleedB), bleedRight: Math.round(bleedR), bleedEl, titleLines,
      hasNotes: !!(notes && notes.textContent.trim()), empty: plain.length < 4,
      size: Math.round(r.width) + '×' + Math.round(r.height), overlap: 0, svg: 0, box: 0,
      minFont: null, minFontText: '', fontHist: {}, slack: null, topGap: null, orphans: [], longs: [], issues };
    if (!o.extra) return row;

    /* 4. 文字压盖：含文字的元素两两检测（忽略祖先 / 后代、SVG 内部、讲稿），按逐行盒精判 */
    const items = [];
    for (const el of s.querySelectorAll('*')) {
      if (el.closest('svg') || inNotes(el)) continue;
      const tn = el.tagName; if (tn === 'IMG' || tn === 'VIDEO' || tn === 'CANVAS' || tn === 'BR') continue;
      const cs = getComputedStyle(el); if (cs.position === 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') continue;
      const own = ownText(el); if (!own) continue;
      const rg = document.createRange(); rg.selectNodeContents(el);
      let rect = rg.getBoundingClientRect(); if (!rect.width || !rect.height) rect = R(el);
      let lines = lineBoxes(rg); if (!lines.length) lines = [{ x: rect.left, y: rect.top, w: rect.width, h: rect.height }];
      items.push({ el, name: tagOf(el) + '「' + clip(own, 18) + '」', x: rect.left, y: rect.top, w: rect.width, h: rect.height, lines });
    }
    for (const svg of s.querySelectorAll('svg')) {          /* 图表按整体盒子参与；内部文字另查 */
      if (svg.closest('svg') !== svg || isDecor(svg) || !vis(svg) || inNotes(svg)) continue;
      const b = R(svg); if (!b.width || !b.height) continue;
      items.push({ el: svg, name: 'svg 图表', x: b.left, y: b.top, w: b.width, h: b.height, lines: [{ x: b.left, y: b.top, w: b.width, h: b.height }] });
    }
    const ft = o.footer ? s.querySelector(o.footer) : null;
    if (ft && vis(ft)) {                                      /* 正文压页脚 */
      const fb = R(ft), fbox = { x: fb.left, y: fb.top, w: fb.width, h: fb.height };
      for (const a of items) {
        if (ft.contains(a.el) || a.el.contains(ft)) continue;
        for (const la of a.lines) { const v = inter(la, fbox); if (v >= 12) { push('压页脚', 'fail', a.name, v, 'px²'); row.overlap++; break; } }
      }
    }
    for (let p = 0; p < items.length; p++) for (let q = p + 1; q < items.length; q++) {
      const a = items[p], b = items[q];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (ft && (ft.contains(a.el) || ft.contains(b.el))) continue;
      if (inter(a, b) < 12) continue;
      let hit = 0;
      outer: for (const la of a.lines) for (const lb of b.lines) {
        const v = inter(la, lb); if (v < 12) continue;
        const small = Math.min(la.w * la.h, lb.w * lb.h); if (small <= 0 || v < small * 0.08) continue;
        hit = v; break outer;
      }
      if (hit) { push('文字压盖', 'fail', a.name + ' × ' + b.name, hit, 'px²'); row.overlap++; }
    }

    /* 5. SVG：文字出图 / 出框 / 贴框 / 被连线穿过 / 互相压盖 */
    for (const svg of s.querySelectorAll('svg')) {
      if (svg.closest('svg') !== svg || isDecor(svg) || !vis(svg) || inNotes(svg)) continue;
      const sr = R(svg); if (!sr.width) continue;
      const rects = [...svg.querySelectorAll('rect')].map(el => R(el)).filter(b => b.width > 4 && b.height > 4);
      const strokes = [...svg.querySelectorAll('line, polyline, path')].map(l => ({ lr: R(l), lc: getComputedStyle(l) }))
        .filter(x => (x.lr.width < 3 || x.lr.height < 3) && x.lc.stroke !== 'none' && parseFloat(x.lc.strokeWidth) <= 2.5 && parseFloat(x.lc.strokeOpacity) >= .3)
        .filter(x => { const rgb = (x.lc.stroke.match(/[\d.]+/g) || [0, 0, 0]).map(Number); return (rgb[0] + rgb[1] + rgb[2]) / 3 <= 200; });   /* 浅色网格线在文字后面，不算 */
      const texts = [...svg.querySelectorAll('text')].map(t => ({ b: R(t), s: clip(t.textContent, 22) })).filter(x => x.b.width > 0 && x.s);
      for (const { b, s: label } of texts) {
        const cx = (b.left + b.right) / 2, cy = (b.top + b.bottom) / 2;
        const dEdge = Math.max(sr.left - b.left, b.right - sr.right, sr.top - b.top, b.bottom - sr.bottom);
        if (dEdge > T) { push('SVG 文字出图', 'fail', label, dEdge); row.svg++; }
        let best = null;
        for (const rr of rects) if (cx >= rr.left && cx <= rr.right && cy >= rr.top && cy <= rr.bottom) if (!best || rr.width * rr.height < best.width * best.height) best = rr;
        if (best) {
          const d = Math.max(best.left - b.left, b.right - best.right, best.top - b.top, b.bottom - best.bottom);
          const dx = Math.max(best.left - b.left, b.right - best.right);
          if (d > T) { push('SVG 文字出框', 'fail', label, d); row.svg++; }
          else if (dx > -3) push('SVG 文字贴框', 'warn', label, dx);
        }
        for (const { lr } of strokes) {
          const hz = lr.height < 3, ix = Math.min(b.right, lr.right) - Math.max(b.left, lr.left), iy = Math.min(b.bottom, lr.bottom) - Math.max(b.top, lr.top);
          const mid = hz ? (lr.top + lr.bottom) / 2 : (lr.left + lr.right) / 2;
          const inner = hz ? (mid > b.top + b.height * .35 && mid < b.bottom - b.height * .35) : (mid > b.left + 2 && mid < b.right - 2);
          if (inner && (hz ? ix > 4 : iy > 4)) { push('SVG 连线穿字', 'fail', label, hz ? ix : iy); row.svg++; }
        }
      }
      for (let p = 0; p < texts.length; p++) for (let q = p + 1; q < texts.length; q++) {
        const A = texts[p].b, B = texts[q].b; const ix = Math.min(A.right, B.right) - Math.max(A.left, B.left); if (ix <= 1) continue;
        const ga = A.height * .14, gb = B.height * .14; const vgap = Math.max((B.top + gb) - (A.bottom - ga), (A.top + ga) - (B.bottom - gb));
        if (vgap < 1) { push('SVG 文字压盖', 'fail', texts[p].s + ' × ' + texts[q].s, ix); row.svg++; }
      }
    }

    /* 6. 文字溢出所在的盒子（有底色或 ≥2 条边框的最近祖先：卡片、格子、标签） */
    const isBox = el => {
      if (el === s || el === c || /^(SECTION|BODY|HTML)$/.test(el.tagName) || el.classList.contains('deck')) return false;
      const cs = getComputedStyle(el);
      const bd = ['Top', 'Right', 'Bottom', 'Left'].filter(k => parseFloat(cs['border' + k + 'Width']) > 0 && cs['border' + k + 'Style'] !== 'none').length >= 2;
      return !transparent(cs.backgroundColor) || bd;
    };
    const walker = document.createTreeWalker(s, NodeFilter.SHOW_TEXT); const seenBox = new Set();
    while (walker.nextNode()) {
      const n = walker.currentNode; if (!n.textContent.trim()) continue;
      const p = n.parentElement; if (!p || p.closest('svg') || inNotes(p)) continue;
      const cs = getComputedStyle(p); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      let box = p; while (box && box !== s && !isBox(box)) box = box.parentElement;
      if (!box || box === s) continue;
      const rg = document.createRange(); rg.selectNodeContents(n); const tr = rg.getBoundingClientRect(); if (!tr.width) continue;
      const br = R(box); const d = Math.max(br.left - tr.left, tr.right - br.right, br.top - tr.top, tr.bottom - br.bottom);
      if (d > T && !seenBox.has(box)) { seenBox.add(box); push('文字出盒', 'fail', tagOf(box) + '「' + clip(box.textContent, 20) + '」', d); row.box++; }
    }
    /* 7. overflow:hidden 的子容器把内容裁掉了（正文区本身由第 1 项负责） */
    for (const el of s.querySelectorAll('*')) {
      if (el === c || el.closest('svg') || inNotes(el) || !vis(el)) continue;
      const cs = getComputedStyle(el); if (!/(hidden|clip)/.test(cs.overflow + cs.overflowX + cs.overflowY)) continue;
      if (el.scrollWidth > el.clientWidth + T || el.scrollHeight > el.clientHeight + 3) {
        const t = clip(el.textContent, 20); if (!t) continue;
        push('子容器裁切', 'fail', tagOf(el) + '「' + t + '」', Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight)); row.box++;
      }
    }

    /* 8. 体检：字号、留白、孤字、长行（只量正文区） */
    let minTop = 1e9, maxBot = -1e9;
    for (const el of c.querySelectorAll('*')) {
      if ((el.closest('svg') && el.tagName.toLowerCase() !== 'svg') || inNotes(el)) continue;
      const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
      const b = R(el); if (b.width < 1 || b.height < 1) continue;
      const tn = el.tagName.toLowerCase();
      const visible = ownText(el) || tn === 'img' || tn === 'svg' || tn === 'video' || !transparent(cs.backgroundColor) || parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderBottomWidth) > 0;
      if (!visible) continue;
      minTop = Math.min(minTop, b.top); maxBot = Math.max(maxBot, b.bottom);
    }
    if (maxBot > -1e9) { row.slack = Math.round(cr.bottom - maxBot); row.topGap = Math.round(minTop - cr.top); }
    const sizes = {}; let min = null, minText = '';
    const tw = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    while (tw.nextNode()) {
      const n = tw.currentNode; if (!n.textContent.trim()) continue;
      const p = n.parentElement; if (!p || inNotes(p) || p.closest('.nofloor')) continue;   /* class="nofloor"：明确允许的小字（来源、脚注）不计入字号下限 */
      const cs = getComputedStyle(p); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      let fsz = parseFloat(cs.fontSize);
      const svg = p.closest('svg'); if (svg) { const vb = svg.viewBox && svg.viewBox.baseVal; if (vb && vb.width) fsz *= R(svg).width / vb.width; }
      const cnt = n.textContent.replace(/\s+/g, '').length; if (!cnt) continue;
      const k = (Math.round(fsz * 10) / 10).toString(); sizes[k] = (sizes[k] || 0) + cnt;
      if (min === null || fsz < min - .01) { min = Math.round(fsz * 10) / 10; minText = clip(n.textContent, 24); }
    }
    row.minFont = min; row.minFontText = minText; row.fontHist = sizes;
    for (const el of c.querySelectorAll('p, li, div, td, th, span, h1, h2, h3, h4')) {
      if (el.closest('svg') || inNotes(el)) continue;
      const own = ownText(el); if (own.length < 6) continue;
      const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (el.tagName === 'SPAN' && cs.display === 'inline') continue;
      const rg = document.createRange(); rg.selectNodeContents(el);
      const rs = [...rg.getClientRects()].filter(q => q.width > .5 && q.height > 2); if (!rs.length) continue;
      const lines = []; rs.forEach(q => { const L = lines.find(l => Math.abs(l.top - q.top) < q.height * .6); if (L) { L.l = Math.min(L.l, q.left); L.r = Math.max(L.r, q.right); } else lines.push({ top: q.top, l: q.left, r: q.right }); });
      lines.sort((a, b) => a.top - b.top);
      const fsz = parseFloat(cs.fontSize), t = txt(el.textContent);
      if (lines.length >= 2) { const last = lines[lines.length - 1]; if (last.r - last.l < fsz * 2.3) row.orphans.push('…' + t.slice(-14)); }
      const wmax = Math.max(...lines.map(l => l.r - l.l)); if (lines.length >= 3 && wmax / fsz > MAXC) row.longs.push(Math.round(wmax / fsz) + ' 字/行 ' + t.slice(0, 12));
    }
    if (row.minFont !== null && row.minFont < o.minFont) push('字号低于下限 ' + o.minFont + 'px', 'warn', row.minFont + 'px「' + row.minFontText + '」', null);
    if (row.slack !== null && row.slack > o.maxSlack && c !== s) push('底部留白超 ' + o.maxSlack + 'px', 'warn', '余量 ' + row.slack + 'px：先放大字号 / 行距，再考虑补内容', row.slack);
    for (const x of row.orphans) push('孤字', 'warn', x, null);
    return row;
  });
}

(async () => {
  const root = path.dirname(SRC), srv = await serve(root);
  const url = `http://127.0.0.1:${srv.address().port}/${encodeURIComponent(path.basename(SRC))}`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push('JS 错误：' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console.error：' + m.text()); });
  page.on('requestfailed', r => errors.push('资源加载失败：' + r.url().slice(0, 120)));
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.waitForTimeout(opt.settle);

  /* 1) 屏幕媒体：讲稿不得可见（可见就会被投屏观众看到） */
  const notesLeak = await page.evaluate(sel => {
    const all = [...document.querySelectorAll(sel + ' aside.notes, ' + sel + ' .notes')];
    return { total: all.length, visible: all.filter(a => getComputedStyle(a).display !== 'none').length };
  }, opt.slide);

  /* 2) 打印媒体：纵向排列后逐页测量 */
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(300);
  const rows = await page.evaluate(scanDeck, { slide: opt.slide, content: opt.content, title: opt.title, footer: opt.footer, tol: opt.tolerance, minFont: opt.minFont, maxSlack: opt.maxSlack, extra: opt.extra });

  /* 3) 截图（打印布局下每页一张）+ 总览拼图 */
  if (opt.shots) {
    const dir = path.resolve(opt.shots);
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir)) if (/^p\d\d\.png$/.test(f) || f === 'sheet.png') fs.unlinkSync(path.join(dir, f));   /* 清掉上一轮的截图，页数变了不留旧图 */
    const els = await page.$$(opt.slide); const files = [];
    for (const el of els) {
      if (!(await el.evaluate(e => !e.hidden && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden'))) continue;
      const f = path.join(dir, 'p' + String(files.length + 1).padStart(2, '0') + '.png');
      await el.screenshot({ path: f }); files.push(f);
    }
    if (files.length) {
      const cols = Math.max(1, opt.sheetCols), W = 320, H = 180, pad = 8;
      const ssrv = await serve(dir), base = `http://127.0.0.1:${ssrv.address().port}/`;
      const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#dcdad6;font:11px Menlo,Consolas,monospace;color:#444">` +
        `<div style="display:grid;grid-template-columns:repeat(${cols},${W}px);gap:${pad}px;padding:${pad}px;width:max-content">` +
        files.map((f, i) => `<figure style="margin:0"><img src="${base}${encodeURIComponent(path.basename(f))}" style="display:block;width:${W}px;height:${H}px;outline:1px solid #999"><figcaption style="padding:2px 0 0">p${String(i + 1).padStart(2, '0')}</figcaption></figure>`).join('') + '</div></body>';
      const sp = await browser.newPage({ viewport: { width: cols * (W + pad) + pad, height: 600 }, deviceScaleFactor: 1 });
      await sp.setContent(html, { waitUntil: 'load' });
      await sp.screenshot({ path: path.join(dir, 'sheet.png'), fullPage: true });
      await sp.close(); ssrv.close();
    }
  }

  /* 4) PDF：整本或分段（CDP page.pdf()；不要用 chrome --print-to-pdf，几十页含大量 SVG 时会 Printing failed） */
  let pdfPages = null, pdfSize = '';
  if (opt.pdf) {
    const out = path.resolve(opt.pdf);
    const printOnce = async (file) => page.pdf({ path: file, preferCSSPageSize: true, printBackground: true });
    if (opt.chunk > 0 && rows.length > opt.chunk) {
      const work = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-pdf-')), parts = [];
      for (let k = 0; k < rows.length; k += opt.chunk) {
        const lo = k, hi = Math.min(rows.length, k + opt.chunk);
        await page.evaluate(({ sel, lo, hi }) => {
          const vis = el => !el.hidden && getComputedStyle(el).display !== 'none';
          const slides = [...document.querySelectorAll(sel)].filter(vis);
          slides.forEach((s, i) => { if (i < lo || i >= hi) { s.setAttribute('data-chunk-hidden', '1'); s.style.display = 'none'; } });
        }, { sel: opt.slide, lo, hi });
        const part = path.join(work, 'part' + String(parts.length).padStart(2, '0') + '.pdf');
        await printOnce(part); parts.push(part);
        await page.evaluate(() => document.querySelectorAll('[data-chunk-hidden]').forEach(s => { s.style.display = ''; s.removeAttribute('data-chunk-hidden'); }));
      }
      if (has('pdfunite')) { execFileSync('pdfunite', [...parts, out]); fs.rmSync(work, { recursive: true, force: true }); }
      else { console.error('未找到 pdfunite：分段 PDF 保留在 ' + work + '，请自行合并'); }
    } else await printOnce(out);
    if (fs.existsSync(out)) {
      if (has('pdfinfo')) {
        const info = execFileSync('pdfinfo', [out]).toString();
        pdfPages = +(/Pages:\s+(\d+)/.exec(info) || [])[1];
        pdfSize = ((/Page size:\s+([^\n]+)/.exec(info) || [])[1] || '').trim();
      } else {
        pdfPages = (fs.readFileSync(out, 'latin1').match(/\/Type\s*\/Page(?!s)/g) || []).length;   /* 无 pdfinfo 时的近似计数 */
      }
    }
  }

  await browser.close(); srv.close();

  /* 5) 汇报 */
  const tol = opt.tolerance;
  const isBad = r => r.overflowY > tol || r.overflowX > tol || r.bleedBottom > tol || r.bleedRight > tol || r.issues.some(x => x.level === 'fail');
  const isWarn = r => r.titleLines > 1 || !r.hasNotes || r.empty || r.issues.some(x => x.level === 'warn');
  const bad = rows.filter(isBad), warn = rows.filter(r => !isBad(r) && isWarn(r));
  const result = { file: SRC, pages: rows.length, notesTotal: notesLeak.total, notesVisibleOnScreen: notesLeak.visible, pdfPages, pdfSize, errors, options: opt, rows };
  const fail = bad.length > 0 || notesLeak.visible > 0 || (pdfPages !== null && pdfPages !== rows.length);
  if (opt.json) { console.log(JSON.stringify(result, null, 2)); }
  else {
    const pad = (v, n) => String(v == null ? '-' : v).padStart(n);
    console.log(`\n${path.basename(SRC)} · 可见页 ${rows.length}` + (pdfPages !== null ? ` · PDF ${pdfPages} 页（${pdfSize}）` : ''));
    console.log('  页  溢出Y 溢出X 出界↓ 出界→ 标题行 讲稿 ' + (opt.extra ? '压盖 SVG 出盒 字号↓  余量 ' : '') + '标题');
    for (const r of rows) {
      const flag = isBad(r) ? '✗' : (isWarn(r) ? '!' : ' ');
      const extra = opt.extra ? `${pad(r.overlap, 4)} ${pad(r.svg, 3)} ${pad(r.box, 4)} ${pad(r.minFont, 5)} ${pad(r.slack, 5)} ` : '';
      console.log(`${flag}${pad(r.page, 3)}  ${pad(r.overflowY, 5)} ${pad(r.overflowX, 5)} ${pad(r.bleedBottom, 5)} ${pad(r.bleedRight, 5)} ${pad(r.titleLines, 6)}  ${r.hasNotes ? '有' : '无'}  ${extra}${r.title}${r.empty ? '  [空页?]' : ''}${r.bleedEl && r.bleedBottom > tol ? '  ← ' + r.bleedEl : ''}`);
    }
    const details = [];
    for (const r of rows) for (const x of r.issues) details.push(`  p${String(r.page).padStart(2, '0')} ${x.level === 'fail' ? '✗' : '!'} ${x.kind.padEnd(10)} ${x.px == null ? '' : x.px + x.unit}  ${x.text}`);
    if (details.length) { console.log('\n明细（✗ 失败 / ! 提示）：'); details.slice(0, 80).forEach(d => console.log(d)); if (details.length > 80) console.log(`  … 共 ${details.length} 条，--json 看全部`); }
    if (opt.audit && opt.extra) {
      console.log('\n体检：');
      for (const r of rows) {
        const tot = Object.values(r.fontHist).reduce((a, b) => a + b, 0) || 1;
        const hist = Object.entries(r.fontHist).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k}px ${Math.round(v * 100 / tot)}%`).join(' · ');
        console.log(`  p${String(r.page).padStart(2, '0')} 最小 ${pad(r.minFont, 5)}px「${r.minFontText}」 顶空 ${pad(r.topGap, 3)} 余量 ${pad(r.slack, 4)}  字号分布 ${hist}`);
        for (const x of r.orphans) console.log('       孤字 ' + x);
        for (const x of r.longs) console.log('       长行 ' + x);
      }
      const lo = rows.map(r => r.minFont).filter(v => v !== null); if (lo.length) console.log(`  全册最小字号 ${Math.min(...lo)}px`);
    }
    console.log(`\n失败页：${bad.length}（容差 ${tol}px）；提示页：${warn.length}（标题多行 / 无讲稿 / 空页 / 字号 / 留白 / 孤字 / SVG 贴框）`);
    console.log(`讲稿：共 ${notesLeak.total} 段，屏幕模式可见 ${notesLeak.visible} 段` + (notesLeak.visible ? '  ✗ 讲稿会被观众看到' : ''));
    if (pdfPages !== null) console.log(`PDF 页数 ${pdfPages} ${pdfPages === rows.length ? '= 可见页数 ✓' : '≠ 可见页数 ' + rows.length + ' ✗（多出的通常是空白页或外壳元素）'}`);
    if (opt.shots) console.log(`截图：${path.resolve(opt.shots)}（pNN.png + sheet.png 总览）`);
    if (errors.length) { console.log('\n页面错误：'); errors.slice(0, 10).forEach(e => console.log('  - ' + e)); }
    console.log(fail ? '\n结论：✗ 未通过' : '\n结论：✓ 通过');
  }
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
