import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
from PIL import Image, ImageDraw
screens=["chat","tasks","detail","evidence","session","settings"]
for name,w,h in [("mobile",390,844),("tablet",768,1024),("desktop",1280,800)]:
    screens=["chat","tasks","detail","evidence","session","settings"] + (["chat-hover"] if name=="desktop" else [])
    gap=24
    sheet=Image.new("RGB",(len(screens)*w+(len(screens)+1)*gap, h+2*gap+32),(236,236,234))
    d=ImageDraw.Draw(sheet)
    for i,s in enumerate(screens):
        im=Image.open(f"shots/{s}-{w}-light.png")
        x=gap+i*(w+gap)
        sheet.paste(im,(x,gap+32))
        d.text((x,gap),f"{s} {w}x{h} light",fill=(20,20,20))
    sheet.save(f"shots/sheet-{name}.png")
