const fs=require('fs'),path=require('path');
const {dir,src,doc,esc}=require('./build.js');

module.exports=async function(b,base){
 const loader=await b.newPage();
 await loader.goto('file://'+path.join(dir,'index.html')+'?s=evidence-humancheck-mobile');
 const frames=await loader.evaluate(()=>['evidence-humancheck-mobile','session-local-mobile'].map(id=>document.getElementById(id).outerHTML));
 await loader.close();

 const legend=[
  ['Header','Icon-only back chevron on the left and Settings on the right.','#3154d5'],
  ['Title','Same size and weight: 28px, bold. Long titles wrap.','#8b3fb5'],
  ['Status','Progress on task detail; status line directly below the title on subpages.','#087f8c'],
  ['Sections','Same section title style. Separate sections with whitespace only.','#a75b00'],
  ['Shared row','Icon + text + optional right chevron. Interactive rows have a pressed state.','#287344'],
  ['Bottom action','Same sticky action area, shown only when an action is needed.','#c03970'],
  ['Navigation','Same icon-only bottom navigation.','#555a66']
 ];
 const titles=['Task detail — baseline','End state evidence','Step session'];
 const all=[base.human,...frames];
 const pressedDemo="<div class=\"pressed-demo\"><div class=\"pressed-demo-title\">Shared row — pressed</div><div class=\"pressed-preview\"><svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M14 1.5H6A3 3 0 0 0 3 4.5v15a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3V8.5zM7 12v2h10v-2zm0 4v2h7v-2z\"/></svg><span>setup-report.md</span><svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m9 5 7 7-7 7\"/></svg></div></div>";
 const html='<div class="template-board"><div class="board-head"><div><div class="board-title">BusyBoy — shared task page template</div><div class="board-sub">One template derived from the task detail page. All screens are shown at the same scale.</div></div><div class="board-example">Mockup · example data</div></div>'+
 '<div class="board-columns"><aside class="legend">'+legend.map((l,i)=>'<div class="legend-item" style="--annotation:'+l[2]+'"><span class="legend-number">'+(i+1)+'</span><div><div class="legend-name">'+esc(l[0])+'</div><div class="legend-desc">'+esc(l[1])+'</div></div></div>').join('')+pressedDemo+'</aside>'+
 all.map((f,i)=>'<div class="board-column"><div class="column-title">'+titles[i]+'</div><div class="phone-wrap">'+f+'</div></div>').join('')+
 '</div><div class="board-foot"><span>Evidence: How it was checked → Evidence → Session</span><span>Session: Summary → Activity → Artifacts → Resume</span></div></div>';

 const script='<script>('+function(colors){
   document.querySelectorAll('.phone-wrap').forEach((wrap,index)=>{
    const f=wrap.querySelector('.frame');
    const wr=wrap.getBoundingClientRect();
    const sections=[...f.querySelectorAll('main>.contract')];
    function box(elements){
      const rs=elements.map(e=>e.getBoundingClientRect());
      const left=Math.min(...rs.map(r=>r.left)),top=Math.min(...rs.map(r=>r.top));
      const right=Math.max(...rs.map(r=>r.right)),bottom=Math.max(...rs.map(r=>r.bottom));
      return {x:left-wr.left,y:top-wr.top,w:right-left,h:bottom-top};
    }
    function mark(n,elements,opts={}){
      if(!elements.length||!elements[0])return;
      let r=opts.rect||box(elements);
      if(!opts.noExpand){r={x:r.x-5,y:r.y-4,w:r.w+10,h:r.h+8};}
      const o=document.createElement('div');o.className='slot-outline';
      o.style.cssText='--annotation:'+colors[n-1]+';left:'+r.x+'px;top:'+r.y+'px;width:'+r.w+'px;height:'+r.h+'px;';
      wrap.append(o);
      const marker=document.createElement('div');marker.className='slot-marker';marker.textContent=n;
      const center=opts.markerY??(r.y+r.h/2);
      marker.style.cssText='--annotation:'+colors[n-1]+';top:'+(center-10.5)+'px';
      wrap.append(marker);
      const lead=document.createElement('div');lead.className='slot-lead';
      lead.style.cssText='--annotation:'+colors[n-1]+';top:'+center+'px;width:'+Math.max(0,r.x+5)+'px';
      wrap.append(lead);
    }
    mark(1,[f.querySelector('header.top')],{rect:{x:12,y:47,w:366,h:34},noExpand:true});
    mark(2,[f.querySelector('h1')]);
    if(index===0){const r=box([f.querySelector('.step-section')]);mark(3,[f.querySelector('.step-section')],{rect:{x:r.x-5,y:r.y-2,w:r.w+10,h:r.h+10},noExpand:true});}else mark(3,[f.querySelector('.subpage-status')]);
    const first=sections[0];
    const h2=first.querySelector('h2').getBoundingClientRect();
    mark(4,[first.querySelector('h2')]);
    // Choose a row with a chevron, preferably from the second section.
    const rows=index===0?[...f.querySelectorAll('.criteria li,.plan li')]:[...f.querySelectorAll('.subpage-row')];
    const row=index===0?f.querySelector('.criteria .tap-row'):index===1?f.querySelectorAll('.subpage-row')[2]:f.querySelectorAll('.subpage-row')[1];
    mark(5,[row],{noExpand:true});
    const action=f.querySelector('.detail-action');
    if(action)mark(6,[action],{rect:{x:20,y:action.getBoundingClientRect().top-wr.top+4,w:350,h:action.getBoundingClientRect().height-8},noExpand:true});
    else{
      const nav=f.querySelector('footer.bottom').getBoundingClientRect();
      mark(6,[],{});
      const y=nav.top-wr.top-64;
      mark(6,[f],{rect:{x:20,y:y+4,w:350,h:56},noExpand:true});
      const empty=document.createElement('div');
      empty.textContent='No action — area omitted';
      empty.style.cssText='position:absolute;z-index:9;left:20px;top:'+(y+4)+'px;width:350px;height:56px;display:flex;align-items:center;justify-content:center;color:#c03970;font-size:14px;pointer-events:none';
      wrap.append(empty);
    }
    mark(7,[f.querySelector('footer.bottom .nav')],{rect:{x:12,y:f.querySelector('footer.bottom').getBoundingClientRect().top-wr.top+3,w:366,h:49},noExpand:true});
   });
 }.toString()+')('+JSON.stringify(legend.map(l=>l[2]))+')<\/script>';

 // Module-relative closing is avoided below; script is written as a separate file.
 fs.writeFileSync(path.join(dir,'template-annotate.js'),script.replace(/^<script>/,'').replace(/<\/script>$/,''));
 fs.writeFileSync(path.join(dir,'template.html'),doc('BusyBoy — shared task page template',html+'<script src="template-annotate.js"><\/script>','<link rel="stylesheet" href="template.css">').replace('<body class="gallery">','<body class="template-body">'));
 const p=await b.newPage({viewport:{width:1622,height:1080},deviceScaleFactor:1});
 p.on('pageerror',e=>console.error('template error',e.message));
 await p.goto('file://'+path.join(dir,'template.html'));
 await p.evaluate(()=>document.fonts.ready);
 await p.locator('.template-board').screenshot({path:path.join(dir,'template.png')});
 console.log('template',await p.evaluate(()=>{
   const board=document.querySelector('.template-board').getBoundingClientRect();
   return {frames:[...document.querySelectorAll('.phone-wrap .frame')].map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]}),
   outside:[...document.querySelectorAll('.template-board *')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.height&&(r.left<board.left||r.right>board.right||r.top<board.top||r.bottom>board.bottom)}).map(e=>e.className).slice(0,20)};
 }));
 await p.close();
};
