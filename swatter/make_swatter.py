"""Parametric fly swatter generator for word-swat games.
Usage: python3 make_swatter.py [--name "MAYA"] [--pattern diamond|star|heart] [--out file.stl]
Needs: pip install trimesh shapely manifold3d mapbox-earcut matplotlib
"""
import argparse, math
import numpy as np, trimesh
from shapely.geometry import Polygon, Point, box
from shapely.ops import unary_union
from shapely import affinity

p = argparse.ArgumentParser()
p.add_argument("--name", default="")
p.add_argument("--pattern", default="diamond", choices=["diamond", "star", "heart"])
p.add_argument("--length", type=float, default=210.0, help="total length mm (fits a 220 bed)")
p.add_argument("--out", default="swatter.stl")
a = p.parse_args()

S = a.length / 210.0            # scale everything off total length
PLATE_T, RIM_T, HANDLE_T, TEXT_T = 2.0, 4.0, 6.0, 1.0   # thicknesses (mm, not scaled)
RIM_W = 4.0

# ---------- 2D shapes (y = along length, handle end at y=0) ----------
head_top, head_bot = 210*S, 122*S
head = Polygon([(-27*S, head_bot), (27*S, head_bot), (38*S, head_top), (-38*S, head_top)])
head = head.buffer(-9*S, join_style=1).buffer(9*S, join_style=1)   # round corners
inner = head.buffer(-RIM_W, join_style=1)

cx, cy = 0, (head_top + head_bot) / 2
def star(r, n=5):
    pts = []
    for i in range(2*n):
        rr = r if i % 2 == 0 else r*0.45
        t = math.pi/2 + i*math.pi/n
        pts.append((rr*math.cos(t), rr*math.sin(t)))
    return Polygon(pts)
def heart(r):
    t = np.linspace(0, 2*math.pi, 80)
    x = 16*np.sin(t)**3; y = 13*np.cos(t)-5*np.cos(2*t)-2*np.cos(3*t)-np.cos(4*t)
    return Polygon(np.c_[x, y] * (r/17))

holes = []
if a.pattern == "diamond":
    pitch, bar = 8.5*S, 2.2
    grid = [box(x-(pitch-bar)/2, y-(pitch-bar)/2, x+(pitch-bar)/2, y+(pitch-bar)/2)
            for x in np.arange(-150, 150, pitch) for y in np.arange(-150, 150, pitch)]
    lattice = affinity.translate(affinity.rotate(unary_union(grid), 45, origin=(0, 0)), cx, cy)
    holes = lattice.intersection(inner.buffer(-1.0))
else:
    shape = star(5.2*S) if a.pattern == "star" else heart(5.0*S)
    pitch = 12.5*S
    for j, y in enumerate(np.arange(head_bot, head_top + pitch, pitch*0.87)):
        off = pitch/2 if j % 2 else 0
        for x in np.arange(-60, 60, pitch):
            s = affinity.translate(shape, x+off, y)
            if inner.buffer(-1.5).contains(s):
                holes.append(s)
    holes = unary_union(holes)
plate = head.difference(holes)
rim = head.difference(inner)

neck = Polygon([(-13*S, head_bot+6), (13*S, head_bot+6), (7.5*S, 98*S), (-7.5*S, 98*S)])
knob = Point(0, 110*S).buffer(9*S, 64)
shaft = box(-7*S, 9*S, 7*S, 100*S)
end = Point(0, 9*S).buffer(8.5*S, 64)
hang = Point(0, 9*S).buffer(3.2, 48)
handle = unary_union([neck, knob, shaft, end]).difference(hang)

# ---------- extrude & union ----------
def ext(geom, h, z0=0.0):
    geoms = getattr(geom, "geoms", [geom])
    ms = [trimesh.creation.extrude_polygon(g, h) for g in geoms if g.area > 0.5]
    m = trimesh.util.concatenate(ms); m.apply_translation([0, 0, z0]); return m

parts = [ext(plate, PLATE_T), ext(rim, RIM_T), ext(handle, HANDLE_T)]

if a.name:
    from matplotlib.textpath import TextPath
    from matplotlib.font_manager import FontProperties
    tp = TextPath((0, 0), a.name.upper(), size=10, prop=FontProperties(family="DejaVu Sans", weight="bold"))
    polys = [Polygon(v) for v in tp.to_polygons() if len(v) > 2]
    # even-odd fill: letters with counters (A, O, R...)
    txt = Polygon()
    for poly in sorted(polys, key=lambda q: -q.area):
        txt = txt.symmetric_difference(poly.buffer(0))
    minx, miny, maxx, maxy = txt.bounds
    avail_len, avail_w = 72*S, 10*S
    k = min(avail_len/(maxx-minx), avail_w/(maxy-miny))
    txt = affinity.scale(txt, k, k, origin=(0, 0))
    minx, miny, maxx, maxy = txt.bounds
    txt = affinity.translate(txt, -(minx+maxx)/2, -(miny+maxy)/2)
    txt = affinity.rotate(txt, 90, origin=(0, 0))          # reads from handle end toward head
    txt = affinity.translate(txt, 0, 58*S)
    parts.append(ext(txt, TEXT_T + 0.2, HANDLE_T - 0.2))

mesh = trimesh.boolean.union(parts, engine="manifold")
mesh.export(a.out)
print(a.out, "watertight:", mesh.is_watertight, "size mm:", np.round(mesh.extents, 1))
