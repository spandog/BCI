/* ============================================================
   BCI rivalry bar: Blue v Green, shown as a split bar that fills
   from each end when it scrolls into view.

   Before the 2027 trip it shows the all-time points across every
   edition (EDITIONS below). Once any 2027 match is live or final it
   switches to the live 2027 score from bci_matches, polls every
   30 seconds, and pulses the side that has just gained a point.

   Use: put <div data-rivalry></div> where the bar should go and
   include <script src="rivalry.js"></script>. Self-contained: it
   injects its own styles. Fails quietly to the all-time view if
   Supabase can't be reached.
   ============================================================ */
(function(){
  var mounts=document.querySelectorAll('[data-rivalry]');
  if(!mounts.length)return;

  // One line per finished edition. Add 2027 here once it's over.
  var EDITIONS=[
    {year:2026,place:'Marbella',blue:7,green:5}
  ];

  var SB_URL='https://ccczckdewwlpofgjigdi.supabase.co';
  var SB_KEY='sb_publishable_9ZVOAL9qqv8uaLBq-DM_iA_ODMnweui';
  var POLL_MS=30000;
  var TOTAL_POINTS=18,WIN_AT=9.5; // keep in step with leaderboard.js
  var reduceMotion=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var css=
  '.rv{background:#10211a;border-bottom:1px solid rgba(201,168,76,0.22);padding:1.35rem 1.5rem 1.25rem;color:#fff;}'+
  '.rv-inner{max-width:760px;margin:0 auto;}'+
  '.rv-label{font-family:"Public Sans",Arial,sans-serif;font-size:0.68rem;letter-spacing:3px;text-transform:uppercase;'+
    'color:#c9a84c;text-align:center;font-weight:600;display:flex;align-items:center;justify-content:center;gap:0.5rem;}'+
  '.rv-live{display:none;width:7px;height:7px;border-radius:50%;background:#e0524a;box-shadow:0 0 0 0 rgba(224,82,74,0.6);animation:rv-live 1.6s infinite;}'+
  '.rv.is-live .rv-live{display:inline-block;}'+
  '@keyframes rv-live{0%{box-shadow:0 0 0 0 rgba(224,82,74,0.55);}70%{box-shadow:0 0 0 8px rgba(224,82,74,0);}100%{box-shadow:0 0 0 0 rgba(224,82,74,0);}}'+
  '.rv-row{display:grid;grid-template-columns:1fr auto 1fr;align-items:end;gap:0.75rem;margin:0.6rem 0 0.7rem;}'+
  '.rv-side{display:flex;flex-direction:column;gap:0.1rem;}'+
  '.rv-side.green{align-items:flex-end;text-align:right;}'+
  '.rv-team{font-family:"Public Sans",Arial,sans-serif;font-size:0.7rem;letter-spacing:2.5px;text-transform:uppercase;font-weight:700;}'+
  '.rv-side.blue .rv-team{color:#7db3e6;}.rv-side.green .rv-team{color:#79cf98;}'+
  '.rv-num{font-family:"Lora",Georgia,serif;font-weight:700;font-size:clamp(2rem,7vw,2.7rem);line-height:1;color:#fff;'+
    'font-variant-numeric:tabular-nums;transition:color 0.4s;}'+
  '.rv-side.bump .rv-num{animation:rv-bump 1.2s cubic-bezier(0.16,1,0.3,1);}'+
  '.rv-side.blue.bump .rv-num{color:#9cc8f0;}.rv-side.green.bump .rv-num{color:#9be0b3;}'+
  '@keyframes rv-bump{0%{transform:scale(1);}25%{transform:scale(1.25);}100%{transform:scale(1);}}'+
  '.rv-mid{font-family:"Cormorant Garamond",Georgia,serif;font-size:1.25rem;color:rgba(255,255,255,0.45);padding-bottom:0.3rem;}'+
  '.rv-bar{position:relative;height:12px;border-radius:999px;background:rgba(255,255,255,0.08);overflow:hidden;}'+
  '.rv-fill{position:absolute;top:0;bottom:0;width:0;transition:width 1.4s cubic-bezier(0.16,1,0.3,1);}'+
  '.rv-fill.blue{left:0;background:linear-gradient(90deg,#2f6fae,#5b9bd5);border-radius:999px 0 0 999px;}'+
  '.rv-fill.green{right:0;background:linear-gradient(270deg,#2f8a55,#5fbf85);border-radius:0 999px 999px 0;}'+
  '.rv-tick{position:absolute;top:-3px;bottom:-3px;left:50%;width:2px;margin-left:-1px;background:#c9a84c;opacity:0.9;}'+
  '.rv-foot{margin-top:0.65rem;text-align:center;font-family:"Public Sans",Arial,sans-serif;font-size:0.78rem;color:rgba(255,255,255,0.6);letter-spacing:0.3px;}'+
  '@media(prefers-reduced-motion:reduce){.rv-fill{transition:none;}.rv-side.bump .rv-num{animation:none;}.rv-live{animation:none;}}';
  var style=document.createElement('style');
  style.textContent=css;
  document.head.appendChild(style);

  function fmt(n){
    var whole=Math.floor(n);
    if(n%1===0.5)return whole===0?'½':whole+'½';
    return String(n);
  }

  var views=[];
  Array.prototype.forEach.call(mounts,function(m){
    m.innerHTML=
      '<section class="rv" aria-live="polite">'+
        '<div class="rv-inner">'+
          '<div class="rv-label"><span class="rv-live" aria-hidden="true"></span><span class="rv-title">All-time points</span></div>'+
          '<div class="rv-row">'+
            '<div class="rv-side blue"><span class="rv-team">Blue</span><span class="rv-num">0</span></div>'+
            '<span class="rv-mid" aria-hidden="true">v</span>'+
            '<div class="rv-side green"><span class="rv-team">Green</span><span class="rv-num">0</span></div>'+
          '</div>'+
          '<div class="rv-bar" aria-hidden="true"><div class="rv-fill blue"></div><div class="rv-fill green"></div><div class="rv-tick"></div></div>'+
          '<div class="rv-foot"></div>'+
        '</div>'+
      '</section>';
    var root=m.firstChild;
    views.push({
      root:root,
      title:root.querySelector('.rv-title'),
      sides:root.querySelectorAll('.rv-side'),
      nums:root.querySelectorAll('.rv-num'),
      fills:root.querySelectorAll('.rv-fill'),
      tick:root.querySelector('.rv-tick'),
      foot:root.querySelector('.rv-foot'),
      seen:false,
      state:null,
      shown:[0,0]
    });
  });

  // Count a number up from what's showing to the new value.
  function countTo(el,from,to){
    if(reduceMotion||from===to){el.textContent=fmt(to);return;}
    var start=null,dur=1100;
    function step(t){
      if(start===null)start=t;
      var p=Math.min(1,(t-start)/dur);
      var eased=1-Math.pow(1-p,3);
      var v=from+(to-from)*eased;
      el.textContent=fmt(p<1?Math.round(v*2)/2:to);
      if(p<1)requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function paint(v){
    var s=v.state;
    if(!s)return;
    v.root.classList.toggle('is-live',!!s.live);
    v.title.textContent=s.title;
    v.foot.textContent=s.foot;
    if(!v.seen)return; // bars and numbers wait until the bar is on screen
    var total=s.total>0?s.total:(s.blue+s.green)||1;
    v.fills[0].style.width=(s.blue/total*100)+'%';
    v.fills[1].style.width=(s.green/total*100)+'%';
    var prev=v.shown;
    countTo(v.nums[0],prev[0],s.blue);
    countTo(v.nums[1],prev[1],s.green);
    // Pulse the side that has just gained, but not on the first reveal.
    if(v.revealed){
      if(s.blue>prev[0])bump(v.sides[0]);
      if(s.green>prev[1])bump(v.sides[1]);
    }
    v.revealed=true;
    v.shown=[s.blue,s.green];
  }
  function bump(el){
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }

  function setState(s){views.forEach(function(v){v.state=s;paint(v);});}

  function allTime(){
    var b=0,g=0,bw=0,gw=0;
    EDITIONS.forEach(function(e){
      b+=e.blue;g+=e.green;
      if(e.blue>e.green)bw++;else if(e.green>e.blue)gw++;
    });
    var last=EDITIONS[EDITIONS.length-1];
    var lastLine=last?(last.place+' '+last.year+': '+(last.blue>last.green?'Blue':last.green>last.blue?'Green':'Halved')+' '+
      fmt(Math.max(last.blue,last.green))+'–'+fmt(Math.min(last.blue,last.green))):'';
    return {
      title:'All-time points',
      blue:b,green:g,total:b+g,live:false,
      foot:'Editions won: Blue '+bw+', Green '+gw+(lastLine?' · '+lastLine:'')
    };
  }

  function fromMatches(rows){
    var finals=rows.filter(function(m){return m.status==='final';});
    var lives=rows.filter(function(m){return m.status==='live';});
    if(!finals.length&&!lives.length)return null;
    var b=0,g=0;
    finals.forEach(function(m){
      if(m.leader==='baber')b+=1;
      else if(m.leader==='weff')g+=1;
      else{b+=0.5;g+=0.5;}
    });
    // Same rules as the leaderboard: 18 points, Blue (holders) retain on 9,
    // first to 9½ wins outright.
    var total=Math.max(TOTAL_POINTS,rows.length);
    var played=b+g;
    var done=played>=total;
    var foot;
    if(done)foot=b>g?'Blue win the 2027 BCI':g>b?'Green win the 2027 BCI':'Halved 9\u20139, Blue retain the trophy';
    else if(g>=WIN_AT)foot='Green have won the 2027 BCI';
    else if(b>=WIN_AT)foot='Blue have won the 2027 BCI';
    else foot=fmt(played)+' of '+total+' points played \u00B7 first to '+fmt(WIN_AT)+' wins'+(lives.length?' \u00B7 '+lives.length+' on the course':'');
    return {
      title:'Algarve 2027'+(done?' · Final':lives.length?' · Live':''),
      blue:b,green:g,total:total,live:lives.length>0,foot:foot
    };
  }

  // Reveal each bar the first time it scrolls into view.
  views.forEach(function(v){
    if(!('IntersectionObserver' in window)){v.seen=true;return;}
    var io=new IntersectionObserver(function(entries){
      entries.forEach(function(en){
        if(en.isIntersecting){v.seen=true;io.disconnect();paint(v);}
      });
    },{threshold:0.4});
    io.observe(v.root);
  });

  setState(allTime());

  var timer=null;
  function refresh(){
    fetch(SB_URL+'/rest/v1/bci_matches?select=status,leader',{
      headers:{apikey:SB_KEY,Authorization:'Bearer '+SB_KEY}
    }).then(function(r){return r.json();}).then(function(rows){
      if(!Array.isArray(rows)||!rows.length)return;
      var s=fromMatches(rows);
      if(s){
        setState(s);
        if(!timer&&s.title.indexOf('Final')===-1)timer=setInterval(refresh,POLL_MS);
      }
    }).catch(function(){/* stay on the all-time view */});
  }
  refresh();
})();
