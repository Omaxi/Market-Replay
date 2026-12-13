/* Market Replay indicator port.
 * Calculation rules and replay-safety are adapted from OmaxFX/TradePast Pro
 * src/components/IndicatorsPanel.jsx and its timeframe/fvg/marketClock utilities.
 * Market Replay owns the presentation: this module uses its native canvas,
 * theme variables, OHLC data shape and existing dropdown menu.
 */
(() => {
  'use strict';
  const DEFINITIONS = [
    ['st','Supertrend'],['macd','MACD'],['ma','Moving Average'],['bb','Bollinger Bands'],['rsi','RSI'],
    ['atr','ATR'],['adx','ADX'],['vwap','VWAP'],['fractals','Fractals'],
    ['sessions','Sessions'],['sessionBias','Session Bias (TradeSharpe)'],
    ['fvg','Fair Value Gaps'],['htfCandleViewer','HTF Candle Viewer'],
    ['pdhPdl','Previous Candle High/Low'],['ichimoku','Ichimoku Cloud'],['omarnowick','Omar Nowick']
  ];
  const DEFAULTS = {
    ma:{instances:[{id:'ema9',period:9,method:'EMA',color:'#f59e0b'},{id:'ema21',period:21,method:'EMA',color:'#38bdf8'}]},
    bb:{instances:[{id:'bb20',period:20,multiplier:2,color:'#a78bfa'}]},
    rsi:{period:14},atr:{period:14},adx:{period:14},
    vwap:{showDeviationBands:false,color:'#f59e0b',upper1Color:'#f59e0b',lower1Color:'#f59e0b',upper2Color:'#c084fc',lower2Color:'#c084fc'},
    fractals:{leftBars:2,rightBars:2,highColor:'#ef5350',lowColor:'#26a69a'},
    fvg:{showCurrent:true,showHigher:true,higherTimeframe:15},
    htfCandleViewer:{timeframe:240,marketOffsetHours:0},
    pdhPdl:{timeframe:1440,showHigh:true,showLow:true,showOpen:false,showClose:true},
    sessionBias:{},sessionColors:{asia:'#64748b',london:'#38bdf8',newyork:'#f97316'},
    sessions:{asia:{start:'03:00',end:'08:00'},london:{start:'11:00',end:'13:00'},newyork:{start:'16:00',end:'18:00'}},
    ichimoku:{tenkan:9,kijun:26,senkouB:52,displacement:26,showTenkan:true,showKijun:true,showChikou:true,showCloud:true,showCloudOutlines:false},
    omarnowick:{showRiskDash:true,accountCurr:'USD',slPips:30.6,accountBal:100000,riskPercent:2,goldPipMode:'Standard ($0.10)',silverPipMode:'Standard ($0.01)',showBacktest:false,btWins:0,btLosses:0,timezone:'America/New_York',showZone:true,showZoneText:true,zoneTime:'15:00-19:00',zoneColor:'#912424',zoneOpacity:0.12,showAsia:false,showAsiaText:false,asiaTime:'18:00-02:00',asiaColor:'#4169e1',showLon:false,showLonText:false,lonTime:'03:00-09:00',lonColor:'#808080',showNY:false,showNYText:false,nyTime:'08:00-17:00',nyColor:'#16a34a',showNoWick:true,arrowSize:'Small',bullArrowColor:'#16a34a',bearArrowColor:'#ef4444'}
  };
  const safeLoad=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key)||'null')||fallback}catch{return fallback}};
  const active=safeLoad('mr-indicator-active',{});
  if(!Object.prototype.hasOwnProperty.call(active,'st'))active.st=false;
  if(!Object.prototype.hasOwnProperty.call(active,'macd'))active.macd=false;
  // Session ranges are a core chart overlay. One-time migration turns them on
  // for existing users so configured times are actually visible; the normal
  // toolbar toggle can still turn them off and that choice persists.
  try{
    if(localStorage.getItem('mr-session-overlay-v1')!=='enabled'){
      active.sessions=true;
      localStorage.setItem('mr-indicator-active',JSON.stringify(active));
      localStorage.setItem('mr-session-overlay-v1','enabled');
    }
  }catch{active.sessions=true}
  const config={...DEFAULTS,...safeLoad('mr-indicator-config',{} )};
  for(const k of Object.keys(DEFAULTS)) config[k]={...DEFAULTS[k],...(config[k]||{})};
  config.sessions={...DEFAULTS.sessions,...(config.sessions||{})};
  for(const k of Object.keys(DEFAULTS.sessions))config.sessions[k]={...DEFAULTS.sessions[k],...(config.sessions[k]||{})};
  config.sessionColors={...DEFAULTS.sessionColors,...(config.sessionColors||{})};
  // Migrate the previous +3 default: CSV timestamps already represent UTC+3 clock time.
  if(Number(config.htfCandleViewer.marketOffsetHours)===3)config.htfCandleViewer.marketOffsetHours=0;
  const avg=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:0;
  const bounded=(v,min,max,fallback)=>Math.max(min,Math.min(max,Number(v)||fallback));
  const integer=(v,min,max,fallback)=>Math.round(bounded(v,min,max,fallback));
  const bucket=(t,m,offset=0)=>{const sec=m*60,off=offset*3600,week=m===10080?4*86400:0;return Math.floor((t+off-week)/sec)*sec+week-off};
  function aggregate(data,m,offset=0){
    if(m<=1)return data;const out=[];let cur=null;
    for(const b of data){const k=bucket(b.t,m,offset);if(!cur||cur.t!==k){if(cur)out.push(cur);cur={...b,t:k};}
      else{cur.h=Math.max(cur.h,b.h);cur.l=Math.min(cur.l,b.l);cur.c=b.c;cur.v=(cur.v||0)+(b.v||0)}}
    if(cur)out.push(cur);return out;
  }
  function sessionInfo(t){
    // The CSV epoch represents the displayed broker wall-clock (UTC+3).
    // Read its UTC fields directly; adding 10800 here double-shifts sessions.
    const d=new Date(t*1000),minute=d.getUTCHours()*60+d.getUTCMinutes();
    const dateKey=x=>[x.getUTCFullYear(),String(x.getUTCMonth()+1).padStart(2,'0'),String(x.getUTCDate()).padStart(2,'0')].join('-');
    const toMin=v=>{const m=/^(\d{2}):(\d{2})$/.exec(String(v||''));if(!m)return null;const h=Number(m[1]),n=Number(m[2]);return h<24&&n<60?h*60+n:null};
    for(const key of ['asia','london','newyork']){
      const range=config.sessions?.[key]||DEFAULTS.sessions[key],start=toMin(range.start),end=toMin(range.end);
      if(start==null||end==null||start===end)continue;
      const overnight=end<start,inside=overnight?(minute>=start||minute<end):(minute>=start&&minute<end);
      if(!inside)continue;
      const sessionDate=new Date(d);
      if(overnight&&minute<end)sessionDate.setUTCDate(sessionDate.getUTCDate()-1);
      const endDate=new Date(sessionDate);if(overnight)endDate.setUTCDate(endDate.getUTCDate()+1);
      const startTime=Date.UTC(sessionDate.getUTCFullYear(),sessionDate.getUTCMonth(),sessionDate.getUTCDate(),Math.floor(start/60),start%60)/1000;
      const endTime=Date.UTC(endDate.getUTCFullYear(),endDate.getUTCMonth(),endDate.getUTCDate(),Math.floor(end/60),end%60)/1000;
      return{key,label:key==='newyork'?'NEW YORK':key.toUpperCase(),date:dateKey(sessionDate),startTime,endTime};
    }
    return null;
  }
  function detectFvg(candles,tf){
    if(candles.length<3)return[];const zones=[],bull=[],bear=[];
    for(let i=2;i<candles.length;i++){
      const a=candles[i-2],b=candles[i-1],c=candles[i];
      for(let j=bull.length-1;j>=0;j--)if(c.c<bull[j].bottom)bull[j].mitigatedAt=c.t;
      for(let j=bear.length-1;j>=0;j--)if(c.c>bear[j].top)bear[j].mitigatedAt=c.t;
      let direction,top,bottom;
      if(c.l>a.h){direction='bullish';top=c.l;bottom=a.h}
      else if(c.h<a.l&&c.h!==0){direction='bearish';top=a.l;bottom=c.h}
      if(!direction||top<=bottom)continue;
      const z={id:tf+':'+c.t+':'+direction,direction,top,bottom,startTime:c.t,anchorTime:a.t,mitigatedAt:null,timeframe:tf};
      zones.push(z);(direction==='bullish'?bull:bear).push(z);
    }return zones;
  }
  function latestGapPair(zones,cutoff){
    let activeGap=null,mitigated=null;
    zones.filter(z=>z.startTime<=cutoff).sort((a,b)=>a.startTime-b.startTime).forEach(z=>{
      const closed=z.mitigatedAt!=null&&z.mitigatedAt+z.timeframe*60<=cutoff;
      if(closed)mitigated={...z,isIFVG:true};else activeGap={...z,isIFVG:false};
    });return[activeGap,mitigated].filter(Boolean);
  }
  function calculate(data,raw,tf,cursorIndex,rep){
    const completed=rep?data.slice(0,-1):data,C=completed.map(b=>b.c),out={};
    const period=k=>integer(config[k]?.period,2,500,14);
    if(active.ma){(config.ma.instances||[]).forEach((it)=>{
      const p=integer(it.period,2,500,20),alpha=2/(p+1);let e=null;
      out['ma_'+it.id]=completed.map((b,i)=>{if(i+1<p)return null;if(it.method==='EMA'){if(e==null)e=avg(C.slice(0,p));else e=C[i]*alpha+e*(1-alpha);return e;}return avg(C.slice(i-p+1,i+1));});
    });}
    if(active.bb){(config.bb.instances||[]).forEach(it=>{const p=integer(it.period,2,500,20),mult=bounded(it.multiplier,.1,10,2);
      out['bb_'+it.id]=completed.map((b,i)=>{if(i+1<p)return null;const w=C.slice(i-p+1,i+1),m=avg(w),sd=Math.sqrt(avg(w.map(v=>(v-m)**2)));return{mid:m,upper:m+mult*sd,lower:m-mult*sd}})});
    }
    if(active.ichimoku){
      const q=config.ichimoku,tenkan=integer(q.tenkan,1,500,9),kijun=integer(q.kijun,1,500,26),senkouB=integer(q.senkouB,1,500,52),displacement=integer(q.displacement,1,500,26);
      const mid=(i,n)=>{if(i+1<n)return null;let h=-Infinity,l=Infinity;for(let j=i-n+1;j<=i;j++){h=Math.max(h,completed[j].h);l=Math.min(l,completed[j].l)}return(h+l)/2};
      out.ichi=completed.map((b,i)=>{const ten=mid(i,tenkan),kij=mid(i,kijun);return{t:b.t,tenkan:ten,kijun:kij,spanB:mid(i,senkouB),spanA:Number.isFinite(ten)&&Number.isFinite(kij)?(ten+kij)/2:null,chikou:C[i],displacement}});
    }
    if(active.vwap){let day='',pv=0,vol=0,p2=0;out.vwap=completed.map(b=>{
      const key=new Date(b.t*1000).toISOString().slice(0,10);if(key!==day){day=key;pv=0;vol=0;p2=0}
      const v=b.v>0?b.v:1,tp=(b.h+b.l+b.c)/3;pv+=tp*v;p2+=tp*tp*v;vol+=v;const value=pv/vol,sd=Math.sqrt(Math.max(0,p2/vol-value*value));return{value,u1:value+sd,l1:value-sd,u2:value+2*sd,l2:value-2*sd};
    })}
    const needDmi=active.rsi||active.atr||active.adx;
    if(needDmi){
      const tr=[],g=[],l=[],pdm=[],mdm=[];
      completed.forEach((b,i)=>{const prev=completed[i-1],change=prev?b.c-prev.c:0;g.push(Math.max(change,0));l.push(Math.max(-change,0));tr.push(prev?Math.max(b.h-b.l,Math.abs(b.h-prev.c),Math.abs(b.l-prev.c)):b.h-b.l);const up=prev?b.h-prev.h:0,down=prev?prev.l-b.l:0;pdm.push(up>down&&up>0?up:0);mdm.push(down>up&&down>0?down:0)});
      if(active.atr){const p=period('atr');let sm=0;out.atr=completed.map((b,i)=>{if(i<p-1)return null;if(i===p-1)sm=avg(tr.slice(0,p));else sm=(sm*(p-1)+tr[i])/p;return sm})}
      if(active.rsi){const p=period('rsi');let ag=0,al=0;out.rsi=completed.map((b,i)=>{if(i<p)return null;if(i===p){ag=avg(g.slice(1,p+1));al=avg(l.slice(1,p+1))}else{ag=(ag*(p-1)+g[i])/p;al=(al*(p-1)+l[i])/p}return al===0?(ag===0?50:100):100-100/(1+ag/al)})}
      if(active.adx){const p=period('adx');let st=0,sp=0,sm=0,adx=null,dx=[];out.adx=completed.map((b,i)=>{if(i<p)return null;if(i===p){st=tr.slice(1,p+1).reduce((a,v)=>a+v,0);sp=pdm.slice(1,p+1).reduce((a,v)=>a+v,0);sm=mdm.slice(1,p+1).reduce((a,v)=>a+v,0)}else{st-=st/p;st+=tr[i];sp-=sp/p;sp+=pdm[i];sm-=sm/p;sm+=mdm[i]}const plus=st?100*sp/st:0,minus=st?100*sm/st:0,x=plus+minus?100*Math.abs(plus-minus)/(plus+minus):0;dx.push(x);if(dx.length<p)return null;if(adx==null)adx=avg(dx.slice(-p));else adx=(adx*(p-1)+x)/p;return adx})}
    }
    if(active.fractals){const left=integer(config.fractals.leftBars,1,10,2),right=integer(config.fractals.rightBars,1,10,2);out.fractals=[];for(let i=left;i<completed.length-right;i++){const b=completed[i];let hi=true,lo=true;for(let j=1;j<=left;j++){if(completed[i-j].h>=b.h)hi=false;if(completed[i-j].l<=b.l)lo=false}for(let j=1;j<=right;j++){if(completed[i+j].h>=b.h)hi=false;if(completed[i+j].l<=b.l)lo=false}if(hi)out.fractals.push({i,high:true});if(lo)out.fractals.push({i,high:false})}}
    if(active.omarnowick){out.omarnowick={};}
    if(active.sessions){out.sessions=[];const reached=raw.slice(0,cursorIndex+1);const states={};reached.forEach(b=>{const s=sessionInfo(b.t);if(!s)return;const k=s.date+':'+s.key;states[k]??={...s,high:b.h,low:b.l};states[k].high=Math.max(states[k].high,b.h);states[k].low=Math.min(states[k].low,b.l)});out.sessions=Object.values(states)}
    if(active.sessionBias){const reached=raw.slice(0,cursorIndex+1),cutoff=reached.length?reached[reached.length-1].t+60:0;const prev=m=>aggregate(reached,m).filter(b=>b.t+m*60<=cutoff).at(-1);const d=prev(1440),h=prev(240);if(d&&h){const bull=d.c>d.o&&h.c>h.o,bear=d.c<d.o&&h.c<h.o;out.sessionBias={text:bull?'BULLISH':bear?'BEARISH':d.c===d.o?'MIXED':'MIXED',color:bull?'#16a34a':bear?'#dc2626':'#808080'}}else out.sessionBias={text:'WAITING',color:'#808080'}}
    if(active.fvg){const cutoff=raw[cursorIndex]?.t+60||0,cf=config.fvg,cur=detectFvg(data,tf).filter(z=>z.startTime+tf*60<=cutoff),higherTf=Number(cf.higherTimeframe)||15,higher=detectFvg(aggregate(raw.slice(0,cursorIndex+1),higherTf),higherTf).filter(z=>z.startTime+higherTf*60<=cutoff);out.fvg=[...(cf.showCurrent?latestGapPair(cur,cutoff):[]),...(cf.showHigher?latestGapPair(higher,cutoff):[])];}
    if(active.htfCandleViewer||active.pdhPdl){const reached=raw.slice(0,cursorIndex+1),htf=Number(config.htfCandleViewer.timeframe)||240,off=Number(config.htfCandleViewer.marketOffsetHours??3),cur=reached.at(-1);if(cur){const start=bucket(cur.t,htf,off),bars=aggregate(reached.filter(b=>b.t>=start),htf,off);out.htf=bars.at(-1)||null;out.htfPrevious=aggregate(reached,htf,off).filter(b=>b.t<start).at(-1)||null}
      const p=config.pdhPdl,m=Number(p.timeframe)||1440,offset=0,curBucket=bucket(cur?.t||0,m,offset),bars=aggregate(raw,m,offset);out.previous=bars.filter(b=>b.t<curBucket).at(-1)||null}
    return out;
  }
  function render(env){
    const {ctx,cx,cy,py,xOf,D,raw,tf,cursorIndex,i0,i1,PW,H,TX,M,css,fp,line,ind}=env;
    if(!D.length||!M)return;
    const visibleBars=D.slice(0,env.rep?env.N:D.length),reachedRaw=raw.slice(0,cursorIndex+1),data=calculate(visibleBars,reachedRaw,tf,cursorIndex,!!env.rep),lastIndex=Math.min(i1,visibleBars.length-1);
    const path=(values,color,width=1.5,dash=[])=>{ctx.save();ctx.beginPath();let begun=false;values.forEach((v,i)=>{if(!Number.isFinite(v)||i<i0||i>i1){begun=false;return}const x=xOf(i),y=py(v);if(!Number.isFinite(x)||!Number.isFinite(y)){begun=false;return}if(!begun){ctx.moveTo(x,y);begun=true}else ctx.lineTo(x,y)});ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);ctx.stroke();ctx.restore()};
    const pathProjected=(values,color,width=1)=>{ctx.save();ctx.beginPath();let begun=false;const end=Math.min(Math.ceil(env.viewRight??i1),values.length-1);for(let i=Math.max(0,i0);i<=end;i++){const v=values[i];if(!Number.isFinite(v)){begun=false;continue}const x=xOf(i),y=py(v);if(!Number.isFinite(x)||!Number.isFinite(y)){begun=false;continue}if(!begun){ctx.moveTo(x,y);begun=true}else ctx.lineTo(x,y)}ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();ctx.restore()};
    if(active.ma){(config.ma.instances||[]).forEach(it=>{const a=data['ma_'+it.id]||[];path(a,it.color||'#f59e0b',1.6)})}
    if(active.bb){(config.bb.instances||[]).forEach(it=>{const a=data['bb_'+it.id]||[];path(a.map(x=>x?.upper),it.color||'#a78bfa',1);path(a.map(x=>x?.mid),it.color||'#8b5cf6',1);path(a.map(x=>x?.lower),it.color||'#a78bfa',1)})}
    if(active.vwap&&data.vwap){const q=config.vwap;path(data.vwap.map(x=>x.value),q.color||'#f59e0b',1.8);if(q.showDeviationBands){[['u1','upper1Color'],['l1','lower1Color'],['u2','upper2Color'],['l2','lower2Color']].forEach(([k,c])=>path(data.vwap.map(x=>x[k]),q[c]||'#f59e0b',1,[4,3]))}}
    if(active.ichimoku&&data.ichi){
      const q=config.ichimoku,a=data.ichi,disp=integer(q.displacement,1,500,26);
      const cloudA=[],cloudB=[];
      a.forEach((v,i)=>{const idx=i+disp;if(idx<D.length+disp){cloudA[idx]=v.spanA;cloudB[idx]=v.spanB}});
      if(q.showCloud){
        // Fill the space between consecutive Senkou points as connected
        // quadrilaterals. Split a segment at a crossover so its bullish and
        // bearish halves never receive the wrong color.
        const polygon=(pts,color)=>{if(pts.length<3)return;ctx.beginPath();ctx.moveTo(pts[0][0],pts[0][1]);for(let j=1;j<pts.length;j++)ctx.lineTo(pts[j][0],pts[j][1]);ctx.closePath();ctx.fillStyle=color;ctx.fill()};
        const up='rgba(38,166,154,.16)',down='rgba(239,83,80,.16)';
        for(let i=Math.max(1,i0);i<=Math.min(Math.ceil(env.viewRight??i1),a.length-1+disp);i++){
          const a0=cloudA[i-1],b0=cloudB[i-1],a1=cloudA[i],b1=cloudB[i];
          if(![a0,b0,a1,b1].every(Number.isFinite))continue;
          const x0=xOf(i-1),x1=xOf(i);if(!Number.isFinite(x0)||!Number.isFinite(x1))continue;
          const d0=a0-b0,d1=a1-b1;
          if(d0===0||d1===0||Math.sign(d0)===Math.sign(d1)){
            polygon([[x0,py(a0)],[x1,py(a1)],[x1,py(b1)],[x0,py(b0)]],(d0+d1)>=0?up:down);
          }else{
            const f=Math.max(0,Math.min(1,d0/(d0-d1))),xc=x0+(x1-x0)*f,ym=py(a0+(a1-a0)*f);
            polygon([[x0,py(a0)],[xc,ym],[x0,py(b0)]],d0>0?up:down);
            polygon([[xc,ym],[x1,py(a1)],[x1,py(b1)]],d1>0?up:down);
          }
        }
      }
      if(q.showTenkan)path(a.map(x=>x.tenkan),'#2962ff',1.2);
      if(q.showKijun)path(a.map(x=>x.kijun),'#f23645',1.2);
      if(q.showChikou){const lag=[];a.forEach((v,i)=>{if(i>=disp)lag[i-disp]=v.chikou});path(lag,'#8e24aa',1.1)}
      if(q.showCloudOutlines){pathProjected(cloudA,'#26a69a',1);pathProjected(cloudB,'#ef5350',1)}
    }
    if(active.fractals){(data.fractals||[]).forEach(f=>{if(f.i<i0||f.i>i1)return;const b=D[f.i],x=xOf(f.i),y=py(f.high?b.h:b.l);ctx.fillStyle=f.high?(config.fractals.highColor||'#ef5350'):(config.fractals.lowColor||'#26a69a');ctx.beginPath();ctx.moveTo(x,y+(f.high?-9:9));ctx.lineTo(x-4,y+(f.high?0:0));ctx.lineTo(x+4,y);ctx.closePath();ctx.fill()})}
    if(active.sessions){const colors={...DEFAULTS.sessionColors,...(config.sessionColors||{})},cursorEnd=(raw[cursorIndex]?.t||0)+60;(data.sessions||[]).forEach(s=>{
      const visibleEnd=Math.min(s.endTime,cursorEnd),x1=env.timeX?env.timeX(s.startTime):xOf(Math.max(0,D.findIndex(b=>b.t>=s.startTime))),x2=env.timeX?env.timeX(visibleEnd):xOf(Math.min(lastIndex,Math.max(0,D.findIndex(b=>b.t>=visibleEnd))));
      if(!Number.isFinite(x1)||!Number.isFinite(x2)||x2<x1)return;
      const y1=py(s.high),y2=py(s.low),top=Math.min(y1,y2),height=Math.max(2,Math.abs(y2-y1)),color=colors[s.key]||'#64748b';
      ctx.save();ctx.globalAlpha=.19;ctx.fillStyle=color;ctx.fillRect(x1,top,Math.max(1,x2-x1),height);
      ctx.globalAlpha=.95;ctx.strokeStyle=color;ctx.lineWidth=1;ctx.setLineDash([2,3]);ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y1);ctx.moveTo(x1,y2);ctx.lineTo(x2,y2);ctx.stroke();ctx.restore();
      if(cursorEnd>=s.startTime){ctx.save();ctx.fillStyle=color;ctx.font='600 11px sans-serif';ctx.textAlign='left';ctx.fillText(s.label,x1+4,Math.max(13,top-6));ctx.restore()}
    })}
    if(active.fvg){(data.fvg||[]).forEach(z=>{const start=z.anchorTime||z.startTime,end=raw[cursorIndex]?.t+60||z.startTime+tf*60,x1=env.timeX?env.timeX(start):xOf(Math.max(0,D.findIndex(b=>b.t>=start))),x2=env.timeX?env.timeX(end):xOf(lastIndex);if(!Number.isFinite(x1)||!Number.isFinite(x2))return;const bullish=z.direction==='bullish',color=z.isIFVG?'#9ca3af':bullish?'#22c55e':'#ef4444';ctx.save();ctx.globalAlpha=z.isIFVG?.12:.16;ctx.fillStyle=color;ctx.fillRect(x1,py(z.top),Math.max(2,x2-x1),py(z.bottom)-py(z.top));ctx.globalAlpha=.85;ctx.strokeStyle=color;ctx.setLineDash([3,3]);ctx.strokeRect(x1,py(z.top),Math.max(2,x2-x1),py(z.bottom)-py(z.top));ctx.restore()})}
    if(active.pdhPdl&&data.previous){const q=config.pdhPdl,b=data.previous;[['showHigh','h','Previous High','#3b82f6'],['showLow','l','Previous Low','#3b82f6'],['showOpen','o','Previous Open','#d946ef'],['showClose','c','Previous Close','#f59e0b']].forEach(([flag,k,label,color])=>{if(!q[flag])return;const y=py(b[k]);line(0,y,PW,y,color,1,[5,4]);ctx.fillStyle=color;ctx.font='10px sans-serif';ctx.fillText(label,8,y-3)})}
    if(active.htfCandleViewer&&data.htf){const b=data.htf,prev=data.htfPrevious,spacing=18,x=Math.min(PW-24,xOf(lastIndex)+Math.max(100,spacing*5));const candle=(c,xx)=>{if(!c)return;const col=c.c>=c.o?'#26a69a':'#ef4444',yo=py(c.o),yc=py(c.c),yh=py(c.h),yl=py(c.l);ctx.fillStyle=col;ctx.strokeStyle=col;ctx.lineWidth=1.2;ctx.fillRect(xx-7,Math.min(yo,yc),14,Math.max(1.5,Math.abs(yc-yo)));ctx.beginPath();ctx.moveTo(xx,yh);ctx.lineTo(xx,yl);ctx.stroke()};candle(prev,x-26);candle(b,x)}
    if(active.sessionBias&&data.sessionBias){const label='SESSION BIAS  '+data.sessionBias.text;ctx.save();ctx.font='700 11px sans-serif';const w=ctx.measureText(label).width+18,x=Math.max(8,PW-w-12),y=12;ctx.fillStyle=css('--pn');ctx.strokeStyle=css('--bd');ctx.lineWidth=1;ctx.beginPath();ctx.roundRect(x,y,w,25,6);ctx.fill();ctx.stroke();ctx.fillStyle=data.sessionBias.color;ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillText(label,x+9,y+12.5);ctx.restore()}
    if(active.omarnowick){
      const q=config.omarnowick,plotH=Math.max(40,H-TX),lastRaw=raw[cursorIndex];
      const fmtParts=(t,tz)=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(t*1000));const o={};p.forEach(x=>o[x.type]=x.value);return{date:o.year+'-'+o.month+'-'+o.day,minute:Number(o.hour)*60+Number(o.minute),year:Number(o.year),month:Number(o.month),day:Number(o.day)}};
      const range=(v)=>{const m=/^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(String(v||''));return m?{start:+m[1]*60 + +m[2],end:+m[3]*60 + +m[4]}:null};
      const chartSymbol=String(document.getElementById('symn')?.textContent||'').toUpperCase(),metal=chartSymbol.includes('XAU')||chartSymbol.includes('GOLD')||chartSymbol.includes('XAG')||chartSymbol.includes('SILVER'),zoneHours=metal&&q.zoneTime==='15:00-19:00'?'15:00-20:00':q.zoneTime;
      const sessions=[['zone',q.showZone,zoneHours,q.zoneColor,q.showZoneText?'NO TRADING ZONE':''],['asia',q.showAsia,q.asiaTime,q.asiaColor,q.showAsiaText?'ASIA':''],['london',q.showLon,q.lonTime,q.lonColor,q.showLonText?'LONDON':''],['ny',q.showNY,q.nyTime,q.nyColor,q.showNYText?'NEW YORK':'']];
      sessions.forEach(([key,on,time,color,label])=>{
        if(!on)return;const r=range(time);if(!r||r.start===r.end)return;
        let first=null,prev=null,hi=-Infinity,lo=Infinity;
        const flush=(end)=>{if(first==null)return;const x1=env.timeX?env.timeX(first.t):xOf(first.i),x2=env.timeX?env.timeX(end.t):xOf(end.i),y1=py(hi),y2=py(lo);if(Number.isFinite(x1)&&Number.isFinite(x2)){ctx.save();ctx.globalAlpha=Number(q.zoneOpacity??.12);ctx.fillStyle=color;ctx.fillRect(x1,0,Math.max(1,x2-x1),plotH);ctx.globalAlpha=.9;ctx.strokeStyle=color;ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(x1,0);ctx.lineTo(x1,plotH);ctx.moveTo(x2,0);ctx.lineTo(x2,plotH);ctx.stroke();if(label){ctx.globalAlpha=1;ctx.fillStyle=color;ctx.font='600 11px sans-serif';ctx.fillText(label,x1+5,Math.max(14,Math.min(plotH-8,y1-7)))}ctx.restore()}first=null;hi=-Infinity;lo=Infinity};
        for(let i=0;i<=cursorIndex;i++){const b=raw[i];if(!b)continue;const z=fmtParts(b.t,q.timezone||'America/New_York'),overnight=r.end<r.start,inside=overnight?(z.minute>=r.start||z.minute<r.end):(z.minute>=r.start&&z.minute<r.end);
          if(inside){if(!first)first={t:b.t,i};prev={t:b.t,i};hi=Math.max(hi,b.h);lo=Math.min(lo,b.l)}else if(first&&prev){flush(prev);prev=null}}
        if(first&&prev)flush({t:prev.t+tf*60,i:prev.i+1});
      });
      if(q.showZone&&lastRaw&&env.timeX){
        const r=range(zoneHours),tz=q.timezone||'America/New_York';
        if(r){
          const now=fmtParts(lastRaw.t,tz),overnight=r.end<r.start;
          let offset=(overnight?(now.minute>=r.start||now.minute<r.end):now.minute>=r.start)?1:0;
          const date=new Date(Date.UTC(now.year,now.month-1,now.day+offset));
          const dow=date.getUTCDay();if(dow===6)date.setUTCDate(date.getUTCDate()+2);else if(dow===0)date.setUTCDate(date.getUTCDate()+1);
          const toEpoch=minutes=>{const target=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate(),Math.floor(minutes/60),minutes%60);let guess=target;for(let n=0;n<3;n++){const p=fmtParts(guess/1000,tz),actual=Date.UTC(p.year,p.month-1,p.day,Math.floor(p.minute/60),p.minute%60);guess+=target-actual}return guess/1000};
          const start=toEpoch(r.start),endDate=new Date(date);if(overnight)endDate.setUTCDate(endDate.getUTCDate()+1);
          const endTarget=Date.UTC(endDate.getUTCFullYear(),endDate.getUTCMonth(),endDate.getUTCDate(),Math.floor(r.end/60),r.end%60);let endGuess=endTarget;
          for(let n=0;n<3;n++){const p=fmtParts(endGuess/1000,tz),actual=Date.UTC(p.year,p.month-1,p.day,Math.floor(p.minute/60),p.minute%60);endGuess+=endTarget-actual}
          const x1=env.timeX(start),x2=env.timeX(endGuess/1000);
          ctx.save();ctx.strokeStyle=q.zoneColor;ctx.lineWidth=2;ctx.setLineDash([5,4]);
          if(Number.isFinite(x1)&&x1>=0&&x1<=PW){ctx.beginPath();ctx.moveTo(x1,0);ctx.lineTo(x1,plotH);ctx.stroke()}
          if(Number.isFinite(x2)&&x2>=0&&x2<=PW){ctx.beginPath();ctx.moveTo(x2,0);ctx.lineTo(x2,plotH);ctx.stroke()}
          if(Number.isFinite(x1)&&x1>=0&&x1<=PW){ctx.setLineDash([]);ctx.font='600 10px sans-serif';ctx.fillStyle=q.zoneColor;ctx.fillText('NEXT NO-TRADING ZONE',x1+4,12)}
          ctx.restore();
        }
      }
      if(q.showNoWick){for(let i=Math.max(i0,0);i<=Math.min(i1,cursorIndex);i++){const b=D[i];if(!b)continue;const bull=b.c>b.o&&b.o===b.l,bear=b.c<b.o&&b.o===b.h;if(!bull&&!bear)continue;const x=xOf(i),y=py(bull?b.l:b.h),sz=q.arrowSize==='Normal'?7:5;ctx.save();ctx.fillStyle=bull?q.bullArrowColor:q.bearArrowColor;ctx.beginPath();ctx.moveTo(x,y+(bull?sz+2:-sz-2));ctx.lineTo(x-sz,y+(bull?2:-2));ctx.lineTo(x+sz,y+(bull?2:-2));ctx.closePath();ctx.fill();ctx.restore()}}
      if(q.showRiskDash){const symbol=chartSymbol,gold=symbol.includes('XAU')||symbol.includes('GOLD'),silver=symbol.includes('XAG')||symbol.includes('SILVER'),forex=/^[A-Z]{6}/.test(symbol),quote=forex?symbol.slice(3,6):'USD',pip=gold?(q.goldPipMode==='Standard ($0.10)'?.1:.01):silver?(q.silverPipMode==='Standard ($0.01)'?.01:.001):forex?(quote==='JPY'?.01:.0001):.0001,contract=gold?100:silver?5000:100000,pipValue=contract*pip,amount=Math.max(0,Number(q.accountBal)||0)*Math.max(0,Number(q.riskPercent)||0)/100,conversionSupported=q.accountCurr===quote||(gold||silver)&&q.accountCurr==='USD',lot=conversionSupported&&Number(q.slPips)>0&&pipValue>0?amount/(Number(q.slPips)*pipValue):null;
        const lines=[['Risk (%)',(Number(q.riskPercent)||0).toFixed(2)+'% ('+amount.toFixed(2)+' '+q.accountCurr+')'],['Stop Loss (Pips)',String(q.slPips)],['Lot Size',lot==null?'N/A':lot.toFixed(2)]],w=232,h=lines.length*27+16,x=PW-w-12,y=12;ctx.save();ctx.fillStyle=css('--pn');ctx.strokeStyle=css('--bd');ctx.lineWidth=1;ctx.beginPath();ctx.roundRect(x,y,w,h,6);ctx.fill();ctx.stroke();lines.forEach((v,i)=>{ctx.font=i===2?'700 12px sans-serif':'11px sans-serif';ctx.fillStyle=i===2?'#eab308':css('--tx');ctx.textAlign='left';ctx.fillText(v[0],x+10,y+20+i*27);ctx.textAlign='right';ctx.fillText(v[1],x+w-10,y+20+i*27)});ctx.restore()}
      if(q.showBacktest){const total=Math.max(0,Number(q.btWins)||0)+Math.max(0,Number(q.btLosses)||0),wr=total?100*(Number(q.btWins)||0)/total:0,rows=[['Metric','Value'],['Total Trades',String(total)],['Wins',String(q.btWins)],['Losses',String(q.btLosses)],['Win Rate',wr.toFixed(2)+'%']],w=170,h=rows.length*22+10,x=PW-w-12,y=q.showRiskDash?112:12;ctx.save();ctx.fillStyle=css('--pn');ctx.strokeStyle=css('--bd');ctx.beginPath();ctx.roundRect(x,y,w,h,5);ctx.fill();ctx.stroke();rows.forEach((v,i)=>{ctx.font=i===0?'700 11px sans-serif':'11px sans-serif';ctx.fillStyle=i===2?'#16a34a':i===3?'#ef4444':css('--tx');ctx.textAlign='left';ctx.fillText(v[0],x+8,y+18+i*22);ctx.textAlign='right';ctx.fillText(v[1],x+w-8,y+18+i*22)});ctx.restore()}
    }
    // Oscillator readouts retain the source calculation and are displayed in
    // Market Replay's existing lower legend area rather than introducing a new UI skin.
    window.MRIndicators.latestData=data;
    const labels=[];for(const k of ['rsi','atr','adx'])if(active[k]){const v=data[k]?.filter(Number.isFinite).at(-1);if(Number.isFinite(v))labels.push(k.toUpperCase()+' '+v.toFixed(2))}
    if(labels.length){ctx.fillStyle=css('--mu');ctx.font='11px sans-serif';ctx.fillText(labels.join('   '),12,H-TX-24)}
  }
  function persist(){try{localStorage.setItem('mr-indicator-active',JSON.stringify(active));localStorage.setItem('mr-indicator-config',JSON.stringify(config))}catch{}}
  window.MRIndicators={definitions:DEFINITIONS,active,config,latestData:null,toggle(key){active[key]=!active[key];persist()},render,persist,calculate};
})();