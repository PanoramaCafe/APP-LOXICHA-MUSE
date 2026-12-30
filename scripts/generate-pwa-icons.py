#!/usr/bin/env python3
"""Genera los iconos PWA propios de APP RESTAURANTE (Bloque H).

Diseño original, sin copiar marcas: toldo de tienda en franjas
terracota/crema sobre fondo café oscuro, con taza crema al centro.
Se dibuja con Pillow en alta resolución y se reduce (antialias).
Salida: public/icons/icon-{192,512}.png, maskable-512.png,
apple-touch-icon.png (180). Reejecutar tras cambiar el diseño:
  python3 scripts/generate-pwa-icons.py
"""
import os

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "icons")

CAFE = (43, 26, 18)        # --cafe-950
TERRACOTA = (178, 58, 31)  # --cafe-800
TERRACOTA_CLARO = (224, 100, 60)  # --cafe-600
CREMA = (251, 248, 243)    # --crema
CREMA_SUAVE = (243, 231, 218)  # --cafe-100


def draw(size: int, maskable: bool = False) -> Image.Image:
    scale = 4
    s = size * scale
    img = Image.new("RGB", (s, s), CAFE)
    d = ImageDraw.Draw(img)
    # Zona segura maskable: el dibujo vive en el 80% central.
    pad = int(s * (0.14 if maskable else 0.07))
    x0, y0, x1, y1 = pad, pad, s - pad, s - pad
    w, h = x1 - x0, y1 - y0

    # Toldo: franjas alternadas con borde inferior ondulado.
    awning_top = y0 + int(h * 0.10)
    awning_bottom = y0 + int(h * 0.34)
    stripes = 6
    stripe_w = w / stripes
    for i in range(stripes):
        color = TERRACOTA if i % 2 == 0 else CREMA_SUAVE
        sx0 = x0 + i * stripe_w
        sx1 = x0 + (i + 1) * stripe_w
        d.rectangle([sx0, awning_top, sx1, awning_bottom], fill=color)
        # Semicírculo del borde ondulado.
        r = stripe_w / 2
        d.pieslice([sx0, awning_bottom - r, sx1, awning_bottom + r],
                   start=0, end=180, fill=color)
    # Remate superior del toldo.
    d.rounded_rectangle(
        [x0 - int(w * 0.02), awning_top - int(h * 0.045),
         x1 + int(w * 0.02), awning_top + int(h * 0.02)],
        radius=int(h * 0.03), fill=TERRACOTA_CLARO)

    # Taza crema al centro, con asa y vapor.
    cup_w, cup_h = int(w * 0.44), int(h * 0.30)
    cx0 = x0 + (w - cup_w) // 2
    cy0 = y0 + int(h * 0.52)
    cx1, cy1 = cx0 + cup_w, cy0 + cup_h
    # Vapor: dos curvas suaves.
    for fx in (0.38, 0.58):
        vx = x0 + int(w * fx)
        d.arc([vx - int(w * 0.045), y0 + int(h * 0.40),
               vx + int(w * 0.045), y0 + int(h * 0.52)],
              start=300, end=120, fill=CREMA_SUAVE, width=int(s * 0.016))
    # Asa.
    d.arc([cx1 - int(cup_w * 0.10), cy0 + int(cup_h * 0.18),
           cx1 + int(cup_w * 0.30), cy0 + int(cup_h * 0.72)],
          start=270, end=90, fill=CREMA, width=int(s * 0.035))
    # Cuerpo de la taza (trapecio redondeado abajo).
    d.polygon([(cx0, cy0), (cx1, cy0),
               (cx1 - int(cup_w * 0.10), cy1),
               (cx0 + int(cup_w * 0.10), cy1)], fill=CREMA)
    d.rounded_rectangle(
        [cx0 + int(cup_w * 0.08), cy1 - int(cup_h * 0.22),
         cx1 - int(cup_w * 0.08), cy1 + int(cup_h * 0.06)],
        radius=int(cup_h * 0.14), fill=CREMA)
    # Café dentro de la taza.
    d.ellipse([cx0 + int(cup_w * 0.06), cy0 - int(cup_h * 0.07),
               cx1 - int(cup_w * 0.06), cy0 + int(cup_h * 0.10)],
              fill=TERRACOTA)
    # Plato.
    plate_y = cy1 + int(h * 0.075)
    d.rounded_rectangle(
        [cx0 - int(cup_w * 0.16), plate_y,
         cx1 + int(cup_w * 0.16), plate_y + int(h * 0.035)],
        radius=int(h * 0.02), fill=CREMA_SUAVE)

    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    draw(192).save(os.path.join(OUT, "icon-192.png"))
    draw(512).save(os.path.join(OUT, "icon-512.png"))
    draw(512, maskable=True).save(os.path.join(OUT, "maskable-512.png"))
    draw(180).save(os.path.join(OUT, "apple-touch-icon.png"))
    print("Iconos PWA generados en public/icons/")


if __name__ == "__main__":
    main()
