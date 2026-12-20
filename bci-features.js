/* ============================================================
   BCI shared features: divot tap
   ripple, haptic buzz + flag-plant on live score events, and
   scorecard-flip pull-to-refresh.
   Include after live-tracker.js on every page:
   <script src="bci-features.js"></script>
   ============================================================ */
(function(){
  /* One real Supabase client shared across every script on the page —
     see live-tracker.js for the full explanation. Identical definition,
     safe either way round depending on which file actually loads first. */
  window.bciGetSupabase=window.bciGetSupabase||function(url,key){
    if(!window.__bciSbClient)window.__bciSbClient=window.supabase.createClient(url,key);
    return window.__bciSbClient;
  };
  var isCoarse=window.matchMedia('(pointer: coarse)').matches;

  /* The signed-in account's access token, read from where supabase-js
     keeps it, so a page can make a signed-in call without loading it. */
  window.bciAccessToken=function(){
    try{var s=JSON.parse(localStorage.getItem('sb-ccczckdewwlpofgjigdi-auth-token')||'null');
      if(s&&s.access_token&&(!s.expires_at||s.expires_at*1000>Date.now()))return s.access_token;}catch(e){}
    return '';
  };
  function bciRpcAsMe(fn,args){
    var at=window.bciAccessToken();if(!at)return Promise.resolve(null);
    return fetch('https://ccczckdewwlpofgjigdi.supabase.co/rest/v1/rpc/'+fn,{method:'POST',
      headers:{apikey:'sb_publishable_9ZVOAL9qqv8uaLBq-DM_iA_ODMnweui',Authorization:'Bearer '+at,'Content-Type':'application/json'},
      body:JSON.stringify(args||{})}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});
  }
  /* Which squad player the signed-in account is, or null. */
  window.bciMyPlayer=function(){
    var known='';try{known=localStorage.getItem('bci_push_name')||'';}catch(e){}
    if(known)return Promise.resolve(known);
    return bciRpcAsMe('bci_my_player').then(function(n){return typeof n==='string'&&n?n:null;});
  };
  /* Tie this phone's notifications to the signed-in player, without asking. */
  window.bciLinkMyPhone=function(token){
    if(!token)return Promise.resolve(null);
    return bciRpcAsMe('bci_link_my_phone',{p_token:token}).then(function(n){
      if(typeof n==='string'&&n){try{localStorage.setItem('bci_push_name',n);}catch(e){}return n;}
      return null;
    });
  };
  // Signed up on this phone, then signed in (the email link can land on
  // any page): link the account to the name on the card, once.
  try{
    var sn=localStorage.getItem('bci_signup_name');
    if(sn&&localStorage.getItem('bci_claimed')!==sn&&window.bciAccessToken())
      bciRpcAsMe('bci_claim_player',{p_player:sn}).then(function(n){if(n)try{localStorage.setItem('bci_claimed',sn);}catch(e){}});
  }catch(e){}
  try{
    var bt=localStorage.getItem('bci_push_token');
    if(bt&&!localStorage.getItem('bci_push_name')&&window.bciAccessToken())window.bciLinkMyPhone(bt);
  }catch(e){}

  /* ---------- tap a player's name to see their card ----------
     Any element with data-player="Full Name" opens a small card with
     their photo, team, handicap and Marbella record, without leaving the
     page. Uses what the site has saved for them, then the 2026 list. */
  (function playerCard(){
    var BASE={"James Baber":["23","scotland",1],"Kane Bailey":["22","england",1],"Mark Brackenridge":["21","england",1],"Aaron Davies":["13","england",1],
      "Will Dodgson":["23","england",1],"Matt Higgins":["25","england",1],"Brian Hinojosa":["10.0","ES",1],"Rich Horsley":["23","NZ",1],"Ted Keeling":["5.6","england",1],
      "Louis Kelly":["11.8","england",1],"Sean Mongan":["24","england",1],"Dan Simkin":["5.7","england",1],"Jack Taggart":["6","england",1],"Alex Tinawi":["7.2","PL",1],
      "Tony Bryant":["13","NZ",1],"Matt Wreford":["16","england",1],"Oscar Hinojosa":["8.9","ES",1]};
    var MARBELLA={"James Baber":[2,0],"Ted Keeling":[2,0],"Dan Simkin":[2,0],"Tony Bryant":[2,0],"Kane Bailey":[1,1],"Aaron Davies":[1,1],"Will Dodgson":[1,1],
      "Louis Kelly":[1,1],"Rich Horsley":[1,1],"Sean Mongan":[1,1],"Jack Taggart":[1,1],"Matt Wreford":[1,1],"Mark Brackenridge":[0,2],"Matt Higgins":[0,2],
      "Brian Hinojosa":[0,2],"Alex Tinawi":[0,2]};
    var FLAG={england:'<rect width="30" height="20" fill="#fff"/><rect x="12" width="6" height="20" fill="#CE1124"/><rect y="7" width="30" height="6" fill="#CE1124"/>',
      scotland:'<rect width="30" height="20" fill="#005EB8"/><path d="M0,0 L30,20 M30,0 L0,20" stroke="#fff" stroke-width="4"/>',
      wales:'<rect width="30" height="10" fill="#fff"/><rect y="10" width="30" height="10" fill="#00B140"/><path d="M15 4 L19 10 L15 16 L11 10 Z" fill="#C8102E"/>'};
    var SB='https://ccczckdewwlpofgjigdi.supabase.co',KEY='sb_publishable_9ZVOAL9qqv8uaLBq-DM_iA_ODMnweui';
    var cache=null;
    function esc(t){return String(t==null?'':t).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
    function slug(n){return n.toLowerCase().replace(/[^a-z]+/g,'-').replace(/(^-|-$)/g,'');}
    function flag(code){
      if(!code)return '';
      if(FLAG[code])return '<svg viewBox="0 0 30 20" width="22" height="15" aria-hidden="true">'+FLAG[code]+'</svg>';
      return code.length===2?code.toUpperCase().replace(/./g,function(c){return String.fromCodePoint(127397+c.charCodeAt(0));}):'';
    }
    function load(){
      if(cache)return cache;
      var h={apikey:KEY,Authorization:'Bearer '+KEY};
      cache=Promise.all([
        fetch(SB+'/rest/v1/bci_player_photos?select=player_name,photo_url,hcap,country,hidden',{headers:h}).then(function(r){return r.json();}).catch(function(){return [];}),
        fetch(SB+'/rest/v1/bci_team_assignments?select=player_name,team,locked',{headers:h}).then(function(r){return r.json();}).catch(function(){return [];})
      ]).then(function(r){
        var photos={},teams={};
        (Array.isArray(r[0])?r[0]:[]).forEach(function(x){photos[x.player_name.toLowerCase()]=x;});
        (Array.isArray(r[1])?r[1]:[]).forEach(function(x){teams[x.player_name.toLowerCase()]=x;});
        return {photos:photos,teams:teams};
      });
      return cache;
    }
    function close(){var el=document.getElementById('bci-pcard');if(el){el.classList.remove('on');setTimeout(function(){el.remove();},200);}}
    function show(name){
      load().then(function(d){
        var k=name.toLowerCase(),ph=d.photos[k]||{},tm=d.teams[k],base=BASE[name]||[];
        var photo=(ph.photo_url&&!ph.hidden)?ph.photo_url:(base[2]?'images/players/'+slug(name)+'-face.webp':'');
        var hcap=(ph.hcap&&!/^\s*tbc\s*$/i.test(ph.hcap))?ph.hcap:(base[0]||'TBC');
        var country=ph.country||base[1]||'';
        var team=tm?(tm.team==='blue'?'Blue':'Green'):'';
        var rec=MARBELLA[name];
        var parts=name.split(' '),ini=(parts[0][0]||'')+(parts.length>1?parts[parts.length-1][0]:'');
        close();
        var el=document.createElement('div');el.id='bci-pcard';el.setAttribute('role','dialog');el.setAttribute('aria-label',name);
        el.innerHTML='<div class="bci-pc-back"></div><div class="bci-pc'+(team?' '+team.toLowerCase():'')+'">'
          +'<button type="button" class="bci-pc-x" aria-label="Close">&times;</button>'
          +'<div class="bci-pc-photo">'+(photo?'<img src="'+esc(photo)+'" alt="">':'<span>'+esc(ini.toUpperCase())+'</span>')+'</div>'
          +'<div class="bci-pc-body"><div class="bci-pc-k">'+(team?esc(team)+' team':'Algarve 2027')+'</div>'
          +'<div class="bci-pc-name">'+esc(name)+' <span class="bci-pc-flag">'+flag(country)+'</span></div>'
          +'<div class="bci-pc-facts"><div><b>'+esc(hcap)+'</b><span>Handicap</span></div>'
          +(rec?'<div><b>'+rec[0]+'&ndash;'+rec[1]+'</b><span>Marbella</span></div>':'<div><b>New</b><span>First BCI</span></div>')+'</div>'
          +'<a class="bci-pc-link" href="players.html">All players</a></div></div>';
        document.body.appendChild(el);
        requestAnimationFrame(function(){el.classList.add('on');});
        el.querySelector('.bci-pc-back').addEventListener('click',close);
        el.querySelector('.bci-pc-x').addEventListener('click',close);
      });
    }
    window.bciShowPlayer=show;
    document.addEventListener('click',function(e){
      var t=e.target.closest('[data-player]');if(!t)return;
      e.preventDefault();e.stopPropagation();show(t.getAttribute('data-player'));
    },true);
    document.addEventListener('keydown',function(e){
      if(e.key==='Escape')close();
      var t=e.target.closest&&e.target.closest('[data-player]');
      if(t&&(e.key==='Enter'||e.key===' ')){e.preventDefault();show(t.getAttribute('data-player'));}
    });
  })();

  /* ---------- back to top, once you've scrolled a long way ---------- */
  (function backToTop(){
    var btn=null;
    function onScroll(){
      var far=window.scrollY>window.innerHeight*1.5;
      if(far&&!btn){
        btn=document.createElement('button');btn.type='button';btn.id='bci-top';btn.setAttribute('aria-label','Back to top');
        btn.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 14 6-6 6 6"/></svg>Top';
        btn.addEventListener('click',function(){window.scrollTo({top:0,behavior:'smooth'});});
        document.body.appendChild(btn);
      }
      if(btn)btn.classList.toggle('on',far);
    }
    window.addEventListener('scroll',onScroll,{passive:true});
  })();

  /* ---------- divot tap ripple on buttons ---------- */
  (function divot(){
    var BTN_SELECTOR='button,.entry-btn,.submit-btn,.pay-btn,.qty-btn,.size-btn,.mini-btn,'+
      '.nav-menu-btn,.submit-photo-btn,.video-play-btn,.payment-banner-btn';
    document.addEventListener('click',function(e){
      var target=e.target.closest(BTN_SELECTOR);
      if(!target)return;
      var rect=target.getBoundingClientRect();
      var cx=(typeof e.clientX==='number'&&e.clientX!==0)?e.clientX:rect.left+rect.width/2;
      var cy=(typeof e.clientY==='number'&&e.clientY!==0)?e.clientY:rect.top+rect.height/2;
      var x=cx-rect.left,y=cy-rect.top;
      if(getComputedStyle(target).position==='static')target.style.position='relative';
      target.style.overflow='hidden';
      var divotEl=document.createElement('span');
      divotEl.className='bci-divot';
      divotEl.style.left=x+'px';divotEl.style.top=y+'px';
      target.appendChild(divotEl);
      setTimeout(function(){divotEl.remove();},500);
    });
  })();

  /* ---------- flag-plant animation ---------- */
  function plantFlag(detail){
    var el=document.createElement('div');
    el.className='bci-flag-plant';
    var label=(detail&&detail.label)?detail.label:'Match final';
    el.innerHTML='<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="#B0532B" '+
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+
      '<path d="M12 21V4M12 4l8 3.5L12 11"/></svg><span class="bci-flag-label"></span>';
    el.querySelector('.bci-flag-label').textContent=label;
    document.body.appendChild(el);
    requestAnimationFrame(function(){el.classList.add('show');});
    setTimeout(function(){
      el.classList.remove('show');
      setTimeout(function(){el.remove();},400);
    },3200);
  }

  /* ---------- haptic buzz + flag-plant, driven by live-tracker events ---------- */
  window.addEventListener('bci:hole-event',function(){
    if(navigator.vibrate)navigator.vibrate(15);
  });
  window.addEventListener('bci:match-final',function(e){
    if(navigator.vibrate)navigator.vibrate([20,40,20]);
    plantFlag(e.detail);
  });

  /* ---------- scorecard-flip pull-to-refresh, touch only ---------- */
  if(isCoarse)(function pullRefresh(){
    var startY=null,pulling=false,triggered=false;
    var indicator=document.createElement('div');
    indicator.id='bci-pull-refresh';
    indicator.innerHTML='<div class="bci-pull-card">Turning the card&hellip;</div>';
    document.body.appendChild(indicator);

    document.addEventListener('touchstart',function(e){
      if(window.scrollY<=0){startY=e.touches[0].clientY;pulling=true;triggered=false;}
      else{startY=null;pulling=false;}
    },{passive:true});

    document.addEventListener('touchmove',function(e){
      if(!pulling||startY===null)return;
      var dy=e.touches[0].clientY-startY;
      if(dy>0){
        var pct=Math.min(1,dy/120);
        indicator.style.opacity=pct;
        indicator.style.transform='translateX(-50%) translateY('+(pct*16-10)+'px) rotateY('+(pct*180)+'deg)';
        if(dy>120&&!triggered)triggered=true;
      }
    },{passive:true});

    document.addEventListener('touchend',function(){
      if(triggered){
        indicator.style.transform='translateX(-50%) translateY(6px) rotateY(360deg)';
        setTimeout(function(){window.location.reload();},420);
      }else{
        indicator.style.opacity=0;
      }
      pulling=false;startY=null;
    },{passive:true});
  })();

  /* ---------- top navigation: inline links on wide screens, current page marked ---------- */
  (function siteNav(){
    var nav=document.querySelector('body > nav');
    var dd=document.getElementById('dropdown');
    var path=(location.pathname.split('/').pop())||'index.html';
    if(dd){
      [].forEach.call(dd.querySelectorAll('a'),function(a){
        if(a.getAttribute('href')===path){a.classList.add('active');a.setAttribute('aria-current','page');}
      });
    }
    if(!nav||!dd)return;
    var LINKS=[
      ['leaderboard.html','Leaderboard'],['2027.html','Algarve 2027'],['players.html','Players'],
      ['editions.html','Results'],['stats.html','Stats'],['competitions.html','Competitions'],
      ['gallery.html','Gallery'],['kit.html','Shop']
    ];
    var box=document.createElement('div');
    box.className='bci-navlinks';
    box.setAttribute('role','navigation');
    box.setAttribute('aria-label','Main');
    box.innerHTML=LINKS.map(function(l){
      var on=l[0]===path;
      return '<a href="'+l[0]+'"'+(on?' class="active" aria-current="page"':'')+'>'+l[1]+'</a>';
    }).join('');
    var menuWrap=document.getElementById('menu-btn');
    menuWrap=menuWrap?menuWrap.parentNode:null;
    if(menuWrap&&menuWrap.parentNode===nav)nav.insertBefore(box,menuWrap);
    else nav.appendChild(box);
  })();

  /* ---------- bottom tab bar, mobile only ---------- */
  (function bottomNav(){
    var path=(location.pathname.split('/').pop())||'index.html';
    var tabs=[
      {href:'index.html',label:'Home',match:['index.html',''],
        icon:'<path d="M4 11.5 12 4l8 7.5"/><path d="M6 10v9a1 1 0 0 0 1 1h3v-6h4v6h3a1 1 0 0 0 1-1v-9"/>'},
      {href:'leaderboard.html',label:'Scores',match:['leaderboard.html'],
        icon:'<path d="M12 17.5V3.5l7 3.3-7 3.3"/><path d="M4.5 20.5c1.8-1.2 4.4-1.9 7.5-1.9s5.7.7 7.5 1.9"/>'},
      {href:'2027.html',label:'2027',match:['2027.html'],
        icon:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.4 2.6 3.7 5.6 3.7 9s-1.3 6.4-3.7 9c-2.4-2.6-3.7-5.6-3.7-9S9.6 5.6 12 3z"/>'},
      {href:'players.html',label:'Players',match:['players.html'],
        icon:'<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/>'},
      {href:'gallery.html',label:'Gallery',match:['gallery.html'],
        icon:'<path d="M3 8.5a2 2 0 0 1 2-2h2.2L8.8 4.5h6.4L16.8 6.5H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8.5z"/><circle cx="12" cy="12.5" r="3.4"/>'},
      {href:'kit.html',label:'Shop',match:['kit.html'],
        icon:'<path d="M15.7 3.5 20 5.6a1.5 1.5 0 0 1 .8 1.8l-1 3a1 1 0 0 1-1.3.6L17 10.3V19a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 19v-8.7l-1.5.7a1 1 0 0 1-1.3-.6l-1-3a1.5 1.5 0 0 1 .8-1.8l4.3-2.1a3.6 3.6 0 0 0 7.4 0z"/>'}
    ];
    var nav=document.createElement('div');
    nav.id='bci-bottomnav';
    nav.innerHTML=tabs.map(function(t){
      var active=t.match.indexOf(path)!==-1;
      return '<a href="'+t.href+'"'+(active?' class="active" aria-current="page"':'')+'>'+
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" '+
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+t.icon+'</svg>'+
        '<span>'+t.label+'</span></a>';
    }).join('');
    var bottomWrap=document.getElementById('bci-bottom-fixed-wrap');
    if(!bottomWrap){
      bottomWrap=document.createElement('div');
      bottomWrap.id='bci-bottom-fixed-wrap';
      document.body.appendChild(bottomWrap);
    }
    bottomWrap.appendChild(nav);
    // Room for the bar at the end of the page; the live ticker, where it
    // runs, sets its own padding as it changes height.
    document.body.classList.add('bci-has-bottombar');
  })();

  /* ---------- add to calendar, any element with data-ics-date ---------- */
  (function addToCalendar(){
    function pad(n){return n<10?'0'+n:''+n;}
    function buildICS(item){
      var start=new Date(item.date+'T'+item.time+':00');
      var end=new Date(start.getTime()+(parseInt(item.duration,10)||30)*60000);
      function stamp(d){
        return d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'T'+pad(d.getHours())+pad(d.getMinutes())+'00';
      }
      var now=new Date();
      var nowStamp=now.getUTCFullYear()+pad(now.getUTCMonth()+1)+pad(now.getUTCDate())+'T'+pad(now.getUTCHours())+pad(now.getUTCMinutes())+'00Z';
      var uid='bci-'+start.getTime()+'-'+Math.random().toString(36).slice(2)+'@bcinvitational.com';
      return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//BCI//Algarve 2027//EN','BEGIN:VEVENT',
        'UID:'+uid,'DTSTAMP:'+nowStamp,'DTSTART:'+stamp(start),'DTEND:'+stamp(end),
        'SUMMARY:'+item.title.replace(/,/g,'\\,'),'LOCATION:Algarve, Portugal',
        'DESCRIPTION:Book Club Invitational - Algarve 2027','END:VEVENT','END:VCALENDAR'
      ].join('\r\n');
    }
    document.addEventListener('click',function(e){
      var btn=e.target.closest('.ics-add-btn');
      if(!btn)return;
      var host=btn.closest('[data-ics-date]');
      if(!host)return;
      var item={date:host.dataset.icsDate,time:host.dataset.icsTime,
        duration:host.dataset.icsDuration,title:host.dataset.icsTitle||'BCI event'};
      var ics=buildICS(item);
      var blob=new Blob([ics],{type:'text/calendar;charset=utf-8'});
      var url=URL.createObjectURL(blob);
      var a=document.createElement('a');
      a.href=url;
      a.download=item.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/(^-|-$)/g,'')+'.ics';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function(){URL.revokeObjectURL(url);},2000);
    });
  })();

  /* ---------- offline fallback via service worker ---------- */
  if('serviceWorker' in navigator){
    window.addEventListener('load',function(){
      navigator.serviceWorker.register('sw.js').catch(function(){/* offline caching unavailable — site still works online */});
    });
  }

  /* ---------- push notifications: opt-in banner + Firebase/Supabase registration ---------- */
  (function pushNotifications(){
    if(!('Notification' in window)||!('serviceWorker' in navigator)||!('PushManager' in window))return;
    // The installed app asks again once even if the browser banner was
    // closed, since that's where most people should turn them on.
    var appMode=window.navigator.standalone===true||window.matchMedia('(display-mode: standalone)').matches;
    var DISMISS_KEY=appMode?'bci_notify_dismissed_app':'bci_notify_dismissed';
    if(localStorage.getItem(DISMISS_KEY)==='1')return;
    if(Notification.permission==='denied')return;
    if(Notification.permission==='granted')return;

    var FIREBASE_CONFIG={
      apiKey:'AIzaSyBHslzaSiXjCubkxoM5lQRIMaBeDM3r-h8',
      authDomain:'bci-notifications.firebaseapp.com',
      projectId:'bci-notifications',
      storageBucket:'bci-notifications.firebasestorage.app',
      messagingSenderId:'593261387998',
      appId:'1:593261387998:web:70eab1be9b6931873c624f'
    };
    var VAPID_KEY='BNMlGuHnlfoBjvJQHjAEL7WZXGIKeGwNpDwN7gVZPB8Ve-1yvoUPTBTjtZpgh51M67RWeA7olu9xQq1SWF3S2Mw';
    var SB_URL='https://ccczckdewwlpofgjigdi.supabase.co';
    var SB_KEY='sb_publishable_9ZVOAL9qqv8uaLBq-DM_iA_ODMnweui';

    function isIOS(){return /iphone|ipad|ipod/i.test(navigator.userAgent);}
    function isStandalone(){return window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone===true;}
    function loadScript(src){
      return new Promise(function(resolve,reject){
        var s=document.createElement('script');
        s.src=src;s.onload=resolve;s.onerror=reject;
        document.head.appendChild(s);
      });
    }

    var needsInstallFirst=isIOS()&&!isStandalone();

    var el=document.createElement('div');
    el.id='bci-notify-banner';
    el.innerHTML=needsInstallFirst
      ? '<span>Add BCI to your Home Screen to get notified when scores update.</span>'
      : '<span>Get notified when scores update or tee times are set.</span><button id="bci-notify-btn">Enable</button>';
    var closeBtn=document.createElement('button');
    closeBtn.id='bci-notify-close';
    closeBtn.setAttribute('aria-label','Dismiss');
    closeBtn.innerHTML='&times;';
    el.appendChild(closeBtn);
    document.body.appendChild(el);

    closeBtn.addEventListener('click',function(){
      localStorage.setItem(DISMISS_KEY,'1');
      el.remove();
    });

    if(!needsInstallFirst){
      document.getElementById('bci-notify-btn').addEventListener('click',function(){
        var btn=this;
        btn.disabled=true;btn.textContent='Enabling...';
        Notification.requestPermission().then(function(perm){
          if(perm!=='granted'){
            localStorage.setItem(DISMISS_KEY,'1');
            btn.disabled=false;btn.textContent='Enable';
            return;
          }
          loadScript('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js')
            .then(function(){return loadScript('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');})
            .then(function(){return loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/dist/umd/supabase.js');})
            .then(function(){
              if(!window.firebase.apps.length)window.firebase.initializeApp(FIREBASE_CONFIG);
              var messaging=window.firebase.messaging();
              return navigator.serviceWorker.ready.then(function(reg){
                return messaging.getToken({vapidKey:VAPID_KEY,serviceWorkerRegistration:reg});
              });
            })
            .then(function(token){
              var sb=window.bciGetSupabase(SB_URL,SB_KEY);
              return sb.from('bci_push_subscriptions').upsert({token:token},{onConflict:'token'}).then(function(result){
                if(result.error)throw new Error(result.error.message||JSON.stringify(result.error));
                try{localStorage.setItem('bci_push_token',token);}catch(e){}
                return token;
              });
            })
            .then(function(token){
              localStorage.setItem(DISMISS_KEY,'1');
              // Signed in as a squad player: link the phone, no need to ask.
              return window.bciLinkMyPhone(token).then(function(name){
                if(name){var sp=document.createElement('span');sp.textContent='Notifications on. You\u2019re all set, '+name.split(' ')[0]+'.';el.innerHTML='';el.appendChild(sp);setTimeout(function(){el.remove();},2500);return;}
                if(window.bciAskPushName){window.bciAskPushName(el,token,true);return;}
                el.innerHTML='<span>Notifications on. You\u2019re all set.</span>';
                setTimeout(function(){el.remove();},2500);
              });
            })
            .catch(function(err){
              console.error('push enable failed',err);
              alert('Could not turn notifications on: '+(err&&err.message?err.message:'unknown error'));
              btn.disabled=false;btn.textContent='Enable';
            });
        });
      });
    }
  })();

  /* ---------- site-wide account widget: sign in / your name, everywhere, inline ---------- */
  (function accountWidget(){
    var nav=document.querySelector('nav');
    if(!nav)return;
    if(document.body.getAttribute('data-bci-no-account')==='true')return; // opt-out hook, unused by default

    var SUPABASE_URL='https://ccczckdewwlpofgjigdi.supabase.co';
    var SUPABASE_ANON_KEY='sb_publishable_9ZVOAL9qqv8uaLBq-DM_iA_ODMnweui';

    function loadScript(src){
      return new Promise(function(resolve,reject){
        var s=document.createElement('script');
        s.src=src;s.onload=resolve;s.onerror=reject;
        document.head.appendChild(s);
      });
    }
    function esc(s){
      return String(s==null?'':s).replace(/[&<>"']/g,function(c){
        return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
      });
    }

    var readyPromise=window.supabase?Promise.resolve():loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/dist/umd/supabase.js');

    readyPromise.then(function(){
      if(!window.supabase)return;
      var sb=window.bciGetSupabase(SUPABASE_URL,SUPABASE_ANON_KEY);
      var currentUser=null,currentName=null,pendingEmail=null;

      var wrap=document.createElement('div');
      wrap.id='bci-account-wrap';

      var btn=document.createElement('button');
      btn.id='bci-account-btn';
      btn.type='button';
      btn.textContent='Sign In';
      wrap.appendChild(btn);

      var panel=document.createElement('div');
      panel.id='bci-account-panel';
      panel.className='hidden';
      wrap.appendChild(panel);

      var logo=nav.querySelector('.nav-logo');
      var leftGroup=document.createElement('div');
      leftGroup.style.display='flex';
      leftGroup.style.alignItems='center';
      leftGroup.style.gap='0.75rem';
      if(logo&&logo.parentNode===nav){
        nav.insertBefore(leftGroup,logo);
        leftGroup.appendChild(logo);
      } else {
        nav.insertBefore(leftGroup,nav.firstChild);
      }
      leftGroup.appendChild(wrap);

      function renderSignedOut(){
        panel.innerHTML=
          '<p class="bci-ap-note">Sign in for kit orders and settling up — one code sent to your email, no password.</p>'+
          '<label class="bci-ap-label">Email</label>'+
          '<input type="email" id="bci-ap-email" placeholder="you@email.com">'+
          '<button class="bci-ap-btn" id="bci-ap-send">Send Me A Code</button>'+
          '<div class="bci-ap-status" id="bci-ap-status"></div>'+
          '<div id="bci-ap-code-row" class="hidden">'+
            '<label class="bci-ap-label">6-Digit Code</label>'+
            '<input type="text" inputmode="numeric" autocomplete="one-time-code" id="bci-ap-code" placeholder="123456" maxlength="10">'+
            '<button class="bci-ap-btn" id="bci-ap-verify">Verify &amp; Sign In</button>'+
          '</div>';
        document.getElementById('bci-ap-send').addEventListener('click',sendCode);
        document.getElementById('bci-ap-verify').addEventListener('click',verifyCode);
      }

      function renderSignedIn(){
        panel.innerHTML=
          '<div class="bci-ap-signedin">Signed in as <strong>'+esc(currentName||currentUser.email)+'</strong></div>'+
          '<div class="bci-ap-links">'+
            '<a href="kit.html">BCI Shop</a>'+
            '<a href="2027.html">Trip &amp; Balance</a>'+
          '</div>'+
          '<div class="bci-ap-org" id="bci-ap-org" hidden><div class="bci-ap-org-k">Organiser</div><div class="bci-ap-links">'+
            '<a href="organiser.html">Chase list</a>'+
            '<a href="draft.html">Draft, picks &amp; lineups</a>'+
          '</div></div>'+
          '<button class="bci-ap-signout" id="bci-ap-signout" type="button">Sign Out</button>';
        document.getElementById('bci-ap-signout').addEventListener('click',function(){sb.auth.signOut();});
        // Organiser links, only for accounts listed as organisers.
        sb.rpc('bci_is_organiser').then(function(r){
          var el=document.getElementById('bci-ap-org');
          if(el&&r&&r.data===true)el.hidden=false;
        }).catch(function(){});
      }

      function sendCode(){
        var email=document.getElementById('bci-ap-email').value.trim();
        var statusEl=document.getElementById('bci-ap-status');
        if(!email||email.indexOf('@')===-1){statusEl.textContent='Enter a valid email address.';statusEl.className='bci-ap-status error';return;}
        var sendBtn=document.getElementById('bci-ap-send');
        sendBtn.disabled=true;sendBtn.textContent='Sending...';
        statusEl.textContent='';statusEl.className='bci-ap-status';
        sb.auth.signInWithOtp({email:email}).then(function(res){
          sendBtn.disabled=false;sendBtn.textContent='Send Me A Code';
          if(res.error){
            statusEl.textContent='Could not send the code: '+res.error.message;
            statusEl.className='bci-ap-status error';
          } else {
            pendingEmail=email;
            statusEl.textContent='Code sent — check your email.';
            statusEl.className='bci-ap-status success';
            document.getElementById('bci-ap-code-row').classList.remove('hidden');
            document.getElementById('bci-ap-code').focus();
          }
        });
      }

      function verifyCode(){
        var code=document.getElementById('bci-ap-code').value.replace(/\D/g,'');
        var statusEl=document.getElementById('bci-ap-status');
        if(!pendingEmail){statusEl.textContent='Send yourself a code first.';statusEl.className='bci-ap-status error';return;}
        if(!code){statusEl.textContent='Enter the code from your email.';statusEl.className='bci-ap-status error';return;}
        var verifyBtn=document.getElementById('bci-ap-verify');
        verifyBtn.disabled=true;verifyBtn.textContent='Verifying...';
        sb.auth.verifyOtp({email:pendingEmail,token:code,type:'email'}).then(function(res){
          verifyBtn.disabled=false;verifyBtn.textContent='Verify & Sign In';
          if(res.error){
            statusEl.textContent='That code didn\u2019t work: '+res.error.message;
            statusEl.className='bci-ap-status error';
          }
        });
      }

      function applySession(session){
        if(session&&session.user){
          currentUser=session.user;
          btn.textContent='\u2022\u2022\u2022';
          sb.from('bci_profiles').select('name').eq('id',session.user.id).single().then(function(res){
            // No name saved on the account: use the first part of the email
            // address, so brian.hinojosa@... shows as "Brian".
            var local=String(session.user.email||'').split('@')[0].split(/[._\-+0-9]/).filter(Boolean)[0]||'';
            currentName=(res.data&&res.data.name)?res.data.name:(local?local.charAt(0).toUpperCase()+local.slice(1).toLowerCase():'Account');
            btn.textContent=currentName.split(' ')[0];
          });
          renderSignedIn();
        } else {
          currentUser=null;currentName=null;
          btn.textContent='Sign In';
          renderSignedOut();
        }
      }

      btn.addEventListener('click',function(e){
        e.stopPropagation();
        panel.classList.toggle('hidden');
      });
      document.addEventListener('click',function(e){
        if(!wrap.contains(e.target))panel.classList.add('hidden');
      });

      sb.auth.getSession().then(function(res){applySession(res.data&&res.data.session);});
      sb.auth.onAuthStateChange(function(event,session){applySession(session);});
    }).catch(function(){/* Supabase failed to load — the rest of the site still works fine without the account widget */});
  })();

  /* ---------- site-wide scroll-reveal for card/list-row elements ----------
     Applies automatically to common repeating elements on every page — no
     class needs adding by hand anywhere. A MutationObserver (not just a
     one-time pass on load) is what makes this safe on pages like players.html
     or leaderboard.html where cards get completely rebuilt from scratch after
     load (sorting, live score updates, async photo fetches) — a plain
     querySelectorAll done once would lose the animation the moment any of
     those pages re-render their content. */
  (function(){
    if(!window.IntersectionObserver)return; // no support — content just shows normally, no animation, no harm
    var SELECTORS='.link-row,.player-card,.kit-card,.result-team,.comp-card,.entry-card,.history-item,.prizes-card';

    var io=new IntersectionObserver(function(entries){
      entries.forEach(function(e){
        if(e.isIntersecting){
          e.target.classList.add('bci-revealed');
          io.unobserve(e.target);
        }
      });
    },{threshold:0.1,rootMargin:'0px 0px -40px 0px'});

    function treat(el){
      if(el.classList.contains('fade-up')||el.classList.contains('bci-reveal'))return;
      el.classList.add('bci-reveal');
      var idx=el.parentNode?Array.prototype.indexOf.call(el.parentNode.children,el):0;
      el.style.transitionDelay=Math.min(Math.max(idx,0)*0.06,0.4)+'s';
      io.observe(el);
    }

    document.querySelectorAll(SELECTORS).forEach(treat);

    new MutationObserver(function(mutations){
      mutations.forEach(function(m){
        m.addedNodes.forEach(function(node){
          if(node.nodeType!==1)return;
          if(node.matches&&node.matches(SELECTORS))treat(node);
          if(node.querySelectorAll)node.querySelectorAll(SELECTORS).forEach(treat);
        });
      });
    }).observe(document.body,{childList:true,subtree:true});
  })();

  /* ---------- quick fade-out before internal navigation ----------
     Every page already fades in on arrival (bci-page-in). This adds the
     other half — a brief fade-out right before navigating away — so moving
     between pages reads as one continuous motion rather than a hard cut.
     Deliberately narrow about what it intercepts: only same-origin links,
     no target=_blank, no modifier-clicks (people opening in a new tab),
     no downloads, no in-page anchors — anything else just navigates
     normally, untouched. */
  if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
    document.addEventListener('click',function(e){
      if(e.defaultPrevented)return;
      var a=e.target.closest('a');
      if(!a)return;
      var href=a.getAttribute('href');
      if(!href||href.charAt(0)==='#')return;
      if(a.target&&a.target!==''&&a.target!=='_self')return;
      if(a.hasAttribute('download'))return;
      if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return;
      var url;
      try{url=new URL(href,location.href);}catch(err){return;}
      if(url.origin!==location.origin)return;
      if(url.pathname===location.pathname&&url.hash)return; // in-page anchor
      e.preventDefault();
      document.body.style.transition='opacity 0.16s ease';
      document.body.style.opacity='0';
      setTimeout(function(){location.href=href;},150);
    });
  }

  /* ---------- add-to-home-screen nudge ----------
     Only for anyone not already running the installed app, and not shown
     again once dismissed once (remembered in localStorage). iOS has no
     native install prompt at all — Add to Home Screen only exists inside
     Safari's own Share sheet — so iOS gets short instructions instead of
     a button. Android/Chrome does support a native prompt, so that one
     gets a real one-tap Add button wired to it. */
  (function(){
    var isStandalone=window.navigator.standalone===true||window.matchMedia('(display-mode: standalone)').matches;
    if(isStandalone)return;
    if(localStorage.getItem('bci-a2hs-dismissed'))return;

    var isIOS=/iphone|ipad|ipod/i.test(navigator.userAgent);
    var deferredPrompt=null;
    var banner=null;

    function positionBanner(){
      if(!banner)return;
      var wrap=document.getElementById('bci-bottom-fixed-wrap');
      var wrapH=wrap?wrap.getBoundingClientRect().height:0;
      banner.style.bottom=(wrapH+12)+'px';
    }

    function dismiss(){
      banner.classList.remove('visible');
      localStorage.setItem('bci-a2hs-dismissed','1');
      setTimeout(function(){if(banner)banner.remove();},300);
    }

    function showBanner(mode){
      banner=document.createElement('div');
      banner.id='bci-a2hs-banner';
      banner.innerHTML=
        '<div class="bci-a2hs-text">'+
          (mode==='ios'
            ?'Add BCI to your home screen \u2014 tap Share, then \u201cAdd to Home Screen\u201d'
            :'Add BCI to your home screen for the full app experience')+
        '</div>'+
        (mode==='android'?'<button class="bci-a2hs-btn" id="bci-a2hs-install">Add</button>':'')+
        '<button class="bci-a2hs-close" id="bci-a2hs-close" aria-label="Dismiss">&times;</button>';
      document.body.appendChild(banner);
      positionBanner();
      if(window.ResizeObserver){
        var wrap=document.getElementById('bci-bottom-fixed-wrap');
        if(wrap)new ResizeObserver(positionBanner).observe(wrap);
      }
      window.addEventListener('resize',positionBanner);
      requestAnimationFrame(function(){banner.classList.add('visible');});

      document.getElementById('bci-a2hs-close').addEventListener('click',dismiss);

      if(mode==='android'){
        document.getElementById('bci-a2hs-install').addEventListener('click',function(){
          if(!deferredPrompt){dismiss();return;}
          deferredPrompt.prompt();
          deferredPrompt.userChoice.then(function(){
            deferredPrompt=null;
            dismiss();
          });
        });
      }
    }

    if(isIOS){
      setTimeout(function(){showBanner('ios');},2500);
    } else {
      window.addEventListener('beforeinstallprompt',function(e){
        e.preventDefault();
        deferredPrompt=e;
        setTimeout(function(){showBanner('android');},1500);
      });
    }
  })();

  /* ---------- shared toast ----------
     One consistent, quiet confirmation used everywhere a save/action
     succeeds, rather than each page inventing its own — an inline
     status line here, a plain alert() there. Call window.bciToast(
     'Saved.') from any page; it builds its own element on first use. */
  window.bciToast=function(message,type){
    var el=document.getElementById('bci-toast');
    if(!el){
      el=document.createElement('div');
      el.id='bci-toast';
      document.body.appendChild(el);
    }
    el.textContent=message;
    el.className='';
    void el.offsetWidth; // restart the animation if a toast is already mid-fade
    el.classList.add(type==='error'?'error':'success');
    requestAnimationFrame(function(){el.classList.add('visible');});
    clearTimeout(el._bciToastTimer);
    el._bciToastTimer=setTimeout(function(){
      el.classList.remove('visible');
    },2600);
  };
})();

/* Image fade-in for img.bci-fade (gallery and shop photos). Anything
   already loaded or failed is marked straight away, later loads are
   caught with a capturing listener, and a timeout makes sure no image
   can ever stay hidden. */
(function(){
  function done(img){img.classList.add('is-loaded');}
  function handle(e){
    var t=e.target;
    if(t&&t.tagName==='IMG'&&t.classList&&t.classList.contains('bci-fade'))done(t);
  }
  Array.prototype.forEach.call(document.querySelectorAll('img.bci-fade'),function(i){if(i.complete)done(i);});
  document.addEventListener('load',handle,true);
  document.addEventListener('error',handle,true);
  document.documentElement.classList.add('bci-fade-ready');
  setTimeout(function(){
    Array.prototype.forEach.call(document.querySelectorAll('img.bci-fade'),done);
  },6000);
})();


/* ---------- Notification message card ----------
   Tapping a push notification opens the site and shows that notification
   as a message card. The text can arrive three ways: in the address, as a
   direct message from the service worker, or from a small cache the
   service worker writes, which the page checks whenever it opens or comes
   back to the foreground. Each message has an id so it is only shown once
   whichever route gets there first. Shown with textContent only. */
try{localStorage.removeItem('bci-page-log');}catch(e){}
(function(){
  var shown={};
  function clearPending(){
    if('caches' in window)caches.open('bci-msg').then(function(c){return c.delete('/__bci-pending-msg');}).catch(function(){});
  }
  function show(title,body,id,url){
    if(!title&&!body)return;
    var sig=(title||'')+'|'+(body||'');
    try{var seen=JSON.parse(localStorage.getItem('bci-msg-seen')||'{}');var now=Date.now();
      Object.keys(seen).forEach(function(k){if(now-seen[k]>30*60*1000)delete seen[k];});
      if(seen[sig]){localStorage.setItem('bci-msg-seen',JSON.stringify(seen));return;}
      seen[sig]=now;localStorage.setItem('bci-msg-seen',JSON.stringify(seen));}catch(e){}
    if(id){if(shown[id])return;shown[id]=1;try{sessionStorage.setItem('bci-msg-last',id);}catch(e){}}
    clearPending();
    var old=document.getElementById('bci-msg');if(old)old.remove();
    var wrap=document.createElement('div');wrap.id='bci-msg';wrap.setAttribute('role','dialog');wrap.setAttribute('aria-modal','true');
    wrap.innerHTML='<div class="bci-msg-card"><div class="bci-msg-eyebrow">Book Club Invitational</div>'+
      '<div class="bci-msg-title"></div><div class="bci-msg-orn"></div><div class="bci-msg-body"></div>'+
      '<button class="bci-msg-close" type="button">Close</button></div>';
    wrap.querySelector('.bci-msg-title').textContent=title||'';

    wrap.querySelector('.bci-msg-body').textContent=body||'';
    document.body.appendChild(wrap);
    requestAnimationFrame(function(){wrap.classList.add('open');});
    function close(){wrap.classList.remove('open');setTimeout(function(){wrap.remove();},350);document.removeEventListener('keydown',esc);}
    function esc(e){if(e.key==='Escape')close();}
    wrap.querySelector('.bci-msg-close').addEventListener('click',close);
    wrap.addEventListener('click',function(e){if(e.target===wrap)close();});
    document.addEventListener('keydown',esc);
  }
  window.bciShowMessage=show;
  try{var last=sessionStorage.getItem('bci-msg-last');if(last)shown[last]=1;}catch(e){}
  function checkPending(){
    if(!('caches' in window))return;
    caches.open('bci-msg').then(function(c){return c.match('/__bci-pending-msg');})
      .then(function(r){return r?r.json():null;})
      .then(function(d){
        if(!d)return;
        if(Date.now()-d.t>15*60*1000){clearPending();return;}
        show(d.title,d.body,d.id,d.url);
      }).catch(function(){});
  }
  try{
    var u=new URL(window.location.href);
    var t=u.searchParams.get('mt'),b=u.searchParams.get('mb'),i=u.searchParams.get('mi');
    if(t||b){
      ['mt','mb','mi'].forEach(function(k){u.searchParams.delete(k);});
      history.replaceState(history.state,'',u.pathname+u.search+u.hash);
      setTimeout(function(){show(t,b,i);},250);
    }
  }catch(e){}
  setTimeout(checkPending,300);
  /* When the app comes back to the front because a notification was tapped,
     the service worker may still be writing the message, so look a few
     times over the next few seconds rather than once. */
  function checkSoon(){[150,900,2500,5000].forEach(function(ms){setTimeout(checkPending,ms);});}
  document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')checkSoon();});
  window.addEventListener('pageshow',checkSoon);
  window.addEventListener('focus',checkSoon);
  if('serviceWorker' in navigator){
    navigator.serviceWorker.addEventListener('message',function(e){
      if(e.data&&e.data.type==='bci-notification-click'&&(e.data.title||e.data.body))show(e.data.title,e.data.body,e.data.id,e.data.url);
    });
  }
})();

/* ---------- Lock the page at normal size ----------
   iOS can't keep anything fixed to the screen while a page is pinch-zoomed,
   so the bottom bar zooms off screen with everything else. The only reliable
   fix is to stop the page zooming: pinch gestures and double-tap zoom are
   blocked here, and the viewport tag stops iOS auto-zooming into form
   fields. The iPhone's own Accessibility Zoom still works if anyone needs it. */
(function(){
  function block(e){e.preventDefault();}
  document.addEventListener('gesturestart',block,{passive:false});
  document.addEventListener('gesturechange',block,{passive:false});
  document.addEventListener('gestureend',block,{passive:false});
  document.addEventListener('touchmove',function(e){
    if((e.touches&&e.touches.length>1)||(typeof e.scale==='number'&&e.scale!==1))e.preventDefault();
  },{passive:false});
})();


/* ---------- Who's this phone? ----------
   Each phone with notifications on can be linked to a player's name, so
   the admin can send a message to particular people. New subscribers are
   asked straight after turning notifications on; phones that already had
   them on are asked once. Skipping is fine, they still get messages sent
   to everyone. */
(function(){
  window.BCI_ROSTER=["Aaron Davies","Aaron Sonatun","Alex Tinawi","Angus Killin","Brian Hinojosa","Dan Simkin","Emory Garrett","Harry Corbin",
    "Jack Brown","Jack Taggart","Kane Bailey","Louis Kelly","Matt Higgins","Matt Wreford","Nick Lynch","Oscar Hinojosa","Rich Horsley",
    "Sean Mongan","Will Dodgson","William Reed"];
  var SB_URL='https://ccczckdewwlpofgjigdi.supabase.co';
  var SB_KEY='sb_publishable_9ZVOAL9qqv8uaLBq-DM_iA_ODMnweui';
  // The list above is a fallback. The squad in the database replaces its
  // contents in place, so anything already holding the array sees it too.
  fetch(SB_URL+'/rest/v1/bci_draft_settings?select=squad&id=eq.1',{headers:{apikey:SB_KEY,Authorization:'Bearer '+SB_KEY}})
    .then(function(r){return r.json();}).then(function(rows){
      var sq=rows&&rows[0]&&rows[0].squad;
      if(Array.isArray(sq)&&sq.length){window.BCI_ROSTER.length=0;sq.slice().sort().forEach(function(n){window.BCI_ROSTER.push(n);});}
    }).catch(function(){});
  var FIREBASE_CONFIG={apiKey:'AIzaSyBHslzaSiXjCubkxoM5lQRIMaBeDM3r-h8',authDomain:'bci-notifications.firebaseapp.com',
    projectId:'bci-notifications',storageBucket:'bci-notifications.firebasestorage.app',messagingSenderId:'593261387998',
    appId:'1:593261387998:web:70eab1be9b6931873c624f'};
  var VAPID_KEY='BNMlGuHnlfoBjvJQHjAEL7WZXGIKeGwNpDwN7gVZPB8Ve-1yvoUPTBTjtZpgh51M67RWeA7olu9xQq1SWF3S2Mw';
  function loadScript(src){return new Promise(function(res,rej){var s=document.createElement('script');s.src=src;s.onload=res;s.onerror=rej;document.head.appendChild(s);});}
  function getToken(){
    var stored=null;try{stored=localStorage.getItem('bci_push_token');}catch(e){}
    if(stored)return Promise.resolve(stored);
    return (window.firebase&&window.firebase.messaging?Promise.resolve():loadScript('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js')
      .then(function(){return loadScript('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');}))
      .then(function(){
        if(!window.firebase.apps.length)window.firebase.initializeApp(FIREBASE_CONFIG);
        var messaging=window.firebase.messaging();
        var ready=Promise.race([navigator.serviceWorker.ready,new Promise(function(_,rej){setTimeout(function(){rej(new Error('the app is still setting up, close and reopen it, then try again'));},8000);})]);
        return ready.then(function(reg){return messaging.getToken({vapidKey:VAPID_KEY,serviceWorkerRegistration:reg});});
      });
  }
  function client(){
    return (window.supabase?Promise.resolve():loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/dist/umd/supabase.js'))
      .then(function(){return window.bciGetSupabase?window.bciGetSupabase(SB_URL,SB_KEY):window.supabase.createClient(SB_URL,SB_KEY);});
  }
  function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}

  window.bciAskPushName=function(el,knownToken,justEnabled){
    if(!el){el=document.createElement('div');el.id='bci-notify-banner';document.body.appendChild(el);}
    el.classList.add('with-picker');
    // Sit just above the bottom bar on phones.
    try{var bw=document.getElementById('bci-bottom-fixed-wrap');if(bw)el.style.bottom=(bw.getBoundingClientRect().height+12)+'px';}catch(e){}
    var curName='',curLevel='all';
    try{curName=localStorage.getItem('bci_push_name')||'';curLevel=localStorage.getItem('bci_push_level')||'all';}catch(e){}
    var LEVELS=[['all','Everything, including live match updates'],['results','Results only, no hole-by-hole updates'],['mine','My matches and announcements only']];
    el.innerHTML='<span>'+(justEnabled?'Notifications on. ':'')+'Who\u2019s this phone, and what do you want to hear about?</span>'+
      '<select id="bci-level-select" aria-label="Which notifications">'+
      LEVELS.map(function(l){return '<option value="'+l[0]+'"'+(l[0]===curLevel?' selected':'')+'>'+l[1]+'</option>';}).join('')+'</select>'+
      '<select id="bci-name-select" aria-label="Your name"><option value="">Choose your name</option>'+
      window.BCI_ROSTER.map(function(n){return '<option value="'+esc(n)+'"'+(n===curName?' selected':'')+'>'+esc(n)+'</option>';}).join('')+'</select>'+
      '<button id="bci-name-save" type="button">Save</button><button id="bci-name-close" type="button" aria-label="Not now">&times;</button>';
    el.querySelector('#bci-name-close').addEventListener('click',function(){
      try{localStorage.setItem('bci_name_prompt_dismissed','1');}catch(e){}
      el.remove();
    });
    el.querySelector('#bci-name-save').addEventListener('click',function(){
      var name=el.querySelector('#bci-name-select').value;
      var level=el.querySelector('#bci-level-select').value||'all';
      if(!name){el.querySelector('#bci-name-select').focus();return;}
      var btn=this;btn.disabled=true;btn.textContent='Saving\u2026';
      (knownToken?Promise.resolve(knownToken):getToken()).then(function(token){
        try{localStorage.setItem('bci_push_token',token);}catch(e){}
        return client().then(function(sb){return sb.from('bci_push_subscriptions').upsert({token:token,player_name:name,level:level},{onConflict:'token'});});
      }).then(function(r){
        if(r&&r.error)throw new Error(r.error.message);
        try{localStorage.setItem('bci_push_name',name);localStorage.setItem('bci_push_level',level);}catch(e){}
        el.classList.remove('with-picker');
        el.innerHTML='<span>Thanks '+esc(name.split(' ')[0])+', you\u2019re all set.</span>';
        setTimeout(function(){el.remove();},2500);
      }).catch(function(err){
        btn.disabled=false;btn.textContent='Save';
        alert('Could not save your name: '+(err&&err.message?err.message:'please try again'));
      });
    });
  };

  /* Phones that already allowed notifications put themselves back on the
     list once, so the list can be cleared and rebuilt from phones that are
     really in use. Signed-in players are linked to their name as they go. */
  try{
    if('Notification' in window&&Notification.permission==='granted'&&'serviceWorker' in navigator&&
       localStorage.getItem('bci_push_reg')!=='2'){
      setTimeout(function(){
        getToken().then(function(token){
          if(!token)return;
          try{localStorage.setItem('bci_push_token',token);}catch(e){}
          var row={token:token},nm=localStorage.getItem('bci_push_name'),lv=localStorage.getItem('bci_push_level');
          if(nm)row.player_name=nm;if(lv)row.level=lv;
          return client().then(function(sb){return sb.from('bci_push_subscriptions').upsert(row,{onConflict:'token'});}).then(function(r){
            if(r&&r.error)return;
            try{localStorage.setItem('bci_push_reg','2');}catch(e){}
            if(!nm&&window.bciLinkMyPhone)window.bciLinkMyPhone(token);
          });
        }).catch(function(){});
      },3000);
    }
  }catch(e){}

  /* A "Notification settings" link in the footer, once this phone has
     notifications on, to change the name or how much it receives. */
  try{
    if('Notification' in window&&Notification.permission==='granted'&&localStorage.getItem('bci_push_token')){
      var foot=document.querySelector('footer');
      if(foot&&!document.getElementById('bci-notify-settings')){
        var a=document.createElement('button');
        a.type='button';a.id='bci-notify-settings';a.textContent='Notification settings';
        a.addEventListener('click',function(){
          var old=document.getElementById('bci-notify-banner');if(old)old.remove();
          window.bciAskPushName(null,localStorage.getItem('bci_push_token'),false);
        });
        foot.appendChild(a);
      }
    }
  }catch(e){}

  try{
    if('Notification' in window&&Notification.permission==='granted'&&'serviceWorker' in navigator&&
       !localStorage.getItem('bci_push_name')&&localStorage.getItem('bci_name_prompt_dismissed')!=='1'&&
       !document.getElementById('bci-notify-banner')){
      setTimeout(function(){if(!document.getElementById('bci-notify-banner'))window.bciAskPushName(null,null,false);},2500);
    }
  }catch(e){}
})();


/* ---------- Announcements from the database ----------
   The diagnostics showed iPhone never runs the service worker when an
   announcement arrives or is tapped, so nothing can be handed to the page
   that way. Instead every announcement sent from the leaderboard is also
   saved in the database, and the app checks for a recent one each time it
   opens or comes back to the front. A message only shows if it was sent
   in the last 30 minutes, is newer than the last one this phone showed,
   and is either for everyone or for this phone's linked name. */
(function(){
  var SB_URL='https://ccczckdewwlpofgjigdi.supabase.co';
  var SB_KEY='sb_publishable_9ZVOAL9qqv8uaLBq-DM_iA_ODMnweui';
  function loadScript(src){return new Promise(function(res,rej){var s=document.createElement('script');s.src=src;s.onload=res;s.onerror=rej;document.head.appendChild(s);});}
  function client(){
    return (window.supabase?Promise.resolve():loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/dist/umd/supabase.js'))
      .then(function(){return window.bciGetSupabase?window.bciGetSupabase(SB_URL,SB_KEY):window.supabase.createClient(SB_URL,SB_KEY);});
  }
  var busy=false;
  function check(){
    if(busy||document.visibilityState==='hidden')return;
    busy=true;
    var since=new Date(Date.now()-30*60*1000).toISOString();
    var last=0;try{last=parseInt(localStorage.getItem('bci-last-ann')||'0',10)||0;}catch(e){}
    var me='';try{me=localStorage.getItem('bci_push_name')||'';}catch(e){}
    client().then(function(sb){
      if(!sb)return null;
      return sb.from('bci_announcements').select('id,title,body,recipients,created_at').gt('id',last).gte('created_at',since).order('id',{ascending:false}).limit(5);
    }).then(function(r){
      busy=false;
      var rows=(r&&r.data)||[];
      var row=rows.filter(function(x){return !x.recipients||!x.recipients.length||(me&&x.recipients.indexOf(me)!==-1);})[0];
      if(rows.length){try{localStorage.setItem('bci-last-ann',String(rows[0].id));}catch(e){}}
      if(row&&window.bciShowMessage)window.bciShowMessage(row.title,row.body,'ann-'+row.id);
    }).catch(function(){busy=false;});
  }
  setTimeout(check,600);
  document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')setTimeout(check,300);});
  window.addEventListener('pageshow',function(){setTimeout(check,300);});
})();
