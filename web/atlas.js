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
function choose(k){
 if(!values.has(k))return;
 $(field()).value=k===selection?'':k;
 $('search').value='';refresh();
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
  if(!data||data.level!==q.get('level'))options('area',Object.entries(result.names).sort((a,b)=>a[1].localeCompare(b[1])),'All Canada');
  if(!data||data.group!==q.get('group'))options('origin',result.choices.map(c=>[c,c]),'All birthplaces');
  data={...result,names:result.names||data.names,level:q.get('level'),group:q.get('group')};
  const newLayer=mode+next;
  if(layer!==newLayer){zoom=1;dx=dy=0;layer=newLayer}
  bounds=box;shapes=features.map(f=>({...f,key:dest()?f.id:next==='provinces'?f.name:f.id}));
  const changed=selection!==$(field()).value;
  selection=$(field()).value;values=new Map(data.ranking);max=data.ranking[0]?.[1]||0;
  if(changed){
   zoom=1;dx=dy=0;
   const feature=shapes.find(f=>f.key===selection);
   if(feature&&shapes.length>1000){
    const [a,b,c,d]=feature.rect,[x,y,X,Y]=bounds;
    const scale=Math.min((canvas.clientWidth-24)/(X-x),(canvas.clientHeight-26)/(Y-y));
    zoom=Math.max(1,Math.min(32,.3*(X-x)/(c-a),.3*(Y-y)/(d-b)));
    dx=scale*zoom*(X+x-a-c)/2;dy=scale*zoom*(Y+y-b-d)/2;
   }
  }
  render();
 }catch(e){
  cache.delete(next);
  if(ticket===seq)$('message').textContent=e.message+'. Results have not updated. Reset all to retry.';
 }finally{
  if(ticket===seq){$('busy').textContent='';$('list').inert=false;canvas.style.pointerEvents=''}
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
 if(!bounds)return;
 canvas.style.touchAction=zoom>1?'none':'pan-y';
 const w=canvas.clientWidth,h=canvas.clientHeight,r=devicePixelRatio||1;
 canvas.width=w*r;canvas.height=h*r;
 const [x,y,X,Y]=bounds;
 size=Math.min((w-24)/(X-x),(h-26)/(Y-y))*zoom;
 ctx.setTransform(size*r,0,0,size*r,r*(w/2+dx-size*(X+x)/2),r*(h/2+dy-size*(Y+y)/2));
 transform=ctx.getTransform();ctx.lineJoin='round';
 for(const {key,path} of shapes){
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
 if(drag&&zoom>1){dx=drag.dx+e.clientX-drag.x;dy=drag.dy+e.clientY-drag.y;draw();return}
 cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
  const f=hit(e),tip=$('tip');tip.hidden=!f;canvas.style.cursor=f&&values.has(f.key)?'pointer':zoom>1?'grab':'default';
  if(!f)return;
  tip.textContent=(dest()?data.names[f.key]||f.name:f.key)+' · '+(values.has(f.key)?fmt(values.get(f.key)):'Unavailable');
  tip.style.left=Math.max(0,Math.min(canvas.clientWidth-tip.offsetWidth-6,e.offsetX+12))+'px';
  tip.style.top=Math.max(0,e.offsetY-tip.offsetHeight-10)+'px';
 });
};
canvas.onpointerleave=()=>{cancelAnimationFrame(frame);$('tip').hidden=true};
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,dx,dy};$('tip').hidden=true};
canvas.onpointercancel=()=>drag=null;
canvas.onpointerup=e=>{
 if(drag&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5){const f=hit(e);if(f)choose(f.key)}
 drag=null;
};
function scale(factor){
 const next=Math.min(64,Math.max(1,zoom*factor));dx*=next/zoom;dy*=next/zoom;zoom=next;
 if(zoom===1)dx=dy=0;
 canvas.style.touchAction=zoom>1?'none':'pan-y';draw();
}
$('plus').onclick=()=>scale(1.6);$('minus').onclick=()=>scale(1/1.6);$('fit').onclick=()=>scale(0);
new ResizeObserver(draw).observe(canvas);refresh();
