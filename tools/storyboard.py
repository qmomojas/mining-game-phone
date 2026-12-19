"""產生手勢分鏡草稿（docs/motion/*.svg 和 docs/motion/index.html）。
    python3 tools/storyboard.py
每個手勢一張卡：4 格關鍵動作（側面火柴人拿手機）、節奏條、感測特徵、遊戲裡要發生的事、節奏要點。外觀由美術設計，卡片只規定動作和時機。
這是草稿：之後以真人示範影片校正，再更新 GESTURES 裡的角度和時間。
"""
import math, os, html

OUT = os.path.join(os.path.dirname(__file__), '..', 'docs', 'motion')
CY, MG, AM, INK, MUT, BG, PANEL = '#3ef2d0', '#ff4fd8', '#ffb347', '#e8f6ff', '#8fa6c4', '#070b18', '#0f1730'

# 關鍵影格：(上臂角度, 前臂相對角度, 手機相對前臂角度, 說明)；角度以度計，0 = 水平朝右（朝螢幕），正值往上
GESTURES = [
  dict(id='swing-down', name='揮鎬（往下劈）', game='挖礦：大範圍挖開岩壁', status='第一版已實作',
       frames=[(-70, 10, 0, '握好・手機當鎬柄'), (110, 40, 20, '舉高過肩'), (20, -30, -20, '用力往下劈'), (-60, 10, -10, '收回')],
       ms=[0, 250, 330, 600], sensor='角速度峰值 ≥ 260°/s（繞手機 x 軸，往下翻）＋ 線性加速度峰值 ≥ 13 m/s²，兩者在 260 ms 內一起出現',
       screen='礦鎬舉起 → 往下劈 → 命中挖開岩石；畫面和手機都有打擊回饋', art='時機：舉起約 0.15 s、劈下約 0.12 s、命中定格 2 影格、回彈約 0.2 s。命中瞬間要有明顯回饋，怎麼呈現由美術設計。'),
  dict(id='swing-side', name='橫揮', game='挖礦：橫向掃開、挖寬坑道', status='第一版已實作',
       frames=[(-70, 10, 0, '握好'), (10, 80, 60, '往外側拉開'), (10, -60, -40, '橫向揮過'), (-60, 10, -10, '收回')],
       ms=[0, 220, 300, 560], sensor='角速度峰值 ≥ 260°/s（繞手機 y/z 軸）＋ 加速度 ≥ 13 m/s²',
       screen='礦鎬橫向掃過，挖出一道寬的缺口', art='時機：拉開約 0.2 s、掃過約 0.08 s。挖出的坑會比往下劈的更寬、更矮。'),
  dict(id='jab', name='鑿（直直戳）', game='挖礦：範圍小、力道集中，挖礦藏和細修', status='第一版已實作',
       frames=[(-20, 40, 0, '手收在胸前'), (-5, 5, 0, '往螢幕直直戳出'), (-20, 40, 0, '收回'), (-20, 40, 0, '可連戳')],
       ms=[0, 120, 260, 300], sensor='線性加速度峰值 ≥ 12 m/s²，但角速度 < 170°/s（不是揮，是推）',
       screen='鎬尖往前一戳，挖出小而深的洞；靠近礦藏時要有提示', art='時機：前刺約 0.1 s、回收約 0.2 s，可以連戳。'),
  dict(id='cut', name='切割輪廓（打造 1）', game='打造：手機當鋼胚，貼著砂輪沿目標輪廓切出刀形', status='下一階段',
       frames=[(-20, 40, 0, '手機平拿＝拿著鋼胚'), (-20, 40, -25, '往下傾＝送進砂輪'), (-20, 40, 15, '沿輪廓慢慢轉'), (-20, 40, 0, '離開砂輪')],
       ms=[0, 800, 2400, 3200], sensor='用手機傾斜角（陀螺儀方向）換算鋼胚在螢幕上的位置：送進多深、沿哪條線走；手抖（高頻角速度）和速度忽快忽慢都會讓切線歪掉',
       screen='砂輪磨過的地方被切掉並噴火花；切太深就永久缺一塊（例如刀尖沒了），影響品質和之後的爆炸率', art='時機：一段輪廓 2–4 s，越慢越準。很難切到完美。'),
  dict(id='edge', name='開刃研磨（打造 2）', game='打造：把刀刃壓在磨輪上來回研磨', status='下一階段',
       frames=[(-30, 20, 0, '雙手穩住手機'), (-30, 20, -15, '往前壓＝貼上磨輪'), (-30, 20, -15, '沿刀刃慢慢掃過'), (-30, 20, 0, '抬起散熱')],
       ms=[0, 500, 2500, 3000], sensor='往前傾的角度＝壓力，左右傾＝沿刀刃移動；壓太久會過熱',
       screen='要磨掉的部分逐漸磨掉、刀刃變亮；過熱會出現裂紋，增加爆炸率', art='時機：每段 2 s 左右，中間要抬起散熱。'),
  dict(id='hammer', name='錘擊附魔（打造 3）', game='打造：每一錘隨機加一個屬性，越敲越值錢，也越可能爆炸', status='下一階段',
       frames=[(60, 30, 10, '舉錘'), (0, -20, -10, '敲下'), (40, 20, 0, '看結果'), (0, -20, -10, '再賭一錘，或收手')],
       ms=[0, 180, 600, 900], sensor='往下的錘擊（跟揮鎬同一套辨識，幅度較小）；敲得準、力道對，好屬性的機率才高',
       screen='每一錘都要花金幣和礦。屬性由伺服器隨機決定，品質逐級晉升。品質越高，下一錘失敗率越高；失敗時整把武器爆炸，材料全沒。可以隨時收手去淬火保住', art='時機：一錘一個結果，結果出來前要有短暫停頓製造緊張感。'),
  dict(id='quench', name='淬火定型（打造 4）', game='打造：把武器浸入冷卻液，鎖定屬性', status='下一階段',
       frames=[(0, 0, 0, '手機像夾著武器'), (0, 0, 90, '手腕翻轉 90°'), (-50, -10, 90, '往下壓'), (-50, -10, 90, '停住 1 秒')],
       ms=[0, 300, 600, 1600], sensor='先有繞 y 軸約 90° 的翻轉，接著往下的加速度，最後靜止 ≥ 1 s',
       screen='武器浸入冷卻液、定型完成，屬性鎖定，不會再爆炸', art='時機：翻轉約 0.3 s、下壓約 0.3 s、停住 1 s。這一刻是打造的收尾。'),
]

def arm(x0, y0, a1, a2, a3, L1=34, L2=30):
    r = math.radians
    ex, ey = x0 + L1 * math.cos(r(a1)), y0 - L1 * math.sin(r(a1))
    hx, hy = ex + L2 * math.cos(r(a1 + a2)), ey - L2 * math.sin(r(a1 + a2))
    return (ex, ey), (hx, hy), a1 + a2 + a3

def frame_svg(x, y, f, i, ms, g):
    a1, a2, a3, label = f
    sx, sy = x + 62, y + 62
    (ex, ey), (hx, hy), pa = arm(sx, sy, a1, a2, a3)
    out = [f'<rect x="{x}" y="{y}" width="150" height="188" rx="12" fill="{PANEL}" stroke="#1f2b50"/>',
           f'<text x="{x+10}" y="{y+18}" fill="{CY}" font-size="12" font-weight="700">{i+1}</text>',
           f'<text x="{x+140}" y="{y+18}" fill="{MUT}" font-size="11" text-anchor="end">{ms} ms</text>',
           # 螢幕（右邊）
           f'<rect x="{x+128}" y="{y+40}" width="8" height="50" rx="2" fill="#1d2a52"/><text x="{x+132}" y="{y+102}" fill="{MUT}" font-size="9" text-anchor="middle">螢幕</text>',
           # 身體
           f'<circle cx="{sx-4}" cy="{sy-24}" r="11" fill="none" stroke="{INK}" stroke-width="2.5"/>',
           f'<line x1="{sx-4}" y1="{sy-12}" x2="{sx-8}" y2="{sy+52}" stroke="{INK}" stroke-width="3" stroke-linecap="round"/>',
           f'<line x1="{sx-8}" y1="{sy+52}" x2="{sx-20}" y2="{sy+100}" stroke="{INK}" stroke-width="3" stroke-linecap="round"/>',
           f'<line x1="{sx-8}" y1="{sy+52}" x2="{sx+6}" y2="{sy+100}" stroke="{INK}" stroke-width="3" stroke-linecap="round"/>',
           f'<polyline points="{sx},{sy} {ex:.1f},{ey:.1f} {hx:.1f},{hy:.1f}" fill="none" stroke="{INK}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
           # 手機（發光長方形，沿手機角度）
           f'<g transform="translate({hx:.1f},{hy:.1f}) rotate({-pa:.1f})"><rect x="-4" y="-6" width="30" height="12" rx="3" fill="{CY}" opacity=".9"/><rect x="18" y="-4" width="5" height="8" rx="1" fill="{BG}"/></g>',
           f'<text x="{x+75}" y="{y+178}" fill="{INK}" font-size="12" text-anchor="middle">{html.escape(label)}</text>']
    # 動作箭頭（往下一格的手位置）
    return out, (hx, hy)

def card(g):
    W, H = 720, 470
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" font-family="Noto Sans TC, sans-serif">',
           f'<rect width="{W}" height="{H}" rx="18" fill="{BG}"/>',
           f'<text x="24" y="38" fill="{INK}" font-size="22" font-weight="800">{html.escape(g["name"])}</text>',
           f'<text x="24" y="60" fill="{MUT}" font-size="13">{html.escape(g["game"])}</text>',
           f'<rect x="{W-140}" y="22" width="116" height="26" rx="13" fill="none" stroke="{CY if "已" in g["status"] else MG}"/>',
           f'<text x="{W-82}" y="40" fill="{CY if "已" in g["status"] else MG}" font-size="12" text-anchor="middle">{g["status"]}</text>']
    hands = []
    for i, f in enumerate(g['frames']):
        x = 24 + i * 170
        parts, h = frame_svg(x, 76, f, i, g['ms'][i], g); out += parts; hands.append(h)
        if i < 3: out.append(f'<text x="{x+160}" y="{76+94}" fill="{MG}" font-size="18" text-anchor="middle">›</text>')
    # 手的軌跡（虛線，畫在各格的相對位置上看起來像動作流向）
    # 節奏條
    total = g['ms'][-1] or 1
    out.append(f'<line x1="24" y1="292" x2="{W-24}" y2="292" stroke="#1f2b50" stroke-width="6" stroke-linecap="round"/>')
    for i, m in enumerate(g['ms']):
        px = 24 + (W - 48) * m / total
        out.append(f'<circle cx="{px:.1f}" cy="292" r="7" fill="{CY if i != 2 else AM}"/><text x="{px:.1f}" y="314" fill="{MUT}" font-size="11" text-anchor="{"start" if i == 0 else "end" if i == len(g["ms"]) - 1 else "middle"}">{i+1}・{m} ms</text>')
    rows = [('感測判定', g['sensor']), ('遊戲裡發生', g['screen']), ('節奏要點', g['art'])]
    y = 344
    for k, v in rows:
        out.append(f'<text x="24" y="{y}" fill="{CY}" font-size="12" font-weight="700">{k}</text>')
        # 簡單換行：每 44 個字一行
        for j in range(0, len(v), 46):
            out.append(f'<text x="104" y="{y}" fill="{INK}" font-size="12.5">{html.escape(v[j:j+46])}</text>'); y += 18
        y += 8
    out.append('</svg>')
    return '\n'.join(out)

def main():
    os.makedirs(OUT, exist_ok=True)
    for g in GESTURES:
        open(os.path.join(OUT, g['id'] + '.svg'), 'w').write(card(g))
    cards = '\n'.join(f'<section><img src="{g["id"]}.svg" alt="{html.escape(g["name"])}"></section>' for g in GESTURES)
    open(os.path.join(OUT, 'index.html'), 'w').write(f'''<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>手勢分鏡草稿</title><style>body{{margin:0;background:#02040a;color:#e8f6ff;font-family:"Noto Sans TC",sans-serif;padding:24px}}h1{{font-size:24px;margin:0 0 6px}}p{{color:#8fa6c4;margin:0 0 20px;max-width:720px;line-height:1.6}}section{{margin:0 0 22px}}img{{width:100%;max-width:720px;display:block;border-radius:18px}}</style></head>
<body><h1>手勢分鏡草稿</h1><p>手機當礦鎬：每個手勢一張卡，內容是 4 格關鍵動作（側面、玩家面向右邊的螢幕）、節奏、感測判定和遊戲裡要發生的事。卡片只規定動作和時機，畫面長什麼樣子由美術設計。這是草稿，之後用真人示範影片校正。</p>
{cards}</body></html>''')
    print('wrote', len(GESTURES), 'cards to', os.path.normpath(OUT))

if __name__ == '__main__':
    main()
