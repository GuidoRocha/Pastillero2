#!/usr/bin/env python3
"""blender_tmd.py: escena 3D low-poly isometrica del amortiguador de masa (TMD) de Taipei 101, hecha con bpy.

Autocontenido: no usa assets externos. Construye la escena, anima 60 s a 30 fps con keyframes y renderiza
fotogramas PNG numerados a una carpeta, para ensamblarlos despues con ffmpeg junto al wav de make_shorts.py.

Uso (los parametros van despues de "--"):
    python3 blender_tmd.py -- --out out --frame 400 --res-x 540 --res-y 960 --samples 8 --engine CYCLES
    blender -b -P blender_tmd.py -- --out C:\\shorts\\frames --engine EEVEE          (Blender instalado)

Parametros:
    --out CARPETA     carpeta de salida (se crea). Fotogramas: PREFIJO0001.png, PREFIJO0002.png, ...
    --prefix TEXTO    prefijo del nombre de archivo (por defecto vacio: 0001.png)
    --fps N           fotogramas por segundo (30)
    --duration S      segundos totales (60). Las fases de la animacion se escalan en proporcion.
    --res-x / --res-y resolucion (1080 x 1920)
    --samples N       muestras por pixel (Cycles: samples; EEVEE: taa_render_samples). 8 para prueba, 64 para final.
    --engine EEVEE|CYCLES|WORKBENCH   motor. Si EEVEE no puede arrancar sin pantalla, pasa solo a CYCLES.
    --device CPU|GPU  dispositivo de Cycles (CPU). GPU activa CUDA/OptiX si Blender los ve.
    --start / --end   rango de fotogramas a renderizar (1 .. fps*duration)
    --frame N         un solo fotograma
    --no-denoise      apaga el denoiser de Cycles (OpenImageDenoise)
    --blend ARCHIVO   guarda ademas la escena como .blend para abrirla en Blender
    --no-render       solo construye (y guarda el .blend si se pidio), sin renderizar

Variables de entorno:
    BLENDER_TMD_FORCE_EEVEE=1   saltea la deteccion y fuerza EEVEE aunque no se vea libEGL (Linux).
    LIBGL_ALWAYS_SOFTWARE=1     en Linux sin GPU, con Mesa instalado (apt: libegl1 libegl-mesa0 libgl1-mesa-dri),
                                EEVEE renderiza por software (lento: 15 s por fotograma a 540x960, solo para probar).

Escala: 1 unidad = 25 m aprox. La torre mide 22 unidades con la aguja (Taipei 101: 508 m).
Vista: camara ortografica isometrica (65 grados de inclinacion, 45 de giro) a la derecha-adelante de la torre:
se ven las caras +X (derecha en pantalla, con el hueco) y -Y (izquierda), y el techo.
"""
import math
import os
import platform
import sys
import time
import ctypes.util
import random

import bpy
import bmesh
from mathutils import Vector, Matrix

# ---------- parametros ----------
DEFAULTS = dict(out="out", prefix="", fps=30, duration=60.0, res_x=1080, res_y=1920, samples=8, engine="CYCLES",
                device="CPU", start=None, end=None, frame=None, no_denoise=False, blend=None, no_render=False)


def parse_args():
    """Lee los parametros que vienen despues de "--" (sirve con python3 y con blender -b -P)."""
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    elif os.path.basename(argv[0]).startswith("python") or argv[0].endswith(".py"):
        argv = argv[1:]
    else:
        argv = []
    a = dict(DEFAULTS)
    i = 0
    flags = {"--no-denoise": "no_denoise", "--no-render": "no_render"}
    ints = {"--fps": "fps", "--res-x": "res_x", "--res-y": "res_y", "--samples": "samples", "--start": "start",
            "--end": "end", "--frame": "frame"}
    strs = {"--out": "out", "--prefix": "prefix", "--engine": "engine", "--device": "device", "--blend": "blend"}
    while i < len(argv):
        k = argv[i]
        if k in flags:
            a[flags[k]] = True
            i += 1
        elif k in ints:
            a[ints[k]] = int(argv[i + 1]); i += 2
        elif k == "--duration":
            a["duration"] = float(argv[i + 1]); i += 2
        elif k in strs:
            a[strs[k]] = argv[i + 1]; i += 2
        elif k in ("-h", "--help"):
            print(__doc__); sys.exit(0)
        else:
            raise SystemExit(f"parametro desconocido: {k}\n{__doc__}")
    a["engine"] = a["engine"].upper()
    a["device"] = a["device"].upper()
    return a


# ---------- geometria: constantes de la torre ----------
GROUND = 40.0                       # isla cuadrada: deja ver el cielo detras de la torre
BASE_W, BASE_H = 3.6, 3.4           # pedestal
SEG_N, SEG_H = 8, 1.95              # ocho tramos tipo pagoda
SEG_WB, SEG_WT = 2.55, 2.80         # ancho abajo / arriba de cada tramo (apenas mas ancho arriba)
Z_SEG0 = BASE_H
Z_TOP = Z_SEG0 + SEG_N * SEG_H      # 19.0
CROWN_H, SPIRE_H = 0.9, 2.6
HOLE_SEG = 6                        # el septimo tramo (0-based) lleva el hueco: pisos 87-92
HOLE_HY = 1.05                      # semi-ancho del hueco en Y
HOLE_DEPTH = 1.30                   # profundidad del hueco desde la cara +X
SLAB = 0.15                         # espesor de losa inferior y superior
SPH_R = 0.32                        # radio de la esfera (exagerado para que se lea)
SPH_X = SEG_WB / 2 - 0.55           # centro de la esfera, en coordenadas de la torre
SPH_Y = 0.38
PISTON_H = 0.30                     # altura entre plataforma y base de la esfera
Z_HOLE0 = Z_SEG0 + HOLE_SEG * SEG_H           # 15.1
Z_PLAT = Z_HOLE0 + SLAB                       # piso de la plataforma
Z_CEIL = Z_HOLE0 + SEG_H - SLAB               # cara inferior de la losa superior
Z_SPH = Z_PLAT + PISTON_H + SPH_R             # centro de la esfera
Z_MEZZ = Z_SPH                                # losa intermedia a la altura del ecuador

# ---------- camara ----------
CAM_RX, CAM_RZ = math.radians(65.0), math.radians(45.0)
CAM_DIST = 90.0
# direccion de vista (hacia donde mira la camara) para una camara con rotacion (rx, 0, rz)
VIEW_DIR = Vector((-math.sin(CAM_RX) * math.sin(CAM_RZ), math.sin(CAM_RX) * math.cos(CAM_RZ), -math.cos(CAM_RX)))
SCREEN_RIGHT = Vector((math.cos(CAM_RZ), math.sin(CAM_RZ), 0.0))     # eje horizontal de la pantalla en el mundo
# el viento inclina la torre de lado a lado en pantalla: eje de rotacion perpendicular a SCREEN_RIGHT
TILT_AXIS = Vector((-math.sin(CAM_RZ), math.cos(CAM_RZ), 0.0))       # (-1, 1, 0)/sqrt2: top se mueve hacia +SCREEN_RIGHT

FULL_A = (Vector((0.0, 0.0, 8.8)), 28.0)     # (punto objetivo, ortho_scale vertical): plano general
FULL_B = (Vector((0.0, 0.0, 9.6)), 28.0)
ZOOM_A = (Vector((0.95, 0.32, Z_SPH)), 4.2)   # centro del hueco en pantalla (la profundidad corre la esfera a la izquierda)
ZOOM_B = (Vector((0.95, 0.32, Z_SPH)), 3.7)

# ---------- colores (lineales) ----------
C_SKY_CALM, S_SKY_CALM = (0.45, 0.68, 1.0), 0.8
C_SKY_STORM, S_SKY_STORM = (0.085, 0.095, 0.125), 0.5
SUN_CALM, SUN_STORM = 3.5, 0.9
C_SUN_CALM, C_SUN_STORM = (1.0, 0.95, 0.88), (0.70, 0.75, 0.92)

SWAY_PERIOD = 4.0                   # s, periodo del balanceo


# ---------- utilidades de malla ----------
def new_mat(name, rgb, metallic=0.0, roughness=0.5, emission=0.0):
    m = bpy.data.materials.new(name)
    if m.node_tree is None:        # Blender 4.x: hay que activar los nodos; en 5.x ya vienen (use_nodes esta deprecado)
        m.use_nodes = True
    bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        bsdf = m.node_tree.nodes.new("ShaderNodeBsdfPrincipled")
        out = next(n for n in m.node_tree.nodes if n.type == "OUTPUT_MATERIAL")
        m.node_tree.links.new(bsdf.outputs[0], out.inputs[0])
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission
    m.diffuse_color = (*rgb, 1.0)   # para Workbench / viewport
    return m


def mesh_obj(name, verts, faces, mat, parent=None, smooth=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    if smooth:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    if mat is not None:
        me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if parent is not None:
        ob.parent = parent
    return ob


def bm_obj(name, bm, mat, parent=None, smooth=False, mats=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.update()
    if smooth:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    for m in (mats or [mat]):
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if parent is not None:
        ob.parent = parent
    return ob


BOX_FACES = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]


def box_verts(x0, x1, y0, y1, z0, z1, xy_scale=None):
    """8 vertices de una caja; xy_scale(z) escala X e Y respecto del eje de la torre (para el ensanche pagoda)."""
    vs = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    if xy_scale is not None:
        vs = [(x * xy_scale(z), y * xy_scale(z), z) for x, y, z in vs]
    return vs


def box(name, x0, x1, y0, y1, z0, z1, mat, parent=None, xy_scale=None):
    return mesh_obj(name, box_verts(x0, x1, y0, y1, z0, z1, xy_scale), BOX_FACES, mat, parent)


def seg_scale(z0, z1, wb, wt):
    """Factor de escala XY a la altura z para un tramo que va de ancho wb (abajo) a wt (arriba)."""
    def f(z):
        k = min(1.0, max(0.0, (z - z0) / (z1 - z0)))
        return (wb + (wt - wb) * k) / wb
    return f


def sphere(name, r, mat, parent=None, loc=(0, 0, 0), seg=24, rings=12):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    ob = bm_obj(name, bm, mat, parent, smooth=True)
    ob.location = loc
    return ob


def rod(name, r, mat, parent, base, target, seg=10):
    """Cilindro de radio r cuyo origen esta en `base` y se extiende por su eje local +Y hasta `target`
    (objeto Empty). Una restriccion Stretch To lo mantiene apuntando y estirado hasta el target: sirve
    para cables y pistones que siguen a la esfera cuando oscila."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=1.0)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, 0.5))
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi / 2, 3, "X"))
    ob = bm_obj(name, bm, mat, parent, smooth=True)
    ob.location = base
    c = ob.constraints.new("STRETCH_TO")
    c.target = target
    c.rest_length = 1.0
    c.volume = "NO_VOLUME"
    return ob


def empty(name, parent, loc):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.05
    bpy.context.scene.collection.objects.link(e)
    e.parent = parent
    e.location = loc
    return e


# ---------- construccion de la escena ----------
def reset_scene():
    try:
        bpy.ops.wm.read_factory_settings(use_empty=True)
    except Exception as e:  # sin window manager: limpiar a mano
        print("read_factory_settings fallo, limpio a mano:", e)
        for coll in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras):
            bpy.data.batch_remove(coll)
    return bpy.context.scene


def build_scene(scene, fps, duration):
    T = duration / 60.0                      # escala temporal de las fases (definidas para 60 s)
    scene.render.fps = fps
    scene.frame_start = 1
    scene.frame_end = int(round(duration * fps))

    # materiales
    m_ground = new_mat("Suelo", (0.33, 0.47, 0.30), roughness=0.9)
    m_tower = new_mat("Torre", (0.40, 0.66, 0.64), metallic=0.15, roughness=0.35)
    m_tower2 = new_mat("TorreOscura", (0.30, 0.50, 0.50), metallic=0.15, roughness=0.4)
    m_inner = new_mat("Interior", (0.07, 0.08, 0.11), roughness=0.8)
    m_slab = new_mat("Losa", (0.78, 0.78, 0.80), roughness=0.7)
    m_gold = new_mat("Oro", (1.0, 0.70, 0.18), metallic=0.85, roughness=0.3)
    m_cable = new_mat("Cable", (0.25, 0.26, 0.30), metallic=0.9, roughness=0.35)
    m_piston = new_mat("Piston", (0.85, 0.22, 0.12), metallic=0.4, roughness=0.35)
    m_person = new_mat("Persona", (1.0, 0.42, 0.06), roughness=0.5)
    m_head = new_mat("Cabeza", (1.0, 0.60, 0.25), roughness=0.5)
    m_spire = new_mat("Aguja", (0.75, 0.78, 0.82), metallic=0.8, roughness=0.3)
    m_city = [new_mat(f"Ciudad{i}", c, roughness=0.7) for i, c in
              enumerate([(0.80, 0.78, 0.72), (0.66, 0.70, 0.74), (0.86, 0.72, 0.60)])]

    # suelo
    g = GROUND / 2
    mesh_obj("Suelo", [(-g, -g, 0), (g, -g, 0), (g, g, 0), (-g, g, 0)], [(0, 1, 2, 3)], m_ground)

    # ciudad low-poly alrededor (deterministica)
    rng = random.Random(7)
    for i in range(16):
        ang = rng.uniform(0, 2 * math.pi)
        rad = rng.uniform(4.5, 14.0)
        w = rng.uniform(0.8, 2.0)
        h = rng.uniform(0.7, 3.4)
        cx, cy = rad * math.cos(ang), rad * math.sin(ang)
        box(f"Edificio{i}", cx - w / 2, cx + w / 2, cy - w / 2, cy + w / 2, 0, h, m_city[i % 3])

    # raiz de la torre: todo cuelga de aca; el origen esta en la base para que la rotacion sea la inclinacion
    root = bpy.data.objects.new("TorreRaiz", None)
    root.empty_display_size = 1.0
    scene.collection.objects.link(root)

    # pedestal (apenas mas angosto arriba)
    hb = BASE_W / 2
    box("Pedestal", -hb, hb, -hb, hb, 0, BASE_H, m_tower2, root, seg_scale(0, BASE_H, BASE_W, BASE_W * 0.92))

    # ocho tramos pagoda
    hw = SEG_WB / 2
    for i in range(SEG_N):
        z0 = Z_SEG0 + i * SEG_H
        z1 = z0 + SEG_H
        sc = seg_scale(z0, z1, SEG_WB, SEG_WT)
        if i != HOLE_SEG:
            box(f"Tramo{i + 1}", -hw, hw, -hw, hw, z0, z1, m_tower, root, sc)
            continue
        # tramo con el hueco en la cara +X, construido por partes (sin booleanos)
        xb = hw - HOLE_DEPTH                                     # pared del fondo
        box("HuecoNucleo", -hw, xb, -hw, hw, z0, z1, m_tower, root, sc)
        box("HuecoPilarIzq", xb, hw, -hw, -HOLE_HY, z0, z1, m_tower, root, sc)
        box("HuecoPilarDer", xb, hw, HOLE_HY, hw, z0, z1, m_tower, root, sc)
        box("HuecoPared", xb, xb + 0.02, -HOLE_HY, HOLE_HY, z0, z1, m_inner, root, sc)      # fondo oscuro
        box("HuecoLateralIzq", xb, hw, -HOLE_HY, -HOLE_HY + 0.02, z0, z1, m_inner, root, sc)
        box("HuecoLateralDer", xb, hw, HOLE_HY - 0.02, HOLE_HY, z0, z1, m_inner, root, sc)
        # tres losas: plataforma (piso 87), losa intermedia en L (piso ~90) y techo (piso 92)
        box("LosaPlataforma", xb, hw, -HOLE_HY, HOLE_HY, z0, Z_PLAT, m_slab, root, sc)
        box("LosaTecho", xb, hw, -HOLE_HY, HOLE_HY, Z_CEIL, z1, m_slab, root, sc)
        box("LosaMediaFondo", xb, xb + 0.20, -HOLE_HY, HOLE_HY, Z_MEZZ - 0.04, Z_MEZZ + 0.04, m_slab, root, sc)
        box("LosaMediaDer", xb + 0.20, hw, 0.90, HOLE_HY, Z_MEZZ - 0.04, Z_MEZZ + 0.04, m_slab, root, sc)

    # corona y aguja
    hc = 0.8
    box("Corona", -hc, hc, -hc, hc, Z_TOP, Z_TOP + CROWN_H, m_tower2, root, seg_scale(Z_TOP, Z_TOP + CROWN_H, 1.6, 1.3))
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=0.11, radius2=0.0, depth=SPIRE_H)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, Z_TOP + CROWN_H + SPIRE_H / 2))
    bm_obj("Aguja", bm, m_spire, root)

    # esfera dorada (hija de la raiz: se inclina con la torre y ademas oscila en contrafase)
    sph = sphere("Esfera", SPH_R, m_gold, root, loc=(SPH_X, SPH_Y, Z_SPH))

    # cuatro cables finos desde la losa superior y cuatro pistones inclinados desde la plataforma
    for k in range(4):
        a = math.radians(45 + 90 * k)
        ca, sa = math.cos(a), math.sin(a)
        tgt = empty(f"CableAncla{k}", sph, (0.45 * SPH_R * ca, 0.45 * SPH_R * sa, 0.89 * SPH_R))
        rod(f"Cable{k}", 0.012, m_cable, root, (SPH_X + 0.26 * ca, SPH_Y + 0.26 * sa, Z_CEIL), tgt)
        tgt2 = empty(f"PistonAncla{k}", sph, (0.60 * SPH_R * ca, 0.60 * SPH_R * sa, -0.78 * SPH_R))
        rod(f"Piston{k}", 0.035, m_piston, root, (SPH_X + 0.42 * ca, SPH_Y + 0.42 * sa, Z_PLAT), tgt2)

    # personaje chico naranja: capsula (cilindro + dos semiesferas) mas esfera para la cabeza
    pr, body_h, head_r = 0.045, 0.12, 0.05
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=12, radius1=pr, radius2=pr, depth=body_h)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, pr + body_h / 2))
    r1 = bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=pr)
    bmesh.ops.translate(bm, verts=r1["verts"], vec=(0, 0, pr))
    r2 = bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=pr)
    bmesh.ops.translate(bm, verts=r2["verts"], vec=(0, 0, pr + body_h))
    n_body = len(bm.faces)
    r3 = bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=head_r)
    bmesh.ops.translate(bm, verts=r3["verts"], vec=(0, 0, 2 * pr + body_h + head_r + 0.01))
    bm.faces.ensure_lookup_table()
    for f in bm.faces[n_body:]:
        f.material_index = 1
    person = bm_obj("Persona", bm, m_person, root, smooth=True, mats=[m_person, m_head])
    person.location = (hw - 0.18, -0.30, Z_PLAT)   # adelante a la izquierda: queda debajo de la esfera en pantalla y nunca choca

    # luz solar: viene de adelante-derecha (lado de la camara), un poco mas sobre la cara +X
    sun_d = bpy.data.lights.new("Sol", "SUN")
    sun_d.energy = SUN_CALM
    sun_d.color = C_SUN_CALM
    sun_d.angle = math.radians(3.0)
    sun = bpy.data.objects.new("Sol", sun_d)
    scene.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(52.0), 0.0, math.radians(70.0))

    # mundo con color de cielo (la camara ortografica lo ve de fondo)
    world = bpy.data.worlds.new("Cielo")
    if world.node_tree is None:
        world.use_nodes = True
    bg = next((n for n in world.node_tree.nodes if n.type == "BACKGROUND"), None)
    if bg is None:
        bg = world.node_tree.nodes.new("ShaderNodeBackground")
        out = next((n for n in world.node_tree.nodes if n.type == "OUTPUT_WORLD"), None) or world.node_tree.nodes.new("ShaderNodeOutputWorld")
        world.node_tree.links.new(bg.outputs[0], out.inputs[0])
    bg.inputs[0].default_value = (*C_SKY_CALM, 1.0)
    bg.inputs[1].default_value = S_SKY_CALM
    world.color = C_SKY_CALM
    scene.world = world

    # camara ortografica isometrica 9:16
    cam_d = bpy.data.cameras.new("Camara")
    cam_d.type = "ORTHO"
    cam_d.sensor_fit = "VERTICAL"      # ortho_scale = alto visible en unidades del mundo
    cam_d.clip_start = 0.5
    cam_d.clip_end = 400.0
    cam = bpy.data.objects.new("Camara", cam_d)
    scene.collection.objects.link(cam)
    cam.rotation_euler = (CAM_RX, 0.0, CAM_RZ)
    scene.camera = cam

    animate(scene, root, sph, cam, sun_d, bg, fps, T)
    return dict(root=root, sphere=sph, camera=cam, sun=sun, world=world, person=person)


# ---------- animacion ----------
def smoothstep(k):
    k = min(1.0, max(0.0, k))
    return k * k * (3 - 2 * k)


def envelope(t, points):
    """Interpola suavemente una lista [(t, valor), ...] ordenada por t."""
    if t <= points[0][0]:
        return points[0][1]
    for (t0, v0), (t1, v1) in zip(points, points[1:]):
        if t <= t1:
            return v0 + (v1 - v0) * smoothstep((t - t0) / (t1 - t0))
    return points[-1][1]


def cam_pose(target, ortho):
    return target - VIEW_DIR * CAM_DIST, ortho


def animate(scene, root, sph, cam, sun_d, bg, fps, T):
    """Fases (en segundos, para 60 s; T las escala):
    0-6 plano general con viento; 6-12 la camara se acerca al hueco; 12-40 la esfera oscila en contrafase;
    40-50 tormenta (cielo y sol) y la oscilacion crece; 50-60 vuelve la calma y la camara se aleja."""
    n_frames = scene.frame_end

    def fr(t_s):
        return int(round(t_s * T * fps)) + 1

    # inclinacion de la torre (grados) y amplitud de la esfera (unidades) a lo largo del tiempo
    tilt_env = [(0, 0.6), (40, 0.6), (44, 1.3), (50, 1.3), (56, 0.45), (60, 0.45)]
    sph_env = [(0, 0.0), (11, 0.0), (13, 0.12), (40, 0.12), (44, 0.24), (50, 0.24), (56, 0.12), (60, 0.12)]

    root.rotation_mode = "AXIS_ANGLE"
    sph_rest = Vector((SPH_X, SPH_Y, Z_SPH))
    frames = list(range(1, n_frames + 1, 2))
    if frames[-1] != n_frames:
        frames.append(n_frames)
    for f in frames:
        t = (f - 1) / fps
        tn = t / T                                   # tiempo normalizado a la escala de 60 s
        phase = math.sin(2 * math.pi * t / SWAY_PERIOD)
        ang = math.radians(envelope(tn, tilt_env)) * phase
        root.rotation_axis_angle = (ang, TILT_AXIS.x, TILT_AXIS.y, TILT_AXIS.z)
        root.keyframe_insert("rotation_axis_angle", index=0, frame=f)
        # la esfera se queda atras: contrafase respecto de la cima de la torre
        off = -envelope(tn, sph_env) * phase
        sph.location = sph_rest + SCREEN_RIGHT * off
        sph.keyframe_insert("location", frame=f)

    # camara: (segundo, punto objetivo, ortho_scale)
    for t_s, (target, ortho) in [(0, FULL_A), (6, FULL_B), (12, ZOOM_A), (40, ZOOM_B), (50, ZOOM_B), (60, FULL_B)]:
        loc, sc = cam_pose(target, ortho)
        cam.location = loc
        cam.data.ortho_scale = sc
        f = fr(t_s)
        cam.keyframe_insert("location", frame=f)
        cam.data.keyframe_insert("ortho_scale", frame=f)

    # tormenta: color y fuerza del mundo, energia y color del sol
    for t_s, storm in [(40, 0.0), (43.5, 1.0), (50, 1.0), (54, 0.0)]:
        f = fr(t_s)
        col = [a + (b - a) * storm for a, b in zip(C_SKY_CALM, C_SKY_STORM)]
        bg.inputs[0].default_value = (*col, 1.0)
        bg.inputs[1].default_value = S_SKY_CALM + (S_SKY_STORM - S_SKY_CALM) * storm
        bg.inputs[0].keyframe_insert("default_value", frame=f)
        bg.inputs[1].keyframe_insert("default_value", frame=f)
        sun_d.energy = SUN_CALM + (SUN_STORM - SUN_CALM) * storm
        sun_d.color = [a + (b - a) * storm for a, b in zip(C_SUN_CALM, C_SUN_STORM)]
        sun_d.keyframe_insert("energy", frame=f)
        sun_d.keyframe_insert("color", frame=f)


# ---------- motor de render ----------
def eevee_available():
    """EEVEE necesita un contexto OpenGL/Metal/Vulkan aunque no haya pantalla. En Linux sin pantalla lo
    da libEGL (driver de GPU o Mesa); si no existe, Blender aborta el proceso entero, asi que hay que
    decidir antes de intentar."""
    if os.environ.get("BLENDER_TMD_FORCE_EEVEE") == "1":
        return True
    if platform.system() != "Linux":
        return True
    if os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"):
        return True
    return ctypes.util.find_library("EGL") is not None


def set_engine(scene, requested, samples, device, denoise):
    eng = requested
    if eng in ("EEVEE", "BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        if not eevee_available():
            print("AVISO: EEVEE no puede arrancar sin pantalla aca (no hay libEGL ni DISPLAY): uso CYCLES.")
            eng = "CYCLES"
        else:
            ok = False
            for ident in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):   # 4.2-4.5 usa _NEXT; 5.x volvio a BLENDER_EEVEE
                try:
                    scene.render.engine = ident
                    ok = True
                    break
                except TypeError:
                    pass
            if not ok:
                print("AVISO: ningun identificador de EEVEE sirve en esta version: uso CYCLES.")
                eng = "CYCLES"
            else:
                ee = scene.eevee
                ee.taa_render_samples = samples
                for prop, val in (("use_shadows", True), ("use_raytracing", True), ("shadow_ray_count", 2),
                                  ("shadow_step_count", 4), ("use_shadow_jitter_viewport", False)):
                    if hasattr(ee, prop):
                        try:
                            setattr(ee, prop, val)
                        except Exception:
                            pass
                return scene.render.engine
    if eng == "WORKBENCH":
        if not eevee_available():
            print("AVISO: Workbench tambien necesita OpenGL: uso CYCLES.")
            eng = "CYCLES"
        else:
            scene.render.engine = "BLENDER_WORKBENCH"
            scene.display.shading.light = "STUDIO"
            scene.display.shading.color_type = "MATERIAL"
            return scene.render.engine
    scene.render.engine = "CYCLES"
    cy = scene.cycles
    cy.samples = samples
    cy.use_adaptive_sampling = True
    cy.use_denoising = denoise
    for prop, val in (("denoiser", "OPENIMAGEDENOISE"), ("denoising_use_gpu", False), ("max_bounces", 4),
                      ("diffuse_bounces", 2), ("glossy_bounces", 3), ("transmission_bounces", 0), ("volume_bounces", 0),
                      ("transparent_max_bounces", 2), ("caustics_reflective", False), ("caustics_refractive", False)):
        try:
            setattr(cy, prop, val)
        except Exception:
            pass
    cy.device = "CPU"
    if device == "GPU":
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            chosen = None
            for dtype in ("OPTIX", "CUDA", "HIP", "ONEAPI", "METAL"):
                try:
                    prefs.compute_device_type = dtype
                except TypeError:
                    continue
                if hasattr(prefs, "refresh_devices"):
                    prefs.refresh_devices()
                else:
                    prefs.get_devices()
                gpus = [d for d in prefs.devices if d.type != "CPU"]
                if gpus:
                    chosen = dtype
                    for d in prefs.devices:
                        d.use = d.type != "CPU"
                    break
            if chosen:
                cy.device = "GPU"
                print(f"Cycles en GPU ({chosen}): {[d.name for d in prefs.devices if d.use]}")
            else:
                print("AVISO: no se encontro GPU para Cycles, uso CPU.")
        except Exception as e:
            print("AVISO: no pude activar la GPU para Cycles, uso CPU:", e)
    scene.render.use_persistent_data = True
    return scene.render.engine


def setup_output(scene, args):
    r = scene.render
    r.resolution_x, r.resolution_y = args["res_x"], args["res_y"]
    r.resolution_percentage = 100
    r.film_transparent = False
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGB"
    r.image_settings.color_depth = "8"
    r.image_settings.compression = 15
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    os.makedirs(args["out"], exist_ok=True)
    r.filepath = os.path.join(os.path.abspath(args["out"]), args["prefix"] + "####")


def render(scene, args):
    if args["frame"] is not None:
        start = end = args["frame"]
    else:
        start = args["start"] or 1
        end = args["end"] or scene.frame_end
    scene.frame_start, scene.frame_end = start, end
    n = end - start + 1
    print(f"Render {scene.render.engine} {args['res_x']}x{args['res_y']} muestras={args['samples']} "
          f"fotogramas {start}-{end} ({n}) -> {scene.render.filepath}", flush=True)
    t0 = time.time()
    bpy.ops.render.render(animation=True)
    dt = time.time() - t0
    print(f"Listo: {n} fotogramas en {dt:.1f} s = {dt / n:.2f} s/fotograma", flush=True)
    return dt / n


def main():
    args = parse_args()
    scene = reset_scene()
    t0 = time.time()
    build_scene(scene, args["fps"], args["duration"])
    print(f"Escena construida en {time.time() - t0:.1f} s: {len(scene.objects)} objetos, "
          f"{scene.frame_end} fotogramas a {args['fps']} fps", flush=True)
    setup_output(scene, args)
    eng = set_engine(scene, args["engine"], args["samples"], args["device"], not args["no_denoise"])
    print("Motor:", eng, "| dispositivo Cycles:", scene.cycles.device if eng == "CYCLES" else "-", flush=True)
    if args["blend"]:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args["blend"]), copy=True)
        print("Escena guardada en", os.path.abspath(args["blend"]))
    if not args["no_render"]:
        render(scene, args)


if __name__ == "__main__":
    main()


# =====================================================================================================
# INSTRUCCIONES PARA WINDOWS (PC del dueño: i9-10900K, GTX 1650 Super 4 GB)
# =====================================================================================================
# 1) Instalar Blender desde https://www.blender.org/download/ (4.2 LTS o mas nuevo; 5.x tambien sirve).
#    Este script se probo con bpy 5.2 (el modulo de Python de Blender 5.2). No hace falta instalar bpy
#    con pip en Windows: alcanza con Blender, que trae su propio Python.
#    Instalar tambien ffmpeg (https://www.gyan.dev/ffmpeg/builds/ -> "release essentials") y agregarlo al PATH.
#
# 2) Probar un fotograma chico (sale en segundos):
#    cd C:\shorts
#    "C:\Program Files\Blender Foundation\Blender 4.2\blender.exe" -b -P blender_tmd.py -- --out C:\shorts\prueba --frame 400 --res-x 540 --res-y 960 --engine EEVEE
#    Abrir C:\shorts\prueba\0400.png: tienen que verse el hueco, la esfera dorada, los cables y el muñeco.
#
# 3) Render completo (1800 fotogramas a 1080x1920). EEVEE usa la GTX 1650 solo:
#    blender -b -P blender_tmd.py -- --out C:\shorts\frames --engine EEVEE --samples 32
#    Si se corta a la mitad, se retoma con --start N (N = el ultimo numero que falta), por ejemplo --start 901.
#    Alternativa con Cycles en GPU (mas lento pero con sombras suaves y reflejos reales):
#    blender -b -P blender_tmd.py -- --out C:\shorts\frames --engine CYCLES --device GPU --samples 32
#    Para abrir la escena y moverla a mano:  blender -b -P blender_tmd.py -- --no-render --blend C:\shorts\tmd.blend
#
# 4) Ensamblar con el wav de la voz (taipei-101-damper.wav lo genera make_tmd.py / make_tmd_v2.py):
#    ffmpeg -y -framerate 30 -i C:\shorts\frames\%04d.png -i C:\shorts\taipei-101-damper.wav ^
#       -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -c:a aac -b:a 160k -shortest -movflags +faststart ^
#       C:\shorts\taipei-101-damper-3d.mp4
#    Si la voz dura mas o menos de 60 s, renderizar con --duration SEGUNDOS para que las fases coincidan,
#    o ajustar la velocidad del video con -vf "setpts=PTS*k".
#    Los subtitulos palabra por palabra (captions.py) se pueden pintar sobre cada PNG con PIL antes de
#    ensamblar, o directamente sobre los fotogramas que ffmpeg lee: PIL abre el PNG, draw_pop_captions, guarda.
#
# Tiempos medidos (contenedor Linux, 4 nucleos, Cycles CPU, 8 muestras + denoiser): 1,8 s/fotograma a 540x960
# y 7,2 s a 1080x1920 (26 s con 32 muestras). 1800 fotogramas a 1080x1920: 3,6 h con 8 muestras o 13 h con 32.
# En el i9-10900K (10 nucleos) Cycles CPU deberia tardar un tercio de eso; con EEVEE en la GTX 1650 Super, esta
# escena (58 objetos, sin texturas) sale a menos de 1 s por fotograma: 1800 fotogramas en 10 a 30 minutos.
#
# Notas:
#  - "-b" es modo sin ventana; "-P" ejecuta el script; todo lo que va despues de "--" lo lee este script.
#  - En Windows con GPU no hace falta la variable BLENDER_TMD_FORCE_EEVEE: la deteccion da por hecho que hay OpenGL.
#  - 4 GB de VRAM alcanzan de sobra: la escena tiene ~60 objetos y ninguna textura.
# =====================================================================================================
