"""Minimal Sponge .schem reader: returns size and a lookup of block names."""
import gzip
import struct


def load(path):
    b = gzip.open(path).read()
    pos = 0

    def rd(f):
        nonlocal pos
        n = struct.calcsize('>' + f)
        v = struct.unpack('>' + f, b[pos:pos + n])[0]
        pos += n
        return v

    def text():
        nonlocal pos
        n = rd('H')
        v = b[pos:pos + n].decode('utf8', 'replace')
        pos += n
        return v

    def value(t):
        nonlocal pos
        if t in (1, 2, 3, 4, 5, 6):
            return rd(' bhiqfd'[t])
        if t == 7:
            n = rd('i')
            v = b[pos:pos + n]
            pos += n
            return v
        if t == 8:
            return text()
        if t == 9:
            et, n = rd('b'), rd('i')
            return [value(et) for _ in range(n)]
        if t == 10:
            d = {}
            while (tt := rd('b')):
                k = text()
                d[k] = value(tt)
            return d
        return [rd('i' if t == 11 else 'q') for _ in range(rd('i'))]

    t = rd('b')
    text()
    root = value(t)
    root = root.get('Schematic', root)
    W, H, L = root['Width'], root['Height'], root['Length']
    blocks = root.get('Blocks', root)
    names = {v: k.replace('minecraft:', '') for k, v in blocks['Palette'].items()}
    data = blocks.get('Data') or root['BlockData']
    ids, i = [], 0
    while i < len(data):
        v = shift = 0
        while True:
            c = data[i]
            i += 1
            v |= (c & 127) << shift
            shift += 7
            if not c & 128:
                break
        ids.append(v)
    grid = {}
    for y in range(H):
        for z in range(L):
            for x in range(W):
                n = names[ids[x + z * W + y * W * L]]
                if n != 'air':
                    grid[x, y, z] = n
    return W, H, L, grid
