"""Bereitet das von Capacitor erzeugte Android-Projekt vor (läuft im GitHub-Build)."""
import os, re, shutil
from PIL import Image, ImageDraw

RES = 'android/app/src/main/res'
MAN = 'android/app/src/main/AndroidManifest.xml'

# 1) Berechtigungen für pünktliche Benachrichtigungen
m = open(MAN, encoding='utf-8').read()
extra = ('    <uses-permission android:name="android.permission.USE_EXACT_ALARM" />\n'
         '    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" android:maxSdkVersion="32" />\n')
if 'USE_EXACT_ALARM' not in m:
    m = m.replace('</manifest>', extra + '</manifest>')
open(MAN, 'w', encoding='utf-8').write(m)

# 2) App-Symbol aus icon-512.png
src = Image.open('icon-512.png').convert('RGBA')
for d, px in {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}.items():
    folder = f'{RES}/mipmap-{d}'
    os.makedirs(folder, exist_ok=True)
    img = src.resize((px, px), Image.LANCZOS)
    img.save(f'{folder}/ic_launcher.png')
    img.save(f'{folder}/ic_launcher_foreground.png')
    mask = Image.new('L', (px, px), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, px - 1, px - 1), fill=255)
    rnd = Image.new('RGBA', (px, px), (0, 0, 0, 0))
    rnd.paste(img, (0, 0), mask)
    rnd.save(f'{folder}/ic_launcher_round.png')
shutil.rmtree(f'{RES}/mipmap-anydpi-v26', ignore_errors=True)
shutil.rmtree(f'{RES}/drawable-v24', ignore_errors=True)

# 2b) Startbild: weiß mit App-Symbol statt Capacitor-Logo
for root, _, files in os.walk(RES):
    for f in files:
        if f == 'splash.png':
            fp = os.path.join(root, f)
            w, h = Image.open(fp).size
            bg = Image.new('RGBA', (w, h), (255, 255, 255, 255))
            side = max(64, min(w, h) // 4)
            ic = src.resize((side, side), Image.LANCZOS)
            bg.paste(ic, ((w - side) // 2, (h - side) // 2), ic)
            bg.save(fp)

# 3) kleines Symbol für die Benachrichtigungsleiste (weiß, Wellenlinie)
os.makedirs(f'{RES}/drawable', exist_ok=True)
open(f'{RES}/drawable/ic_stat_luftdruck.xml', 'w', encoding='utf-8').write('''<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
    <path android:fillColor="#00000000" android:strokeColor="#FFFFFF" android:strokeWidth="2.4"
        android:strokeLineCap="round" android:strokeLineJoin="round"
        android:pathData="M2,13 C5,5 8,5 11,13 C14,21 17,21 20,11 L22,8"/>
</vector>
''')
print('Android-Projekt vorbereitet')
