const fs=require('fs'),path=require('path');
const dir=__dirname;
let pw;try{pw=require('playwright')}catch{pw=require('/home/box/.local/lib/node_modules/playwright')}
(async()=>{
 const b=await pw.chromium.launch();
 const p=await b.newPage({viewport:{width:844,height:1000},deviceScaleFactor:2});
 const img=f=>'data:image/png;base64,'+fs.readFileSync(path.join(dir,f)).toString('base64');
 const items=[['Before','before-tags/task-detail-mobile-needsyou.png'],['After','task-detail-mobile-needsyou.png']];
 await p.setContent('<style>*{box-sizing:border-box}body{margin:0;font-family:Inter,sans-serif}#board{display:grid;grid-template-columns:390px 390px;gap:16px;padding:24px;background:#e8e8e3;color:#191919;width:844px}.label{font-size:18px;font-weight:650;margin-bottom:10px}img{display:block;width:390px;border-radius:12px}</style><div id="board">'+items.map(([l,f])=>'<div><div class="label">'+l+'</div><img src="'+img(f)+'"></div>').join('')+'</div>');
 await p.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())));
 await p.locator('#board').screenshot({path:path.join(dir,'compare-tags.png')});
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
