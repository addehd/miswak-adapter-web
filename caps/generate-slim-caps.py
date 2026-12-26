#!/usr/bin/env python3
"""Generate five short open-collar Magic Stick cap + matching head STLs (size M).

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
# Short open-collar helpers (reference: green tapered ring, both ends open)
# ---------------------------------------------------------------------------
def flare(z, z0, z1, r0, r1):
    t = _smoothstep(z0, z1, z)
    return lerp(r0, r1, t)


def chamfer_out(z, z_end, r, ch=0.2):
    t = _smoothstep(z_end - ch, z_end, z)
    return r - ch * t * 0.7


def thread_delta(z, th, z0, z1, pitch=1.05, depth=0.20, inner=False):
    if not pitch or pitch > 20 or z < z0 or z > z1:
        return 0.0
    fade = _smoothstep(z0, z0 + 0.28, z) * (1 - _smoothstep(z1 - 0.28, z1, z))
    phase = (z / pitch - th / (2 * math.pi)) % 1.0
    if phase < 0.22:
        s = 1.0
    elif phase < 0.50:
        s = 1.0 - (phase - 0.22) / 0.28
    elif phase < 0.72:
        s = 0.0
    else:
        s = (phase - 0.72) / 0.28
    amp = depth * fade
    return amp * (s - 0.5) * (-1 if inner else 1)


def dash_cut(th, z, z0, z1, n=4, depth=0.10, half_deg=4.2):
    """Hair-thin axial grip dashes on the outer."""
    if z < z0 or z > z1:
        return 0.0
    zfade = math.sin(math.pi * (z - z0) / max(1e-6, z1 - z0))
    half = math.radians(half_deg)
    for k in range(n):
        c = 2 * math.pi * k / n
        d = abs(math.atan2(math.sin(th - c), math.cos(th - c)))
        if d < half:
            return depth * zfade * math.cos(0.5 * math.pi * d / half)
    return 0.0


def hex_outer(th, r_circ, k=0.35):
    t = th % (math.pi / 3) - math.pi / 6
    r_hex = r_circ * math.cos(math.pi / 6) / max(0.25, math.cos(t))
    return lerp(r_circ, r_hex, k)


def make_collet_head(head_len, body_r, thread_z0, thread_z1, pitch=1.05, tab=None, cone_tip_r=3.20):
    """Slim threaded/bayonet head. Thread body stays printable; the nose tapers inside the collar."""
    nz = 48
    z = [head_len * i / (nz - 1) for i in range(nz)]
    slit_start = max(1.15, thread_z1 - 0.55)

    def ro(i, j, zz, th):
        r = flare(zz, 0.0, 0.72, NECK_R, body_r)
        if zz >= 0.72:
            r = body_r
        r += thread_delta(zz, th, thread_z0, thread_z1, pitch=pitch, depth=0.18)
        if tab:
            tz, th0, half_z, half_ang, h = tab
            for k in (th0, th0 + math.pi):
                d = abs(math.atan2(math.sin(th - k), math.cos(th - k)))
                if d < half_ang and abs(zz - tz) < half_z:
                    fade = math.cos(0.5 * math.pi * abs(zz - tz) / half_z) * math.cos(0.5 * math.pi * d / half_ang)
                    r = max(r, body_r + h * fade)
        if zz > thread_z1:
            r = lerp(body_r, cone_tip_r, _smoothstep(thread_z1, head_len, zz))
        return chamfer_out(zz, head_len, r, 0.16)

    def ri(i, j, zz, th):
        if zz < 0.85:
            return 0.0
        return _hex_r(th)

    return lathe_z(z, ro, ri, slit=slit_fn(slit_start, N_SLITS, 0.40, r_ref=body_r),
                   close_bottom=True, close_top=True)


def make_open_collar(cap_len, r_rear, r_front, r_in_rear, r_in_front, *,
                     dashes=0, hex_k=0.0, notches=False, bayonet=None,
                     chamfer=0.18, pitch=1.05, thread=True):
    """Both-ends-open tapered ring. Inner tapers so the front is a thin circle."""
    nz = max(28, int(cap_len * 12))
    z = [cap_len * i / (nz - 1) for i in range(nz)]
    wall_front = r_front - r_in_front
    wall_rear = r_rear - r_in_rear
    assert wall_front >= 0.72, f"front wall {wall_front:.2f} mm too thin"
    assert wall_rear >= 0.72, f"rear wall {wall_rear:.2f} mm too thin"

    def ro(i, j, zz, th):
        t = zz / cap_len
        r = lerp(r_rear, r_front, t ** 0.92)
        if hex_k:
            r = hex_outer(th, r, hex_k)
            r = lerp(r, lerp(r_rear, r_front, t ** 0.92), _smoothstep(cap_len - 0.85, cap_len, zz))
        if dashes:
            r -= dash_cut(th, zz, 0.45, cap_len - 0.55, n=dashes, depth=0.11, half_deg=3.6)
        if notches:
            for k in (0.0, math.pi):
                d = abs(math.atan2(math.sin(th - k), math.cos(th - k)))
                if d < math.radians(8) and zz > cap_len - 1.15:
                    r -= 0.28 * math.cos(0.5 * math.pi * d / math.radians(8))
        r = chamfer_out(zz, cap_len, r, chamfer)
        r -= 0.08 * (1 - _smoothstep(0.0, 0.22, zz))
        return r

    def ri(i, j, zz, th):
        t = zz / cap_len
        r = lerp(r_in_rear, r_in_front, t ** 0.85)
        if thread:
            r += thread_delta(zz, th, 0.35, cap_len - 0.55, pitch=pitch, depth=0.16, inner=True)
        if bayonet:
            tz, half_z, half_ang, extra = bayonet
            in_axial = False
            in_circ = False
            for k in (0.0, math.pi):
                d = abs(math.atan2(math.sin(th - k), math.cos(th - k)))
                if d < half_ang + math.radians(2) and zz < tz + half_z + 0.15:
                    in_axial = True
                rel = (th - k) % (2 * math.pi)
                if abs(zz - tz) < half_z + 0.12 and 0.0 <= rel <= math.pi / 2 + math.radians(4):
                    in_circ = True
            if in_axial or in_circ:
                r = r + extra
        if zz < 0.22:
            r = lerp(r + 0.18, r, zz / 0.22)
        return r

    return lathe_z(z, ro, ri, close_bottom=True, close_top=True)


# ---------------------------------------------------------------------------
# Five short open collars
# ---------------------------------------------------------------------------
# Printable collet around the 5 mm hex bore (circumradius ~2.80) is ~0.80 mm.
BODY_R = BORE_R + 0.80  # ~3.60


def design_razor_collar():
    cap_len, r_rear, r_front = 4.20, 10.88 / 2, 9.28 / 2
    r_in_front = r_front - 0.80
    r_in_rear = BODY_R + 0.18
    seat, head_len = 0.10, 0.10 + cap_len + 0.16
    head = make_collet_head(head_len, BODY_R, thread_z0=0.40, thread_z1=0.10 + cap_len - 0.40,
                            cone_tip_r=r_in_front - 0.12)
    cap = make_open_collar(cap_len, r_rear, r_front, r_in_rear, r_in_front, dashes=4, chamfer=0.14)
    return head, cap, dict(
        id="razor-collar", n=1, name="Razor Collar", subtitle="Short open taper",
        blurb="The tightest, shortest take on the green reference collar — 4.2 mm short, 0.8 mm front wall, four hair-thin grip dashes.",
        cap_len=cap_len, head_len=head_len, seat=seat, explode=12,
        front_od_design=9.20, hole=2 * r_in_front, bore_start=0.85,
    )


def design_micro_taper():
    cap_len, r_rear, r_front = 4.50, 10.08 / 2, 8.46 / 2
    r_in_front = r_front - 0.78
    r_in_rear = BODY_R + 0.16
    seat, head_len = 0.10, 0.10 + cap_len + 0.16
    tab = (1.35, 0.0, 0.38, math.radians(9), 0.20)
    head = make_collet_head(head_len, BODY_R, thread_z0=0.38, thread_z1=0.10 + cap_len - 0.55,
                            pitch=None, tab=tab, cone_tip_r=r_in_front - 0.12)
    cap = make_open_collar(cap_len, r_rear, r_front, r_in_rear, r_in_front, thread=False, chamfer=0.12,
                           bayonet=(1.15, 0.42, math.radians(9.5), 0.24))
    return head, cap, dict(
        id="micro-taper", n=2, name="Micro Taper", subtitle="Quarter-turn paper ring",
        blurb="Even smaller outer circle, 4.5 mm short. A 90° bayonet keeps the wall paper-thin — no full screw thread.",
        cap_len=cap_len, head_len=head_len, seat=seat, explode=12,
        front_od_design=8.40, hole=2 * r_in_front, bore_start=0.80,
    )


def design_coin_ring():
    cap_len, r_od = 3.60, 9.68 / 2
    r_front = r_od
    r_in_front = r_front - 0.82
    r_in_rear = BODY_R + 0.16
    seat, head_len = 0.08, 0.08 + cap_len + 0.14
    head = make_collet_head(head_len, BODY_R, thread_z0=0.34, thread_z1=0.08 + cap_len - 0.32, pitch=0.95,
                            cone_tip_r=r_in_front - 0.10)
    cap = make_open_collar(cap_len, r_od, r_front, r_in_rear, r_in_front, notches=True, chamfer=0.12, pitch=0.95)
    return head, cap, dict(
        id="coin-ring", n=3, name="Coin Ring", subtitle="Ultra-short bezel",
        blurb="A 3.6 mm coin of a collar — chamfered front lip, two tiny finger notches. Barely there when closed.",
        cap_len=cap_len, head_len=head_len, seat=seat, explode=11,
        front_od_design=9.60, hole=2 * r_in_front, bore_start=0.75,
    )


def design_feather_cone():
    cap_len, r_rear, r_front = 5.00, 10.48 / 2, 8.24 / 2
    r_in_front = r_front - 0.78
    r_in_rear = BODY_R + 0.16
    seat, head_len = 0.10, 0.10 + cap_len + 0.16
    head = make_collet_head(head_len, BODY_R, thread_z0=0.38, thread_z1=0.10 + cap_len - 0.55, pitch=1.0,
                            cone_tip_r=r_in_front - 0.10)
    cap = make_open_collar(cap_len, r_rear, r_front, r_in_rear, r_in_front, chamfer=0.10, pitch=1.0)
    return head, cap, dict(
        id="feather-cone", n=4, name="Feather Cone", subtitle="Smooth razor lip",
        blurb="A totally smooth cone, 5.0 mm short, tapering to an 8.2 mm lip. No notches — the purest front circle.",
        cap_len=cap_len, head_len=head_len, seat=seat, explode=12,
        front_od_design=8.20, hole=2 * r_in_front, bore_start=0.80,
    )


def design_slim_hex():
    cap_len = 4.20
    r_rear = 9.80 / 2          # circle envelope; hex_k pulls flats to ~9.4 mm
    r_front = 8.80 / 2
    r_in_front = r_front - 0.78
    r_in_rear = BODY_R + 0.16
    seat, head_len = 0.10, 0.10 + cap_len + 0.16
    head = make_collet_head(head_len, BODY_R, thread_z0=0.40, thread_z1=0.10 + cap_len - 0.40,
                            cone_tip_r=r_in_front - 0.12)
    cap = make_open_collar(cap_len, r_rear, r_front, r_in_rear, r_in_front, hex_k=0.32, chamfer=0.14)
    return head, cap, dict(
        id="slim-hex-ring", n=5, name="Slim Hex-Ring", subtitle="Six-flat micro-collar",
        blurb="A 4.2 mm micro-collar, 9.4 mm across the flats, six ultra-subtle sides and a round thin front circle.",
        cap_len=cap_len, head_len=head_len, seat=seat, explode=12,
        front_od_design=8.80, hole=2 * r_in_front, bore_start=0.82,
    )


DESIGNS = (
    design_razor_collar,
    design_micro_taper,
    design_coin_ring,
    design_feather_cone,
    design_slim_hex,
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
    for name in os.listdir(STL):
        if name.endswith(".stl"):
            os.remove(os.path.join(STL, name))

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
        print(f"    front Ø {front:.2f} mm  rear Ø {rear:.2f} mm  len {meta['cap_len']:.2f}  seat {meta['seat']}")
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



