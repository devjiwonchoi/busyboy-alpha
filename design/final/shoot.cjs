
/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require("/workspace/smoke/node_modules/playwright");
const path=require("path");
const screens=["chat","tasks","detail","evidence","session","settings"];
const vps=[[390,844],[768,1024],[1280,800]];
(async()=>{
  const b=await chromium.launch();
  for(const [w,h] of vps){
    for(const theme of ["light","dark"]){
      const p=await b.newPage({viewport:{width:w,height:h}, deviceScaleFactor:1});
      for(const s of screens){
        await p.goto("http://localhost:8765/"+s+".html?theme="+theme);
        await p.waitForTimeout(150);
        if(s==="chat") await p.evaluate(()=>{const b=document.querySelector(".page-body");const a=document.querySelector(".action-card").getBoundingClientRect(); b.scrollTop+=Math.max(0,a.bottom-(b.getBoundingClientRect().bottom-8));});
        await p.screenshot({path:path.resolve(__dirname,"shots",s+"-"+w+"-"+theme+".png")});
      }
      await p.close();
    }
  }
  await b.close();
})();
