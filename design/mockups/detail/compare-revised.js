const fs=require('fs'),path=require('path');
const dir=__dirname;
let pw;try{pw=require('playwright')}catch{pw=require('/home/box/.local/lib/node_modules/playwright')}
(async()=>{
 const b=await pw.chromium.launch();
 const p=await b.newPage({viewport:{width:844,height:1000},deviceScaleFactor:2});
 const img=f=>'data:image/png;base64,'+fs.readFileSync(path.join(dir,f)).toString('base64');
 const items=[['Previous card version','before-revised/task-detail-mobile-running.png'],['Revised','task-detail-mobile-running.png']];
 await p.setContent('<style>*{box-sizing:border-box}body{margin:0;font-family:Inter,sans-serif}#board{display:grid;grid-template-columns:390px 390px;gap:16px;padding:24px;background:#e8e8e3;color:#191919;width:844px}.label{font-size:18px;font-weight:650;margin-bottom:10px}img{display:block;width:390px;border-radius:12px}</style><div id="board">'+items.map(([l,f])=>'<div><div class="label">'+l+'</div><img src="'+img(f)+'"></div>').join('')+'</div>');
 await p.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())));
 await p.locator('#board').screenshot({path:path.join(dir,'compare-v12-revised.png')});
 await p.setViewportSize({width:390,height:844});
 await p.goto('file://'+path.join(dir,'detail.html')+'?s=task-detail-mobile-needsyou');
 await p.evaluate(()=>document.querySelector('.visible').classList.add('dark'));
 await p.locator('.visible').screenshot({path:'/tmp/v12-revised-dark.png'});
 console.log(await p.evaluate(()=>[...document.querySelectorAll('.frame')].map(f=>({id:f.id,priority:f.querySelectorAll('.priority').length,icons:[...f.querySelectorAll('.steps .loop-icon svg')].map(e=>e.getBoundingClientRect().width)}))));
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
