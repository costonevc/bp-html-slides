#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""revise_deck.py · 定稿之后的修订脚本骨架：在上一版 HTML 上做「断言式替换」

定稿发出后不再回到生成器大改，而是每轮写一个修订脚本（rev01_20261215.py、rev02_…），
在上一版定稿 HTML 上做替换。每条旧文必须在指定页恰好出现一次，否则脚本报错停下——
改动可追溯、不会误伤别处，也不会把两处同名文字一起改掉。

    import sys; sys.path.insert(0, "<skill 目录>/scripts")
    from revise_deck import Revision

    r = Revision("deck-定稿-20261201.html", expect_pages=16)      # 先锁定页数（按全部 <section> 顺序，含隐藏页）
    r.rep(6, [("产品规模", "基金规模"), ("截至 2026 年 6 月", "截至 2026 年 9 月")])
    r.insert_after(8, NEW_SECTION_HTML)                            # 新增一页
    r.hide(12)                                                      # 临时下线第 12 页（加 hidden，不删）
    r.forbid(["意向书", "待签署", "待补", "TODO"])                   # 泄漏词 / 状态词：去标签后全文不得出现
    r.write("deck-定稿-20261215.html")                              # 不覆盖底稿；同一天第二版加 -v2

写完运行，再跑 node check-deck.js <新文件> --pdf <新文件>.pdf。
修订脚本报 AssertionError 时：拿报错里的旧文去底稿里搜，把旧文写长到唯一；泄漏检查拦下正常文字时，把词表写得更具体，不要删掉检查。
"""
import datetime, html, pathlib, re

_OPEN = re.compile(r"^<section\b([^>]*)>")


class Revision:
    def __init__(self, src, expect_pages=None):
        self.src = pathlib.Path(src)
        s = self.src.read_text(encoding="utf-8")
        # script / style / 注释里出现的 "<section" 不是页（starter 的 CSS 注释里就有一处）
        prot = [(m.start(), m.end()) for m in re.finditer(r"<(script|style)\b[^>]*>.*?</\1>|<!--.*?-->", s, flags=re.S)]
        starts = [m.start() for m in re.finditer(r"<section\b", s) if not any(a <= m.start() < b for a, b in prot)]
        if not starts:
            raise ValueError(f"{src} 里没有 <section>")
        self.head = s[:starts[0]]
        secs = [s[a:b] for a, b in zip(starts, starts[1:] + [len(s)])]
        last = secs[-1]
        k = last.rfind("</section>") + len("</section>")
        self.tail, secs[-1] = last[k:], last[:k]
        self.secs = secs
        self.log = []
        if expect_pages is not None and len(secs) != expect_pages:
            raise AssertionError(f"页数 {len(secs)} ≠ 预期 {expect_pages}（页号按全部 <section> 顺序算，含隐藏页）")

    @property
    def pages(self):
        return len(self.secs)

    def rep(self, i, pairs):
        """第 i 页（1 起算）内替换：每条旧文必须恰好出现一次"""
        x = self.secs[i - 1]
        for a, b in pairs:
            n = x.count(a)
            if n != 1:
                raise AssertionError(f"第 {i} 页：旧文出现 {n} 次（须恰好 1 次）：{a[:70]!r}")
            x = x.replace(a, b)
            self.log.append(f"p{i}: {a[:30]!r} → {b[:30]!r}")
        self.secs[i - 1] = x

    def rep_all(self, a, b, expect):
        """全文替换（用于口径词统一），必须说明预期出现几次"""
        n = sum(x.count(a) for x in self.secs)
        if n != expect:
            raise AssertionError(f"全文旧文出现 {n} 次，预期 {expect} 次：{a[:70]!r}")
        self.secs = [x.replace(a, b) for x in self.secs]
        self.log.append(f"all({n}): {a[:30]!r} → {b[:30]!r}")

    def insert_after(self, i, section_html):
        """在第 i 页之后插入一页（i=0 表示插在最前）"""
        if not section_html.lstrip().startswith("<section"):
            raise ValueError("新页必须以 <section 开头")
        self.secs.insert(i, section_html.strip() + "\n\n")
        self.log.append(f"insert after p{i}")

    def remove(self, i):
        """删一页。更推荐 hide()：删掉的页找不回来，隐藏的页随时能恢复"""
        self.log.append(f"remove p{i}")
        del self.secs[i - 1]

    def _set_hidden(self, i, on):
        m = _OPEN.match(self.secs[i - 1])
        if not m:
            raise AssertionError(f"第 {i} 页开头不是 <section …>")
        attrs = re.sub(r"\s+hidden(=\"[^\"]*\")?", "", m.group(1))
        if on:
            attrs += " hidden"
        self.secs[i - 1] = f"<section{attrs}>" + self.secs[i - 1][m.end():]
        self.log.append(f"{'hide' if on else 'unhide'} p{i}")

    def hide(self, i):
        self._set_hidden(i, True)

    def unhide(self, i):
        self._set_hidden(i, False)

    def text(self):
        """去掉 script / style 与标签后的全文（含讲稿：文件外发时讲稿同样会泄漏）"""
        t = re.sub(r"<(script|style)\b[^>]*>.*?</\1>", " ", self.head + "".join(self.secs), flags=re.S)
        return html.unescape(re.sub(r"<[^>]+>", " ", t))

    def forbid(self, words):
        t = self.text()
        bad = [w for w in words if w in t]
        if bad:
            raise AssertionError("出现了不得出现的字样：" + "、".join(bad))

    def write(self, out):
        out = pathlib.Path(out)
        if out.resolve() == self.src.resolve():
            raise AssertionError("不覆盖底稿：输出用新文件名（…-定稿-YYYYMMDD.html）")
        if out.exists():
            raise FileExistsError(f"{out} 已存在；同一天第二版加 -v2，旧文件不覆盖")
        doc = self.head + "".join(self.secs) + self.tail
        doc = re.sub(r"\n?<!-- BUILD-STAMP: [0-9a-f]+ -->\n?", "\n", doc)        # 已与生成器脱钩，去掉生成器的戳
        doc = re.sub(r"\n?<!-- REVISED-FROM: [^>]* -->\n?", "\n", doc)
        doc = doc.rstrip("\n") + f"\n<!-- REVISED-FROM: {self.src.name} · {datetime.date.today():%Y-%m-%d} · {len(self.log)} 处改动 -->\n"
        out.write_text(doc, encoding="utf-8")
        print(f"wrote {out}  {self.pages} 个 section，{len(self.log)} 处改动：")
        for line in self.log:
            print("  ·", line)
        return out


if __name__ == "__main__":
    print(__doc__)
