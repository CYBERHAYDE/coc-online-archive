"""Builds hand-made PowerPoint 97-2003 files laid out the way PowerPoint itself writes them (placeholder text in the slide
list, several saved edits, a persist directory). LibreOffice keeps all its text in the slide drawings, so these cover the
other path. Run: python3 make-ppt-fixtures.py"""
import struct
def rec(ver, inst, typ, body=b""): return struct.pack("<HHI", (inst << 4) | ver, typ, len(body)) + body
def u16(s): return s.encode("utf-16le")
def build(encrypted):
    out = bytearray(); pos = {}
    def put(name, data): pos[name] = len(out); out.extend(data)
    TH = lambda t: rec(0, 0, 0x0F9F, struct.pack("<I", t))
    SPA = lambda ref, n: rec(0, 0, 0x03F3, struct.pack("<IIIII", ref, 0, n, ref, 0))
    textbox = lambda atom: rec(0xF, 0, 0xF004, rec(0xF, 0, 0xF00D, atom))
    def slide(*atoms):
        sp = b"".join(textbox(a) for a in atoms)
        drawing = rec(0xF, 0, 0x040C, rec(0xF, 0, 0xF002, rec(0xF, 0, 0xF003, sp)))
        return rec(0xF, 0, 0x03EE, rec(0, 0, 0x03EF, b"\0" * 24) + drawing)
    # an older saved copy of slide 1, which must be ignored
    put("slide1_old", slide(rec(0, 0, 0x0FA8, b"OLD VERSION OF SLIDE ONE")))
    slwt = (SPA(256, 2) + TH(0) + rec(0, 0, 0x0FA8, b"Abide with me") + TH(1) +
            rec(0, 0, 0x0FA0, u16("Line one\rLine two\u2019s\x0bsoft break")) +
            SPA(257, 2) + TH(1) + rec(0, 0, 0x0FA8, b"Second slide text\rwith latin1 caf\xe9"))
    master = SPA(300, 1) + TH(0) + rec(0, 0, 0x0FA8, b"MASTER TEXT MUST NOT APPEAR")
    document = rec(0xF, 0, 0x03E8, rec(0xF, 0, 0x0FF0, slwt) + rec(0xF, 1, 0x0FF0, master))
    put("doc", document)
    put("slide1_new", slide(rec(0, 0, 0x0FA0, u16("Extra textbox on slide 1"))))
    put("slide2", slide(rec(0, 0, 0x0FA8, b"Second slide text\rwith latin1 caf\xe9")))     # same words as the slide list: shown once
    pd1 = rec(0, 0, 0x1772, struct.pack("<I", 1 | (1 << 20)) + struct.pack("<I", pos["doc"]) + struct.pack("<I", 256 | (2 << 20)) + struct.pack("<II", pos["slide1_old"], pos["slide2"]))
    put("pd1", pd1)
    ue1 = lambda last, pd, enc: rec(0, 0, 0x0FF5, struct.pack("<IHBBIIII", 257, 0, 0, 3, last, pd, 1, 258) + struct.pack("<HH", 1, 0) + (struct.pack("<I", enc) if encrypted else b""))
    put("ue1", ue1(0, pos["pd1"], 0))
    pd2 = rec(0, 0, 0x1772, struct.pack("<I", 256 | (1 << 20)) + struct.pack("<I", pos["slide1_new"]))
    put("pd2", pd2)
    put("ue2", ue1(pos["ue1"], pos["pd2"], 5))
    stream = bytes(out)
    stream += rec(0, 0, 0x0FFF, b"\0" * max(0, 4096 - len(stream) - 8))
    cu = rec(0, 0, 0x0FF6, struct.pack("<II", 20, 0xF3D1C4DF) + struct.pack("<I", pos["ue2"])) + b"\0" * 4100
    cu = cu[:4096]
    return stream, cu[:20] + b"\0" * (4096 - 20)
def cfb(stream, cu):
    S = 512
    pad = lambda b: b + b"\0" * (-len(b) % S)
    ps, cs = pad(stream), pad(cu)
    nps, ncs = len(ps) // S, len(cs) // S
    fat = [0xFFFFFFFD, 0xFFFFFFFE] + list(range(3, 3 + nps - 1)) + [0xFFFFFFFE] + list(range(3 + nps, 3 + nps + ncs - 1)) + [0xFFFFFFFE]
    fat += [0xFFFFFFFF] * (128 - len(fat))
    def ent(name, typ, left, right, child, start, size):
        n = name.encode("utf-16le")
        return n.ljust(64, b"\0") + struct.pack("<HBBIII", len(n) + 2 if name else 0, typ, 1, left, right, child) + b"\0" * 36 + struct.pack("<IQ", start, size)
    NONE = 0xFFFFFFFF
    d = ent("Root Entry", 5, NONE, NONE, 1, 0xFFFFFFFE, 0) + ent("PowerPoint Document", 2, NONE, 2, NONE, 2, len(stream)) + ent("Current User", 2, NONE, NONE, NONE, 2 + nps, len(cu)) + b"\0" * 128
    hdr = bytes([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]) + b"\0" * 16 + struct.pack("<HHHHH", 0x3E, 3, 0xFFFE, 9, 6) + b"\0" * 6
    hdr += struct.pack("<IIIIIIIII", 0, 1, 1, 0, 4096, 0xFFFFFFFE, 0, 0xFFFFFFFE, 0) + struct.pack("<I", 0) + struct.pack("<I", 0xFFFFFFFF) * 108
    return hdr.ljust(512, b"\0") + struct.pack("<128I", *fat) + d + ps + cs
for name, enc in [("Powerpoint style.ppt", False), ("Password protected.ppt", True)]:
    s, c = build(enc); open(name, "wb").write(cfb(s, c)); print("wrote", name)
