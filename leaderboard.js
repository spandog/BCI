(function(){
  /* ================= CONFIG ================= */
  var SUPABASE_URL='https://ccczckdewwlpofgjigdi.supabase.co';
  var SUPABASE_ANON_KEY='sb_publishable_9ZVOAL9qqv8uaLBq-DM_iA_ODMnweui';

  /* This page's own script runs before live-tracker.js/bci-features.js
     load, so the shared-client helper needs defining here too — same
     idempotent pattern, safe regardless of which script actually runs
     first. See live-tracker.js for the full explanation. */
  window.bciGetSupabase=window.bciGetSupabase||function(url,key){
    /* If the Supabase library script itself failed to load — a blocked
       CDN, no connection, a restrictive preview sandbox — window.supabase
       won't exist at all. Fail quietly here rather than throwing, so the
       rest of the page can fall back to its "not connected" state instead
       of a script error stopping everything else on the page too. */
    if(!window.supabase||typeof window.supabase.createClient!=='function')return null;
    if(!window.__bciSbClient)window.__bciSbClient=window.supabase.createClient(url,key);
    return window.__bciSbClient;
  };
  var WIN_NOTE='First to 9\u00BD points wins the BCI';
  var POLL_MS=30000;
  /* ========================================== */

  var COURSES={1:'Pairs',2:'Singles'};
  var ADMIN_PASS='bciadmin2027';

  /* ---------- push notifications ---------- */
  /* Score updates, results, birdies and draft picks are now sent by the
     server when the database changes, so nothing here sends those. The
     two things a person sends (announcements and day lineups) go through
     the same function using the organiser's own sign-in; the function
     checks they are on the organiser list. */
  var PUSH_ENDPOINT='https://ccczckdewwlpofgjigdi.supabase.co/functions/v1/clever-action';
  function sendAsOrganiser(type,payload){
    if(!sb)return Promise.resolve({ok:false,status:0,data:{error:'Not connected.'}});
    return sb.auth.getSession().then(function(r){
      var session=r&&r.data&&r.data.session;
      if(!session)return {ok:false,status:401,data:{error:'Sign in as an organiser first, using Sign In at the top of the page.'}};
      return fetch(PUSH_ENDPOINT,{
        method:'POST',
        headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token},
        body:JSON.stringify({type:type,payload:payload})
      }).then(function(res){
        return res.json().catch(function(){return {};}).then(function(data){return {ok:res.ok,status:res.status,data:data};});
      });
    });
  }
  var state={day:1,role:'scorer',scoringId:null,matches:[],lastData:''};
  var sb=null;

  var configured=SUPABASE_URL.indexOf('http')===0;
  if(configured){
    sb=window.bciGetSupabase(SUPABASE_URL,SUPABASE_ANON_KEY);
    if(!sb){
      configured=false;
      document.getElementById('config-warning').classList.add('visible');
    }
  } else {
    document.getElementById('config-warning').classList.add('visible');
  }

  function esc(s){
    return String(s==null?'':s).replace(/[&<>"']/g,function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  }

  document.getElementById('win-note').textContent=WIN_NOTE;

  /* ---------- match play maths ----------
     holes is a string like 'bwhb' where each character is one hole:
     b = Baber won it, w = Weff won it, h = halved. */
  function calc(m){
    var holes=m.holes||'';
    var b=0,w=0,n=holes.length;
    for(var i=0;i<n;i++){
      if(holes[i]==='b')b++;
      else if(holes[i]==='w')w++;
    }
    var diff=b-w,rem=18-n,abs=Math.abs(diff);
    var closed=n>0&&(abs>rem||n===18);
    var out={
      played:n,
      leader:diff>0?'baber':(diff<0?'weff':'tie'),
      manualFinal:m.status==='final'&&!closed
    };
    if(n===0&&m.status!=='final'){
      out.status='upcoming';out.score='';out.thru='';
    } else if(closed||m.status==='final'){
      out.status='final';
      out.thru=n===18?'F':String(n);
      if(diff===0)out.score='Halved';
      else if(n===18||m.status==='final'&&!closed&&abs<=rem)out.score=abs+' UP';
      else out.score=abs+'&'+rem;
    } else {
      out.status='live';
      out.thru=String(n);
      out.score=diff===0?'AS':abs+' UP';
    }
    return out;
  }

  /* ---------- nav menu ---------- */
  document.getElementById('menu-btn').addEventListener('click',function(){
    document.getElementById('menu-btn').classList.toggle('open');
    document.getElementById('dropdown').classList.toggle('open');
  });
  document.addEventListener('click',function(e){
    if(!e.target.closest('#menu-btn')&&!e.target.closest('#dropdown')){
      document.getElementById('menu-btn').classList.remove('open');
      document.getElementById('dropdown').classList.remove('open');
    }
  });

  /* ---------- day tabs ---------- */
  document.getElementById('tab-1').addEventListener('click',function(){switchDay(1);});

  /* Share: the standings as text while the BCI is being played for; once
     it's decided, a picture of the final result (share sheet on a phone,
     download on a computer). */
  document.getElementById('rc-share-btn').addEventListener('click',function(){
    var btn=this;
    if(resultState()){shareResult(btn);return;}
    var p=points();
    var baberTotal=p.baber+p.baberLive;
    var weffTotal=p.weff+p.weffLive;
    var text='Book Club Invitational \u2014 Algarve 2027\n'
      +'Blue '+fmtPts(baberTotal)+' \u2013 '+fmtPts(weffTotal)+' Green\n'
      +'First to 9\u00BD points wins the BCI';
    var url=location.origin+location.pathname;

    if(navigator.share){
      navigator.share({title:'BCI Standings',text:text,url:url}).catch(function(){});
    } else if(navigator.clipboard){
      navigator.clipboard.writeText(text+'\n'+url).then(function(){
        var original=btn.innerHTML;
        btn.innerHTML='<svg class="icon" aria-hidden="true"><use href="#i-check"/></svg> Copied';
        setTimeout(function(){btn.innerHTML=original;},1600);
      }).catch(function(){});
    }
  });

  /* ---------- the final result picture ---------- */
  function isPlaceholder(m){return /pair \d|player \d/i.test((m.baber_players||'')+(m.weff_players||''));}
  // Null while the BCI is still being played for; otherwise what the
  // picture says.
  function resultState(){
    var real=state.matches.filter(function(m){return !isPlaceholder(m);});
    if(!real.length)return null;
    var p=points();
    var left=real.filter(function(m){return calc(m).status!=='final';}).length;
    var headline=null,winner=null;
    if(p.baber>=WIN_AT){headline='Blue win the BCI';winner='blue';}
    else if(p.weff>=WIN_AT){headline='Green win the BCI';winner='green';}
    else if(p.baber>=RETAIN_AT){headline='Blue retain the BCI';winner='blue';}
    if(!headline)return null;
    var days=[1,2].map(function(d){
      var b=0,w=0;
      real.forEach(function(m){
        if(Number(m.day)!==d)return;var c=calc(m);if(c.status!=='final')return;
        if(c.leader==='baber')b+=1;else if(c.leader==='weff')w+=1;else{b+=.5;w+=.5;}
      });
      return {label:d===1?'Day 1 \u00B7 Pairs':'Day 2 \u00B7 Singles',blue:b,green:w};
    });
    var tally={};
    real.forEach(function(m){
      var c=calc(m);if(c.status!=='final')return;
      [['baber','blue'],['weff','green']].forEach(function(side){
        var got=c.leader===side[0]?1:(c.leader==='tie'?.5:0);
        String(m[side[0]+'_players']||'').split('&').map(function(n){return n.trim();}).filter(Boolean).forEach(function(n){
          var t=tally[n]||(tally[n]={name:n,team:side[1],pts:0,wins:0});
          t.pts+=got;if(got===1)t.wins++;
        });
      });
    });
    var scorers=Object.keys(tally).map(function(k){return tally[k];}).filter(function(t){return t.pts>0;})
      .sort(function(a,b){return b.pts-a.pts||b.wins-a.wins||a.name.localeCompare(b.name);}).slice(0,3)
      .map(function(t){t.photo=PLAYER_PHOTOS[t.name]||'';return t;});
    return {blue:p.baber,green:p.weff,headline:headline,winner:winner,days:days,scorers:scorers,
      note:left?'Decided with '+left+(left===1?' match':' matches')+' still to finish':'',
      key:[p.baber,p.weff,left].join(':')};
  }
  var resultBlob=null,resultKey=null,resultMaking=null;
  function makeResult(){
    var r=resultState();
    if(!r||!window.bciResultCard)return Promise.resolve(null);
    if(resultKey===r.key&&resultBlob)return Promise.resolve(resultBlob);
    if(resultMaking&&resultKey===r.key)return resultMaking;
    resultKey=r.key;resultBlob=null;
    resultMaking=window.bciResultCard(r).then(function(b){if(resultKey===r.key)resultBlob=b;return b;});
    return resultMaking;
  }
  function shareResult(btn){
    function go(blob){
      if(!blob){alert('Could not make the picture. Try again.');return;}
      var file;try{file=new File([blob],'bci-result-2027.png',{type:'image/png'});}catch(e){}
      if(file&&navigator.canShare&&navigator.canShare({files:[file]})){
        navigator.share({files:[file],title:'BCI 2027 result'}).catch(function(){});
      }else{
        var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='bci-result-2027.png';
        document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},1000);
      }
    }
    // Made ahead of time where possible, so the share sheet opens straight from the tap.
    if(resultBlob&&resultKey===(resultState()||{}).key){go(resultBlob);return;}
    btn.disabled=true;
    makeResult().then(function(b){btn.disabled=false;go(b);});
  }
  // Called after each render: switches the button and gets the picture ready.
  function updateShareButton(){
    var btn=document.getElementById('rc-share-btn');if(!btn)return;
    var done=!!resultState();
    var label=done?'Share the result':'Share Standings';
    if(btn.dataset.label!==label){
      btn.dataset.label=label;
      btn.innerHTML='<svg class="icon" aria-hidden="true"><use href="#i-share"/></svg> '+label;
      btn.classList.toggle('is-result',done);
    }
    if(done)makeResult();
  }

  document.getElementById('tab-2').addEventListener('click',function(){switchDay(2);});
  function dayFormat(d){return d===1?'Better Ball':'Individual Matchplay';}

  /* ---------- day recap — a shareable image built from real results ----------
     Every figure on this card comes straight from that day's finished
     matches: the tally, the closest match, the biggest win, and whoever's
     won the most holes. Nothing here is invented or estimated. */
  function dayRecapData(day){
    var finals=state.matches.filter(function(m){return m.day===day&&m.status==='final';});
    var isPlaceholder=function(m){return /pair \d|player \d/i.test(m.baber_players||'')||/pair \d|player \d/i.test(m.weff_players||'');};
    var real=finals.filter(function(m){return !isPlaceholder(m);});

    var baberPts=0,weffPts=0;
    var margins=[];
    var holesWon={};
    real.forEach(function(m){
      var holes=m.holes||'';
      var b=0,w=0;
      for(var i=0;i<holes.length;i++){
        if(holes[i]==='b'){b++;holesWon[m.baber_players]=(holesWon[m.baber_players]||0)+1;}
        else if(holes[i]==='w'){w++;holesWon[m.weff_players]=(holesWon[m.weff_players]||0)+1;}
      }
      if(m.leader==='baber')baberPts+=1;
      else if(m.leader==='weff')weffPts+=1;
      else{baberPts+=0.5;weffPts+=0.5;}
      if(m.leader!=='tie'){
        margins.push({margin:Math.abs(b-w)+(18-holes.length),score:m.score,
          winner:m.leader==='baber'?m.baber_players:m.weff_players,
          loser:m.leader==='baber'?m.weff_players:m.baber_players});
      }
    });

    var closest=margins.length?margins.slice().sort(function(a,b2){return a.margin-b2.margin;})[0]:null;
    var biggest=margins.length?margins.slice().sort(function(a,b2){return b2.margin-a.margin;})[0]:null;
    var inFormEntries=Object.keys(holesWon).map(function(k){return {name:k,val:holesWon[k]};}).sort(function(a,b2){return b2.val-a.val;});
    var inForm=inFormEntries.length?inFormEntries[0]:null;

    return {
      played:real.length,total:finals.length,baberPts:baberPts,weffPts:weffPts,
      closest:closest,biggest:biggest,inForm:inForm,matches:real
    };
  }

  function namesFrom(str){
    return (str||'').split('&').map(function(s){return s.trim();}).filter(Boolean);
  }

  function lastNames(str){
    if(/pair \d|player \d/i.test(str||''))return 'TBC';
    return namesFrom(str).map(function(n){
      var parts=n.split(' ');
      return esc(parts[parts.length-1]);
    }).join(' &amp; ');
  }

  // "Louis Kelly" becomes "L. Kelly".
  function shortName(n){
    var parts=String(n||'').trim().split(/\s+/);
    if(parts.length<2)return parts[0]||'';
    return parts[0].charAt(0)+'. '+parts.slice(1).join(' ');
  }
  // Initial and surname, one per line, for the match table.
  function nameLines(str){
    if(/pair \d|player \d/i.test(str||''))return '<span class="sr-n tbc">TBC</span>';
    return namesFrom(str).map(function(n){return '<span class="sr-n" data-player="'+esc(n)+'" role="button" tabindex="0">'+esc(shortName(n))+'</span>';}).join('');
  }

  function renderSummaryTable(){
    var rowsEl=document.getElementById('summary-rows');
    var tallyEl=document.getElementById('summary-tally');
    if(!configured){
      rowsEl.innerHTML='<div class="empty-note">Leaderboard not connected yet.</div>';
      tallyEl.innerHTML='';
      return;
    }
    var list=dayMatches();
    if(!list.length){
      rowsEl.innerHTML='<div class="empty-note"><svg class="empty-illo" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="32" cy="54" rx="22" ry="4"/><line x1="32" y1="54" x2="32" y2="14" class="flag-part"/><path d="M32 14 48 20 32 26Z" class="flag-part" fill="currentColor"/><circle cx="46" cy="48" r="4"/></svg>No matches yet for Day '+state.day+' &mdash; '+COURSES[state.day]+'.</div>';
      tallyEl.innerHTML='';
      return;
    }
    var legend=document.querySelector('#summary-panel .hole-legend');
    var tbc=function(str){return /pair \d|player \d/i.test(str||'')||!String(str||'').trim();};
    var isSet=function(m){return !tbc(m.baber_players)&&!tbc(m.weff_players);};
    // Before the captains have named anyone for this day, one line says
    // when the lineups come instead of a list of TBC rows.
    if(!list.some(isSet)){
      var FIRST={1:'14:00',2:'12:00'};
      rowsEl.innerHTML='<div class="lineup-wait"><b>Day '+state.day+' lineups aren\u2019t set yet</b>'
        +'<span>The captains set the matches the night before. First tee '+FIRST[state.day]+' at '+({1:'Quinta do Vale',2:'Isla Canela Links'})[state.day]+'.</span>'
        +'<a class="lineup-link" href="lineup.html?day='+state.day+'">Follow the lineup</a></div>';
      tallyEl.innerHTML='';
      if(legend)legend.style.display='none';
      return;
    }
    var started=list.some(function(m){return calc(m).status!=='upcoming';});
    if(legend)legend.style.display=started?'':'none';
    var blueLeading=0,greenLeading=0,finals=0;
    rowsEl.innerHTML=list.map(function(m){
      var c=calc(m);
      var mid;
      var chev='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
      var tcls=c.leader==='baber'?'b':c.leader==='weff'?'g':'h';
      if(c.status==='upcoming'){
        mid='<div class="sr-thru">'+(m.tee_time?'Tee '+esc(m.tee_time):'Upcoming')+'</div>';
      } else if(c.status==='final'){
        mid='<div class="sr-margin ui-result '+tcls+'">'+(c.leader==='tie'?'Halved':esc(niceScore(c.score)))+'</div><div class="sr-thru">'+(c.leader==='baber'?'Blue win':c.leader==='weff'?'Green win':'Final')+chev+'</div>';
        if(c.leader==='baber')blueLeading++;else if(c.leader==='weff')greenLeading++;
        finals++;
      } else {
        mid='<div class="sr-margin ui-badge '+tcls+'">'+(c.leader==='tie'?'AS':esc(niceScore(c.score)).toUpperCase())+'</div><div class="sr-thru">Thru '+esc(c.thru)+chev+'</div>';
        if(c.leader==='baber')blueLeading++;else if(c.leader==='weff')greenLeading++;
      }
      var baberLead=c.status!=='upcoming'&&c.leader==='baber';
      var weffLead=c.status!=='upcoming'&&c.leader==='weff';
      var open=expanded[m.id];
      var detail=open?'<div class="sr-detail'+(m.id===justOpened?' ui-slide-open':'')+'" data-for="'+esc(m.id)+'">'
        +(c.status==='upcoming'?'<div class="sr-detail-note">Not started'+(m.tee_time?' \u00B7 tee '+esc(m.tee_time):'')+'</div>'
          :holeStrip(m)+(matchStory(m.holes)?'<div class="match-story">'+esc(matchStory(m.holes))+'</div>':''))
        +'</div>':'';
      return '<article class="sr-card'+(m.id===myMatchId?' mine':'')+(c.status==='final'?' done won-'+tcls:'')+'"><div class="summary-row'+(open?' open':'')+'" data-id="'+esc(m.id)+'" role="button" tabindex="0" aria-expanded="'+(open?'true':'false')+'" aria-label="Match '+esc(m.match_no||'')+', show the scorecard">'
        +'<div class="sr-spacer" aria-hidden="true"></div>'
        +'<div class="sr-pairing'+(baberLead?' leading lead-baber':'')+'">'+faceStack(m.baber_players,'baber')+'<span class="sr-names">'+nameLines(m.baber_players)+'</span></div>'
        +'<div class="sr-mid">'+mid+'</div>'
        +'<div class="sr-pairing sr-right'+(weffLead?' leading lead-weff':'')+'">'+faceStack(m.weff_players,'weff')+'<span class="sr-names">'+nameLines(m.weff_players)+'</span></div>'
        // No scoring button until both sides of the match have players.
        +(isSet(m)?'<button class="sr-edit" data-id="'+esc(m.id)+'" aria-label="Enter score" title="Enter score">'
          +'<svg class="icon" aria-hidden="true"><use href="#i-edit"/></svg></button>':'<span class="sr-edit-gap" aria-hidden="true"></span>')
        +'</div>'+detail+'</article>';
    }).join('');
    justOpened=null;
    var countEl=document.getElementById('summary-count');
    if(countEl)countEl.textContent=started?finals+' of '+list.length+' final':list.length+' matches';
    // The running count only means something once a hole has been played.
    tallyEl.innerHTML=started?'<span class="st-blue">Blue leading '+blueLeading+'</span><span class="st-green">Green leading '+greenLeading+'</span>':'';
    Array.prototype.forEach.call(rowsEl.querySelectorAll('.sr-edit'),function(btn){
      btn.addEventListener('click',function(e){e.stopPropagation();openScoreView(btn.dataset.id);});
    });
    Array.prototype.forEach.call(rowsEl.querySelectorAll('.summary-row'),function(row){
      function toggle(){
        var id=row.dataset.id;expanded[id]=!expanded[id];if(expanded[id])justOpened=id;renderSummaryTable();
        var again=rowsEl.querySelector('.summary-row[data-id="'+id+'"]');if(again)again.focus({preventScroll:true});
      }
      row.addEventListener('click',function(e){
        if(e.target.closest('[data-player],.sr-edit'))return;
        toggle();
      });
      row.addEventListener('keydown',function(e){
        if(e.target!==row)return;
        if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle();}
      });
    });
    updateMyMatch();
  }

  /* ---------- open matches, and jumping to your own ---------- */
  var expanded={},myMatchId=null,justOpened=null;
  // "5&4" reads "5 & 4", "3 UP" reads "3 up".
  function niceScore(sc){return String(sc||'').replace(/\s*&\s*/,' & ').replace(/\bUP\b/i,'up');}
  function myName(){try{return localStorage.getItem('bci_push_name')||'';}catch(e){return '';}}
  function findMyMatch(){
    var n=myName().toLowerCase();if(!n)return null;
    var mine=state.matches.filter(function(m){
      return namesFrom(m.baber_players).concat(namesFrom(m.weff_players)).some(function(x){return x.toLowerCase()===n;});
    });
    if(!mine.length)return null;
    // The day being shown first, then whichever match is live or next.
    mine.sort(function(a,b){
      var da=Number(a.day)===state.day?0:1,db=Number(b.day)===state.day?0:1;if(da!==db)return da-db;
      var ord={live:0,upcoming:1,final:2};return ord[calc(a).status]-ord[calc(b).status];
    });
    return mine[0];
  }
  (function setupStrip(){
    var strip=document.getElementById('mp-strip'),card=document.getElementById('points-bar'),row=document.getElementById('mps-row'),more=document.getElementById('mps-more');
    if(!strip||!card||!('IntersectionObserver' in window))return;
    var phone=window.matchMedia('(max-width: 999px)');
    function setOn(on){
      on=on&&phone.matches;
      strip.classList.toggle('on',on);strip.setAttribute('aria-hidden',on?'false':'true');
      if(on)strip.removeAttribute('inert');else strip.setAttribute('inert','');
      document.body.classList.toggle('strip-on',on);
      if(on)document.body.style.setProperty('--strip-h',row.offsetHeight+'px');
      if(!on){more.hidden=true;row.setAttribute('aria-expanded','false');}
    }
    var visible=true;
    new IntersectionObserver(function(es){visible=es[0].isIntersecting;setOn(!visible);},{rootMargin:'-60px 0px 0px 0px'}).observe(card);
    if(phone.addEventListener)phone.addEventListener('change',function(){setOn(!visible);});
    row.addEventListener('click',function(){var open=more.hidden;more.hidden=!open;row.setAttribute('aria-expanded',open?'true':'false');});
    document.getElementById('mps-share').addEventListener('click',function(){var b=document.getElementById('rc-share-btn');if(b)b.click();});
  })();
  function updateMyMatch(){
    var m=findMyMatch();myMatchId=m?m.id:null;
    var btn=document.getElementById('my-match-btn');
    if(!m){if(btn)btn.hidden=true;return;}
    if(!btn){
      btn=document.createElement('button');btn.id='my-match-btn';btn.type='button';btn.className='my-match-btn';
      btn.innerHTML='<svg class="icon" aria-hidden="true"><use href="#i-flag"/></svg>';btn.setAttribute('aria-label','Go to my match');btn.title='My match';
      btn.addEventListener('click',goToMyMatch);
      document.body.appendChild(btn);
    }
    btn.hidden=!!state.scoringId;
  }
  function goToMyMatch(){
    var m=findMyMatch();if(!m)return;
    if(Number(m.day)!==state.day)switchDay(Number(m.day));
    expanded[m.id]=true;renderSummaryTable();
    var row=document.querySelector('.summary-row[data-id="'+m.id+'"]');
    if(row){row.scrollIntoView({behavior:'smooth',block:'center'});row.classList.remove('flash-mine');void row.offsetWidth;row.classList.add('flash-mine');}
  }


  /* ---------- Birdie Board — open to everyone, no admin needed. Shows
     the running tally and recent log for every birdie/eagle/hole in one
     logged from the score-entry screen, right on the leaderboard itself
     rather than a separate page. */
  var BB_TYPE_LABEL={birdie:'Birdie',eagle:'Eagle',hole_in_one:'Hole in One'};

  function renderBirdieBoard(rows){
    var totals={},counts={},grand=0;
    rows.forEach(function(r){totals[r.player_name]=(totals[r.player_name]||0)+Number(r.amount);counts[r.player_name]=(counts[r.player_name]||0)+1;grand+=Number(r.amount)||0;});
    var totalEl=document.getElementById('bb-total');
    if(totalEl)totalEl.textContent=grand?'\u00A3'+grand.toFixed(2).replace(/\.00$/,'')+' so far':'';
    var entries=Object.keys(totals).map(function(name){return {name:name,total:totals[name],count:counts[name]};})
      .sort(function(a,b){return b.total-a.total;});
    var tallyEl=document.getElementById('bb-tally');
    tallyEl.innerHTML=entries.length
      ? entries.map(function(e,i){
          return '<div class="ui-ledger bb-tally-row"><span class="n">'+esc(shortName(e.name))+'</span>'
            +'<span class="t" aria-label="'+e.count+' logged">'+new Array(Math.min(e.count,12)+1).join('|')+'</span>'
            +'<span class="a bb-amt">\u00A3'+e.total.toFixed(2).replace(/\.00$/,'')+'</span></div>';
        }).join('')
      : '<div class="bb-empty">Nothing logged yet.</div>';

    var logEl=document.getElementById('bb-log');
    var sorted=rows.slice().sort(function(a,b){return new Date(b.created_at)-new Date(a.created_at);}).slice(0,8);
    logEl.innerHTML=sorted.length
      ? sorted.map(function(r){
          return '<div class="bb-log-row"><div><div class="bb-log-who">'+esc(shortName(r.player_name))+'</div>'
            +'<div class="bb-log-what">Day '+r.day+' &middot; Hole '+r.hole+'</div></div>'
            +'<div style="display:flex;align-items:center;gap:0.4rem;">'
            +'<div class="bb-log-amt">'+(BB_TYPE_LABEL[r.achievement_type]||r.achievement_type)+'</div>'
            +'<span class="bb-log-delete" data-id="'+esc(r.id)+'" title="Remove — mislogged">&times;</span>'
            +'</div></div>';
        }).join('')
      : '<div class="bb-empty">Nothing logged yet.</div>';

    Array.prototype.forEach.call(logEl.querySelectorAll('.bb-log-delete'),function(btn){
      btn.addEventListener('click',function(){
        var id=btn.dataset.id;
        if(!confirm('Remove this entry? Use this if it was logged by mistake.'))return;
        if(!sb)return;
        sb.from('bci_kitty_log').delete().eq('id',id).then(function(res){
          if(res.error){alert('Could not remove: '+res.error.message);return;}
          if(window.bciToast)window.bciToast('Entry removed.');
          loadBirdieBoard();
        });
      });
    });
  }

  function loadBirdieBoard(){
    if(!sb)return;
    sb.from('bci_kitty_log').select('*').then(function(res){
      if(res.error||!res.data)return;
      renderBirdieBoard(res.data);
    }).catch(function(){/* best effort — the toggle still opens either way */});
  }

  document.getElementById('birdie-board-toggle').addEventListener('click',function(){
    var willOpen=!document.getElementById('birdie-board-panel').classList.contains('visible');
    document.getElementById('birdie-board-panel').classList.toggle('visible',willOpen);
    this.classList.toggle('open',willOpen);
    this.setAttribute('aria-expanded',willOpen?'true':'false');
    if(willOpen){loadBirdieBoard();document.getElementById('birdie-board-panel').classList.add('ui-slide-open');}
  });
  // Fetched once up front too, so the running total shows on the closed board.
  setTimeout(function(){loadBirdieBoard();},1200);

  function loadImage(url){
    return new Promise(function(resolve){
      if(!url){resolve(null);return;}
      var img=new Image();
      img.crossOrigin='anonymous';
      var done=false;
      img.onload=function(){if(!done){done=true;resolve(img);}};
      img.onerror=function(){if(!done){done=true;resolve(null);}};
      img.src=url;
      // A single slow or unreachable photo should never hold up the whole
      // recap — fall back to the initials treatment for that one player
      // rather than leaving the person waiting indefinitely for a share.
      setTimeout(function(){if(!done){done=true;resolve(null);}},4000);
    });
  }

  function drawDayRecap(day){
    var data=dayRecapData(day);
    var neededNames={};
    data.matches.forEach(function(m){
      namesFrom(m.baber_players).concat(namesFrom(m.weff_players)).forEach(function(n){neededNames[n]=true;});
    });
    var names=Object.keys(neededNames);
    return Promise.all([
      document.fonts.ready,
      Promise.all(names.map(function(n){return loadImage(PLAYER_PHOTOS[n]);}))
    ]).then(function(results){
      var photoImgs={};
      names.forEach(function(n,i){photoImgs[n]=results[1][i];});

      var W=1080;
      var maxWidth=W-280;

      function wrapLines(ctx,text,font){
        ctx.font=font;
        var words=text.split(' ');
        var lines=[];
        var current='';
        words.forEach(function(word){
          var test=current?current+' '+word:word;
          if(ctx.measureText(test).width>maxWidth&&current){
            lines.push(current);
            current=word;
          } else {
            current=test;
          }
        });
        if(current)lines.push(current);
        return lines;
      }

      function drawCircle(ctx,name,cx,cy,r){
        var img=photoImgs[name];
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx,cy,r,0,Math.PI*2);
        ctx.closePath();
        ctx.clip();
        if(img){
          var side=Math.min(img.width,img.height);
          var sx=(img.width-side)/2,sy=(img.height-side)/2;
          ctx.drawImage(img,sx,sy,side,side,cx-r,cy-r,r*2,r*2);
        } else {
          ctx.fillStyle='#16291d';
          ctx.fillRect(cx-r,cy-r,r*2,r*2);
          ctx.fillStyle='#c9a84c';
          ctx.font='700 '+Math.round(r*0.85)+'px "Lora"';
          ctx.textAlign='center';
          ctx.textBaseline='middle';
          ctx.fillText(initials(name),cx,cy+1);
          ctx.textBaseline='alphabetic';
        }
        ctx.restore();
        ctx.strokeStyle='rgba(201,168,76,0.5)';
        ctx.lineWidth=1.5;
        ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.stroke();
      }

      // Draws one finished match's row: each side's player photo(s),
      // their names, and the result in the middle — mirroring the same
      // compact match-row layout now used on the leaderboard itself,
      // just rendered onto canvas with real photos rather than <img> tags.
      function matchRow(ctx,y,m){
        var r=26;
        var spacing=46;
        var leftNames=namesFrom(m.baber_players);
        var rightNames=namesFrom(m.weff_players);
        var leftX=210,rightX=W-210;

        leftNames.forEach(function(n,i){
          drawCircle(ctx,n,leftX-(leftNames.length-1-i)*spacing,y,r);
        });
        rightNames.forEach(function(n,i){
          drawCircle(ctx,n,rightX+i*spacing,y,r);
        });

        ctx.textAlign='left';
        ctx.fillStyle=m.leader==='baber'?'#ffffff':'rgba(255,255,255,0.55)';
        ctx.font=(m.leader==='baber'?'700 ':'400 ')+'26px "Public Sans"';
        ctx.fillText(lastNamesPlain(m.baber_players),leftX+50,y+9);

        ctx.textAlign='right';
        ctx.fillStyle=m.leader==='weff'?'#ffffff':'rgba(255,255,255,0.55)';
        ctx.font=(m.leader==='weff'?'700 ':'400 ')+'26px "Public Sans"';
        ctx.fillText(lastNamesPlain(m.weff_players),rightX-50,y+9);

        ctx.textAlign='center';
        ctx.fillStyle='#c9a84c';
        ctx.font='700 26px "Lora"';
        ctx.fillText(m.leader==='tie'?'AS':m.score,W/2,y-6);
        ctx.fillStyle='rgba(255,255,255,0.4)';
        ctx.font='400 18px "Public Sans"';
        ctx.fillText('FINAL',W/2,y+22);

        return y+82;
      }

      function lastNamesPlain(str){
        return namesFrom(str).map(function(n){
          var parts=n.split(' ');
          return parts[parts.length-1];
        }).join(' & ');
      }

      // Draws the whole card onto whatever canvas/context is passed in,
      // returning the final y position — run once against a throwaway
      // canvas purely to measure how tall the real content needs, then
      // run again for real on a canvas sized exactly to fit it. Text
      // wrapping means the content height genuinely varies with how long
      // real player names turn out to be, so a fixed canvas size would
      // either cut things off or leave an awkward gap at the bottom.
      function draw(ctx,H){
        ctx.fillStyle='#16291d';
        ctx.fillRect(0,0,W,H);

        ctx.textAlign='center';
        ctx.fillStyle='#c9a84c';
        ctx.font='600 30px "Lora"';
        ctx.fillText('ALGARVE \u00B7 2027',W/2,110);

        ctx.fillStyle='#ffffff';
        ctx.font='800 68px "Lora"';
        ctx.fillText('Day '+day+' Recap',W/2,200);

        ctx.fillStyle='rgba(255,255,255,0.55)';
        ctx.font='400 28px "Public Sans"';
        ctx.fillText(DAY_COURSE[day]||'',W/2,245);

        ctx.strokeStyle='rgba(201,168,76,0.3)';
        ctx.lineWidth=1;
        ctx.beginPath();ctx.moveTo(140,300);ctx.lineTo(W-140,300);ctx.stroke();

        ctx.fillStyle='#4a7fb5';
        ctx.font='800 90px "Lora"';
        ctx.textAlign='right';
        ctx.fillText(fmtPts(data.baberPts),W/2-30,420);
        ctx.fillStyle='#5a9c75';
        ctx.textAlign='left';
        ctx.fillText(fmtPts(data.weffPts),W/2+30,420);
        ctx.fillStyle='rgba(255,255,255,0.4)';
        ctx.font='400 32px "Public Sans"';
        ctx.textAlign='center';
        ctx.fillText('BLUE',W/2-155,420);
        ctx.fillText('GREEN',W/2+165,420);
        ctx.font='400 24px "Public Sans"';
        ctx.fillStyle='rgba(255,255,255,0.45)';
        ctx.fillText(data.played+' of '+data.total+' matches finished',W/2,475);

        var y=560;

        if(data.matches.length){
          ctx.textAlign='left';
          ctx.fillStyle='#c9a84c';
          ctx.font='600 24px "Lora"';
          ctx.fillText('MATCH RESULTS',140,y);
          y+=50;
          data.matches.forEach(function(m){
            y=matchRow(ctx,y,m);
          });
          y+=20;
          ctx.strokeStyle='rgba(201,168,76,0.3)';
          ctx.lineWidth=1;
          ctx.beginPath();ctx.moveTo(140,y);ctx.lineTo(W-140,y);ctx.stroke();
          y+=50;
        }

        function section(label,value,sub){
          ctx.textAlign='left';
          ctx.fillStyle='#c9a84c';
          ctx.font='600 24px "Lora"';
          ctx.fillText(label.toUpperCase(),140,y);
          y+=48;
          var valueFont='700 34px "Lora"';
          var lines=wrapLines(ctx,value,valueFont);
          ctx.fillStyle='#ffffff';
          ctx.font=valueFont;
          lines.forEach(function(line){
            ctx.fillText(line,140,y);
            y+=40;
          });
          if(sub){
            ctx.fillStyle='rgba(255,255,255,0.5)';
            ctx.font='400 24px "Public Sans"';
            ctx.fillText(sub,140,y+2);
            y+=36;
          }
          y+=40;
        }

        if(data.closest){
          section('Closest Match',data.closest.winner+' beat '+data.closest.loser,data.closest.score);
        }
        if(data.biggest&&data.biggest!==data.closest){
          section('Biggest Win',data.biggest.winner+' beat '+data.biggest.loser,data.biggest.score);
        }
        if(data.inForm){
          section(day===1?'Best Pair':'In Form',data.inForm.name,data.inForm.val+' holes won today');
        }
        if(!data.closest&&!data.inForm){
          ctx.textAlign='center';
          ctx.fillStyle='rgba(255,255,255,0.5)';
          ctx.font='400 28px "Public Sans"';
          ctx.fillText('No matches finished yet today.',W/2,y+20);
          y+=60;
        }

        ctx.textAlign='center';
        ctx.fillStyle='rgba(255,255,255,0.35)';
        ctx.font='600 22px "Lora"';
        ctx.fillText('BOOK CLUB INVITATIONAL',W/2,y+50);

        return y+90;
      }

      var scratch=document.createElement('canvas');
      scratch.width=W;scratch.height=3000;
      var finalH=draw(scratch.getContext('2d'),3000);

      var canvas=document.createElement('canvas');
      canvas.width=W;canvas.height=finalH;
      draw(canvas.getContext('2d'),finalH);

      return new Promise(function(resolve){
        canvas.toBlob(function(blob){resolve(blob);},'image/png');
      });
    });
  }

  document.getElementById('day-recap-btn').addEventListener('click',function(){
    var btn=this;
    var day=state.day;
    btn.disabled=true;
    var original=btn.innerHTML;
    btn.innerHTML='Building recap&hellip;';

    (window.bciDayRecapCard?buildRecap(day):drawDayRecap(day)).then(function(blob){
      btn.disabled=false;btn.innerHTML=original;
      if(!blob)throw new Error('no picture');
      var file=new File([blob],'bci-day-'+day+'-recap.png',{type:'image/png'});
      if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){
        navigator.share({files:[file],title:'BCI Day '+day+' Recap'}).catch(function(){});
      } else {
        var url=URL.createObjectURL(blob);
        var a=document.createElement('a');
        a.href=url;a.download='bci-day-'+day+'-recap.png';
        document.body.appendChild(a);a.click();a.remove();
        setTimeout(function(){URL.revokeObjectURL(url);},2000);
      }
    }).catch(function(){
      btn.disabled=false;btn.innerHTML=original;
      alert('Could not build the recap image — try again.');
    });
  });

  /* ---------- end-of-day recap for everyone ----------
     Once every match on a day is finished, anyone can share a picture of
     the day: the score, the overall score, the best win, every birdie and
     who holds that day's prizes. The "Day complete" notification links
     here with ?day=N&recap=1. */
  var RECAP_COURSE={1:'Quinta do Vale',2:'Isla Canela Links'};
  var RECAP_HOLES={1:{ld:'6th',ntp:'16th'},2:{ld:'11th',ntp:'3rd'}};
  function surnames(str){return namesFrom(str).map(function(n){var p=n.split(' ');return p[p.length-1];}).join(' & ');}
  function dayIsComplete(day){
    var real=state.matches.filter(function(m){return Number(m.day)===day&&!/pair \d|player \d/i.test((m.baber_players||'')+(m.weff_players||''));});
    return real.length>0&&real.every(function(m){return calc(m).status==='final';});
  }
  function buildRecap(day){
    var real=state.matches.filter(function(m){return Number(m.day)===day&&!/pair \d|player \d/i.test((m.baber_players||'')+(m.weff_players||''));});
    var b=0,w=0,best=null;
    real.forEach(function(m){
      var c=calc(m);if(c.status!=='final')return;
      if(c.leader==='baber')b++;else if(c.leader==='weff')w++;else{b+=.5;w+=.5;}
      if(c.leader==='tie')return;
      var holes=m.holes||'',hb=0,hw=0;for(var i=0;i<holes.length;i++){if(holes[i]==='b')hb++;else if(holes[i]==='w')hw++;}
      var margin=Math.abs(hb-hw)*100+(18-holes.length);
      if(!best||margin>best.margin)best={margin:margin,team:c.leader==='baber'?'blue':'green',score:String(c.score).replace(/&amp;/g,'&'),
        winners:surnames(c.leader==='baber'?m.baber_players:m.weff_players),losers:surnames(c.leader==='baber'?m.weff_players:m.baber_players)};
    });
    var p=points();
    var headline=b>w?'Blue take Day '+day:w>b?'Green take Day '+day:'Day '+day+' all square';
    var kitty=sb?sb.from('bci_kitty_log').select('player_name,achievement_type,hole,day,created_at').eq('day',day).order('created_at').then(function(r){return r.data||[];}).catch(function(){return [];}):Promise.resolve([]);
    var comps=sb?sb.from('bci_side_competitions').select('type,name,created_at').eq('day',day).order('created_at').then(function(r){return r.data||[];}).catch(function(){return [];}):Promise.resolve([]);
    return Promise.all([kitty,comps]).then(function(res){
      var ord=function(n){var s2=['th','st','nd','rd'],v=n%100;return n+(s2[(v-20)%10]||s2[v]||s2[0]);};
      var birdies=res[0].map(function(k){return {name:k.player_name,type:k.achievement_type,hole:k.hole?ord(Number(k.hole)):''};});
      var holder={};res[1].forEach(function(r){holder[r.type]=r.name;});
      return window.bciDayRecapCard({day:day,course:RECAP_COURSE[day]||'',headline:headline,winner:b>w?'blue':w>b?'green':null,
        blue:b,green:w,totalBlue:p.baber,totalGreen:p.weff,best:best,birdies:birdies,
        prizes:[{label:'Longest drive',hole:RECAP_HOLES[day].ld,name:holder.ld||''},{label:'Nearest the pin',hole:RECAP_HOLES[day].ntp,name:holder.ntp||''}]});
    });
  }
  function updateRecapButton(){
    var btn=document.getElementById('day-recap-btn');if(!btn)return;
    var done=dayIsComplete(state.day);
    btn.style.display=(done||state.role==='admin')?'':'none';
    btn.innerHTML='<svg class="icon" aria-hidden="true"><use href="#i-share"/></svg> Share the Day '+state.day+' recap';
    if(done&&/[?&]recap=1/.test(location.search)&&!btn.dataset.pointed){
      btn.dataset.pointed='1';btn.classList.add('pulse');
      setTimeout(function(){btn.scrollIntoView({behavior:'smooth',block:'center'});},400);
    }
  }

  /* Swipe left/right on the match list to move between days — the tab
     buttons still work exactly as before, this is just an additional way
     in for anyone used to swiping between tabs on a phone. Checks the
     dominant direction of the gesture so a mostly-vertical scroll never
     gets mistaken for a day switch. */
  (function(){
    var el=document.getElementById('summary-panel');
    if(!el)return;
    var startX=null,startY=null,tracking=false;
    el.addEventListener('touchstart',function(e){
      startX=e.touches[0].clientX;startY=e.touches[0].clientY;tracking=true;
    },{passive:true});
    el.addEventListener('touchend',function(e){
      if(!tracking||startX===null)return;
      tracking=false;
      var dx=e.changedTouches[0].clientX-startX;
      var dy=e.changedTouches[0].clientY-startY;
      if(Math.abs(dx)<60||Math.abs(dx)<Math.abs(dy)*1.5)return;
      if(dx<0&&state.day===1)switchDay(2);
      else if(dx>0&&state.day===2)switchDay(1);
    },{passive:true});
  })();

  function switchDay(d,onDone){
    var el=document.getElementById('summary-panel');
    var direction=d>state.day?1:-1;
    var reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    state.day=d;
    document.getElementById('tab-1').classList.toggle('active',d===1);
    document.getElementById('tab-2').classList.toggle('active',d===2);
    var indicator=document.getElementById('day-tab-indicator');
    if(indicator)indicator.style.transform='translateX('+(d===2?'100%':'0%')+')';
    if(reduceMotion||!el){
      renderMatches();
      renderScorer(true);
      if(onDone)onDone();
      return;
    }
    el.style.transition='opacity 0.16s ease,transform 0.16s ease';
    el.style.opacity='0';
    el.style.transform='translateX('+(direction*14)+'px)';
    setTimeout(function(){
      renderMatches();
      renderScorer(true);
      el.style.transition='none';
      el.style.transform='translateX('+(-direction*14)+'px)';
      requestAnimationFrame(function(){
        el.style.transition='opacity 0.22s ease,transform 0.22s ease';
        el.style.opacity='1';
        el.style.transform='translateX(0)';
      });
      if(onDone)onDone();
    },160);
  }

  function goToMatch(id){
    var m=findMatch(id);
    if(!m)return;
    function land(){
      requestAnimationFrame(function(){
        var row=document.querySelector('.summary-row[data-id="'+id+'"]');
        if(!row)return;
        row.scrollIntoView({behavior:'smooth',block:'center'});
        row.classList.add('just-landed');
        setTimeout(function(){row.classList.remove('just-landed');},1600);
      });
    }
    if(m.day!==state.day)switchDay(m.day,land);
    else land();
  }

  /* ---------- act on a notification deep link (?match=id or ?day=1) ---------- */
  var deepLinkPending=true;
  function handleDeepLink(){
    if(!deepLinkPending)return;
    deepLinkPending=false;
    var params=new URLSearchParams(window.location.search);
    var matchId=params.get('match');
    var day=params.get('day');
    if(matchId){
      goToMatch(matchId);
    } else if(day){
      var d=parseInt(day,10);
      if(d===1||d===2)switchDay(d);
    }
  }

  /* ---------- data ---------- */
  function loadMatches(triggerSheetCheck){
    if(!sb)return;
    if(pendingCount()&&!flushing){flushQueue();return;}
    sb.from('bci_matches').select('*').order('day').order('match_no').order('created_at')
      .then(function(res){
        if(res.error)throw new Error(res.error.message||'load failed');
        state.lastFetchSuccess=Date.now();
        saveCache(res.data||[]);
        overlayPending(res.data||[]);
        setOfflineBanner(false);
        var fresh=JSON.stringify(res.data);
        if(fresh===state.lastData)return;
        state.lastData=fresh;
        state.matches=res.data||[];
        renderBanner();
        renderMatches();
        renderScorer(true);
        if(state.scoringId)renderScoreView();
        if(triggerSheetCheck)checkMatchSheets();
        handleDeepLink();
      })
      .catch(function(){
        // A genuine first load with nothing to show yet — there's nothing
        // useful to keep on screen, so the plain message is the best we
        // can do. But if real scores are already showing (very plausibly
        // someone mid-round who's just lost signal), leave them exactly
        // as they are rather than wiping out something still useful, and
        // show a small offline note instead.
        if(!state.matches.length){
          document.getElementById('summary-rows').innerHTML='<div class="empty-note">Could not load the leaderboard. Check the connection and refresh.</div>';
          return;
        }
        setOfflineBanner(true);
      });
  }

  function fmtTimeAgo(ts){
    var secs=Math.floor((Date.now()-ts)/1000);
    if(secs<60)return 'just now';
    var mins=Math.floor(secs/60);
    if(mins<60)return mins+' minute'+(mins===1?'':'s')+' ago';
    var hrs=Math.floor(mins/60);
    return hrs+' hour'+(hrs===1?'':'s')+' ago';
  }

  function setOfflineBanner(isOffline){
    var el=document.getElementById('offline-banner');
    if(!el)return;
    if(!isOffline){
      if(state.wasOffline){
        state.wasOffline=false;
        el.classList.add('reconnected');
        el.textContent='Back online \u2014 scores updated';
        setTimeout(function(){
          el.style.display='none';
          el.classList.remove('reconnected');
        },2500);
      } else {
        el.style.display='none';
      }
      return;
    }
    state.wasOffline=true;
    el.classList.remove('reconnected');
    el.style.display='block';
    el.textContent='Offline \u2014 showing scores as of '+(state.lastFetchSuccess?fmtTimeAgo(state.lastFetchSuccess):'last connection');
  }


  /* ---------- match day sheet — auto-generated graphic once a day's lineup is complete ---------- */
  var ROSTER=[
    {name:'James Baber',hcap:'23'},{name:'Kane Bailey',hcap:'22'},{name:'Mark Brackenridge',hcap:'21'},
    {name:'Tony Bryant',hcap:'13'},{name:'Aaron Davies',hcap:'13'},{name:'Will Dodgson',hcap:'23'},
    {name:'Matt Higgins',hcap:'25'},{name:'Brian Hinojosa',hcap:'10.0'},{name:'Rich Horsley',hcap:'23'},
    {name:'Ted Keeling',hcap:'5.6'},{name:'Louis Kelly',hcap:'11.8'},{name:'Sean Mongan',hcap:'24'},
    {name:'Dan Simkin',hcap:'5.7'},{name:'Jack Taggart',hcap:'6'},{name:'Alex Tinawi',hcap:'7.2'},
    {name:'Matt Wreford',hcap:'16'}
  ];
  var DAY_COURSE={1:'Quinta do Vale Golf Course',2:'Isla Canela Links Course'};

  function findRosterPlayer(fragment){
    fragment=(fragment||'').trim();
    if(!fragment)return null;
    var surname=fragment.split(/\s+/).pop().replace(/[^a-zA-Z'-]/g,'');
    if(!surname)return null;
    var re=new RegExp('\\b'+surname+'\\b','i');
    for(var i=0;i<ROSTER.length;i++){if(re.test(ROSTER[i].name))return ROSTER[i];}
    return null;
  }
  function resolvePlayers(str){
    return (str||'').split(/\s*(?:&|,| and )\s*/i).map(function(s){return s.trim();}).filter(Boolean).map(function(tok){
      var p=findRosterPlayer(tok);
      return p?{name:p.name,hcap:p.hcap}:{name:tok,hcap:null};
    });
  }
  function matchesForDay(day){
    return state.matches.filter(function(m){return m.day===day;});
  }
  function dayComplete(day){
    var ms=matchesForDay(day);
    if(!ms.length)return false;
    return ms.every(function(m){
      return (m.baber_players||'').trim()&&(m.weff_players||'').trim()&&(m.tee_time||'').trim();
    });
  }

  var sheetTriggered={1:false,2:false};

  function checkMatchSheets(){
    if(state.role!=='admin')return;
    [1,2].forEach(function(day){
      var complete=dayComplete(day);
      if(complete&&!sheetTriggered[day]){
        sheetTriggered[day]=true;
        downloadMatchSheet(day);
      } else if(!complete){
        sheetTriggered[day]=false;
      }
    });
  }

  async function loadCanvasFonts(){
    try{
      await Promise.all([
        document.fonts.load('700 44px Fraunces'),
        document.fonts.load('600 24px Fraunces'),
        document.fonts.load('600 15px Fraunces'),
        document.fonts.load('400 15px "IBM Plex Sans"'),
        document.fonts.load('600 14px "IBM Plex Sans"')
      ]);
    }catch(e){/* fonts unavailable — canvas falls back to system fonts */}
  }

  function groupByTeeTime(ms){
    var groups=[],map={};
    ms.forEach(function(m){
      var key=(m.tee_time||'').trim()||('_solo'+m.match_no);
      if(!map[key]){map[key]={tee_time:m.tee_time,matches:[]};groups.push(map[key]);}
      map[key].matches.push(m);
    });
    return groups;
  }

  async function buildMatchSheetCanvas(day){
    await loadCanvasFonts();
    var ms=matchesForDay(day).slice().sort(function(a,b){return a.match_no-b.match_no;});
    var groups=groupByTeeTime(ms);
    var NAVY='#16291d',SAND='#fbfaf7',SANDD='#f0ede4',RUST='#b0532b',RUSTL='#c9a84c',
        BORDER='#dcd6c8',INK='#16291d',MUTED='#5c6259',WHITE='#ffffff';
    var W=1000,HEADER=270,FOOTER=70;
    var GROUP_HEAD=38,MATCH_LABEL=24,BOX_H=118,INNER_GAP=14,GROUP_GAP=28;

    var bodyH=0;
    groups.forEach(function(g){
      bodyH+=GROUP_HEAD;
      g.matches.forEach(function(m,mi){
        bodyH+=MATCH_LABEL+BOX_H;
        if(mi<g.matches.length-1)bodyH+=INNER_GAP;
      });
      bodyH+=GROUP_GAP;
    });
    var H=HEADER+bodyH+FOOTER;
    var canvas=document.createElement('canvas');
    canvas.width=W;canvas.height=H;
    var ctx=canvas.getContext('2d');

    ctx.fillStyle=SAND;ctx.fillRect(0,0,W,H);
    ctx.fillStyle=NAVY;ctx.fillRect(0,0,W,HEADER);

    ctx.textAlign='left';ctx.fillStyle=RUST;ctx.font="700 26px Fraunces, Georgia, serif";
    ctx.fillText('B C I',40,54);

    ctx.textAlign='center';
    ctx.fillStyle=WHITE;ctx.font="700 42px Fraunces, Georgia, serif";
    ctx.fillText('BOOK CLUB INVITATIONAL',W/2,120);

    ctx.fillStyle=RUSTL;ctx.font="600 15px Fraunces, Georgia, serif";
    ctx.fillText((dayFormat(day)+'  ·  Day '+day).toUpperCase(),W/2,158);
    ctx.fillStyle='rgba(255,255,255,0.55)';ctx.font="400 15px \"IBM Plex Sans\", Arial, sans-serif";
    ctx.fillText(DAY_COURSE[day]||'',W/2,186);

    ctx.strokeStyle=RUST;ctx.lineWidth=2;ctx.setLineDash([9,7]);
    ctx.beginPath();ctx.moveTo(0,HEADER-1);ctx.lineTo(W,HEADER-1);ctx.stroke();
    ctx.setLineDash([]);

    var boxLeft=40,boxRight=W-40,boxW=boxRight-boxLeft,mid=boxLeft+boxW/2;
    var y=HEADER;
    groups.forEach(function(g){
      ctx.textAlign='left';ctx.fillStyle=MUTED;ctx.font="600 13px \"IBM Plex Sans\", Arial, sans-serif";
      ctx.fillText(g.tee_time?('TEE  '+g.tee_time):'',boxLeft,y+24);
      y+=GROUP_HEAD;

      g.matches.forEach(function(m,mi){
        var baber=resolvePlayers(m.baber_players);
        var weff=resolvePlayers(m.weff_players);
        var boxTop=y+MATCH_LABEL;

        ctx.textAlign='left';ctx.fillStyle=RUST;ctx.font="600 14px Fraunces, Georgia, serif";
        ctx.fillText(('MATCH '+m.match_no).toUpperCase(),boxLeft,y+16);

        ctx.fillStyle=WHITE;ctx.strokeStyle=BORDER;ctx.lineWidth=1;
        roundRect(ctx,boxLeft,boxTop,boxW,BOX_H,6);ctx.fill();ctx.stroke();

        ctx.strokeStyle=BORDER;ctx.beginPath();ctx.moveTo(mid,boxTop);ctx.lineTo(mid,boxTop+BOX_H);ctx.stroke();

        drawTeamHalf(ctx,baber,boxLeft,boxTop,boxW/2,BOX_H,'left',RUST,INK,MUTED,NAVY,WHITE);
        drawTeamHalf(ctx,weff,mid,boxTop,boxW/2,BOX_H,'right',RUST,INK,MUTED,NAVY,WHITE);

        ctx.fillStyle=RUST;ctx.beginPath();ctx.arc(mid,boxTop+BOX_H/2,17,0,Math.PI*2);ctx.fill();
        ctx.fillStyle=WHITE;ctx.font="700 12px Fraunces, Georgia, serif";ctx.textAlign='center';
        ctx.fillText('VS',mid,boxTop+BOX_H/2+4);

        y=boxTop+BOX_H+(mi<g.matches.length-1?INNER_GAP:0);
      });
      y+=GROUP_GAP;
    });

    ctx.textAlign='center';ctx.fillStyle=MUTED;ctx.font="600 12px Fraunces, Georgia, serif";
    ctx.fillText('BCINVITATIONAL.COM',W/2,H-28);

    return canvas;
  }

  function drawTeamHalf(ctx,players,x,y,w,h,align,rust,ink,muted,navy,white){
    var cx=x+w/2;
    ctx.textAlign='center';
    ctx.fillStyle=muted;ctx.font="600 11px Fraunces, Georgia, serif";
    var teamLabel=align==='left'?'BLUE TEAM':'GREEN TEAM';
    ctx.fillText(teamLabel,cx,y+22);

    var step=42;
    var startY=players.length>1?(y+h/2-16):(y+h/2+6);
    players.forEach(function(p,i){
      var ny=startY+i*step;
      ctx.fillStyle=ink;ctx.font="600 18px Fraunces, Georgia, serif";
      ctx.fillText(p.name,cx,ny);
      if(p.hcap){
        ctx.fillStyle=rust;ctx.font="400 13px \"IBM Plex Sans\", Arial, sans-serif";
        ctx.fillText('Handicap '+p.hcap,cx,ny+18);
      }
    });
  }

  function roundRect(ctx,x,y,w,h,r){
    ctx.beginPath();
    ctx.moveTo(x+r,y);
    ctx.arcTo(x+w,y,x+w,y+h,r);
    ctx.arcTo(x+w,y+h,x,y+h,r);
    ctx.arcTo(x,y+h,x,y,r);
    ctx.arcTo(x,y,x+w,y,r);
    ctx.closePath();
  }

  function downloadMatchSheet(day){
    buildMatchSheetCanvas(day).then(function(canvas){
      canvas.toBlob(function(blob){
        var url=URL.createObjectURL(blob);
        var a=document.createElement('a');
        a.href=url;a.download='bci-day'+day+'-match-sheet.png';
        document.body.appendChild(a);a.click();a.remove();
        setTimeout(function(){URL.revokeObjectURL(url);},4000);
      },'image/png');
    });
  }

  function points(){
    var b=0,w=0,bLive=0,wLive=0;
    state.matches.forEach(function(m){
      var c=calc(m);
      if(c.status==='final'){
        if(c.leader==='baber')b+=1;
        else if(c.leader==='weff')w+=1;
        else {b+=0.5;w+=0.5;}
      } else if(c.status==='live'){
        if(c.leader==='baber')bLive+=1;
        else if(c.leader==='weff')wLive+=1;
        else if(c.leader==='tie'){bLive+=0.5;wLive+=0.5;}
      }
    });
    return {baber:b,weff:w,baberLive:bLive,weffLive:wLive};
  }

  function fmtPts(n){
    var whole=Math.floor(n);
    return (n%1===0.5)?(whole===0?'\u00BD':whole+'\u00BD'):String(n);
  }

  var TOTAL_POINTS=18,RETAIN_AT=9,WIN_AT=9.5;

  var lastBarPcts=null;
  /* One-time celebration the moment the BCI is actually won — a confetti
     burst and a brief announcement. Tracked in localStorage so it can only
     ever fire once for real, no matter how many times the page is
     reloaded or revisited afterwards. */
  function celebrate(winner){
    var teamName=winner==='weff'?'Green Team':'Blue Team';
    var teamColor=winner==='weff'?'#2f7d4f':'#1e5a8c';
    var reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    var overlay=document.createElement('div');
    overlay.id='bci-celebration';
    overlay.innerHTML=
      '<div class="bci-celebration-card">'+
        '<svg class="bci-celebration-trophy" viewBox="0 0 24 24" fill="none" stroke="'+teamColor+'" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">'+
          '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/>'+
          '<path d="M7 6H4.2a1 1 0 0 0-1 1.1c.2 1.9 1.6 3.2 3.8 3.3M17 6h2.8a1 1 0 0 1 1 1.1c-.2 1.9-1.6 3.2-3.8 3.3"/>'+
        '</svg>'+
        '<div class="bci-celebration-ornament"><span class="cline"></span><span class="cdiamond"></span><span class="cline"></span></div>'+
        '<div class="bci-celebration-title">'+teamName+' win the BCI!</div>'+
      '</div>';
    document.body.appendChild(overlay);

    if(!reduceMotion){
      /* Genuine confetti physics rather than a straight linear fall —
         each piece gets its own three-waypoint drift and its own spin
         speed, so the fall reads as tumbling and natural rather than
         every piece moving in lockstep. A mix of rectangles and circles
         adds a bit more visual variety too. */
      var colors=['#c9a84c','#16291d',teamColor,'#ffffff'];
      for(var i=0;i<80;i++){
        var piece=document.createElement('div');
        piece.className='bci-confetti-piece';
        var isCircle=Math.random()<0.35;
        var size=6+Math.random()*5;
        piece.style.width=size+'px';
        piece.style.height=isCircle?size+'px':(size*1.7)+'px';
        piece.style.borderRadius=isCircle?'50%':'1px';
        piece.style.left=(Math.random()*100)+'vw';
        piece.style.background=colors[Math.floor(Math.random()*colors.length)];
        piece.style.animationDuration=(2.6+Math.random()*2.2)+'s';
        piece.style.animationDelay=(Math.random()*0.7)+'s';
        var baseDrift=Math.random()*100-50;
        piece.style.setProperty('--drift1',(baseDrift*0.4+(Math.random()*30-15))+'px');
        piece.style.setProperty('--drift2',(baseDrift*0.8+(Math.random()*30-15))+'px');
        piece.style.setProperty('--drift3',(baseDrift+(Math.random()*30-15))+'px');
        var spinDir=Math.random()<0.5?1:-1;
        var spinSpeed=(280+Math.random()*420)*spinDir;
        piece.style.setProperty('--spin1',(spinSpeed*0.35)+'deg');
        piece.style.setProperty('--spin2',(spinSpeed*0.7)+'deg');
        piece.style.setProperty('--spin3',spinSpeed+'deg');
        overlay.appendChild(piece);
      }
    }

    requestAnimationFrame(function(){overlay.classList.add('visible');});

    function dismiss(){
      overlay.classList.remove('visible');
      setTimeout(function(){overlay.remove();},700);
    }
    overlay.addEventListener('click',dismiss);
    setTimeout(dismiss,5500);
  }

  /* ---------- birdie / eagle fly-across ---------- */
  var BIRD_SVG='<svg viewBox="0 0 100 40" fill="currentColor"><path class="wing" d="M50 20 C 35 5, 15 5, 0 15 C 20 15, 35 18, 50 20 Z"/><path class="wing" d="M50 20 C 65 5, 85 5, 100 15 C 80 15, 65 18, 50 20 Z"/></svg>';

  function showBirdFlyer(kind,caption){
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    var flyer=document.createElement('div');
    flyer.className='achievement-flyer'+(kind==='eagle'?' eagle':'');
    flyer.innerHTML=BIRD_SVG;
    document.body.appendChild(flyer);
    var cap=document.createElement('div');
    cap.className='achievement-caption'+(kind==='eagle'?' eagle':'');
    cap.textContent=caption;
    document.body.appendChild(cap);
    var duration=kind==='eagle'?1900:1550;
    setTimeout(function(){flyer.remove();cap.remove();},duration);
  }

  /* ---------- hole in one — the big moment ---------- */
  function showAceMoment(player){
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      if(window.bciToast)window.bciToast('Hole in one for '+player+'!');
      return;
    }
    var overlay=document.createElement('div');
    overlay.id='ace-moment';
    overlay.innerHTML=
      '<div class="ace-glow"></div>'+
      '<div class="ace-title">ACE</div>'+
      '<div class="ace-ornament"><span class="aline left"></span><span class="adiamond"></span><span class="aline right"></span></div>'+
      '<div class="ace-sub">'+player+' holes it in one.</div>';
    document.body.appendChild(overlay);
    requestAnimationFrame(function(){overlay.classList.add('visible');});
    function dismiss(){
      overlay.classList.remove('visible');
      setTimeout(function(){overlay.remove();},700);
    }
    overlay.addEventListener('click',dismiss);
    setTimeout(dismiss,4200);
  }

  function renderPointsBar(){
    var p=points();
    var baberProj=p.baber+p.baberLive;
    var weffProj=p.weff+p.weffLive;
    var undecided=Math.max(0,TOTAL_POINTS-baberProj-weffProj);

    var baberFinalPct=(p.baber/TOTAL_POINTS)*100;
    var baberLivePct=(p.baberLive/TOTAL_POINTS)*100;
    var weffLivePct=(p.weffLive/TOTAL_POINTS)*100;
    var weffFinalPct=(p.weff/TOTAL_POINTS)*100;
    var undecidedPct=Math.max(0,100-baberFinalPct-baberLivePct-weffLivePct-weffFinalPct);

    var trophySvg='<svg class="rc-trophy" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">'
      +'<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/>'
      +'<path d="M7 6H4.2a1 1 0 0 0-1 1.1c.2 1.9 1.6 3.2 3.8 3.3M17 6h2.8a1 1 0 0 1 1 1.1c-.2 1.9-1.6 3.2-3.8 3.3"/>'
    +'</svg>';

    // Retained/won status stays tied to LOCKED points only — a live lead
    // shouldn't be able to trigger a "you've won the BCI" state (that also
    // feeds the push notification elsewhere) before it's actually final.
    var baberRetained=p.baber>=RETAIN_AT;
    var weffWon=p.weff>=WIN_AT;
    var baberScoreLabel='<div class="rc-score" style="margin-left:12px;">'+(baberRetained?trophySvg:'')+fmtPts(baberProj)+'</div>';
    var weffScoreLabel='<div class="rc-score" style="margin-right:12px;">'+fmtPts(weffProj)+(weffWon?trophySvg:'')+'</div>';

    if((baberRetained||weffWon)&&!localStorage.getItem('bci-celebrated')){
      localStorage.setItem('bci-celebrated','1');
      celebrate(weffWon?'weff':'baber');
    }

    var html='';
    if(baberFinalPct>0){
      html+='<div class="rc-fill baber" style="width:'+baberFinalPct+'%;">'
        +(baberLivePct===0?baberScoreLabel:'')
      +'</div>';
    }
    if(baberLivePct>0){
      html+='<div class="rc-fill baber-live" style="width:'+baberLivePct+'%;">'+baberScoreLabel+'</div>';
    }
    if(undecidedPct>0){
      html+='<div class="rc-fill undecided" style="width:'+undecidedPct+'%;"></div>';
    }
    if(weffLivePct>0){
      html+='<div class="rc-fill weff-live" style="width:'+weffLivePct+'%;">'+weffScoreLabel+'</div>';
    }
    if(weffFinalPct>0){
      html+='<div class="rc-fill weff" style="width:'+weffFinalPct+'%;">'
        +(weffLivePct===0?weffScoreLabel:'')
      +'</div>';
    }
    var baberTotalPct=baberFinalPct+baberLivePct;
    var weffTotalPct=weffFinalPct+weffLivePct;
    if(baberTotalPct>0&&(undecidedPct>0||weffTotalPct>0)){
      html+='<div class="rc-seam" style="left:'+baberTotalPct+'%;"></div>';
    }
    if(weffTotalPct>0&&undecidedPct>0){
      html+='<div class="rc-seam" style="left:'+(100-weffTotalPct)+'%;"></div>';
    }
    document.getElementById('rc-bar-fills').innerHTML=html;

    if(lastBarPcts&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      var baberEl=document.querySelector('.rc-fill.baber');
      var baberLiveEl=document.querySelector('.rc-fill.baber-live');
      var undecidedEl=document.querySelector('.rc-fill.undecided');
      var weffLiveEl=document.querySelector('.rc-fill.weff-live');
      var weffEl=document.querySelector('.rc-fill.weff');
      if(baberEl)baberEl.style.width=lastBarPcts.baber+'%';
      if(baberLiveEl)baberLiveEl.style.width=lastBarPcts.baberLive+'%';
      if(undecidedEl)undecidedEl.style.width=lastBarPcts.undecided+'%';
      if(weffLiveEl)weffLiveEl.style.width=lastBarPcts.weffLive+'%';
      if(weffEl)weffEl.style.width=lastBarPcts.weff+'%';
      // force a reflow so the browser registers the starting width before
      // transitioning to the real target on the next frame — without this
      // the width change would be batched with the one above and never
      // actually animate
      document.getElementById('rc-bar-fills').offsetWidth;
      requestAnimationFrame(function(){
        if(baberEl)baberEl.style.width=baberFinalPct+'%';
        if(baberLiveEl)baberLiveEl.style.width=baberLivePct+'%';
        if(undecidedEl)undecidedEl.style.width=undecidedPct+'%';
        if(weffLiveEl)weffLiveEl.style.width=weffLivePct+'%';
        if(weffEl)weffEl.style.width=weffFinalPct+'%';
      });
    }
    lastBarPcts={baber:baberFinalPct,baberLive:baberLivePct,undecided:undecidedPct,weffLive:weffLivePct,weff:weffFinalPct};

    var footer=(p.baber+p.weff)+' / '+TOTAL_POINTS+' points played';
    if(weffWon)footer+=' &middot; Green win the BCI';
    else if(baberRetained)footer+=' &middot; Blue retain the BCI';
    document.getElementById('rc-footer').innerHTML=footer;
    renderCardExtras(p);
    updateShareButton();
  }

  /* The rest of the Match Points card: each day's points, what each side
     still needs, and whether anything is on the course right now. */
  function renderCardExtras(p){
    var days=[[1,'Day 1 \u00B7 Pairs','Quinta do Vale'],[2,'Day 2 \u00B7 Singles','Isla Canela']];
    var body=days.map(function(d){
      var b=0,w=0,live=0;
      state.matches.forEach(function(m){
        if(Number(m.day)!==d[0])return;var c=calc(m);
        if(c.status==='live')live++;
        if(c.status!=='final')return;
        if(c.leader==='baber')b+=1;else if(c.leader==='weff')w+=1;else{b+=.5;w+=.5;}
      });
      var sub=d[2]+(live?' \u00B7 '+live+' on course':'');
      return '<tr><td>'+d[1]+'<small>'+sub+'</small></td><td class="b">'+fmtPts(b)+'</td><td class="g">'+fmtPts(w)+'</td></tr>';
    }).join('');
    var tb=document.getElementById('mp-days');if(tb)tb.innerHTML=body;
    var left=TOTAL_POINTS-p.baber-p.weff;
    var need='';
    if(p.baber>=WIN_AT)need='Blue win the BCI outright.';
    else if(p.weff>=WIN_AT)need='Green win the BCI.';
    else if(p.baber>=RETAIN_AT)need='Blue keep the trophy. <b>9\u00BD</b> would win it outright.';
    else if(left>=TOTAL_POINTS)need='Blue keep the trophy on <b>9</b>. Green need <b>9\u00BD</b> to take it.';
    else need='Blue need <b>'+fmtPts(RETAIN_AT-p.baber)+'</b> to keep the trophy. Green need <b>'+fmtPts(WIN_AT-p.weff)+'</b> of the '+fmtPts(left)+' left.';
    var ne=document.getElementById('mp-need');if(ne)ne.innerHTML=need;
    var anyLive=state.matches.some(function(m){return calc(m).status==='live';});
    var lv=document.getElementById('mp-live');if(lv)lv.hidden=!anyLive;
    // The phone strip mirrors the card.
    var sb=document.getElementById('mps-b');
    if(sb){
      sb.textContent=fmtPts(p.baber);document.getElementById('mps-g').textContent=fmtPts(p.weff);
      var fills=document.getElementById('rc-bar-fills');document.getElementById('mps-fills').innerHTML=fills?fills.innerHTML:'';
      var short=p.baber>=WIN_AT?'Blue win the BCI':p.weff>=WIN_AT?'Green win the BCI':p.baber>=RETAIN_AT?'Blue keep the trophy'
        :left>=TOTAL_POINTS?'Blue keep it on 9':'Blue need '+fmtPts(RETAIN_AT-p.baber)+' to keep it';
      document.getElementById('mps-need').textContent=short;
      var liveN=state.matches.filter(function(m){return calc(m).status==='live';}).length;
      var ml=document.getElementById('mps-live');ml.hidden=!liveN;ml.textContent=liveN+' live';
      document.getElementById('mps-days').innerHTML=body;
      document.getElementById('mps-sentence').innerHTML=need;
      document.getElementById('mps-row').setAttribute('aria-label','Match points: Blue '+fmtPts(p.baber)+', Green '+fmtPts(p.weff)+'. '+short+'. Show more');
    }
    var up=document.getElementById('mp-updated');
    if(up&&state.lastFetchSuccess){var t=new Date(state.lastFetchSuccess);up.textContent='Updated '+('0'+t.getHours()).slice(-2)+':'+('0'+t.getMinutes()).slice(-2);}
  }

  var lastBaberScore=null,lastWeffScore=null;
  function animateScoreNumber(el,from,to,duration){
    var reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(reduceMotion||from===null){el.textContent=fmtPts(to);return;}
    var start=null;
    function step(ts){
      if(!start)start=ts;
      var progress=Math.min((ts-start)/duration,1);
      var eased=1-Math.pow(1-progress,3);
      var current=from+(to-from)*eased;
      el.textContent=fmtPts(Math.round(current*2)/2);
      if(progress<1)requestAnimationFrame(step);
      else el.textContent=fmtPts(to);
    }
    requestAnimationFrame(step);
  }
  function flashScoreCard(el){
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    el.classList.remove('score-flash');
    void el.offsetWidth;
    el.classList.add('score-flash');
  }

  function renderBanner(){
    var p=points();
    var baberEl=document.getElementById('score-baber');
    var weffEl=document.getElementById('score-weff');
    if(lastBaberScore!==null&&p.baber!==lastBaberScore){
      animateScoreNumber(baberEl,lastBaberScore,p.baber,600);
      flashScoreCard(document.getElementById('banner-baber'));
    } else {
      baberEl.textContent=fmtPts(p.baber);
    }
    if(lastWeffScore!==null&&p.weff!==lastWeffScore){
      animateScoreNumber(weffEl,lastWeffScore,p.weff,600);
      flashScoreCard(document.getElementById('banner-weff'));
    } else {
      weffEl.textContent=fmtPts(p.weff);
    }
    lastBaberScore=p.baber;
    lastWeffScore=p.weff;
    document.getElementById('banner-baber').classList.toggle('winning',p.baber>p.weff);
    document.getElementById('banner-weff').classList.toggle('winning',p.weff>p.baber);
    renderPointsBar();
  }

  function dayMatches(){
    return state.matches.filter(function(m){return m.day===state.day;});
  }

  /* Real par/stroke-index/distance per hole from the actual course
     scorecards (Black tees at Quinta do Vale, Negras tees at Isla Canela
     Links) — Day 1 plays Quinta do Vale, Day 2 plays Isla Canela Links.
     Distances are yards — the scorecards' "(m)" column header meant
     Men's tees, not metres, the raw numbers were already yards. */
  var COURSE_PAR={
    1:[5,3,4,5,3,4,5,4,3,5,4,3,5,3,4,3,5,4],
    2:[5,4,3,4,4,4,3,5,4,4,4,3,4,3,5,4,4,5]
  };
  var COURSE_INDEX={
    // Quinta do Vale stroke index from the published scorecards
    // (golf4holland, Swing by Swing, Offcourse agree; 7th is SI 1).
    1:[11,15,7,17,13,5,1,3,9,6,4,16,10,8,2,18,14,12],
    2:[3,1,11,13,7,17,15,5,9,16,2,14,4,18,8,12,10,6]
  };
  /* White tees, men. Course handicap = index x slope / 113 + (rating - par),
     rounded, at 100%. In each match the lowest course handicap plays off
     scratch and everyone else gets the difference, given on the holes
     with the lowest stroke index first (a second shot on the hardest
     holes once someone gets more than 18). */
  var COURSE_RATING={
    1:{name:'Quinta do Vale',rating:74.0,slope:132,par:72},
    2:{name:'Isla Canela Links',rating:73.4,slope:126,par:72}
  };
  var HCP_INDEX={};
  ROSTER.forEach(function(r){HCP_INDEX[r.name]=r.hcap;});
  function indexOf(name){
    var v=HCP_INDEX[name];
    if(v==null||/^\s*(tbc)?\s*$/i.test(String(v)))return null;
    var n=parseFloat(String(v).replace(',','.').replace('+','-'));
    return isNaN(n)?null:n;
  }
  function courseHcap(hi,day){
    var c=COURSE_RATING[day];if(!c||hi==null)return null;
    return Math.round(hi*c.slope/113+(c.rating-c.par));
  }
  // Everyone in a match with their course handicap and shots received.
  function matchShots(m){
    var people=[];
    [['baber','blue'],['weff','green']].forEach(function(side){
      String(m[side[0]+'_players']||'').split('&').map(function(n){return n.trim();}).filter(Boolean).forEach(function(n){
        var hi=indexOf(n);people.push({name:n,team:side[1],hi:hi,ch:courseHcap(hi,m.day)});
      });
    });
    var missing=people.filter(function(p){return p.ch==null;});
    if(!people.length||/pair \d|player \d/i.test((m.baber_players||'')+(m.weff_players||'')))return null;
    var low=Math.min.apply(null,people.filter(function(p){return p.ch!=null;}).map(function(p){return p.ch;}));
    people.forEach(function(p){p.shots=p.ch==null?null:p.ch-low;});
    return {people:people,missing:missing};
  }
  function shotsOnHole(shots,si){
    if(!shots||shots<0)return 0;
    return Math.floor(shots/18)+(si<=shots%18?1:0);
  }
  function shotsHTML(m,holeNum,done){
    var ms=matchShots(m);if(!ms)return '';
    var si=(COURSE_INDEX[m.day]||[])[holeNum-1];
    var html='<div class="shots-card">';
    if(!done&&si){
      var getting=ms.people.filter(function(p){return p.shots!=null&&shotsOnHole(p.shots,si)>0;});
      html+='<div class="shots-hole"><span class="sh-k">Shots on hole '+holeNum+'</span>'
        +(getting.length?getting.map(function(p){var n=shotsOnHole(p.shots,si);
            return '<span class="sh-p '+p.team+'">'+esc(p.name.split(' ')[0])+(n>1?' &times;'+n:'')+'</span>';}).join('')
          :'<span class="sh-none">None</span>')+'</div>';
    }
    html+='<details class="shots-all"><summary>Handicaps for this match</summary><table>'
      +ms.people.map(function(p){
        return '<tr class="'+p.team+'"><td>'+esc(p.name)+'</td><td>'+(p.hi==null?'&ndash;':esc(String(HCP_INDEX[p.name])))+'</td>'
          +'<td>'+(p.ch==null?'Needed':p.ch)+'</td><td>'+(p.shots==null?'':p.shots===0?'Scratch':p.shots+(p.shots===1?' shot':' shots'))+'</td></tr>';
      }).join('')
      +'</table><div class="shots-foot">Index, course handicap, shots. '+esc((COURSE_RATING[m.day]||{}).name||'')+' whites, '
      +(COURSE_RATING[m.day]?COURSE_RATING[m.day].rating+' / '+COURSE_RATING[m.day].slope:'')+', full handicap, off the lowest.</div>'
      +(ms.missing.length?'<div class="shots-warn">No handicap for '+esc(ms.missing.map(function(p){return p.name;}).join(', '))+'. Add it on their Players card.</div>':'')
      +'</details></div>';
    return html;
  }

  var COURSE_DIST={
    1:[518,178,445,522,153,452,568,388,214,612,417,194,548,171,441,126,515,337],
    2:[565,449,191,359,453,331,243,492,398,335,462,205,454,240,546,416,417,598]
  };

  /* Player face photos for the match-card thumbnails — same real photo
     paths already used on players.html, kept here as a lean name-only
     lookup rather than duplicating the whole player record. Admin-edited
     photos from the players page's admin panel are merged in below once
     fetched, so an updated photo shows here too, not just there. */
  var PLAYER_PHOTOS={
    'James Baber':'images/players/james-baber-face.webp',
    'Kane Bailey':'images/players/kane-bailey-face.webp',
    'Mark Brackenridge':'images/players/mark-brackenridge-face.webp',
    'Tony Bryant':'images/players/tony-bryant-face.webp',
    'Aaron Davies':'images/players/aaron-davies-face.webp',
    'Will Dodgson':'images/players/will-dodgson-face.webp',
    'Matt Higgins':'images/players/matt-higgins-face.webp',
    'Brian Hinojosa':'images/players/brian-hinojosa-face.webp',
    'Rich Horsley':'images/players/rich-horsley-face.webp',
    'Ted Keeling':'images/players/ted-keeling-face.webp',
    'Louis Kelly':'images/players/louis-kelly-face.webp',
    'Sean Mongan':'images/players/sean-mongan-face.webp',
    'Dan Simkin':'images/players/dan-simkin-face.webp',
    'Jack Taggart':'images/players/jack-taggart-face.webp',
    'Alex Tinawi':'images/players/alex-tinawi-face.webp',
    'Matt Wreford':'images/players/matt-wreford-face.webp',
    'Oscar Hinojosa':'images/players/oscar-hinojosa-face.webp'
  };
  if(sb){
    sb.from('bci_player_photos').select('player_name,photo_url,hcap').then(function(res){
      if(res.error||!res.data)return;
      res.data.forEach(function(row){
        if(row.photo_url)PLAYER_PHOTOS[row.player_name]=row.photo_url;
        // Handicaps kept up to date on the Players page win over the list here.
        if(row.hcap&&!/^\s*tbc\s*$/i.test(row.hcap))HCP_INDEX[row.player_name]=row.hcap;
      });
    }).catch(function(){/* photo overrides are best-effort — hardcoded fallbacks still show */});
  }

  // Captains from the draft settings, shown under each team name.
  if(sb){
    sb.from('bci_draft_settings').select('blue_captain,green_captain').eq('id',1).maybeSingle().then(function(r){
      var d=r&&r.data;if(!d)return;
      if(d.blue_captain)document.getElementById('cap-baber').textContent='Capt. '+shortName(d.blue_captain);
      if(d.green_captain)document.getElementById('cap-weff').textContent='Capt. '+shortName(d.green_captain);
    }).catch(function(){});
  }

  function initials(name){
    var parts=name.trim().split(/\s+/);
    return ((parts[0]||'')[0]||'')+((parts[parts.length-1]||'')[0]||'');
  }

  /* Small overlapping faces for a match row, ringed in the team colour. */
  function faceStack(pairText,team){
    var names=(pairText||'').split('&').map(function(x){return x.trim();}).filter(Boolean);
    if(!names.length||/pair \d|player \d/i.test(pairText||''))return '';
    return '<span class="sr-faces '+team+'" aria-hidden="true">'+names.map(function(n){
      var url=PLAYER_PHOTOS[n];
      return url?'<img src="'+esc(url)+'" alt="" loading="lazy" decoding="async">':'<i>'+esc(initials(n))+'</i>';
    }).join('')+'</span>';
  }

  function playerPhotosRow(pairText){
    var names=(pairText||'').split('&').map(function(s){return s.trim();}).filter(Boolean);
    if(!names.length)return '';
    return '<div class="sr-photos">'+names.map(function(n){
      var url=PLAYER_PHOTOS[n];
      return url
        ?'<img class="sr-photo" src="'+url+'" alt="'+esc(n)+'" loading="lazy" decoding="async">'
        :'<div class="sr-photo sr-photo-fallback">'+esc(initials(n))+'</div>';
    }).join('')+'</div>';
  }

  /* Small momentum sparkline — the last up to 5 holes for a live match,
     so a run of form is visible at a glance rather than only the current
     net score. Not shown for upcoming or finished matches, where it
     wouldn't add anything the score itself doesn't already say. */
  function momentumRow(holes){
    if(!holes||holes.length<2)return '';
    var recent=holes.slice(-5);
    return '<div class="momentum">'+recent.split('').map(function(ch){
      return '<span class="momentum-dot '+(ch==='b'||ch==='w'||ch==='h'?ch:'')+'"></span>';
    }).join('')+'</div>';
  }

  /* Genuine, plain sports-reporting commentary — built entirely from the
     actual hole-by-hole sequence, no AI call, no hype. Runs the sequence
     through a simple run-length breakdown (e.g. "bbw" -> a run of two
     Blue holes, then one Green hole) and narrates the last one or two
     runs as a short "before/after" story, matching how real live-text
     golf commentary reads. Falls back to a "back and forth" framing when
     the recent holes have simply been traded one apiece. */
  function ordinalWord(n){
    var words={1:'first',2:'second',3:'third',4:'fourth',5:'fifth',6:'sixth',7:'seventh',8:'eighth',9:'ninth',10:'tenth',11:'eleventh',12:'twelfth',13:'thirteenth',14:'fourteenth',15:'fifteenth',16:'sixteenth',17:'seventeenth',18:'eighteenth'};
    return words[n]||(n+'th');
  }
  function countWord(n){
    var words={1:'one',2:'two',3:'three',4:'four',5:'five',6:'six',7:'seven',8:'eight',9:'nine'};
    return words[n]||String(n);
  }
  function storyTeamName(ch){ return ch==='b'?'Blue':ch==='w'?'Green':null; }
  function runLengthEncode(holes){
    var runs=[];
    for(var i=0;i<holes.length;i++){
      var ch=holes[i];
      if(runs.length&&runs[runs.length-1].side===ch){runs[runs.length-1].count++;}
      else{runs.push({side:ch,count:1,startHole:i+1});}
    }
    return runs;
  }
  function openingClauseFor(run,team){
    if(run.startHole===1){
      return run.count===1?team+' win the first hole':team+' win the first '+countWord(run.count)+' holes';
    }
    return run.count===1?team+' had won the previous hole':team+' had won '+countWord(run.count)+' in a row';
  }
  function matchStory(holes){
    if(!holes)return '';
    var runs=runLengthEncode(holes);
    if(!runs.length)return '';

    var tailRuns=runs.slice(-4);
    var isChoppy=tailRuns.length>=3&&tailRuns.every(function(r){return r.count===1&&r.side!=='h';});
    if(isChoppy){
      var lastTeamC=storyTeamName(tailRuns[tailRuns.length-1].side);
      return 'The last '+countWord(tailRuns.length)+' holes have gone back and forth, '+lastTeamC+' shading the '+ordinalWord(tailRuns[tailRuns.length-1].startHole)+'.';
    }

    var last=runs[runs.length-1];
    var prev=runs.length>1?runs[runs.length-2]:null;

    if(!prev){
      if(last.side==='h')return last.count>1?'The first '+countWord(last.count)+' holes have all been halved.':'The first hole was halved.';
      var team=storyTeamName(last.side);
      if(!team)return '';
      return last.count===1?team+' win the first hole.':team+' have won the first '+countWord(last.count)+' holes.';
    }

    if(last.side==='h'){
      var closingH=last.count===1?'the '+ordinalWord(last.startHole)+' was halved':'the last '+countWord(last.count)+' holes have been halved';
      if(prev.side!=='h'){
        return openingClauseFor(prev,storyTeamName(prev.side))+' before '+closingH+'.';
      }
      return last.count===1?'The '+ordinalWord(last.startHole)+' was halved.':'The last '+countWord(last.count)+' holes have all been halved.';
    }
    if(prev.side==='h'){
      var lt=storyTeamName(last.side);
      return lt+' have won '+(last.count===1?'the last hole':'the last '+countWord(last.count)+' holes')+' after a halve.';
    }

    var prevTeam=storyTeamName(prev.side),lastTeam=storyTeamName(last.side);
    var closingClause=last.count===1
      ?lastTeam+' hit back on the '+ordinalWord(last.startHole)
      :lastTeam+' hit back, winning the last '+countWord(last.count)+' holes';
    return openingClauseFor(prev,prevTeam)+' before '+closingClause+'.';
  }

  /* The open match as a scorecard: holes 1 to 9, then 10 to 18, each
     marked with a square (Blue), circle (Green), bar (halved) or ring
     (still to play), and the running score for each nine. */
  function holeStrip(m){
    var holes=m.holes||'';
    if(!holes.length)return '';
    var mark={b:'<i class="hm b" title="Blue"></i>',w:'<i class="hm g" title="Green"></i>',h:'<i class="hm h" title="Halved"></i>'};
    var html='<div class="ui-sc" role="table" aria-label="Scorecard">';
    [[0,'Out'],[9,'In']].forEach(function(half){
      var start=half[0],b=0,w=0,played=0,cells='',heads='';
      for(var i=start;i<start+9;i++){
        var r=holes[i]||'';
        heads+='<span class="hd">'+(i+1)+'</span>';
        cells+='<span>'+(mark[r]||'<i class="hm o"></i>')+'</span>';
        if(r){played++;if(r==='b')b++;else if(r==='w')w++;}
      }
      var net=!played?'':b===w?'AS':(b>w?'B '+(b-w):'G '+(w-b));
      var cls=b>w?' b':w>b?' g':'';
      html+='<span class="hd lb">Hole</span>'+heads+'<span class="hd">'+half[1]+'</span>'
        +'<span class="lb">Result</span>'+cells+'<span class="sum'+cls+'">'+net+'</span>';
    });
    return html+'</div>';
  }

  var lastMatchSignatures={};
  function renderMatches(){
    var list=dayMatches();
    var changes=[];
    list.forEach(function(m){
      var c=calc(m);
      var sig=c.status+'|'+c.leader+'|'+c.score+'|'+c.thru;
      var prevSig=lastMatchSignatures[m.id];
      if(prevSig!==undefined&&prevSig!==sig){
        var prev=prevSig.split('|');
        // What kind of change: a match just finishing flips its row over,
        // a new leader washes the row in that team's colour, anything else
        // gets the usual gold flash.
        var kind='row-changed-flash';
        if(c.status==='final'&&prev[0]!=='final')kind='row-just-final';
        else if(c.leader!==prev[1]&&(c.leader==='baber'||c.leader==='weff'))kind='row-lead-'+c.leader;
        changes.push({id:m.id,kind:kind});
      }
      lastMatchSignatures[m.id]=sig;
    });
    renderSummaryTable();
    updateRecapButton();
    if(changes.length&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      changes.forEach(function(ch){
        var row=document.querySelector('.summary-row[data-id="'+ch.id+'"]');
        if(row){
          row.classList.remove('row-changed-flash','row-just-final','row-lead-baber','row-lead-weff');
          void row.offsetWidth;
          row.classList.add(ch.kind);
        }
      });
    }
  }

  /* ---------- admin panel: match management only ---------- */
  function renderScorer(force){
    if(state.role!=='admin')return;
    var el=document.getElementById('edit-list');
    var list=dayMatches();

    if(!list.length){
      el.innerHTML='<div class="empty-note"><svg class="empty-illo" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="32" cy="54" rx="22" ry="4"/><line x1="32" y1="54" x2="32" y2="14" class="flag-part"/><path d="M32 14 48 20 32 26Z" class="flag-part" fill="currentColor"/><circle cx="46" cy="48" r="4"/></svg>No matches yet for Day '+state.day+'.</div>';
      return;
    }
    el.innerHTML=list.map(function(m){
      return '<div class="entry-card team-edit" data-id="'+esc(m.id)+'">'
        +'<h4>Match '+esc(m.match_no)+' &middot; '+esc(m.format)+'</h4>'
        +'<div class="entry-row">'
          +'<div class="entry-group"><label>Blue Team Players</label><input type="text" data-f="baber" value="'+esc(m.baber_players)+'"></div>'
          +'<div class="entry-group"><label>Green Team Players</label><input type="text" data-f="weff" value="'+esc(m.weff_players)+'"></div>'
          +'<div class="entry-group full"><label>Tee Time (e.g. 08:40)</label><input type="text" data-f="tee" value="'+esc(m.tee_time||'')+'"></div>'
        +'</div>'
        +'<button class="mini-btn danger" data-act="delete">Delete Match</button>'
      +'</div>';
    }).join('')
    +'<button class="entry-btn" id="saveall-btn" style="margin-top:1.25rem;">Save All Teams &amp; Times</button>';

    Array.prototype.forEach.call(el.querySelectorAll('.team-edit [data-act="delete"]'),function(btn){
      btn.addEventListener('click',function(){handleAction(btn.closest('.team-edit').dataset.id,'delete',null,btn);});
    });
    document.getElementById('saveall-btn').addEventListener('click',saveAllTeams);
  }

  function findMatch(id){
    for(var i=0;i<state.matches.length;i++)if(String(state.matches[i].id)===String(id))return state.matches[i];
    return null;
  }

  /* Scores are shown straight away and kept on the phone until the
     server has them, so a hole entered with no signal isn't lost: it
     sends by itself once the phone is back online. */
  function pushUpdate(id,upd,btn){
    var m=findMatch(id);
    if(m){for(var k in upd)m[k]=upd[k];}
    var q=readQueue();q[id]={upd:upd,at:Date.now()};writeQueue(q);
    state.lastData='';
    renderAll();
    flushQueue();
  }

  /* ---------- offline: saved copy of the scores and a send queue ---------- */
  var CACHE_KEY='bci-lb-cache',QUEUE_KEY='bci-lb-queue',flushing=false;
  function readJSON(k,fallback){try{var v=JSON.parse(localStorage.getItem(k)||'null');return v||fallback;}catch(e){return fallback;}}
  function readQueue(){return readJSON(QUEUE_KEY,{});}
  function writeQueue(q){try{localStorage.setItem(QUEUE_KEY,JSON.stringify(q));}catch(e){}updatePendingNote();}
  function pendingCount(){return Object.keys(readQueue()).length;}
  function saveCache(rows){try{localStorage.setItem(CACHE_KEY,JSON.stringify({at:Date.now(),matches:rows}));}catch(e){}}
  // Fresh rows from the server still show this phone's unsent scores.
  function overlayPending(rows){
    var q=readQueue();
    rows.forEach(function(m){var p=q[m.id];if(p){for(var k in p.upd)m[k]=p.upd[k];}});
  }
  function renderAll(){
    renderBanner();renderMatches();renderScorer(true);
    if(state.scoringId)renderScoreView();
  }
  function flushQueue(){
    if(!sb||flushing)return;
    var q=readQueue(),ids=Object.keys(q);
    if(!ids.length){updatePendingNote();return;}
    flushing=true;updatePendingNote();
    (function next(i){
      if(i>=ids.length){flushing=false;updatePendingNote();if(!pendingCount())loadMatches();return;}
      var id=ids[i],job=readQueue()[id];
      if(!job){next(i+1);return;}
      // If another scorer's phone has already gone further on this match,
      // keep theirs rather than taking it back to ours.
      sb.from('bci_matches').select('holes,status').eq('id',id).maybeSingle().then(function(cur){
        if(cur.error)throw cur.error;
        var theirs=(cur.data&&cur.data.holes)||'',ours=job.upd.holes||'';
        if(cur.data&&theirs.length>ours.length&&theirs.indexOf(ours)===0)return {skip:true};
        return sb.from('bci_matches').update(job.upd).eq('id',id).then(function(res){if(res.error)throw res.error;return {};});
      }).then(function(){
        var q2=readQueue();if(q2[id]&&q2[id].at===job.at)delete q2[id];writeQueue(q2);
        next(i+1);
      }).catch(function(){
        // Still no signal: try again when the phone reconnects.
        flushing=false;updatePendingNote();setOfflineBanner(true);
      });
    })(0);
  }
  function updatePendingNote(){
    var n=pendingCount(),el=document.getElementById('pending-note');
    if(!el){
      el=document.createElement('div');el.id='pending-note';el.className='pending-note';el.setAttribute('role','status');
      var anchor=document.getElementById('offline-banner');
      if(anchor&&anchor.parentNode)anchor.parentNode.insertBefore(el,anchor.nextSibling);else document.body.appendChild(el);
    }
    el.hidden=!n;
    el.textContent=n?(n===1?'1 match':n+' matches')+' saved on this phone'+(flushing&&navigator.onLine!==false?', sending now':', will send when you have signal'):'';
  }
  window.addEventListener('online',function(){flushQueue();});
  setInterval(function(){if(pendingCount())flushQueue();},20000);

  function derived(m,holes,statusOverride){
    var c=calc({holes:holes,status:statusOverride||''});
    return {holes:holes,status:c.status,leader:c.leader,score:c.score,thru:c.thru};
  }


  function handleAction(id,act,card,btn){
    var m=findMatch(id);
    if(!m)return;
    var holes=m.holes||'';

    if(act==='b'||act==='w'||act==='h'){
      if(holes.length>=18)return;
      var newHoles=holes+act;
      var d=derived(m,newHoles);
      pushUpdate(id,d,btn);
    }
    else if(act==='undo'){
      if(!holes.length)return;
      pushUpdate(id,derived(m,holes.slice(0,-1)),btn);
    }
    else if(act==='concede'){
      if(!confirm('End this match at its current score? Use this for concessions or matches called early.'))return;
      var c=calc({holes:holes,status:'final'});
      pushUpdate(id,{holes:holes,status:'final',leader:c.leader,score:holes.length?c.score:'Conceded',thru:c.thru},btn);
    }
    else if(act==='reopen'){
      pushUpdate(id,derived(m,holes),btn);
    }
    else if(act==='delete'){
      if(state.role!=='admin')return;
      if(!confirm('Delete this match completely?'))return;
      sb.from('bci_matches').delete().eq('id',id).then(function(res){
        if(res.error){alert('Could not delete that match.');return;}
        loadMatches();
      });
    }
  }

  function saveAllTeams(){
    if(state.role!=='admin')return;
    var btn=document.getElementById('saveall-btn');
    var updates=[];
    var announcements=[];
    var invalid=false;
    Array.prototype.forEach.call(document.querySelectorAll('#edit-list .team-edit'),function(card){
      var m=findMatch(card.dataset.id);
      if(!m)return;
      var baber=card.querySelector('[data-f="baber"]').value.trim();
      var weff=card.querySelector('[data-f="weff"]').value.trim();
      var tee=card.querySelector('[data-f="tee"]').value.trim();
      if(!baber||!weff){invalid=true;return;}
      var wasComplete=!!(m.baber_players&&m.weff_players&&m.tee_time);
      var willBeComplete=!!(baber&&weff&&tee);
      if(baber!==m.baber_players||weff!==m.weff_players||tee!==(m.tee_time||'')){
        updates.push(sb.from('bci_matches').update({baber_players:baber,weff_players:weff,tee_time:tee}).eq('id',m.id));
        if(!wasComplete&&willBeComplete){
          announcements.push({matchId:m.id,day:m.day,matchNo:m.match_no,tee:tee,baber:baber,weff:weff});
        }
      }
    });
    if(invalid){alert('Every match needs players for both teams. Nothing has been saved yet.');return;}
    if(!updates.length){
      btn.textContent='Nothing to save';
      setTimeout(function(){btn.textContent='Save All Teams & Times';},1500);
      return;
    }
    btn.disabled=true;btn.textContent='Saving...';
    Promise.all(updates).then(function(results){
      btn.disabled=false;btn.textContent='Save All Teams & Times';
      if(results.some(function(r){return r.error;})){
        alert('Some changes could not be saved. Check your connection and try again.');
      } else {
        window.bciToast('Saved.');
        if(announcements.length){
          sendAsOrganiser('matches-announced',{day:state.day,matches:announcements}).then(function(r){
            if(!r.ok)window.bciToast('Lineup saved. '+(r.data&&r.data.error?r.data.error:'Nobody was notified.'));
          });
        }
      }
      loadMatches(true);
    });
  }

  /* ---------- announcement audience: everyone, or picked players ---------- */
  var audience={mode:'all',picked:{},devices:{}};
  function renderAudience(){
    var box=document.getElementById('aud-people');
    var roster=window.BCI_ROSTER||[];
    box.innerHTML=roster.map(function(n){
      return '<button type="button" class="kitty-chip aud-chip'+(audience.picked[n]?' selected':'')+(audience.devices[n]?' has-device':'')+'" data-name="'+esc(n)+'">'+esc(n)+'</button>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('.aud-chip'),function(c){
      c.addEventListener('click',function(){
        var n=c.dataset.name;
        if(audience.picked[n])delete audience.picked[n];else audience.picked[n]=1;
        c.classList.toggle('selected',!!audience.picked[n]);
      });
    });
    var linked=Object.keys(audience.devices).length;
    var note=document.getElementById('aud-note');
    note.style.display='';
    note.textContent='A green dot means that person has linked their phone. '+linked+' of '+roster.length+' so far. Anyone without one won\u2019t receive a message sent only to them.';
  }
  function loadAudienceDevices(){
    if(!sb||!sb.rpc)return Promise.resolve();
    return sb.rpc('bci_push_names').then(function(r){
      audience.devices={};
      (r.data||[]).forEach(function(row){if(row.player_name)audience.devices[row.player_name]=row.devices||1;});
    }).catch(function(){});
  }
  Array.prototype.forEach.call(document.querySelectorAll('.aud-opt'),function(b){
    b.addEventListener('click',function(){
      audience.mode=b.dataset.aud;
      Array.prototype.forEach.call(document.querySelectorAll('.aud-opt'),function(x){x.classList.toggle('active',x===b);});
      var some=audience.mode==='some';
      document.getElementById('aud-people').style.display=some?'':'none';
      if(!some){document.getElementById('aud-note').style.display='none';return;}
      renderAudience();
      loadAudienceDevices().then(renderAudience);
    });
  });

  document.getElementById('announce-btn').addEventListener('click',function(){
    if(state.role!=='admin')return;
    var title=document.getElementById('announce-title').value.trim();
    var body=document.getElementById('announce-body').value.trim();
    if(!title||!body){alert('Add both a title and a message before sending.');return;}
    if(audience.mode==='some'&&!Object.keys(audience.picked).length){alert('Pick at least one person, or switch to Everyone.');return;}
    var btn=this;
    btn.disabled=true;btn.textContent='Sending...';

    /* The function saves the announcement for the in-app card as well,
       once it has checked the sender is an organiser. */
    sendAsOrganiser('manual-announcement',audience.mode==='some'?{title:title,body:body,recipients:Object.keys(audience.picked)}:{title:title,body:body})
    .then(function(result){
      btn.disabled=false;btn.textContent='Send Now';
      if(result.ok){
        document.getElementById('announce-title').value='';
        document.getElementById('announce-body').value='';
        var who=audience.mode==='some'?Object.keys(audience.picked).join(', '):'everyone';
        if(audience.mode==='some'&&!(result.data.total>0)){
          alert('Nobody you picked has linked their phone yet, so nothing was sent. They\u2019ll be asked to pick their name next time they open the app.');
        } else {
          alert('Sent to '+(result.data.sent||0)+' of '+(result.data.total||0)+' device(s) for '+who+'.');
        }
      } else {
        alert((result.data&&result.data.error)||('Send failed (status '+result.status+').'));
      }
    }).catch(function(err){
      btn.disabled=false;btn.textContent='Send Now';
      alert('Could not reach the notification service at all: '+err.message);
    });
  });

  document.getElementById('reset-btn').addEventListener('click',function(){
    if(state.role!=='admin')return;
    if(!confirm('Reset ALL scoring on both days? Every hole result will be wiped and all matches set back to upcoming. Players and tee times are kept.'))return;
    if(!confirm('Absolutely sure? This cannot be undone.'))return;
    var btn=this;
    btn.disabled=true;btn.textContent='Resetting...';
    sb.from('bci_matches')
      .update({holes:'',status:'upcoming',leader:'tie',score:'',thru:''})
      .gte('day',1)
      .then(function(res){
        btn.disabled=false;btn.textContent='Reset All Scores';
        if(res.error){alert('Could not reset. Check your connection and try again.');return;}
        loadMatches();
      });
  });

  /* ---------- per-match scoring page ---------- */
  function openScoreView(id){
    state.scoringId=id;
    var mmb=document.getElementById('my-match-btn');if(mmb)mmb.hidden=true;
    document.getElementById('board-view').style.display='none';
    document.getElementById('score-view').style.display='block';
    renderScoreView();
    window.scrollTo(0,0);
  }

  function closeScoreView(){
    setTimeout(updateMyMatch,0);
    state.scoringId=null;
    document.getElementById('score-view').style.display='none';
    document.getElementById('board-view').style.display='';
    window.scrollTo(0,0);
  }

  function scoreRowHTML(m,c){
    var srB='',srW='',mid='';
    if(c.status==='upcoming'){
      mid='vs'+(m.tee_time?'<br>'+esc(m.tee_time):'');
    } else if(c.status==='final'){
      mid='Final';
      if(c.leader==='baber')srB='<span class="sr-score">Won '+esc(c.score)+'</span>';
      else if(c.leader==='weff')srW='<span class="sr-score">Won '+esc(c.score)+'</span>';
      else {srB='<span class="sr-score">&frac12;</span>';srW='<span class="sr-score">&frac12;</span>';}
    } else if(c.leader==='tie'){
      mid='AS<br>Thru '+c.played;
    } else {
      mid='Thru '+c.played;
      if(c.leader==='baber')srB='<span class="sr-score">'+esc(c.score)+'</span>';
      else srW='<span class="sr-score">'+esc(c.score)+'</span>';
    }
    var baberLead=c.status!=='upcoming'&&c.leader==='baber';
    var weffLead=c.status!=='upcoming'&&c.leader==='weff';
    return '<div class="score-row">'
      +'<div class="sr-side baber'+(baberLead?' leading':'')+'">'+playerPhotosRow(m.baber_players)+'<span class="sr-name">'+esc(m.baber_players)+'</span>'+srB+'</div>'
      +'<div class="sr-mid">'+mid+'</div>'
      +'<div class="sr-side weff'+(weffLead?' leading':'')+'">'+playerPhotosRow(m.weff_players)+'<span class="sr-name">'+esc(m.weff_players)+'</span>'+srW+'</div>'
    +'</div>';
  }

  var KITTY_TYPES=[['birdie','Birdie','2.50'],['eagle','Eagle','5'],['hole_in_one','Hole in One','50']];
  var kittyState={hole:null,player:null,type:null};

  function kittyToggleHTML(){
    return '<div class="kitty-toggle" id="kitty-toggle">'
      +'<svg class="icon" aria-hidden="true"><use href="#i-coin"/></svg>Log a birdie, eagle or ace'
    +'</div>';
  }

  function kittyPanelHTML(m,c){
    var names=namesFrom(m.baber_players).concat(namesFrom(m.weff_players));
    var defaultHole=c.played||1;
    var holeOptions=Array.from({length:18},function(_,i){
      return '<option value="'+(i+1)+'"'+((i+1)===defaultHole?' selected':'')+'>Hole '+(i+1)+'</option>';
    }).join('');
    return '<div class="kitty-panel" id="kitty-panel">'
      +'<div class="kitty-row-label">Which hole</div>'
      +'<select class="kitty-hole-select" id="kitty-hole-select">'+holeOptions+'</select>'
      +'<div class="kitty-row-label">Who</div>'
      +'<div class="kitty-players">'+names.map(function(n){
        return '<div class="kitty-chip" data-name="'+esc(n)+'">'+esc(n)+'</div>';
      }).join('')+'</div>'
      +'<div class="kitty-row-label">Achievement</div>'
      +'<div class="kitty-achievements">'+KITTY_TYPES.map(function(t){
        return '<div class="achievement-btn" data-type="'+t[0]+'" data-amount="'+t[2]+'">'+t[1]+'<span class="amt">\u00A3'+t[2]+'</span></div>';
      }).join('')+'</div>'
      +'<button class="kitty-submit" id="kitty-submit">Log It</button>'
      +'<div class="kitty-status" id="kitty-status"></div>'
    +'</div>';
  }

  function wireKittyPanel(m){
    var toggle=document.getElementById('kitty-toggle');
    var panel=document.getElementById('kitty-panel');
    if(!toggle||!panel)return;
    toggle.addEventListener('click',function(){
      panel.classList.toggle('visible');
    });
    Array.prototype.forEach.call(panel.querySelectorAll('.kitty-chip'),function(chip){
      chip.addEventListener('click',function(){
        Array.prototype.forEach.call(panel.querySelectorAll('.kitty-chip'),function(c2){c2.classList.remove('selected');});
        chip.classList.add('selected');
        kittyState.player=chip.dataset.name;
      });
    });
    Array.prototype.forEach.call(panel.querySelectorAll('.kitty-achievements .achievement-btn'),function(btn){
      btn.addEventListener('click',function(){
        Array.prototype.forEach.call(panel.querySelectorAll('.kitty-achievements .achievement-btn'),function(b2){b2.classList.remove('selected');});
        btn.classList.add('selected');
        kittyState.type=btn.dataset.type;
        kittyState.amount=parseFloat(btn.dataset.amount);
      });
    });
    document.getElementById('kitty-submit').addEventListener('click',function(){
      var statusEl=document.getElementById('kitty-status');
      var hole=parseInt(document.getElementById('kitty-hole-select').value,10);
      if(!kittyState.player){statusEl.textContent='Choose who made it.';statusEl.className='kitty-status error';return;}
      if(!kittyState.type){statusEl.textContent='Choose birdie, eagle, or hole in one.';statusEl.className='kitty-status error';return;}
      if(!sb){alert('Not connected — try reloading the page.');return;}
      var btn=this;
      btn.disabled=true;btn.textContent='Logging...';
      sb.from('bci_kitty_log').insert({
        player_name:kittyState.player,day:m.day,hole:hole,
        achievement_type:kittyState.type,amount:kittyState.amount
      }).then(function(res){
        btn.disabled=false;btn.textContent='Log It';
        if(res.error){
          statusEl.textContent='Could not log: '+res.error.message;
          statusEl.className='kitty-status error';
          return;
        }
        statusEl.textContent='';statusEl.className='kitty-status';
        var label=KITTY_TYPES.filter(function(t){return t[0]===kittyState.type;})[0][1];
        if(window.bciToast)window.bciToast(label+' logged for '+kittyState.player+'.');
        if(kittyState.type==='hole_in_one'){
          showAceMoment(kittyState.player);
        } else if(kittyState.type==='eagle'){
          showBirdFlyer('eagle',kittyState.player+' — Eagle');
        } else {
          showBirdFlyer('birdie',kittyState.player+' — Birdie');
        }
        loadBirdieBoard();
        document.getElementById('kitty-panel').classList.remove('visible');
        Array.prototype.forEach.call(panel.querySelectorAll('.kitty-chip, .kitty-achievements .achievement-btn'),function(el){el.classList.remove('selected');});
        kittyState={hole:null,player:null,type:null};
      });
    });
  }

  function renderScoreView(){
    var m=findMatch(state.scoringId);
    var el=document.getElementById('score-view');
    if(!m){closeScoreView();return;}
    var c=calc(m);
    var done=c.status==='final';
    var holeNum=c.played+1;
    var pars=COURSE_PAR[m.day]||[];
    var idxs=COURSE_INDEX[m.day]||[];
    var dists=COURSE_DIST[m.day]||[];
    var holeDetail='';
    if(!done&&pars[holeNum-1]){
      holeDetail='<div class="hole-detail-card">'
        +'<div class="hd-item"><div class="hd-label">Par</div><div class="hd-val">'+pars[holeNum-1]+'</div></div>'
        +'<div class="hd-item"><div class="hd-label">Stroke Index</div><div class="hd-val">'+idxs[holeNum-1]+'</div></div>'
        +'<div class="hd-item"><div class="hd-label">Distance</div><div class="hd-val">'+dists[holeNum-1]+' yd</div></div>'
      +'</div>';
    }
    var controls=(done?'':'<div class="next-hole">Hole '+holeNum+' result</div>'+holeDetail)
        +shotsHTML(m,holeNum,done)
        +'<div class="hole-btns">'
          +'<button class="hb baber" data-act="b"'+(done?' disabled':'')+'>Blue<br>win</button>'
          +'<button class="hb halve" data-act="h"'+(done?' disabled':'')+'>Halved</button>'
          +'<button class="hb weff" data-act="w"'+(done?' disabled':'')+'>Green<br>win</button>'
        +'</div>'
        +'<div class="mini-btns two">'
          +'<button class="mini-btn" data-act="undo"'+(c.played===0?' disabled':'')+'>Undo hole</button>'
          +'<button class="mini-btn" data-act="'+(c.manualFinal?'reopen':'concede')+'">'+(c.manualFinal?'Reopen':'End match now')+'</button>'
        +'</div>'
        +kittyToggleHTML()
        +kittyPanelHTML(m,c)
        +'<button class="entry-btn" id="sv-done" style="margin-top:1rem;">Save &amp; Back to Leaderboard</button>';

    el.innerHTML='<div class="score-view-head">'
        +'<span class="sv-title">Match '+esc(m.match_no)+' &middot; '+esc(m.format)+' &middot; Day '+esc(m.day)+'</span>'
        +'<button class="back-link" id="sv-back">&larr; Leaderboard</button>'
      +'</div>'
      +'<div class="entry-card" style="margin-top:0;">'
        +scoreRowHTML(m,c)
        +(matchStory(m.holes)?'<div class="match-story">'+esc(matchStory(m.holes))+'</div>':'')
        +holeStrip(m)
        +controls
      +'</div>';

    document.getElementById('sv-back').addEventListener('click',closeScoreView);
    var doneBtn=document.getElementById('sv-done');
    if(doneBtn)doneBtn.addEventListener('click',closeScoreView);
    Array.prototype.forEach.call(el.querySelectorAll('[data-act]'),function(btn){
      btn.addEventListener('click',function(){handleAction(state.scoringId,btn.dataset.act,null,btn);});
    });
    wireKittyPanel(m);
  }

  function applyRole(){
    if(state.role!=='admin')return;
    document.getElementById('password-gate').style.display='none';
    document.getElementById('scorer-panel').classList.add('visible');
    document.getElementById('scorer-toggle').classList.add('open');
    document.getElementById('announce-card').style.display='';
    document.getElementById('reset-card').style.display='';
    document.getElementById('day-recap-btn').style.display='';
    renderScorer(true);
  }

  /* ---------- admin password, gates Reset only — scoring itself is always open ---------- */
  document.getElementById('scorer-toggle').addEventListener('click',function(){
    var toggle=this;
    if(state.role!=='admin'){
      var g=document.getElementById('password-gate');
      var willOpen=g.style.display==='none';
      g.style.display=willOpen?'block':'none';
      toggle.classList.toggle('open',willOpen);
    } else {
      var panel=document.getElementById('scorer-panel');
      var willOpen=!panel.classList.contains('visible');
      panel.classList.toggle('visible',willOpen);
      toggle.classList.toggle('open',willOpen);
    }
  });
  document.getElementById('pw-btn').addEventListener('click',function(){
    var v=document.getElementById('pw-input').value;
    if(v===ADMIN_PASS){
      state.role='admin';
      applyRole();
    } else {
      document.getElementById('pw-error').textContent='Incorrect password.';
    }
  });
  document.getElementById('pw-input').addEventListener('keydown',function(e){
    if(e.key==='Enter')document.getElementById('pw-btn').click();
  });

  /* ---------- live updates ---------- */
  if('serviceWorker' in navigator){
    navigator.serviceWorker.addEventListener('message',function(e){
      if(!e.data||e.data.type!=='bci-notification-click')return;
      try{
        var u=new URL(e.data.url,window.location.origin);
        var matchId=u.searchParams.get('match');
        var day=u.searchParams.get('day');
        if(matchId){
          history.replaceState(null,'',u.pathname+u.search);
          goToMatch(matchId);
        } else if(day){
          var d=parseInt(day,10);
          if(d===1||d===2){
            history.replaceState(null,'',u.pathname+u.search);
            switchDay(d);
          }
        }
      }catch(err){/* malformed deep link — ignore */}
    });
  }
  // Show the last scores this phone saw straight away, so the page works
  // with no signal at all; the live copy replaces them when it arrives.
  (function(){
    var c=readJSON(CACHE_KEY,null);
    if(!c||!Array.isArray(c.matches)||!c.matches.length)return;
    state.matches=c.matches;overlayPending(state.matches);
    state.lastFetchSuccess=c.at;
    try{renderAll();}catch(e){}
    if(!navigator.onLine||!sb)setOfflineBanner(true);
    updatePendingNote();
  })();
  if(sb){
    loadMatches();
    setInterval(function(){
      if(document.visibilityState==='visible')loadMatches();
    },POLL_MS);
    document.addEventListener('visibilitychange',function(){
      if(document.visibilityState==='visible')loadMatches();
    });
    try{
      sb.channel('bci_matches_changes')
        .on('postgres_changes',{event:'*',schema:'public',table:'bci_matches'},loadMatches)
        .subscribe();
    }catch(e){/* realtime not enabled — polling covers it */}
  }

  /* ---------- brief Day 1 / Day 2 welcome ----------
     Tied to the real calendar date, not whichever tab happens to be
     selected — showing once per person per day, using localStorage
     (not sessionStorage) since this needs to persist across separate
     visits within the same day but reset on the next one. Brief,
     non-blocking, and dismisses itself — the leaderboard gets opened
     constantly during a round, so this can never be a ceremony you
     have to click through like the homepage's welcome. */
  (function(){
    var today=new Date();
    var dateStr=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');
    var DAY_INFO={'2027-04-23':{day:1,course:'Quinta do Vale'},'2027-04-24':{day:2,course:'Isla Canela'}};
    var info=DAY_INFO[dateStr];
    if(!info)return;

    var flagKey='bci-day-welcome-'+dateStr;
    if(localStorage.getItem(flagKey))return;
    localStorage.setItem(flagKey,'1');

    document.getElementById('dw-title').textContent='Welcome to Day '+info.day;
    document.getElementById('dw-sub').textContent=info.course;
    var banner=document.getElementById('day-welcome');
    setTimeout(function(){banner.classList.add('visible');},400);
    setTimeout(function(){banner.classList.remove('visible');},4000);
  })();
})();
