const fs=require('fs'),path=require('path');
const dir=__dirname;
let pw;try{pw=require('playwright')}catch{pw=require('/home/box/.local/lib/node_modules/playwright')}
(async()=>{
 const b=await pw.chromium.launch();
 const left=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});
 await left.goto('file://'+path.join(dir,'step-session.html')+'?s=flow-done');
 await left.evaluate('document.fonts.ready');
 await left.evaluate(()=>{
   document.querySelector('.visible .check-row-link').classList.add('is-pressed');
   document.querySelector('.visible .statusbar > span').textContent='12:45';
 });
 const pos=await left.locator('.visible .check-row-link').first().boundingBox();
 const detailImage=await left.locator('.visible').screenshot();
 const p=await b.newPage({viewport:{width:900,height:940},deviceScaleFactor:2});
 const img=f=>'data:image/png;base64,'+fs.readFileSync(f).toString('base64');
 const x=Math.round(pos.x+pos.width-80);
 const y=Math.round(pos.y+pos.height/2);
 await p.setContent('<style>*{box-sizing:border-box}body{margin:0;font-family:Inter,sans-serif}#board{width:900px;padding:24px;background:#e8e8e3;color:#191919;display:grid;grid-template-columns:390px 48px 390px;gap:12px}.label{font-size:18px;font-weight:650;margin-bottom:12px}.screen{position:relative;border-radius:12px;overflow:hidden}img{display:block;width:390px}.arrow{display:flex;align-items:center;justify-content:center;color:#191919}.tap{position:absolute;width:38px;height:38px;border-radius:50%;background:rgba(49,84,213,.18);border:2px solid rgba(49,84,213,.75);left:'+(x-19)+'px;top:'+(y-19)+'px}.tap:after{content:"";position:absolute;inset:10px;border-radius:50%;background:#3154d5;border:2px solid white}</style><div id="board"><div><div class="label">Tap an End state</div><div class="screen"><img src="'+('data:image/png;base64,'+detailImage.toString('base64'))+'"><div class="tap"></div></div></div><div class="arrow"><svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16m-6-6 6 6-6 6"/></svg></div><div><div class="label">Open its evidence</div><div class="screen"><img src="'+img(path.join(dir,'evidence-mobile-passed.png'))+'"></div></div></div>');
 await p.evaluate('Promise.all([...document.images].map(i=>i.decode()))');
 await p.locator('#board').screenshot({path:path.join(dir,'flow-endstate-to-evidence.png')});
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
