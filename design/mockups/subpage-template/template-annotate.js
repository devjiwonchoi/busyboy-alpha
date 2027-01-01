(function(colors){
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
 })(["#3154d5","#8b3fb5","#087f8c","#a75b00","#287344","#c03970","#555a66"])