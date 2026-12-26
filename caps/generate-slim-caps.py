#!/usr/bin/env python3
"""Generate five super-slim Magic Stick cap + matching head STLs (size M).

Print orientation: +Z along the part axis, XY centred, z=0 at the neck / cap rear.
Handle is in model coordinates (head axis +X, neck at the origin).
"""
from __future__ import annotations

import json
import math
import os
import struct
from collections import Counter

ROOT = os.path.dirname(os.path.abspath(__file__))
STL = os.path.join(ROOT, "stl")

# --- size M ---
NECK_D = 3.7
NECK_R = NECK_D / 2
HANDLE_D = 7.0
HANDLE_LEN = 85.0
BEND_R = 10.0
MISWAK_D = 5.0
BORE_AF = 4.85          # hex across-flats (miswakD + boreFit)
BORE_R = BORE_AF / 2 / math.cos(math.pi / 6)  # hex circumradius ~ 2.80
ROUND_BORE_R = 5.0 / 2 + 0.08
N_TH = 160
N_SLITS = 4
SLIT_W = 0.48


# ---------------------------------------------------------------------------
# Mesh
# ---------------------------------------------------------------------------
class Mesh:
    __slots__ = ("v", "f")

    def __init__(self):
        self.v: list[tuple[float, float, float]] = []
        self.f: list[tuple[int, int, int]] = []

    def vert(self, x, y, z) -> int:
        self.v.append((float(x), float(y), float(z)))
        return len(self.v) - 1

    def tri(self, a, b, c):
        if a == b or b == c or c == a:
            return
        self.f.append((a, b, c))

    def quad(self, a, b, c, d):
        self.tri(a, b, c)
        self.tri(a, c, d)

    def translate(self, dx, dy, dz):
        self.v = [(x + dx, y + dy, z + dz) for x, y, z in self.v]
        return self

    def volume(self) -> float:
        vol = 0.0
        V = self.v
        for a, b, c in self.f:
            ax, ay, az = V[a]
            bx, by, bz = V[b]
            cx, cy, cz = V[c]
            vol += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)
        return vol / 6.0

    def bounds(self):
        xs, ys, zs = zip(*self.v)
        return (min(xs), min(ys), min(zs), max(xs), max(ys), max(zs))

    def edge_stats(self):
        e = Counter()
        for a, b, c in self.f:
            for u, v in ((a, b), (b, c), (c, a)):
                e[(u, v) if u < v else (v, u)] += 1
        bound = sum(1 for n in e.values() if n == 1)
        nonman = sum(1 for n in e.values() if n != 2 and n != 1)
        return bound, nonman, len(e)

    def front_od(self, z_frac=0.98) -> float:
        """Outer diameter of vertices near the high-Z face (print frame)."""
        zs = [p[2] for p in self.v]
        z0, z1 = min(zs), max(zs)
        zcut = z0 + (z1 - z0) * z_frac
        rmax = 0.0
        for x, y, z in self.v:
            if z >= zcut:
                rmax = max(rmax, math.hypot(x, y))
        return 2 * rmax

    def rear_od(self, z_frac=0.02) -> float:
        zs = [p[2] for p in self.v]
        z0, z1 = min(zs), max(zs)
        zcut = z0 + (z1 - z0) * z_frac
        rmax = 0.0
        for x, y, z in self.v:
            if z <= zcut:
                rmax = max(rmax, math.hypot(x, y))
        return 2 * rmax


def write_stl(path: str, mesh: Mesh, name: str = "magic-stick"):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    V, F = mesh.v, mesh.f
    buf = bytearray(84 + 50 * len(F))
    hdr = name.encode("ascii", "replace")[:80]
    buf[: len(hdr)] = hdr
    struct.pack_into("<I", buf, 80, len(F))
    o = 84
    for a, b, c in F:
        ax, ay, az = V[a]
        bx, by, bz = V[b]
        cx, cy, cz = V[c]
        ux, uy, uz = bx - ax, by - ay, bz - az
        vx, vy, vz = cx - ax, cy - ay, cz - az
        nx = uy * vz - uz * vy
        ny = uz * vx - ux * vz
        nz = ux * vy - uy * vx
        L = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
        struct.pack_into("<12fH", buf, o,
                         nx / L, ny / L, nz / L,
                         ax, ay, az, bx, by, bz, cx, cy, cz, 0)
        o += 50
    with open(path, "wb") as f:
        f.write(buf)


# ---------------------------------------------------------------------------
# Lathe (Z axis) with optional theta modulation and through-slits
# ---------------------------------------------------------------------------
def _hex_r(th: float, af: float = BORE_AF) -> float:
    # flats centred at 0, 60, 120... so a flat faces +X
    t = (th + math.pi / 6) % (math.pi / 3) - math.pi / 6
    return (af / 2) / max(0.2, math.cos(t))


def _smoothstep(a, b, x):
    if b == a:
        return 0.0 if x < a else 1.0
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def lathe_z(
    z,
    r_out,
    r_in,
    n_th=N_TH,
    slit=None,
    close_bottom=True,
    close_top=True,
) -> Mesh:
    """Build a (possibly slotted) tube/solid of revolution about +Z.

    z: increasing samples
    r_out/r_in: callable (i, j, z, th) -> radius, or a sequence
    slit: optional callable (i, j, z, th) -> True if this sample is in a through-slit
    """
    nz = len(z)
    m = Mesh()
    eps = 1e-4

    def ro(i, j):
        th = 2 * math.pi * j / n_th
        if callable(r_out):
            return max(0.0, r_out(i, j, z[i], th))
        return max(0.0, r_out[i])

    def ri(i, j):
        th = 2 * math.pi * j / n_th
        if callable(r_in):
            return max(0.0, r_in(i, j, z[i], th))
        return max(0.0, r_in[i] if hasattr(r_in, "__getitem__") else r_in)

    def sl(i, j):
        if slit is None:
            return False
        th = 2 * math.pi * j / n_th
        return bool(slit(i, j, z[i], th))

    # vertices
    V = [[None] * n_th for _ in range(nz)]
    W = [[None] * n_th for _ in range(nz)]
    C = [None] * nz  # on-axis, used when inner radius collapses
    for i in range(nz):
        for j in range(n_th):
            th = 2 * math.pi * j / n_th
            c, s = math.cos(th), math.sin(th)
            V[i][j] = m.vert(ro(i, j) * c, ro(i, j) * s, z[i])
            rii = ri(i, j)
            if rii < eps:
                if C[i] is None:
                    C[i] = m.vert(0.0, 0.0, z[i])
                W[i][j] = C[i]
            else:
                W[i][j] = m.vert(rii * c, rii * s, z[i])

    def outer_cell(i, j):
        """True if the outer quad at (i,j) should exist (not a slit)."""
        j2 = (j + 1) % n_th
        # a cell is a slit only if both z-rows at both thetas are slit
        # (open at the tip: still skip). Partial: skip if majority slit.
        flags = (sl(i, j), sl(i, j2), sl(i + 1, j), sl(i + 1, j2))
        return flags.count(True) < 3

    # outer + inner walls
    for i in range(nz - 1):
        for j in range(n_th):
            j2 = (j + 1) % n_th
            if outer_cell(i, j):
                m.quad(V[i][j], V[i][j2], V[i + 1][j2], V[i + 1][j])
                # inner (reversed)
                if W[i][j] != W[i][j2] or W[i + 1][j] != W[i + 1][j2]:
                    m.quad(W[i][j], W[i + 1][j], W[i + 1][j2], W[i][j2])

    # slit side walls: theta edges where slit-ness changes
    if slit is not None:
        for i in range(nz - 1):
            for j in range(n_th):
                j0 = j
                a = sl(i, j0) and sl(i + 1, j0)
                # neighbouring cell on the -theta side vs this vertex column
                jm = (j - 1) % n_th
                b = sl(i, jm) and sl(i + 1, jm)
                left_slit = not outer_cell(i, jm)
                right_slit = not outer_cell(i, j0)
                if left_slit != right_slit:
                    # wall along +Z at this theta, connecting outer to inner
                    # winding: solid is on the non-slit side
                    if right_slit:
                        # solid is -theta (left); outward toward +theta
                        m.quad(V[i][j0], W[i][j0], W[i + 1][j0], V[i + 1][j0])
                    else:
                        m.quad(V[i][j0], V[i + 1][j0], W[i + 1][j0], W[i][j0])
        # slit bottoms (z-edge where a finger starts)
        for i in range(nz - 1):
            for j in range(n_th):
                j2 = (j + 1) % n_th
                here = not outer_cell(i, j)
                if i == 0:
                    below = False
                else:
                    below = not outer_cell(i - 1, j)
                if here and not below:
                    # bottom of slit at slice i, facing -Z (into the cut, actually
                    # the wall's outward is toward -Z if the slit is above)
                    # outward (out of solid, into slit which is +Z of this face) = +Z
                    m.quad(V[i][j], V[i][j2], W[i][j2], W[i][j])

    # top cap (high Z): annulus or disc, skipped in slit sectors
    if close_top:
        i = nz - 1
        for j in range(n_th):
            j2 = (j + 1) % n_th
            if slit is not None and sl(i, j) and sl(i, j2):
                continue
            m.quad(W[i][j], V[i][j], V[i][j2], W[i][j2])

    # bottom cap (low Z)
    if close_bottom:
        i = 0
        for j in range(n_th):
            j2 = (j + 1) % n_th
            m.quad(W[i][j], W[i][j2], V[i][j2], V[i][j])

    return m


def slit_fn(z_start, n=N_SLITS, width=SLIT_W, r_ref=4.0):
    half = 0.5 * width / r_ref

    def fn(i, j, z, th):
        if z < z_start - 1e-6:
            return False
        for k in range(n):
            c = 2 * math.pi * k / n
            d = abs(math.atan2(math.sin(th - c), math.cos(th - c)))
            if d <= half:
                return True
        return False

    return fn


def lerp(a, b, t):
    return a + (b - a) * t


def sample_z(pairs, n):
    """pairs: list of (z, value) -> z array of n samples from first to last z."""
    z0, z1 = pairs[0][0], pairs[-1][0]
    return [z0 + (z1 - z0) * i / (n - 1) for i in range(n)]


# ---------------------------------------------------------------------------
# Handle (model frame: neck at origin, head axis +X, handle in −Z)
# ---------------------------------------------------------------------------
def make_handle(n_path=90, n_th=96) -> Mesh:
    """Solid size-M handle, open at the neck so it meets the head."""
    m = Mesh()
    # path samples: butt -> handle -> bend -> neck
    n_h, n_b = 50, 28
    path = []  # (x,y,z, tx,ty,tz, r)
    # butt fillet: keep a round end
    r_butt, r_neck = HANDLE_D / 2, NECK_R
    z_butt = -(HANDLE_LEN + BEND_R)

    for i in range(n_h + 1):
        t = i / n_h
        z = z_butt + HANDLE_LEN * t
        x, y = -BEND_R, 0.0
        r = lerp(r_butt, r_neck, t * t * (3 - 2 * t))  # ease into the slim neck
        path.append((x, y, z, 0.0, 0.0, 1.0, r))

    for i in range(1, n_b + 1):
        a = (math.pi / 2) * i / n_b
        # C=(0,0,-R) + R*(-cos a, 0, sin a)
        x = -BEND_R * math.cos(a)
        z = -BEND_R + BEND_R * math.sin(a)
        # tangent: (sin a, 0, cos a)
        tx, tz = math.sin(a), math.cos(a)
        path.append((x, 0.0, z, tx, 0.0, tz, r_neck))

    n = len(path)
    # orthonormal frames (parallel transport, up prefers world Y then Z)
    rings = []
    for i, (x, y, z, tx, ty, tz, r) in enumerate(path):
        tlen = math.sqrt(tx * tx + ty * ty + tz * tz) or 1.0
        tx, ty, tz = tx / tlen, ty / tlen, tz / tlen
        # pick a reference that's not parallel to T
        if abs(tz) < 0.9:
            rx, ry, rz = 0.0, 0.0, 1.0
        else:
            rx, ry, rz = 0.0, 1.0, 0.0
        # N = T × Rref?  actually N = Rref × T, B = T × N
        nx = ry * tz - rz * ty
        ny = rz * tx - rx * tz
        nz = rx * ty - ry * tx
        nl = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
        nx, ny, nz = nx / nl, ny / nl, nz / nl
        bx = ty * nz - tz * ny
        by = tz * nx - tx * nz
        bz = tx * ny - ty * nx
        row = []
        for j in range(n_th):
            th = 2 * math.pi * j / n_th
            c, s = math.cos(th), math.sin(th)
            px = x + r * (c * nx + s * bx)
            py = y + r * (c * ny + s * by)
            pz = z + r * (c * nz + s * bz)
            row.append(m.vert(px, py, pz))
        rings.append(row)

    for i in range(n - 1):
        for j in range(n_th):
            j2 = (j + 1) % n_th
            m.quad(rings[i][j], rings[i][j2], rings[i + 1][j2], rings[i + 1][j])

    # rounded butt cap (fan to a slightly inset pole so it's a shallow dome)
    x0, y0, z0, tx, ty, tz, r0 = path[0]
    pole = m.vert(x0 - tx * (r0 * 0.55), y0 - ty * (r0 * 0.55), z0 - tz * (r0 * 0.55))
    for j in range(n_th):
        j2 = (j + 1) % n_th
        # outward is toward -tangent (butt)
        m.tri(pole, rings[0][j2], rings[0][j])

    # neck disc (hidden against the head) so the handle is a closed solid
    neck_c = m.vert(0.0, 0.0, 0.0)
    last = rings[-1]
    for j in range(n_th):
        j2 = (j + 1) % n_th
        m.tri(neck_c, last[j], last[j2])
    return m


# ---------------------------------------------------------------------------
# Shared head helpers
# ---------------------------------------------------------------------------
def collet_slit(z_start, width=SLIT_W):
    # angle from the OUTER radius so the gap stays a thin saw-kerf, not a window
    return slit_fn(z_start, N_SLITS, width, r_ref=4.2)


def flare(z, z0, z1, r0, r1):
    t = _smoothstep(z0, z1, z)
    return lerp(r0, r1, t)


def chamfer_out(z, z_end, r, ch=0.35):
    """Drop outer radius over the last `ch` mm (front chamfer)."""
    t = _smoothstep(z_end - ch, z_end, z)
    return r - ch * t * 0.85


# ---------------------------------------------------------------------------
# 1. Twist Slim — quarter-turn micro-ring, bayonet
# ---------------------------------------------------------------------------
def design_twist_slim():
    cap_od, cap_len = 9.80, 8.70
    head_len = 8.40
    body_r = 3.95          # Ø 7.90
    tab_h = 0.26           # radial
    tab_z = 3.20           # tab centre (from neck)
    tab_half = 0.58
    tab_half_ang = math.radians(9.5)
    groove_clear = 0.12
    wall_inner = body_r + 0.16          # cap inner over body
    hole_r = MISWAK_D / 2 + 0.22        # tight front opening
    flute_n, flute_d = 4, 0.16
    ch = 0.14

    nz = 56

    def head_ro(i, j, z, th):
        r = flare(z, 0.0, 1.55, NECK_R, body_r)
        # two tabs
        for k in (0.0, math.pi):
            d = abs(math.atan2(math.sin(th - k), math.cos(th - k)))
            if d < tab_half_ang:
                tz = abs(z - tab_z)
                if tz < tab_half:
                    fade = math.cos(0.5 * math.pi * tz / tab_half) * math.cos(0.5 * math.pi * d / tab_half_ang)
                    r = max(r, body_r + tab_h * fade)
        if z > 5.2:
            r = lerp(r, 3.50, _smoothstep(5.2, head_len, z))
        r = chamfer_out(z, head_len, r, 0.22)
        return r

    def head_ri(i, j, z, th):
        bore_z0 = 1.70
        if z < bore_z0:
            return 0.0
        return _hex_r(th)

    z_h = [head_len * i / (nz - 1) for i in range(nz)]
    head = lathe_z(z_h, head_ro, head_ri, slit=collet_slit(5.0), close_bottom=True, close_top=True)

    def in_axial_slot(z, th):
        if z > tab_z + tab_half + 0.22:
            return False
        for k in (0.0, math.pi):
            d = abs(math.atan2(math.sin(th - k), math.cos(th - k)))
            if d < tab_half_ang + math.radians(2.2):
                return True
        return False

    def in_circ_groove(z, th):
        if abs(z - tab_z) > tab_half + 0.18:
            return False
        for k in (0.0, math.pi):
            # 90° travel from the slot
            rel = (th - k) % (2 * math.pi)
            if 0.0 <= rel <= math.pi / 2 + math.radians(4):
                return True
        return False

    def cap_ro(i, j, z, th):
        r = cap_od / 2
        if 0.45 < z < cap_len - 0.55:
            for k in range(flute_n):
                c = 2 * math.pi * k / flute_n + math.pi / flute_n
                d = abs(math.atan2(math.sin(th - c), math.cos(th - c)))
                sigma = math.radians(13)
                r -= flute_d * math.exp(-0.5 * (d / sigma) ** 2)
        r = chamfer_out(z, cap_len, r, ch)
        r -= 0.20 * (1 - _smoothstep(0.0, 0.45, z))
        return r

    def cap_ri(i, j, z, th):
        # thick front wall so the 3/4 view reads as a face, not a pipe
        if z > cap_len - 2.35:
            t = _smoothstep(cap_len - 2.35, cap_len - 0.28, z)
            return lerp(wall_inner, hole_r, t)
        r = wall_inner
        if in_axial_slot(z, th) or in_circ_groove(z, th):
            r = body_r + tab_h + groove_clear
        # rear mouth slightly opened so it drops onto the flare
        if z < 0.55:
            r = lerp(body_r + 0.42, r, z / 0.55)
        return r

    z_c = [cap_len * i / (48 - 1) for i in range(48)]
    cap = lathe_z(z_c, cap_ro, cap_ri, close_bottom=True, close_top=True)

    meta = dict(
        id="twist-slim", n=1,
        name="Twist Slim",
        subtitle="Quarter-Turn Micro-Ring",
        blurb="A 90° bayonet micro-ring — two tiny tabs, no screw thread. Front is a 9.8 mm halo, flush with the neck.",
        cap_len=cap_len, head_len=head_len,
        seat=0.12,          # cap swallows the flare so the neck stays slim
        explode=18,
        front_od_design=9.80,
        hole=2 * hole_r,
        bore_start=1.70,
    )
    return head, cap, meta


# ---------------------------------------------------------------------------
# 2. Seamless Capsule — full shroud
# ---------------------------------------------------------------------------
def design_seamless_capsule():
    cap_od, cap_len = 10.60, 13.20
    head_len = 10.80
    body_r = 4.35
    ridge_z, ridge_h = 5.10, 0.32
    hole_r = MISWAK_D / 2 + 0.22
    nz = 60

    def head_ro(i, j, z, th):
        r = flare(z, 0.0, 2.1, NECK_R, body_r)
        # snap ridge
        d = abs(z - ridge_z)
        if d < 0.55:
            r = max(r, body_r + ridge_h * math.cos(0.5 * math.pi * d / 0.55))
        if z > 7.8:
            r = lerp(body_r, 3.50, _smoothstep(7.8, head_len, z))
        return chamfer_out(z, head_len, r, 0.25)

    def head_ri(i, j, z, th):
        if z < 2.0:
            return 0.0
        return _hex_r(th)

    z_h = [head_len * i / (nz - 1) for i in range(nz)]
    head = lathe_z(z_h, head_ro, head_ri, slit=collet_slit(5.2), close_bottom=True, close_top=True)

    def cap_ro(i, j, z, th):
        # capsule: rear tapers in to meet the neck, body is Ø10.6, front ogive
        r_body = cap_od / 2
        rear = 3.6
        # bullet rear that visually meets the Ø3.7 neck
        r_rear = lerp(2.35, r_body, _smoothstep(0.0, rear, z) ** 0.65)
        r_front = lerp(r_body, r_body - 0.18, _smoothstep(cap_len - 2.8, cap_len, z) ** 1.15)
        if z < rear:
            r = r_rear
        elif z > cap_len - 2.8:
            r = r_front
        else:
            r = r_body
        return r

    def cap_ri(i, j, z, th):
        # rear mouth swallows the neck (ID ~4.05) then opens over the head, then front hole
        if z < 2.4:
            return lerp(2.02, body_r + 0.22, _smoothstep(0.0, 2.4, z))
        if z > cap_len - 2.50:
            return lerp(body_r + 0.22, hole_r, _smoothstep(cap_len - 2.50, cap_len - 0.25, z))
        r = body_r + 0.22
        d = abs(z - (ridge_z + 0.85))  # groove sits a little forward of the ridge when seated
        if d < 0.50:
            r = body_r + ridge_h + 0.14
        return r

    z_c = [cap_len * i / (64 - 1) for i in range(64)]
    cap = lathe_z(z_c, cap_ro, cap_ri, close_bottom=True, close_top=True)

    meta = dict(
        id="seamless-capsule", n=2,
        name="Seamless Capsule",
        subtitle="Full-Shroud",
        blurb="A deeper cap that slides back to the slim neck and hides the lock. Locked, it reads as one 10.6 mm capsule.",
        cap_len=cap_len, head_len=head_len,
        seat=-0.35, explode=18,
        front_od_design=10.60,
        hole=2 * hole_r,
        bore_start=2.00,
    )
    return head, cap, meta


# ---------------------------------------------------------------------------
# 3. Flush Lens Ring — zero overhang, ring sits in the head
# ---------------------------------------------------------------------------
def design_flush_lens():
    od = 10.20
    head_len = 11.40
    ring_t = 1.90
    hole_r = MISWAK_D / 2 + 0.26
    body_r = od / 2
    recess_r = body_r             # ring OD matches the head — zero overhang
    tab_h = 0.22
    tab_z_local = 0.85            # tabs on the ring's inner, matching head recess
    nz = 58

    barrel_r = body_r - 0.58  # ring sits on this; ring OD = body so the rim is flush
    rebate_z = head_len - ring_t

    def head_ro(i, j, z, th):
        r = flare(z, 0.0, 2.6, NECK_R, body_r)
        if z > 2.6:
            r = body_r
        if z >= rebate_z:
            r = barrel_r
        return r

    def head_ri(i, j, z, th):
        if z < 2.15:
            return 0.0
        return _hex_r(th)

    z_h = [head_len * i / (nz - 1) for i in range(nz)]
    # solid outer barrel — collet is inside, slits must not punch the silhouette
    head = lathe_z(z_h, head_ro, head_ri, slit=None, close_bottom=True, close_top=True)

    # Thin lens ring: OD = head OD, ID = stick hole, two rim notches, inner L-slots
    def cap_ro(i, j, z, th):
        r = recess_r
        # two tiny rim notches (camera-ring spanner)
        for k in (0.0, math.pi):
            d = abs(math.atan2(math.sin(th - k), math.cos(th - k)))
            if d < math.radians(7.5) and z > ring_t - 0.55:
                r = min(r, recess_r - 0.42)
        r = chamfer_out(z, ring_t, r, 0.06)
        return r

    def cap_ri(i, j, z, th):
        if z > ring_t - 0.55:
            return hole_r
        return barrel_r + 0.10

    z_c = [ring_t * i / (20 - 1) for i in range(20)]
    cap = lathe_z(z_c, cap_ro, cap_ri, close_bottom=True, close_top=True)

    meta = dict(
        id="flush-lens-ring", n=3,
        name="Flush Lens Ring",
        subtitle="Zero-Overhang",
        blurb="The collet lives inside the head. A 1.9 mm lens ring locks flush — two rim notches, zero outer overhang.",
        cap_len=ring_t, head_len=head_len,
        seat=head_len - ring_t, explode=14,
        front_od_design=10.20,
        hole=2 * hole_r,
        bore_start=2.15,
    )
    return head, cap, meta


# ---------------------------------------------------------------------------
# 4. Minimal Grip — faceted hex-lite
# ---------------------------------------------------------------------------
def design_minimal_grip():
    cap_od, cap_len = 10.00, 8.85
    head_len = 9.20
    body_r = 4.05
    pitch, tdepth = 1.05, 0.26
    hole_r = MISWAK_D / 2 + 0.28
    facet_k = 0.48          # readable hex-lite, still mostly round
    nz = 58

    def hex_outer(th, r_circ):
        t = (th) % (math.pi / 3) - math.pi / 6
        r_hex = r_circ * math.cos(math.pi / 6) / max(0.25, math.cos(t))
        # ultra-subtle: mostly circle
        return lerp(r_circ, r_hex, facet_k)

    def thread(z, th, z0, z1, major, inner=False):
        if z < z0 or z > z1:
            return 0.0
        # fade in/out
        fade = _smoothstep(z0, z0 + 0.45, z) * (1 - _smoothstep(z1 - 0.45, z1, z))
        phase = (z / pitch - th / (2 * math.pi)) % 1.0
        # trapezoid 0.22 crest / 0.28 fall / 0.22 root / 0.28 rise
        if phase < 0.22:
            s = 1.0
        elif phase < 0.50:
            s = 1.0 - (phase - 0.22) / 0.28
        elif phase < 0.72:
            s = 0.0
        else:
            s = (phase - 0.72) / 0.28
        amp = tdepth * fade
        return amp * (s - 0.5) * (-1 if inner else 1)

    def head_ro(i, j, z, th):
        r = flare(z, 0.0, 1.5, NECK_R, body_r)
        r += thread(z, th, 1.8, 6.6, body_r)
        if z > 7.0:
            r = lerp(body_r, 3.50, _smoothstep(7.0, head_len, z))
        return chamfer_out(z, head_len, r, 0.26)

    def head_ri(i, j, z, th):
        if z < 1.65:
            return 0.0
        return _hex_r(th)

    z_h = [head_len * i / (nz - 1) for i in range(nz)]
    head = lathe_z(z_h, head_ro, head_ri, slit=collet_slit(4.7), close_bottom=True, close_top=True)

    def cap_ro(i, j, z, th):
        r = hex_outer(th, cap_od / 2)
        t = _smoothstep(cap_len - 1.15, cap_len, z)
        r = lerp(r, cap_od / 2 - 0.42, t)
        r -= 0.10 * (1 - _smoothstep(0.0, 0.28, z))
        return r

    def cap_ri(i, j, z, th):
        if z > cap_len - 2.20:
            return lerp(body_r + 0.20, hole_r, _smoothstep(cap_len - 2.20, cap_len - 0.22, z))
        r = body_r + 0.22
        r += thread(z, th, 0.7, 5.6, body_r, inner=True)
        if z < 0.45:
            r = lerp(body_r + 0.48, r, z / 0.45)
        return r

    z_c = [cap_len * i / (52 - 1) for i in range(52)]
    cap = lathe_z(z_c, cap_ro, cap_ri, close_bottom=True, close_top=True)

    meta = dict(
        id="minimal-grip", n=4,
        name="Minimal Grip",
        subtitle="Faceted Hex-Lite",
        blurb="A 10.0 mm ring with six almost-invisible flats — easy to twist wet — and a crisp bevelled nose.",
        cap_len=cap_len, head_len=head_len,
        seat=0.15, explode=18,
        front_od_design=10.00,
        hole=2 * hole_r,
        bore_start=1.65,
    )
    return head, cap, meta


# ---------------------------------------------------------------------------
# 5. Needle Tip — tapered cone, tiniest front halo
# ---------------------------------------------------------------------------
def design_needle_tip():
    rear_od, front_od, cap_len = 11.00, 8.80, 8.60
    head_len = 8.80
    body_r = 4.20
    hole_r = MISWAK_D / 2 + 0.22   # tight halo
    nz = 56

    def profile_r(z):
        t = z / cap_len
        # sharp visual taper, slightly eased
        te = t ** 0.82
        return lerp(rear_od / 2, front_od / 2, te)

    def head_ro(i, j, z, th):
        # head follows a slightly smaller cone so the cap shrouds it
        t = z / head_len
        r = flare(z, 0.0, 1.4, NECK_R, lerp(5.15, 3.85, t))
        r += 0.24 * math.sin(2 * math.pi * (z / 1.1 - th / (2 * math.pi))) * _smoothstep(1.5, 2.0, z) * (1 - _smoothstep(6.4, 7.2, z)) * 0  # no thread; smooth
        if z > 6.5:
            r = lerp(r, 3.40, _smoothstep(6.5, head_len, z))
        return chamfer_out(z, head_len, r, 0.22)

    def head_ri(i, j, z, th):
        if z < 1.55:
            return 0.0
        return _hex_r(th)

    z_h = [head_len * i / (nz - 1) for i in range(nz)]
    head = lathe_z(z_h, head_ro, head_ri, slit=collet_slit(4.4), close_bottom=True, close_top=True)

    def cap_ro(i, j, z, th):
        r = profile_r(z)
        # two fine recessed grip rings
        for zc in (cap_len * 0.34, cap_len * 0.58):
            d = abs(z - zc)
            if d < 0.42:
                r -= 0.22 * (0.5 + 0.5 * math.cos(math.pi * d / 0.42))
        return r

    def cap_ri(i, j, z, th):
        # inner follows a smaller cone so wall stays ~0.85–1.0 mm
        r_wall = profile_r(z) - 0.92
        if z > cap_len - 2.10:
            return lerp(max(r_wall, hole_r + 0.35), hole_r, _smoothstep(cap_len - 2.10, cap_len - 0.18, z))
        if z < 0.50:
            return max(r_wall, body_r + 0.35)
        # fine matching thread, very shallow
        phase = (z / 1.1 - th / (2 * math.pi)) % 1.0
        s = 1.0 if phase < 0.3 else max(0.0, 1.0 - (phase - 0.3) / 0.2) if phase < 0.5 else (0.0 if phase < 0.8 else (phase - 0.8) / 0.2)
        r = max(body_r + 0.18, r_wall) + 0.14 * (s - 0.5) * _smoothstep(0.6, 1.1, z) * (1 - _smoothstep(6.6, 7.3, z))
        return r

    z_c = [cap_len * i / (56 - 1) for i in range(56)]
    cap = lathe_z(z_c, cap_ro, cap_ri, close_bottom=True, close_top=True)

    meta = dict(
        id="needle-tip", n=5,
        name="Needle Tip",
        subtitle="Tapered Cone",
        blurb="Tapers from 11.0 mm at the neck to an 8.8 mm face — the smallest circular halo around the 5 mm stick.",
        cap_len=cap_len, head_len=head_len,
        seat=0.10, explode=18,
        front_od_design=8.80,
        hole=2 * hole_r,
        bore_start=1.55,
    )
    return head, cap, meta


DESIGNS = (
    design_twist_slim,
    design_seamless_capsule,
    design_flush_lens,
    design_minimal_grip,
    design_needle_tip,
)


def report(label, mesh: Mesh):
    b, n, _ = mesh.edge_stats()
    vol = mesh.volume()
    bb = mesh.bounds()
    size = (bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2])
    ok = b == 0 and n == 0 and vol > 0
    print(f"  {label:22s}  tris={len(mesh.f):6d}  vol={vol:8.1f} mm³  "
          f"size={size[0]:5.2f}×{size[1]:5.2f}×{size[2]:5.2f}  "
          f"open={b} nonman={n}  {'OK' if ok else 'FAIL'}")
    if vol < 0:
        print("    (negative volume — winding flipped)")
    return ok, abs(vol)


def maybe_flip(mesh: Mesh) -> Mesh:
    if mesh.volume() < 0:
        mesh.f = [(a, c, b) for a, b, c in mesh.f]
    return mesh


def main():
    os.makedirs(STL, exist_ok=True)
    handle = make_handle()
    maybe_flip(handle)
    ok_h, _ = report("handle-M", handle)
    write_stl(os.path.join(STL, "handle-M.stl"), handle, "magic-stick-handle-M")

    manifest = {
        "neckD": NECK_D,
        "miswakD": MISWAK_D,
        "size": "M",
        "handle": "stl/handle-M.stl",
        "designs": [],
    }
    all_ok = ok_h
    for fn in DESIGNS:
        head, cap, meta = fn()
        maybe_flip(head)
        maybe_flip(cap)
        hid, cid = meta["id"] + "-head", meta["id"] + "-cap"
        ok1, v1 = report(hid, head)
        ok2, v2 = report(cid, cap)
        all_ok = all_ok and ok1 and ok2
        write_stl(os.path.join(STL, hid + ".stl"), head, hid)
        write_stl(os.path.join(STL, cid + ".stl"), cap, cid)
        front = round(cap.front_od(0.97), 2)
        rear = round(cap.rear_od(0.03), 2)
        hb = head.bounds()
        cb = cap.bounds()
        meta.update(
            head_file=f"stl/{hid}.stl",
            cap_file=f"stl/{cid}.stl",
            front_od=front,
            rear_od=rear,
            cap_volume_mm3=round(v2, 1),
            head_volume_mm3=round(v1, 1),
            cap_tris=len(cap.f),
            head_tris=len(head.f),
            watertight=bool(ok1 and ok2),
            cap_size=[round(cb[3] - cb[0], 3), round(cb[4] - cb[1], 3), round(cb[5] - cb[2], 3)],
            head_size=[round(hb[3] - hb[0], 3), round(hb[4] - hb[1], 3), round(hb[5] - hb[2], 3)],
        )
        print(f"    front Ø {front:.2f} mm  rear Ø {rear:.2f} mm  seat {meta['seat']}")
        manifest["designs"].append(meta)

    path = os.path.join(ROOT, "manifest.json")
    with open(path, "w") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")
    print("wrote", path)
    if not all_ok:
        raise SystemExit("mesh validation failed")


if __name__ == "__main__":
    main()
