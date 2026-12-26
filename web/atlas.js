const $=id=>document.getElementById(id), fmt=n=>n==null?'—':n.toLocaleString('en-CA'),
 palette=['#d7eae5','#abdacf','#72c4b5','#3aa39a','#16827e','#075e63','#103e4a'],
 canvas=$('map'), ctx=canvas.getContext('2d'), cache=new Map();
let mode='dest', data, shapes=[], bounds, selection, values=new Map(), max=0, seq=0, layer='',
 zoom=1, dx=0, dy=0, drag=null, transform, size=1, shown=[], limit=40;
const dest=()=>mode==='dest', field=()=>dest()?'area':'origin',
 label=k=>dest()?(data.names[k]||k):k, text=id=>$(id).selectedOptions[0]?.textContent;
function options(id,entries,first){
 const el=$(id), previous=el.value, frag=document.createDocumentFragment();
 frag.append(new Option(first,''));
 for(const [k,v] of entries)frag.append(new Option(v,k));
 el.replaceChildren(frag);el.value=previous;
 if(el.selectedIndex<0)el.selectedIndex=0;
 delete el.dataset.pending;
}
function item(name,n,largest,button=false){
 const el=document.createElement(button?'button':'div'), row=document.createElement('div'),
 title=document.createElement('span'), num=document.createElement('b'), track=document.createElement('div'), bar=document.createElement('i');
 el.className=button?'entry':'metric';row.className='row';track.className='track';
 title.textContent=name;num.textContent=fmt(n);row.append(title,num);
 bar.style.width=(largest?100*n/largest:0)+'%';track.append(bar);el.append(row,track);return el;
}
function profile(id,rows){
 const largest=Math.max(0,...Object.values(rows));
 $(id).replaceChildren(...Object.entries(rows).map(([k,v])=>item(k,v,largest)));
}
async function choose(k,fallback){
 if(!values.has(k)){
  if(phone.matches)showDetails(fallback||k,false);
  return;
 }
 const selecting=k!==selection;
 $(field()).value=selecting?k:'';
 $('search').value='';
 if(phone.matches)showPage('map');
 const updated=await refresh();
 if(updated&&phone.matches&&selecting&&document.body.dataset.view==='map')showDetails(label(k),true);
}
function more(){
 const frag=document.createDocumentFragment();
 for(const [key,n] of shown.slice(limit-40,limit)){
  const el=item(label(key),n,max,true);
  el.classList.toggle('active',selection===key);el.setAttribute('aria-pressed',selection===key);
  el.onclick=()=>choose(key);frag.append(el);
 }
 $('list').append(frag);
}
function rank(){
 const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const query=normalize($('search').value.trim());
 shown=data.ranking.filter(([k])=>normalize(label(k)).includes(query));
 limit=40;$('list').replaceChildren();$('list').scrollTop=0;more();
 if(!shown.length)$('list').textContent=query?'No matching places.':'No reported counts for this selection.';
 const mapped=new Set(shapes.map(s=>s.key)), absent=shown.filter(([k])=>!mapped.has(k)).length;
 $('coverage').textContent=fmt(shown.length)+' places'+(absent?' · '+fmt(absent)+' available only in the list':'');
}
$('list').onscroll=function(){if(this.scrollTop+this.clientHeight>=this.scrollHeight-50&&limit<shown.length){limit+=40;more()}};
$('search').oninput=()=>data&&rank();
function render(){
 const area=$('area').value, origin=$('origin').value, status=$('status').value,
 place=area?data.names[area]:'Canada', name=text('status'), count=data.statuses[status];
 $('title').textContent=name+' in '+place;
 $('subtitle').textContent=origin?'Born in '+origin:'All birthplaces';
 $('big').textContent=fmt(count);
 const denom=origin?data.population:data.statuses.Total;
 $('share').textContent=denom&&count!=null?(100*count/denom).toFixed(1)+'% of '+(origin?name.toLowerCase():'all residents')+' here':count==null?'No reported count':'People';
 $('rankTitle').textContent=dest()?'Destinations':'Birthplaces';
 $('context').textContent=dest()?name+(origin?' born in '+origin:' from all birthplaces')+' across Canada':name+' living in '+place;
 $('clear').textContent=selection?(dest()?'All Canada':'All birthplaces'):'';
 $('max').textContent=fmt(max);
 $('ramp').title='Square-root scale. Darker areas have more people.';
 profile('ages',data.age);profile('genders',data.gender);
 const {Total,...statuses}=data.statuses;
 profile('statuses',statuses);profile('periods',data.periods);

 rank();draw();
}
async function refresh(){
 stopMotion();pointers.clear();drag=pinch=null;
 closePickers.forEach(close=>close());
 $('areaSearch').disabled=$('originSearch').disabled=true;
 const ticket=++seq, q=new URLSearchParams({mode});
 for(const k of ['level','group','status','area','origin'])q.set(k,$(k).value);

 const next=dest()?q.get('level'):q.get('group')==='Province'?'provinces':q.get('group');
 $('busy').textContent='Loading…';$('message').textContent='';$('tip').hidden=true;
 $('dest').setAttribute('aria-pressed',dest());$('originTab').setAttribute('aria-pressed',!dest());
 $('level').hidden=!dest();$('group').hidden=dest();
 $('list').inert=true;canvas.style.pointerEvents='none';
 try{
  if(!cache.has(next))cache.set(next,loadMap(next).then(([box,features])=>
   [box,features.map(([id,name,path,rect])=>({id,name,rect,path:new Path2D(path)}))]));
  const [result,[box,features]]=await Promise.all([explore(q),cache.get(next)]);
  if(ticket!==seq)return;
  if(!data||data.level!==q.get('level')||$('area').dataset.pending)options('area',Object.entries(result.names).sort((a,b)=>a[1].localeCompare(b[1])),'All Canada');
  if(!data||data.group!==q.get('group')||$('origin').dataset.pending)options('origin',result.choices.map(c=>[c,c]),'All birthplaces');
  data={...result,names:result.names||data.names,level:q.get('level'),group:q.get('group')};
  const newLayer=mode+next;
  if(layer!==newLayer){zoom=1;dx=dy=0;layer=newLayer}
  bounds=box;shapes=features.map(f=>({...f,key:dest()?f.id:next==='provinces'?f.name:f.id}));
  const changed=selection!==$(field()).value;
  selection=$(field()).value;values=new Map(data.ranking);max=data.ranking[0]?.[1]||0;
  if(changed){
   zoom=1;dx=dy=0;
   const feature=shapes.find(f=>f.key===selection);
   if(feature&&shapes.length>1000&&canvas.clientWidth){
    const [a,b,c,d]=feature.rect,[x,y,X,Y]=bounds;
    const scale=Math.min((canvas.clientWidth-24)/(X-x),(canvas.clientHeight-26)/(Y-y));
    zoom=Math.max(1,Math.min(32,.3*(X-x)/(c-a),.3*(Y-y)/(d-b)));
    dx=scale*zoom*(X+x-a-c)/2;dy=scale*zoom*(Y+y-b-d)/2;
   }
  }
  render();
  return true;
 }catch(e){
  cache.delete(next);
  if(ticket===seq)$('message').textContent=e.message+'. Results have not updated. Reset all to retry.';
 }finally{
  if(ticket===seq){
   closePickers.forEach(close=>close());
   $('areaSearch').disabled=$('originSearch').disabled=!data;
   $('busy').textContent='';$('list').inert=false;canvas.style.pointerEvents=''}
 }
}
function change(target){
 mode=target;$('search').value='';refresh();
}
$('dest').onclick=()=>change('dest');$('originTab').onclick=()=>change('origin');
$('clear').onclick=()=>chooseClear(field());
function chooseClear(id){$(id).value='';change(mode)}
$('level').onchange=()=>chooseClear('area');$('group').onchange=()=>chooseClear('origin');
for(const k of ['area','origin','status'])$(k).onchange=()=>change(mode);
$('reset').onclick=()=>{
 for(const k of ['level','group','status','area','origin'])$(k).selectedIndex=0;
 zoom=1;dx=dy=0;change('dest');
};
for(const color of palette){let s=document.createElement('i');s.style.background=color;$('ramp').append(s)}
function draw(){
 if(!bounds||!canvas.clientWidth||!canvas.clientHeight)return;
 canvas.style.touchAction=zoom>1?'none':'pan-y';
 const w=canvas.clientWidth,h=canvas.clientHeight,r=devicePixelRatio||1;
 if(canvas.width!==Math.round(w*r)||canvas.height!==Math.round(h*r)){
  canvas.width=Math.round(w*r);canvas.height=Math.round(h*r);
 }else{
  ctx.resetTransform();ctx.clearRect(0,0,canvas.width,canvas.height);
 }
 const [x,y,X,Y]=bounds;
 size=Math.min((w-24)/(X-x),(h-26)/(Y-y))*zoom;
 ctx.setTransform(size*r,0,0,size*r,r*(w/2+dx-size*(X+x)/2),r*(h/2+dy-size*(Y+y)/2));
 transform=ctx.getTransform();ctx.lineJoin='round';
 const inverse=transform.inverse();
 const start=new DOMPoint(0,0).matrixTransform(inverse);
 const end=new DOMPoint(canvas.width,canvas.height).matrixTransform(inverse);
 for(const {key,path,rect} of shapes){
  if(rect[2]<start.x||rect[3]<start.y||rect[0]>end.x||rect[1]>end.y)continue;
  const n=values.get(key);
  ctx.fillStyle=n==null?'#d2dcde':palette[Math.round(6*Math.sqrt(n/(max||1)))];
  ctx.fill(path,'evenodd');ctx.strokeStyle='#ffffff';ctx.lineWidth=(shapes.length>1000 ? .45 : 1)/size;ctx.stroke(path);
 }
 for(const {key,path} of shapes)if(selection===key){
  ctx.strokeStyle='#ee712f';ctx.lineWidth=2.8/size;ctx.stroke(path);
 }
}
function hit(e){
 if(!transform)return;
 const pt=new DOMPoint(e.offsetX*devicePixelRatio,e.offsetY*devicePixelRatio).matrixTransform(transform.inverse());
 ctx.save();ctx.resetTransform();const found=shapes.find(f=>{
  const [x,y,X,Y]=f.rect;
  return pt.x>=x&&pt.x<=X&&pt.y>=y&&pt.y<=Y&&ctx.isPointInPath(f.path,pt.x,pt.y,'evenodd');
 });ctx.restore();return found;
}
let frame;
canvas.onpointermove=e=>{
 if(movePointer(e)||e.pointerType==="touch")return;
 cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
  const f=hit(e),tip=$('tip');tip.hidden=!f;canvas.style.cursor=f&&values.has(f.key)?'pointer':zoom>1?'grab':'default';
  if(!f)return;
  tip.textContent=(dest()?data.names[f.key]||f.name:f.key)+' · '+(values.has(f.key)?fmt(values.get(f.key)):'Unavailable');
  tip.style.left=Math.max(0,Math.min(canvas.clientWidth-tip.offsetWidth-6,e.offsetX+12))+'px';
  tip.style.top=Math.max(0,e.offsetY-tip.offsetHeight-10)+'px';
 });
};
canvas.onpointerleave=()=>{cancelAnimationFrame(frame);$('tip').hidden=true};
const pointers=new Map();
let pinch=null, pendingTap=null, animation=0, targetZoom=1;
const clampZoom=z=>Math.min(64,Math.max(1,z));
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');

function stopMotion(){
 cancelAnimationFrame(animation);
 animation=0;
 clearTimeout(pendingTap?.timer);
 pendingTap=null;
 cancelAnimationFrame(frame);
 $('tip').hidden=true;
}

// Keep the same geographic point under the cursor or moving pinch midpoint.
function zoomAt(next,x,y,moveX=0,moveY=0){
 const ratio=next/zoom;
 dx=x+(dx-x)*ratio+moveX;
 dy=y+(dy-y)*ratio+moveY;
 zoom=next;
 if(zoom===1)dx=dy=0;
 draw();
}
function scale(factor,x=0,y=0){
 const start=zoom;
 const end=clampZoom((animation?targetZoom:zoom)*factor);
 stopMotion();
 targetZoom=end;
 if(reducedMotion.matches||end===start){zoomAt(end,x,y);return}
 const begin=performance.now();
 function tick(now){
  const t=Math.min(1,Math.max(0,(now-begin)/150));
  zoomAt(t===1?end:end+(start-end)*(1-t)**3,x,y);
  animation=t<1?requestAnimationFrame(tick):0;
 }
 animation=requestAnimationFrame(tick);
}

canvas.addEventListener('wheel',e=>{
 if(!bounds||e.shiftKey||e.altKey||!e.deltaY||pointers.size)return;
 const current=animation?targetZoom:zoom;
 // Pass scrolling through to the page at the limits.
 if(!e.ctrlKey&&((current===1&&e.deltaY>0)||(current===64&&e.deltaY<0)))return;
 e.preventDefault();
 const units=e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1;
 const delta=Math.max(-240,Math.min(240,e.deltaY*units));
 scale(Math.exp(-delta*(e.ctrlKey ? .01 : .003)),e.offsetX-canvas.clientWidth/2,e.offsetY-canvas.clientHeight/2);
},{passive:false});

function midpoint(){
 const [a,b]=pointers.values();
 const box=canvas.getBoundingClientRect();
 return {x:(a.x+b.x-box.left-box.right)/2,y:(a.y+b.y-box.top-box.bottom)/2,
         distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
}
function movePointer(e){
 if(!pointers.has(e.pointerId))return false;
 pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
 if(pinch){
  const next=midpoint();
  zoomAt(clampZoom(zoom*next.distance/pinch.distance),pinch.x,pinch.y,next.x-pinch.x,next.y-pinch.y);
  pinch=next;
 }else if(drag&&zoom>1){
  dx=drag.dx+e.clientX-drag.x;
  dy=drag.dy+e.clientY-drag.y;
  draw();
 }
 return true;
}
canvas.onpointerdown=e=>{
 if(e.button!==0||pointers.size>=2)return;
 const previous=pendingTap;
 stopMotion();
 canvas.setPointerCapture(e.pointerId);
 pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
 if(pointers.size===2){
  pinch=midpoint();drag=null;
 }else{
  const twice=previous&&Math.hypot(e.clientX-previous.x,e.clientY-previous.y)<20;
  drag={x:e.clientX,y:e.clientY,dx,dy,twice};
 }
};
canvas.onpointercancel=canvas.onlostpointercapture=e=>{
 if(pointers.delete(e.pointerId)){drag=null;pinch=null}
};
canvas.onpointerup=e=>{
 if(!pointers.delete(e.pointerId))return;
 if(drag&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5){
  if(drag.twice){
   scale(2,e.offsetX-canvas.clientWidth/2,e.offsetY-canvas.clientHeight/2);
  }else{
   const f=hit(e);
   // Wait briefly so a double-click never changes the population filter.
   pendingTap={x:e.clientX,y:e.clientY,timer:setTimeout(()=>{
    pendingTap=null;
    if(f)choose(f.key,f.name);
   },300)};
  }
 }
 drag=null;pinch=null;
};
$('plus').onclick=()=>scale(1.6);$('minus').onclick=()=>scale(1/1.6);$('fit').onclick=()=>scale(0);
const phone=matchMedia('(max-width:700px)');
const details=$('details');
function filters(open){
 $('filters').classList.toggle('open',open);
 $('toggleFilters').setAttribute('aria-expanded',open);
 $('toggleFilters').querySelector('span').textContent=open?'Hide filters':'Filters';
}
function showPage(page){
 stopMotion();
 details.close();
 filters(false);
 document.body.dataset.view=page;
 for(const button of document.querySelectorAll('nav [data-page]')){
  if(button.dataset.page===page)button.setAttribute('aria-current','page');
  else button.removeAttribute('aria-current');
 }
 window.scrollTo(0,0);
 if(page==='map')draw();
}
for(const button of document.querySelectorAll('nav [data-page]')){
 button.onclick=()=>showPage(button.dataset.page);
}
$('toggleFilters').onclick=()=>filters(!$('filters').classList.contains('open'));
$('doneFilters').onclick=()=>{filters(false);window.scrollTo(0,0)};
$('resetPhone').onclick=()=>{showPage('map');$('reset').click()};
phone.onchange=()=>showPage('map');
function showDetails(name,available){
 $('detailName').textContent=name;
 $('detailContext').textContent=dest()
  ?text('status')+' \u00b7 '+$('subtitle').textContent
  :$('title').textContent;
 $('detailCount').textContent=available?$('big').textContent:'Unavailable';
 $('detailShare').textContent=available?$('share').textContent:'No reported count for this selection.';
 $('openProfile').hidden=$('clearDetail').hidden=!available;
 details.showModal();
}
$('openProfile').onclick=()=>showPage('profile');
$('closeDetails').onclick=()=>details.close();
$('clearDetail').onclick=()=>{details.close();chooseClear(field())};
details.onclick=e=>{if(e.target===details&&e.clientY<details.getBoundingClientRect().top)details.close()};
let startY;
const grip=$('grip');
grip.onpointerdown=e=>{startY=e.clientY;grip.setPointerCapture(e.pointerId)};
grip.onpointermove=e=>{
 if(startY!==undefined)details.style.transform='translateY('+Math.max(0,e.clientY-startY)+'px)';
};
grip.onpointerup=e=>{
 if(e.clientY-startY>55)details.close();
 startY=undefined;details.style.transform='';
};
grip.onpointercancel=details.onclose=()=>{startY=undefined;details.style.transform=''};
const closePickers = [placePicker('area'),placePicker('origin')];
new ResizeObserver(draw).observe(canvas);
refresh();
