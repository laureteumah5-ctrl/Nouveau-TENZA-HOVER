"""Minimal reader for Blender .blend files (gzip-compressed or not, 2.7x–3.x).

Only what the asset scripts need: the data blocks, the SDNA struct layouts, and
typed access to struct fields (scalars, arrays, pointers). No Blender needed.
"""
import gzip
import math
import re
import struct


def cstr(b):
    i = b.find(b'\0')
    return (b if i < 0 else b[:i]).decode('latin1', 'replace')


class Struct:
    """One struct instance: its SDNA layout over a byte buffer at `base`."""

    SCALAR = {'float': 'f', 'int': 'i', 'uint': 'I', 'short': 'h', 'ushort': 'H', 'char': 'b', 'uchar': 'B'}

    def __init__(self, blend, name, buf, base=0):
        self.blend, self.buf, self.base = blend, buf, base
        self.name = name
        self.lay = blend.layout(name)

    def get(self, field):
        off, tname, dims, ptr = self.lay[field]
        o = self.base + off
        e = self.blend.end
        if ptr:
            return struct.unpack_from(e + ('Q' if self.blend.ptr == 8 else 'I'), self.buf, o)[0]
        n = math.prod(dims) if dims else 1
        fmt = self.SCALAR.get(tname)
        if fmt is None:
            raise KeyError(f'{self.name}.{field}: unsupported type {tname}')
        if dims:
            return list(struct.unpack_from(e + fmt * n, self.buf, o))
        return struct.unpack_from(e + fmt, self.buf, o)[0]


class BlendFile:
    def __init__(self, path):
        raw = open(path, 'rb').read()
        if raw[:2] == b'\x1f\x8b':
            raw = gzip.decompress(raw)
        if raw[:7] != b'BLENDER':
            raise ValueError('not a .blend file')
        self.raw = raw
        self.ptr = 8 if raw[7:8] == b'-' else 4
        self.end = '<' if raw[8:9] == b'v' else '>'
        self.version = raw[9:12].decode('latin1')
        self.blocks = []  # (code, sdna index, count, old address, data offset, size)
        pos = 12
        head = 8 + self.ptr + 8  # code, size, old address, SDNA index, count
        while pos + head <= len(raw):
            code = raw[pos:pos + 4].decode('latin1')
            size, = struct.unpack_from(self.end + 'i', raw, pos + 4)
            old = int.from_bytes(raw[pos + 8:pos + 8 + self.ptr], 'little' if self.end == '<' else 'big')
            sdna, count = struct.unpack_from(self.end + 'ii', raw, pos + 8 + self.ptr)
            self.blocks.append((code, sdna, count, old, pos + head, size))
            if code == 'ENDB':
                break
            pos += head + size
        self.by_old = {}
        for b in self.blocks:
            self.by_old.setdefault(b[3], b)
        self._parse_sdna()

    def _parse_sdna(self):
        e = self.end
        dna = next(b for b in self.blocks if b[0] == 'DNA1')
        d = self.raw[dna[4]:dna[4] + dna[5]]
        p = 8  # 'SDNA' + 'NAME'
        n, = struct.unpack_from(e + 'i', d, p); p += 4
        names = []
        for _ in range(n):
            q = d.index(b'\0', p); names.append(d[p:q].decode('latin1')); p = q + 1
        p = (p + 3) & ~3
        p += 4  # 'TYPE'
        n, = struct.unpack_from(e + 'i', d, p); p += 4
        types = []
        for _ in range(n):
            q = d.index(b'\0', p); types.append(d[p:q].decode('latin1')); p = q + 1
        p = (p + 3) & ~3
        p += 4  # 'TLEN'
        self.tlen = list(struct.unpack_from(e + 'h' * len(types), d, p)); p += 2 * len(types)
        p = (p + 3) & ~3
        p += 4  # 'STRC'
        n, = struct.unpack_from(e + 'i', d, p); p += 4
        self.types = types
        self.structs = {}
        for _ in range(n):
            t, nf = struct.unpack_from(e + 'hh', d, p); p += 4
            fields = []
            for _ in range(nf):
                ft, fn = struct.unpack_from(e + 'hh', d, p); p += 4
                fields.append((types[ft], names[fn]))
            self.structs[types[t]] = fields

    def layout(self, name):
        """field -> (offset, type, array dims, is pointer), and the struct size"""
        off = 0
        out = {}
        for tname, fname in self.structs[name]:
            dims = [int(x) for x in re.findall(r'\[(\d+)\]', fname[fname.find('['):])] if '[' in fname else []
            base = fname.split('[')[0]
            ptr = base.startswith('*')
            base = base.lstrip('*')
            n = math.prod(dims) if dims else 1
            if ptr:
                size = self.ptr * n
            else:
                size = self.tlen[self.types.index(tname)] * n
            out[base] = (off, tname, dims, ptr)
            off += size
        return out

    def size_of(self, name):
        return self.tlen[self.types.index(name)]

    def block_bytes(self, old):
        """(count, bytes) of the data block at a pointer, or None"""
        b = self.by_old.get(old)
        if not b:
            return None
        return b[2], self.raw[b[4]:b[4] + b[5]]

    def blocks_of(self, code):
        for code_, sdna, count, old, off, size in self.blocks:
            if code_ == code:
                yield old, self.raw[off:off + size]

    def id_name(self, buf, struct_name):
        """the name of an ID-based struct (objects, meshes, materials, images)"""
        s = Struct(self, struct_name, buf, 0)
        idl = self.layout('ID')
        base = s.lay['id'][0]
        return cstr(buf[base + idl['name'][0]: base + idl['name'][0] + 66])
