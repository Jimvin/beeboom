#!/usr/bin/env python3
"""Turn assets/*.txt into the binary blobs that src/beeboom.6502 INCBINs."""
import math, os
from collections import deque
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, 'build')
os.makedirs(out, exist_ok=True)

def sections(name):
    res, cur = {}, None
    for line in open(os.path.join(root, 'assets', name)):
        line = line.rstrip('\n')
        if line.startswith(';') or not line: continue
        if line.startswith('= '):
            cur = res[line[2:]] = []
        else: cur.append(line)
    return res

def px(l, r):
    """Two MODE 2 pixels to one screen byte."""
    b = 0
    for i in range(4):
        b |= ((l >> i) & 1) << (2*i + 1) | ((r >> i) & 1) << (2*i)
    return b
COL = {'.': 0, 'k': 8, 'r': 1, 'g': 2, 'y': 3, 'b': 4, 'm': 5, 'c': 6, 'w': 7}

# --- sprites: 8 byte-columns, each stored top to bottom, 32 bytes a column.
# Half frames share a page: rows 0-15 are the first, 16-31 the second.
spr = sections('sprites.txt')
for n, rows in spr.items():
    assert len(rows) in (16, 32) and all(len(r) == 16 for r in rows), (n, len(rows), [len(r) for r in rows])
def frame(rows):
    return bytes(px(COL[rows[y][2*c]], COL[rows[y][2*c+1]]) for c in range(8) for y in range(32))
def w(name, data): open(os.path.join(out, name), 'wb').write(data)
w('sp_imp.bin', b''.join(frame(spr[n]) for n in ('imp1', 'imp2', 'imp3')) + frame(spr['impdead'] + spr['medkit']))
w('sp_mar.bin', b''.join(frame(spr[n]) for n in ('mar1', 'mar2', 'mar3')) + frame(spr['mardead'] + spr['medkit']))
w('sp_misc.bin', frame(spr['ammo'] + spr['gun']))
# The muzzle flash is half a page, in eight strips of 16 bytes with 16 between:
# exactly room for eight messages, a set for each kind of game.
def flash(msgs):
    page = bytearray(frame(spr['flash'] + ['.'*16]*16))
    for i, m in enumerate(msgs):
        assert len(m) == 16, m
        page[i*32 + 16:i*32 + 32] = m.encode('ascii')
    return bytes(page)
w('fl_sp.bin', flash(["HEALTH AMMO IMPS", "   GET READY!   ", "DEAD: PRESS FIRE",
                      " LEVEL COMPLETE!", "  YOU ESCAPED!  ",
                      "IMPS KILLED     ", "IMPS LEFT       ", "DAMAGE TAKEN    "]))
w('fl_dm.bin', flash(["HEALTH AMMO FRAG", "YOU FRAGGED     ", "FRAGGED BY      ",
                      "STATION     WINS", "*** YOU  WIN ***", "STATION     JOIN",
                      "STATION     LEFT", "STATION         "]))

# --- wall textures: 16 byte-columns (32 pixels) by 16 rows
K, R, G, Y, B, M, C, W = range(8)
def brick(x, y):
    row = y // 4
    if y % 4 == 3: return K
    if (x + (8 if row & 1 else 0)) % 16 == 0: return K
    if y % 4 == 0 and (x*7 + row*5) % 11 < 3: return Y
    return R
def tech(x, y):
    if y in (0, 15) or x in (0, 16): return K
    if x % 16 in (1,) or y == 1: return C
    if y in (6, 9) : return K
    if y in (7, 8): return W if (x // 2) % 4 == 1 else B
    if x % 16 in (4, 12) and y in (3, 12): return W
    return B if (x + y) & 1 or x % 16 > 12 else C if y < 6 else B
def door(x, y):
    if x in (0, 31) or y == 0: return K
    if x in (15, 16): return K
    if y in (1, 2, 13, 14): return Y if ((x + y*2) // 4) & 1 else K
    if y in (3, 12): return K
    if 6 <= y <= 9 and x in (12, 13, 18, 19): return R
    return W if (x + y) & 1 else C
FONT = {'E': ("1111","1000","1110","1000","1111"), 'X': ("1001","0110","0110","0110","1001"),
        'I': ("1110","0100","0100","0100","1110"), 'T': ("1111","0110","0110","0110","0110")}
def exitw(x, y):
    if x in (0, 31) or y in (0, 15): return K
    if x in (1, 30) or y in (1, 14): return Y
    if 3 <= y <= 7:
        i = x - 6
        if 0 <= i < 20 and i % 5 < 4 and FONT['EXIT'[i//5]][y-3][i % 5] == '1': return W
        return R
    if 9 <= y <= 13 and 12 <= x <= 19: return W if y < 11 and 14 <= x <= 17 else K
    return G if (x + y) & 1 else K
def texture(f, dark):
    o = bytearray(256)
    for c in range(16):
        for y in range(16):
            l, r = f(2*c, y), f(2*c+1, y)
            if dark:
                if y & 1: l = K
                else: r = K
            # rows are stored outwards from the horizon in both halves
            o[c*16 + (7 - y if y < 8 else y)] = px(l, r)
    return bytes(o)
T = (brick, tech, door, exitw)
w('textures.bin', b''.join(texture(f, 0) for f in T) + b''.join(texture(f, 1) for f in T[:2]))

# --- levels: 256 bytes of 2-bit cells, then objects (x+type*32, y), 0 ends
IMP, MED, AMMO, START, DOOR, EXIT = 1, 2, 3, 4, 5, 6
LEVSIZE = 364                   # also in src/defs.6502
blobs, names = [], []
for name, rows in sections('levels.txt').items():
    rows = [r.replace(' ', '.') for r in rows]
    assert len(rows) == 32 and all(len(r) == 32 for r in rows), (name, len(rows), [(i, len(r)) for i, r in enumerate(rows) if len(r) != 32])
    assert all(rows[0][i] != '.' and rows[31][i] != '.' and rows[i][0] != '.' and rows[i][31] != '.' for i in range(32))
    cells = bytearray(256); obj = []
    cnt = dict.fromkeys('PMHADX', 0)
    for y in range(32):
        for x in range(32):
            ch = rows[y][x]
            v = {'#': 1, '%': 2, 'D': 3, 'X': 3}.get(ch, 0)
            cells[(y*32 + x) // 4] |= v << (2*(x % 4))
            t = {'P': START, 'M': IMP, 'H': MED, 'A': AMMO, 'D': DOOR, 'X': EXIT}.get(ch)
            if t: cnt[ch] += 1; obj.append((x | t << 5, y))
    assert cnt['M'] <= 12 and cnt['H'] + cnt['A'] <= 16 and cnt['P'] <= 8 and cnt['D'] <= 28, (name, cnt)
    # everything reachable?
    sx, sy = next((x, y) for y in range(32) for x in range(32) if rows[y][x] == 'P')
    seen, q = {(sx, sy)}, deque([(sx, sy)])
    while q:
        x, y = q.popleft()
        for a, b in ((x+1, y), (x-1, y), (x, y+1), (x, y-1)):
            if (a, b) not in seen and rows[b][a] not in '#%':
                seen.add((a, b))
                if rows[b][a] != 'X': q.append((a, b))
    lost = [(x, y, rows[y][x]) for y in range(32) for x in range(32) if rows[y][x] in 'PMHAX' and (x, y) not in seen]
    assert not lost, (name, 'unreachable', lost)
    data = bytes(cells) + b''.join(bytes(o) for o in obj) + b'\0'
    assert len(data) <= LEVSIZE, (name, len(data))
    print(f"{name:24s} {cnt} {len(data)} bytes")
    blobs.append(data.ljust(LEVSIZE, b'\0'))
w('lev_sp.bin', b''.join(blobs[:3])); w('lev_dm.bin', b''.join(blobs[3:]))

# (bytes 0-31 of the fourth table are variables; 255 in 23-25 makes the
# status bar draw all its numbers.)
# --- lookup tables, copied into low memory by the overlay
F = lambda x: x*x // 4
sq = [F(x) for x in range(-256, 512)]
w('t_sqlo.bin', bytes(v & 255 for v in sq)); w('t_sqhi.bin', bytes(v >> 8 for v in sq))
rec = [min(0x7FFF, 65536 // x if x else 0xFFFF) for x in range(256)]
HALF = 26
CLOSE = (32, 38, 46, 58, 76, 110)               # wall heights beyond the view's 26 rows
def level(t):                                   # t: ray distance in 1/256 cells
    hh = 51.92 * 256 / t
    if hh < 29: return max(1, min(HALF, round(hh)))
    return HALF + 1 + min(range(6), key=lambda i: abs(CLOSE[i] - hh))
w('t_rec.bin', bytes(v & 255 for v in rec) + bytes(v >> 8 for v in rec)
   + bytes(level(4*i + 2) for i in range(256)) + bytes(level(32*i + 16) if i >= 32 else 255 if 23 <= i <= 25 else 0 for i in range(256)))
vt = b''.join(bytes(min(7, int((k + .5) * 8 / hh)) for k in range(min(hh, HALF))) for hh in (*range(1, HALF+1), *CLOSE))
assert len(vt) == 507
# a quarter wave of sine fits after it
w('t_vtab.bin', vt + bytes(int(255*math.sin(a*math.pi/128) + .5) for a in range(65)))
