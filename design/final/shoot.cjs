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
        const origin=s==="settings"?"&from=tasks":"";
        await p.goto("http://localhost:8765/"+s+".html?theme="+theme+origin);
        await p.waitForTimeout(150);
        const file=(name)=>path.resolve(__dirname,"shots",name+"-"+w+"-"+theme+".png");
        if(s==="chat"){
          await p.mouse.move(0,h-1);
          await p.screenshot({path:file("chat-top")});
          if(w===1280){
            await p.locator(".msg-assistant .bubble").hover();
            await p.screenshot({path:file("chat-hover")});
            await p.mouse.move(0,h-1);
          }
          await p.evaluate(async()=>{
            const b=document.querySelector(".page-body");
            document.querySelector(".card .question-actions").scrollIntoView({block:"end"});
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            b.scrollTop=b.scrollHeight;
          });
          await p.waitForTimeout(100);
        }
        await p.screenshot({path:file(s)});
        if(s==="detail"){
          await p.evaluate(()=>{const b=document.querySelector(".page-body");b.scrollTop=b.scrollHeight;});
          await p.screenshot({path:file("detail-bottom")});
        }
      }
      await p.close();
    }
  }
  await b.close();
})();
