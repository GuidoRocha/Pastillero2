TC = 1565
def courier(fob, kg, usd_kg=10, gestion=30, der=0.20, tasa=0.03):
    flete = kg*usd_kg
    exc = max(0, fob-400)
    d = exc*der; t = exc*tasa
    iva = 0.21*(fob+flete+d+t)
    tot = fob+flete+d+t+iva+gestion
    perc = 0.30*(fob+flete)  # si se paga con tarjeta en pesos (recuperable)
    return tot, tot*TC, perc*TC
rows = [("A1 mini",219,199,10,"558.080-578.900"),("A1",299,259,14,"919.990-968.900"),("A1 Combo",399,359,17,"1.363.990-1.464.900"),
        ("A2L",469,439,20,"1.236.500-1.473.989"),("A2L Combo",569,None,24,"1.649.600-1.832.900"),("Centauri Carbon",329,None,18,"754.952-1.053.900"),
        ("CC2 Combo",449,None,22,"1.349.900-1.410.900"),("P2S Combo",799,649,28,"3.001.900-3.099.990"),("X2D Combo",899,789,30,"3.268.778-3.717.900"),("X2D solo",649,589,26,"s/d")]
for n,reg,bf,kg,loc in rows:
    for lab,f in (("regular",reg),("BlackFriday",bf)):
        if f is None: continue
        usd,ars,perc = courier(f,kg)
        print(f"{n:16}{lab:12} FOB {f:4} -> USD {usd:7.0f}  ARS {ars:12,.0f}  (+percepcion 30% si tarjeta en pesos: {perc:10,.0f})  local: {loc}")
