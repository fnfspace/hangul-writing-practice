const DATA = Object.create(null);
const AVAILABLE_CHARS = new Set(Object.keys(CHARACTER_FILES)), DATA_REQUESTS = new Map();
const INITIALS = ['ㄱ','ㄴ','ㄷ','ㄹ','ㅁ','ㅂ','ㅅ','ㅇ','ㅈ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
const HANGUL_INITIALS = ['ㄱ','ㄱ','ㄴ','ㄷ','ㄷ','ㄹ','ㅁ','ㅂ','ㅂ','ㅅ','ㅅ','ㅇ','ㅈ','ㅈ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
const TILE=1000, PAD=150, NS='http://www.w3.org/2000/svg';
const $=id=>document.getElementById(id), width=$('width'), speed=$('speed'), gap=$('gap');
let cells=[], current=0, token=0, phase='idle', pointer=null, selectedWord='', randomMode=false;
function el(tag, attrs={}){const node=document.createElementNS(NS,tag);for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);return node;}
function initial(word){const cp=word.codePointAt(0);return cp>=0xAC00&&cp<=0xD7A3?HANGUL_INITIALS[Math.floor((cp-0xAC00)/588)]:null;}
function missingChars(word){return [...new Set([...word].filter(char=>char!==' '&&!AVAILABLE_CHARS.has(char)))];}
function availableWords(word){return WORDS.filter(candidate=>initial(candidate)===initial(word)&&!missingChars(candidate).length);}
function screen(id){for(const name of ['home','wordList','tracing'])$(name).hidden=name!==id;}
function loadCharacter(char){
  if(DATA[char])return Promise.resolve(DATA[char]);
  if(DATA_REQUESTS.has(char))return DATA_REQUESTS.get(char);
  const files=CHARACTER_FILES[char];
  if(!files)return Promise.reject(new Error(`획 데이터 파일을 찾을 수 없습니다: ${char}`));
  const loadJson=file=>{
    const url=file.split('/').map(encodeURIComponent).join('/');
    return fetch(`assets/data/${url}`)
      .then(response=>{if(!response.ok)throw new Error(`${file} (${response.status})`);return response.json();});
  };
  const request=Promise.all([loadJson(files.strokes),loadJson(files.glyph)])
    .then(([annotation,glyph])=>{
      if(annotation.syllable!==char||!Array.isArray(annotation.strokes)||!glyph.svg_path||!glyph.bounds)
        throw new Error(`글자 JSON 형식이 올바르지 않습니다: ${char}`);
      const strokes=annotation.strokes.map(stroke=>stroke.segments.map(segment=>segment.points).filter(points=>points.length>=2)).filter(stroke=>stroke.length);
      if(!strokes.length)throw new Error(`쓸 수 있는 획이 없습니다: ${char}`);
      DATA[char]={path:glyph.svg_path,bounds:glyph.bounds,strokes};
      return DATA[char];
    })
    .catch(error=>{DATA_REQUESTS.delete(char);throw error;});
  DATA_REQUESTS.set(char,request);
  return request;
}
function cancelActivity(){
  token++;
  if(pointer){pointer.line.remove();if(pointer.svg.hasPointerCapture(pointer.id))pointer.svg.releasePointerCapture(pointer.id);pointer=null;}
  cells.forEach(cell=>{if(cell.example.lines)cell.example.lines.flat().forEach(line=>line.getAnimations().filter(animation=>animation.playState!=='finished').forEach(animation=>animation.cancel()));});
}
function home(){cancelActivity();phase='idle';randomMode=false;cells=[];$('examples').replaceChildren();$('practice').replaceChildren();screen('home');}
function showWords(chose){
  cancelActivity();phase='idle';randomMode=false;screen('wordList');$('listTitle').textContent=chose+'으로 시작하는 단어';
  const words=WORDS.filter(word=>initial(word)===chose);$('words').replaceChildren();$('empty').hidden=words.length>0;
  for(const word of words){
    const button=document.createElement('button');button.textContent=word;
    const missing=missingChars(word);
    if(missing.length){button.disabled=true;button.title='획 데이터가 없는 글자: '+missing.join(', ');}
    else button.onclick=()=>startWord(word);
    $('words').append(button);
  }
}
for(const char of INITIALS){const button=document.createElement('button');button.textContent=char;button.onclick=()=>showWords(char);$('initials').append(button);}
const randomWords=WORDS.filter(word=>!missingChars(word).length);
$('randomWord').disabled=!randomWords.length;$('randomEmpty').hidden=randomWords.length>0;
function startRandomWord(){
  const choices=randomWords.length>1?randomWords.filter(word=>word!==selectedWord):randomWords;
  startWord(choices[Math.floor(Math.random()*choices.length)]);
}
$('randomWord').onclick=()=>{randomMode=true;selectedWord='';startRandomWord();};
$('homeButton').onclick=home;
function fit(bounds){const scale=Math.min(TILE/(bounds.xmax-bounds.xmin),TILE/(bounds.ymax-bounds.ymin));return {scale,tx:(TILE-(bounds.xmax-bounds.xmin)*scale)/2-bounds.xmin*scale,ty:(TILE-(bounds.ymax-bounds.ymin)*scale)/2+bounds.ymax*scale};}
function makeCell(char,index,practice){
  const box=document.createElement(practice||char===' '?'div':'button');box.className='cell'+(char===' '?' space':'');
  if(char===' ')return {box};
  if(!practice){box.type='button';box.setAttribute('aria-label',`${char} 시범 다시 보기`);box.onclick=()=>replayCell(index);}
  const item=DATA[char], f=fit(item.bounds), svg=el('svg',{viewBox:`${-PAD} ${-PAD} ${TILE+2*PAD} ${TILE+2*PAD}`,'aria-label':char+(practice?' 따라 쓰기':' 시범')});
  const defs=el('defs'), clip=el('clipPath',{id:`clip-${practice?'p':'d'}-${index}`,clipPathUnits:'userSpaceOnUse'});
  clip.append(el('path',{d:item.path,transform:`matrix(${f.scale} 0 0 ${-f.scale} ${f.tx} ${f.ty})`}));defs.append(clip);svg.append(defs);
  const guides=el('g'), ink=el('g');svg.append(guides,ink);
  const strokes=item.strokes.map(stroke=>stroke.map(points=>points.map(([x,y])=>[x*f.scale+f.tx,-y*f.scale+f.ty])));
  const lines=strokes.map(stroke=>stroke.map(points=>{
    const attrs={points:points.map(p=>p.join(',')).join(' '),'clip-path':`url(#clip-${practice?'p':'d'}-${index})`};
    guides.append(el('polyline',{...attrs,class:'guide'}));
    if(practice)return null;
    const line=el('polyline',{...attrs,class:'demo'});ink.append(line);return line;
  }));
  box.append(svg);return {box,svg,ink,strokes,lines};
}
function setWidths(){document.querySelectorAll('.guide,.demo,.ink').forEach(node=>node.style.strokeWidth=width.value);$('widthOut').textContent=width.value;}
function resetDemo(cell){cell.lines.flat().forEach(line=>{line.getAnimations().forEach(animation=>animation.cancel());const length=line.getTotalLength();line.style.strokeDasharray=length;line.style.strokeDashoffset=length;line.style.opacity=0;});}
function refresh(){
  cells.forEach((cell,index)=>{for(const box of [cell.example.box,cell.practice.box]){box.classList.toggle('active',index===current&&phase!=='done'&&phase!=='idle');box.classList.toggle('done',cell.done);}});
  const letters=cells.filter(cell=>cell.char!==' ');$('progress').textContent=`${letters.filter(cell=>cell.done).length} / ${letters.length}`;
}
function showStart(){
  document.querySelectorAll('.start-marker').forEach(marker=>marker.remove());
  if(phase!=='practice')return;
  const cell=cells[current], point=cell.practice.strokes[cell.step][0][0];
  cell.practice.svg.append(el('circle',{class:'start-marker',cx:point[0],cy:point[1],r:32,fill:'#286d60','pointer-events':'none'}));
}
async function startWord(word){
  cancelActivity();const mine=token;selectedWord=word;cells=[];current=0;phase='idle';$('examples').replaceChildren();$('practice').replaceChildren();$('note').textContent='';$('status').textContent='';
  const chars=[...word], missing=missingChars(word), siblings=availableWords(word), index=siblings.indexOf(word);
  $('previousWord').disabled=randomMode?randomWords.length<=1:index<=0;
  $('nextWord').disabled=randomMode?randomWords.length<=1:index<0||index===siblings.length-1;
  screen('tracing');$('selectedWord').textContent=word;
  if(!chars.some(char=>char!==' ')||missing.length){$('note').textContent=missing.length?'획 데이터가 없는 글자: '+missing.join(', '):'단어가 비어 있습니다.';return;}
  $('status').textContent='글자 데이터를 불러오고 있어요';
  try{await Promise.all([...new Set(chars.filter(char=>char!==' '))].map(loadCharacter));}
  catch(error){if(mine!==token)return;$('status').textContent='';$('note').textContent=`글자 데이터를 불러오지 못했습니다: ${error.message}`;return;}
  if(mine!==token)return;
  chars.forEach((char,index)=>{
    const example=makeCell(char,index,false),practice=makeCell(char,index,true);cells.push({char,example,practice,step:0,done:false});
    $('examples').append(example.box);$('practice').append(practice.box);if(practice.svg)practice.svg.addEventListener('pointerdown',beginStroke);
  });
  cells.forEach(cell=>{if(cell.char!==' ')resetDemo(cell.example);});setWidths();current=cells.findIndex(cell=>cell.char!==' ');
  phase='demo';refresh();$('status').textContent='잠시 후 시범을 시작해요';
  const demoToken=++token;setTimeout(()=>{if(demoToken===token)demonstrate();},1000);
}
function replayCell(index){
  if(phase==='demo')return;
  cancelActivity();current=index;const cell=cells[index];cell.practice.ink.replaceChildren();cell.step=0;cell.done=false;demonstrate();
}
async function demonstrate(){
  const mine=++token, cell=cells[current];phase='demo';showStart();resetDemo(cell.example);refresh();cell.example.box.scrollIntoView({block:'nearest',inline:'nearest'});$('status').textContent='시범을 보고 있어요';
  for(let index=0;index<cell.example.lines.length;index++){
    for(const line of cell.example.lines[index]){
      if(mine!==token)return;const length=line.getTotalLength();line.style.opacity=1;
      const animation=line.animate([{strokeDashoffset:length},{strokeDashoffset:0}],{duration:Math.max(400,length*.7)*(100/Number(speed.value)),easing:'linear',fill:'forwards'});
      await animation.finished.catch(()=>{});if(mine!==token)return;
    }
    if(index+1<cell.example.lines.length)await new Promise(resolve=>setTimeout(resolve,Number(gap.value)));
  }
  if(mine!==token)return;phase='practice';$('status').textContent=`${cell.step+1} / ${cell.practice.strokes.length}획`;showStart();refresh();
}
function svgPoint(svg,event){const point=svg.createSVGPoint();point.x=event.clientX;point.y=event.clientY;const matrix=svg.getScreenCTM();return matrix?point.matrixTransform(matrix.inverse()):null;}
function distance(first,second){return Math.hypot(first[0]-second[0],first[1]-second[1]);}
function sampleStroke(segments){
  const result=[];
  for(const segment of segments){
    if(result.length&&distance(result[result.length-1],segment[0])>1)result.push(segment[0]);
    for(let index=0;index<segment.length-1;index++){const a=segment[index],b=segment[index+1],count=Math.max(1,Math.ceil(distance(a,b)/20));if(!result.length)result.push(a);for(let n=1;n<=count;n++)result.push([a[0]+(b[0]-a[0])*n/count,a[1]+(b[1]-a[1])*n/count]);}
  }
  return result;
}
function beginStroke(event){
  if(phase!=='practice'||event.currentTarget!==cells[current].practice.svg||pointer||event.button!==0)return;
  const svg=event.currentTarget, point=svgPoint(svg,event);if(!point)return;
  const samples=sampleStroke(cells[current].practice.strokes[cells[current].step]),start=[point.x,point.y], tolerance=Number($('tol').value);
  if(!samples.length||distance(start,samples[0])>tolerance){$('status').textContent='획의 시작점부터 다시 써 주세요';return;}
  event.preventDefault();svg.setPointerCapture(event.pointerId);
  const line=el('polyline',{class:'ink',points:start.join(',')});cells[current].practice.ink.append(line);line.style.strokeWidth=width.value;
  pointer={id:event.pointerId,svg,line,samples,points:[start],tolerance};
}
function moveStroke(event){if(!pointer||event.pointerId!==pointer.id)return;const point=svgPoint(pointer.svg,event);if(!point)return;pointer.points.push([point.x,point.y]);pointer.line.setAttribute('points',pointer.points.map(p=>p.join(',')).join(' '));}
function matchesStroke(points,samples,tolerance){
  if(points.length<2||distance(points[0],samples[0])>tolerance||distance(points[points.length-1],samples[samples.length-1])>tolerance)return false;
  let travelled=0,expected=0;
  for(let i=1;i<points.length;i++)travelled+=distance(points[i-1],points[i]);
  for(let i=1;i<samples.length;i++)expected+=distance(samples[i-1],samples[i]);
  if(travelled<expected*.4)return false;
  if(distance(samples[0],samples[samples.length-1])<expected*.15){
    const sampleArea=signedArea(samples),userArea=signedArea(points);
    if(Math.abs(userArea)<Math.abs(sampleArea)*.3||userArea*sampleArea<0)return false;
  }
  return true;
}
function signedArea(pts){let sum=0;for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length];sum+=a[0]*b[1]-b[0]*a[1];}return sum/2;}
function endStroke(event){
  if(!pointer||event.pointerId!==pointer.id)return;
  const active=pointer;pointer=null;
  if(event.type==='pointercancel'||!matchesStroke(active.points,active.samples,active.tolerance)){active.line.remove();$('status').textContent='시작점에서 끝점까지 이어서 다시 써 주세요';return;}
  const cell=cells[current];cell.step++;
  if(cell.step<cell.practice.strokes.length){$('status').textContent=`${cell.step+1} / ${cell.practice.strokes.length}획`;showStart();return;}
  cell.done=true;
  const remaining=cells.findIndex((item,index)=>index>current&&item.char!==' '&&!item.done);
  current=remaining>=0?remaining:cells.findIndex(item=>item.char!==' '&&!item.done);
  if(current<0){phase='done';$('status').textContent='완료!';showStart();refresh();return;}
  demonstrate();
}
$('reset').onclick=()=>startWord(selectedWord);
$('previousWord').onclick=()=>{if(randomMode){startRandomWord();return;}const words=availableWords(selectedWord), index=words.indexOf(selectedWord);if(index>0)startWord(words[index-1]);};
$('nextWord').onclick=()=>{if(randomMode){startRandomWord();return;}const words=availableWords(selectedWord), index=words.indexOf(selectedWord);if(index>=0&&index<words.length-1)startWord(words[index+1]);};
width.oninput=setWidths;speed.oninput=()=>$('speedOut').textContent=speed.value+'%';gap.oninput=()=>$('gapOut').textContent=gap.value+'ms';
$('tol').oninput=()=>$('tolOut').textContent=$('tol').value;
const boards=[...document.querySelectorAll('.board')];boards.forEach((board,index)=>board.addEventListener('scroll',()=>{boards[1-index].scrollLeft=board.scrollLeft;}));
boards.forEach(board=>board.addEventListener('contextmenu',event=>event.preventDefault()));
document.addEventListener('pointermove',moveStroke);document.addEventListener('pointerup',endStroke);document.addEventListener('pointercancel',endStroke);
