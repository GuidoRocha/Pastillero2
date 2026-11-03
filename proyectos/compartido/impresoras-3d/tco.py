# Supuestos (todos inferencia salvo precios citados)
TARIFA = 220      # $/kWh con impuestos (inferencia; Edenor R sin subsidio jun-2026 = 146,55 + cargos/impuestos)
FIL_2Y = 570_000  # filamento 2 anios: 12 kg PLA, 4 PETG, 2 LW-PLA, 1 TPU, 1 PETG-CF
KG_2Y = 20
PLA_G = 22.0      # $/g PLA
AERO_G = 80.275   # $/g Bambu PLA Aero (3DInsumos)
FUS_G = 180       # g LW-PLA fuselaje 1,5 m (inferencia)
# name: precio, repuestos2a, W, g/h, h_carcasa, z_util_mm, piezas_por_placa, multicolor_extra
P = {
 "A1 mini":        (568_000, 130_000,  70, 20, 6.5, 170, 1, 0),
 "A1":             (945_000, 205_000,  95, 22, 6.5, 245, 2, 0),
 "A1 Combo":       (1_414_000,205_000, 95, 22, 6.5, 245, 2, 30_000),
 "A2L":            (1_305_000,210_000,110, 22, 6.5, 315, 3, 0),
 "A2L Combo":      (1_741_000,210_000,110, 22, 6.5, 315, 3, 30_000),
 "Centauri Carbon":(975_000, 170_000, 120, 30, 4.5, 245, 2, 0),
 "CC2 Combo":      (1_380_000,170_000,120, 30, 4.5, 245, 2, 30_000),
 "P2S Combo courier":(2_208_000,200_000,130,30,4.5, 245, 2, 30_000),
 "X2D Combo courier":(2_241_000,220_000,140,30,4.5, 250, 2, 10_000),
 "Ender-3 V3 SE":  (440_000,  90_000, 110, 15, 11, 240, 1, 0),
}
import math
print(f"{'modelo':20}{'horas2a':>8}{'luz2a':>10}{'TCO2a':>12}{'$/h luz':>9}{'carc dir':>10}{'carc+amort':>12}{'secc':>5}{'g/secc':>7}{'$/secc dir':>11}{'$/secc+am':>10}")
for n,(pr,rep,w,gh,hc,z,ppp,mc) in P.items():
    horas = KG_2Y*1000/gh
    luz = horas*w/1000*TARIFA
    tco = pr+rep+luz+FIL_2Y+mc
    luz_h = w/1000*TARIFA
    desg_h = rep/horas
    amort_h = pr/horas
    carc_dir = 200*PLA_G + 3*PLA_G + hc*(luz_h+desg_h)
    carc_am = carc_dir + hc*amort_h
    secc = math.ceil(1500/z)
    g_s = FUS_G*(1+0.05*(secc-1))/secc
    h_s = g_s/12
    s_dir = g_s*AERO_G + h_s*(luz_h+desg_h)
    s_am = s_dir + h_s*amort_h
    print(f"{n:20}{horas:8.0f}{luz:10.0f}{tco:12.0f}{luz_h:9.1f}{carc_dir:10.0f}{carc_am:12.0f}{secc:5d}{g_s:7.1f}{s_dir:11.0f}{s_am:10.0f}")
