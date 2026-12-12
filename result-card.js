/* ============================================================
   BCI share pictures (1080 x 1350, for WhatsApp), in the match card
   look: paper ground, ruled lines, dark band header with a gold rule.

   window.bciResultCard(data) draws the final result picture and
   resolves with a PNG Blob, or null if it couldn't be made. data:
     blue, green        points (numbers, halves allowed)
     headline           e.g. "Blue retain the BCI"
     winner             'blue' | 'green' | null
     note               small line under the score, or ''
     days               [{label:'Day 1 · Pairs', blue:3, green:3}, ...]
     scorers            [{name, team:'blue'|'green', pts, photo}] best first
   Blue is always a square and Green a circle, so the picture reads
   without colour. Cormorant for titles, Lora for names and numbers,
   Public Sans in spaced capitals for labels.
   Include with: <script src="result-card.js"></script>
   ============================================================ */
(function(){
  var W=1080,H=1350,M=56;
  var SERIF='"Cormorant Garamond",Georgia,serif',LORA='Lora,Georgia,serif',SANS='"Public Sans",Arial,sans-serif';
  var INK='#16291d',GROUND='#f3efe4',PAPER='#fffdf8',PAPER2='#f8f4ea',RULE='#d9cfb4',RULE2='#ece5d4',MUTED='#5c6259',LABEL='#8a6d2a',GOLD='#c9a84c',GOLD2='#ddc27e';
  var TEAM={blue:{c:'#1e5a8c',bg:'#dce8f3',name:'BLUE'},green:{c:'#2f7d4f',bg:'#e0f0e5',name:'GREEN'}};
  var HALVED='#7a5a2f';

  function loadImg(src){
    return new Promise(function(res){
      if(!src){res(null);return;}
      var im=new Image();
      if(/^https?:/.test(src)&&src.indexOf(location.origin)!==0)im.crossOrigin='anonymous';
      im.onload=function(){res(im);};im.onerror=function(){res(null);};im.src=src;
    });
  }
  function rr(ctx,x,y,w,h,r){ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();}
  function cover(ctx,im,x,y,w,h){var s=Math.max(w/im.width,h/im.height),sw=w/s,sh=h/s;ctx.drawImage(im,(im.width-sw)/2,(im.height-sh)/2,sw,sh,x,y,w,h);}
  function spaced(ctx,px){if('letterSpacing' in ctx)ctx.letterSpacing=px+'px';}
  function pts(n){var w=Math.floor(n);return n%1===0.5?(w===0?'½':w+'½'):String(n);}
  function ini(n){var p=String(n).trim().split(/\s+/);return ((p[0]||'')[0]||'')+(p.length>1?(p[p.length-1][0]||''):'');}
  function shortName(n){var p=String(n||'').trim().split(/\s+/);return p.length>1?p[0][0]+'. '+p.slice(1).join(' '):String(n||'');}
  function centre(ctx,t,x,y){ctx.textAlign='center';ctx.fillText(t,x,y);ctx.textAlign='left';}
  function right(ctx,t,x,y){ctx.textAlign='right';ctx.fillText(t,x,y);ctx.textAlign='left';}
  function label(ctx,t,x,y,col,size,sp){ctx.fillStyle=col||LABEL;ctx.font='700 '+(size||17)+'px '+SANS;spaced(ctx,sp==null?5:sp);ctx.fillText(t.toUpperCase(),x,y);spaced(ctx,0);}
  function hline(ctx,x1,x2,y,col,w){ctx.fillStyle=col||RULE;ctx.fillRect(x1,y,x2-x1,w||1.5);}
  function fit(ctx,text,max,size,font,min){ctx.font='700 '+size+'px '+font;while(size>(min||16)&&ctx.measureText(text).width>max){size--;ctx.font='700 '+size+'px '+font;}return size;}
  // Team mark: Blue a rounded square, Green a circle.
  function mark(ctx,team,cx,cy,s,fill){
    var t=TEAM[team];ctx.fillStyle=fill===false?'transparent':t.c;ctx.strokeStyle=t.c;ctx.lineWidth=Math.max(2,s/8);
    if(team==='blue'){rr(ctx,cx-s/2,cy-s/2,s,s,s*.18);}else{ctx.beginPath();ctx.arc(cx,cy,s/2,0,Math.PI*2);}
    if(fill===false)ctx.stroke();else ctx.fill();
  }
  // Rotated stamp, like the ones on the match cards.
  function stamp(ctx,text,cx,cy,col){
    ctx.save();ctx.translate(cx,cy);ctx.rotate(-0.035);
    ctx.font='700 20px '+SANS;spaced(ctx,5);var w=ctx.measureText(text.toUpperCase()).width+40;
    ctx.strokeStyle=col;ctx.lineWidth=3;rr(ctx,-w/2,-24,w,48,6);ctx.stroke();
    ctx.fillStyle=col;ctx.textAlign='center';ctx.fillText(text.toUpperCase(),0,8);ctx.textAlign='left';spaced(ctx,0);
    ctx.restore();
  }
  function fontsReady(){
    return document.fonts?Promise.all(['700 110px "Cormorant Garamond"','700 60px Lora','600 26px Lora','700 20px "Public Sans"','600 16px "Public Sans"']
      .map(function(f){return document.fonts.load(f).catch(function(){});})):Promise.resolve();
  }
  // Ground, dark band, crest, kicker and headline. Returns the y below the band.
  function frame(ctx,crest,kicker,sub,headline){
    ctx.fillStyle=GROUND;ctx.fillRect(0,0,W,H);
    var bandH=300;ctx.fillStyle=INK;ctx.fillRect(0,0,W,bandH);ctx.fillStyle=GOLD;ctx.fillRect(0,bandH,W,4);
    if(crest){var cw=96,ch=96*crest.height/crest.width;ctx.save();rr(ctx,M,58,cw,ch,12);ctx.clip();ctx.drawImage(crest,M,58,cw,ch);ctx.restore();
      ctx.strokeStyle='rgba(221,194,126,.6)';ctx.lineWidth=2;rr(ctx,M,58,cw,ch,12);ctx.stroke();}
    ctx.textBaseline='alphabetic';
    label(ctx,kicker,M+124,92,GOLD,20,7);
    ctx.fillStyle='rgba(243,239,228,.72)';ctx.font='600 21px '+SANS;ctx.fillText(sub,M+124,126);
    // Cormorant's numerals look like letters, so digits are set in Lora.
    function runs(t){return String(t).split(/(\d+)/).filter(Boolean).map(function(x){return [x,/\d/.test(x)];});}
    function mw(t,s){return runs(t).reduce(function(w,r){ctx.font='700 '+(r[1]?Math.round(s*.78):s)+'px '+(r[1]?LORA:SERIF);return w+ctx.measureText(r[0]).width;},0);}
    var hs=100;while(hs>60&&mw(headline,hs)>W-2*M)hs-=4;
    ctx.fillStyle=PAPER;var hx=M;
    runs(headline).forEach(function(r){ctx.font='700 '+(r[1]?Math.round(hs*.78):hs)+'px '+(r[1]?LORA:SERIF);ctx.fillText(r[0],hx,250);hx+=ctx.measureText(r[0]).width;});
    return bandH+4;
  }
  function card(ctx,x,y,w,h){
    ctx.fillStyle='rgba(22,41,29,.06)';rr(ctx,x+4,y+6,w,h,10);ctx.fill();
    ctx.fillStyle=PAPER;rr(ctx,x,y,w,h,10);ctx.fill();
    ctx.strokeStyle=RULE;ctx.lineWidth=2;rr(ctx,x+1,y+1,w-2,h-2,10);ctx.stroke();
  }
  function cardHead(ctx,x,y,w,eyebrow,aside){
    label(ctx,eyebrow,x+28,y+44,LABEL,16,5);
    if(aside){ctx.fillStyle=MUTED;ctx.font='600 18px '+SANS;right(ctx,aside,x+w-28,y+44);}
    hline(ctx,x,x+w,y+66,RULE);
    return y+66;
  }
  // The two team cells with their scores. Returns the bottom y.
  function scoreCells(ctx,x,y,w,h,blue,green,winner,stampText,small){
    var cw=w/2;
    [['blue',blue],['green',green]].forEach(function(t,i){
      var cx=x+i*cw,win=winner===t[0],T=TEAM[t[0]];
      if(win){ctx.fillStyle=T.bg;ctx.fillRect(cx+2,y,cw-(i?4:2),h-2);}
      mark(ctx,t[0],cx+40,y+46,22);
      label(ctx,T.name+(small?' · '+small:''),cx+62,y+53,T.c,18,6);
      ctx.fillStyle=T.c;ctx.font='700 '+(h>230?140:116)+'px '+LORA;centre(ctx,pts(t[1]),cx+cw/2,y+h-(h>230?44:34));
      if(win&&stampText)stamp(ctx,stampText,cx+cw-100,y+50,T.c);
    });
    ctx.fillStyle=RULE;ctx.fillRect(x+cw-1,y,2,h);
    return y+h;
  }
  function footer(ctx){
    hline(ctx,M,W-M,H-82,RULE,2);
    label(ctx,'Book Club Invitational',M,H-44,MUTED,17,5);
    ctx.fillStyle=MUTED;ctx.font='700 17px '+SANS;spaced(ctx,5);right(ctx,'BCINVITATIONAL.COM',W-M,H-44);spaced(ctx,0);
  }
  function face(ctx,im,team,name,x,y,s){
    var T=TEAM[team]||TEAM.blue;
    ctx.save();
    if(team==='green'){ctx.beginPath();ctx.arc(x+s/2,y+s/2,s/2,0,Math.PI*2);}else rr(ctx,x,y,s,s,s*.2);
    ctx.clip();ctx.fillStyle=PAPER2;ctx.fillRect(x,y,s,s);
    if(im)cover(ctx,im,x,y,s,s);
    else{ctx.fillStyle=T.c;ctx.font='700 '+Math.round(s*.36)+'px '+LORA;centre(ctx,ini(name).toUpperCase(),x+s/2,y+s/2+s*.13);}
    ctx.restore();
    ctx.strokeStyle=T.c;ctx.lineWidth=4;
    if(team==='green'){ctx.beginPath();ctx.arc(x+s/2,y+s/2,s/2+1,0,Math.PI*2);ctx.stroke();}else{rr(ctx,x-1,y-1,s+2,s+2,s*.2);ctx.stroke();}
  }
  function toBlob(cv){return new Promise(function(res){cv.toBlob(function(b){res(b);},'image/png');});}

  window.bciResultCard=function(d){
    var scorers=(d.scorers||[]).slice(0,3);
    return Promise.all([fontsReady(),loadImg('images/logo.jpeg')].concat(scorers.map(function(s){return loadImg(s.photo);})))
      .then(function(r){
        var crest=r[1],faces=r.slice(2);
        var cv=document.createElement('canvas');cv.width=W;cv.height=H;var ctx=cv.getContext('2d');
        var y=frame(ctx,crest,'Algarve 2027 · Final result','Official card · 18 points · Vila Galé Tavira',d.headline)+40;

        // Score card: two team cells, then the day by day rows.
        var days=d.days||[],cw=W-2*M,ch=66+236+(d.note?58:0)+days.length*62+(days.length?14:0);
        card(ctx,M,y,cw,ch);
        var hy=cardHead(ctx,M,y,cw,'Match points','Blue keep it on 9 · 9½ wins');
        var stampText=d.winner?(/retain/i.test(d.headline||'')?'Retained':'Winners'):'';
        var by=scoreCells(ctx,M,hy,cw,236,d.blue,d.green,d.winner,stampText);
        if(d.note){hline(ctx,M,M+cw,by,RULE2);ctx.fillStyle=MUTED;ctx.font='600 20px '+SANS;centre(ctx,d.note,W/2,by+37);by+=58;}
        days.forEach(function(day,i){
          hline(ctx,M,M+cw,by,i?RULE2:RULE,i?1.5:2);
          label(ctx,day.label,M+28,by+40,INK,17,4);
          ctx.font='700 32px '+LORA;
          var gx=W-M-28;ctx.fillStyle=TEAM.green.c;right(ctx,pts(day.green),gx,by+42);
          var gw=ctx.measureText(pts(day.green)).width;mark(ctx,'green',gx-gw-22,by+31,14);
          ctx.fillStyle=MUTED;right(ctx,'–',gx-gw-44,by+42);
          var bx=gx-gw-70;ctx.fillStyle=TEAM.blue.c;right(ctx,pts(day.blue),bx,by+42);
          var bw=ctx.measureText(pts(day.blue)).width;mark(ctx,'blue',bx-bw-22,by+31,14);
          by+=62;
        });
        y+=ch+32;

        // Top points scorers as a ledger card.
        if(scorers.length){
          var lh=66+scorers.length*96+8;
          card(ctx,M,y,cw,lh);
          var ly=cardHead(ctx,M,y,cw,'Top points scorers','');
          scorers.forEach(function(s,i){
            var rowY=ly+i*96;
            if(i)hline(ctx,M+28,M+cw-28,rowY,RULE2);
            ctx.fillStyle=LABEL;ctx.font='700 30px '+LORA;ctx.fillText(String(i+1),M+30,rowY+60);
            face(ctx,faces[i],s.team,s.name,M+80,rowY+14,68);
            var nm=shortName(s.name);ctx.fillStyle=INK;fit(ctx,nm,cw-460,34,LORA,20);ctx.fillText(nm,M+176,rowY+54);
            var T=TEAM[s.team]||TEAM.blue;label(ctx,T.name,M+176,rowY+82,T.c,14,5);
            ctx.fillStyle=INK;ctx.font='700 44px '+LORA;right(ctx,pts(s.pts),M+cw-150,rowY+62);
            ctx.fillStyle=MUTED;ctx.font='600 19px '+SANS;ctx.fillText(s.pts===1?'point':'points',M+cw-138,rowY+60);
          });
        }
        footer(ctx);
        return toBlob(cv);
      }).catch(function(){return null;});
  };

  /* ---------- end-of-day recap (1080 x 1350) ----------
     window.bciDayRecapCard(d): d = {day, course, headline, winner,
     blue, green (the day), totalBlue, totalGreen, best:{winners, losers,
     score, team}, birdies:[{name, type, hole}], prizes:[{label, hole,
     name}]}. Resolves with a PNG Blob, or null. */
  window.bciDayRecapCard=function(d){
    return Promise.all([fontsReady(),loadImg('images/logo.jpeg')]).then(function(r){
      var crest=r[1];
      var cv=document.createElement('canvas');cv.width=W;cv.height=H;var ctx=cv.getContext('2d');
      var y=frame(ctx,crest,'Day '+d.day+' recap · '+(d.course||''),'Algarve 2027 · Book Club Invitational',d.headline)+36;
      var cw=W-2*M;

      // The day's score with the running total underneath.
      card(ctx,M,y,cw,66+200+60);
      var hy=cardHead(ctx,M,y,cw,'Day '+d.day+' points','');
      var by=scoreCells(ctx,M,hy,cw,200,d.blue,d.green,d.winner,d.winner?'Day '+d.day:'','');
      hline(ctx,M,M+cw,by,RULE);
      label(ctx,'Overall',M+28,by+39,LABEL,16,5);
      ctx.font='700 28px '+LORA;var ox=W-M-28;
      ctx.fillStyle=TEAM.green.c;right(ctx,pts(d.totalGreen),ox,by+41);var g1=ctx.measureText(pts(d.totalGreen)).width;mark(ctx,'green',ox-g1-20,by+31,13);
      ctx.fillStyle=MUTED;right(ctx,'–',ox-g1-40,by+41);
      ctx.fillStyle=TEAM.blue.c;right(ctx,pts(d.totalBlue),ox-g1-64,by+41);var b1=ctx.measureText(pts(d.totalBlue)).width;mark(ctx,'blue',ox-g1-64-b1-20,by+31,13);
      y+=66+200+60+28;

      // One card holding best win, birdies and prizes as ruled sections.
      var bl=d.birdies||[],pr=d.prizes||[],shown=bl.slice(0,6);
      var secBest=d.best?120:0,secBird=bl.length?70+Math.ceil(shown.length/2)*46:110,secPr=pr.length?136:0;
      var h=secBest+secBird+secPr;
      card(ctx,M,y,cw,h);
      var sy=y;
      function sec(t,aside){label(ctx,t,M+28,sy+42,LABEL,16,5);if(aside){ctx.fillStyle=MUTED;ctx.font='600 18px '+SANS;right(ctx,aside,W-M-28,sy+42);}}
      if(d.best){
        sec('Best win');
        var line=d.best.winners+' beat '+d.best.losers;
        ctx.fillStyle=INK;fit(ctx,line,cw-300,30,LORA,18);ctx.fillText(line,M+28,sy+90);
        stamp(ctx,String(d.best.score).replace(/&/,' & '),W-M-110,sy+76,(TEAM[d.best.team]||TEAM.blue).c);
        sy+=secBest;hline(ctx,M,M+cw,sy,RULE);
      }
      sec(bl.length?(bl.length===1?'1 birdie or better':bl.length+' birdies or better'):'Birdies',bl.length>6?'and '+(bl.length-6)+' more':'');
      if(!bl.length){ctx.fillStyle=MUTED;ctx.font='600 24px '+SANS;ctx.fillText('None logged today',M+28,sy+86);}
      else{
        var col=(cw-56)/2;
        shown.forEach(function(b,i){
          var x=M+28+(i%2)*col,yy=sy+90+Math.floor(i/2)*46;
          var tag=b.type==='hole_in_one'?'Ace':b.type==='eagle'?'Eagle':'Birdie';
          var nm=shortName(b.name);ctx.fillStyle=INK;fit(ctx,nm,col-170,26,LORA,16);ctx.fillText(nm,x,yy);
          var nw=ctx.measureText(nm).width;
          ctx.fillStyle=b.type==='birdie'?MUTED:LABEL;ctx.font='600 19px '+SANS;ctx.fillText(tag+(b.hole?', '+b.hole:''),x+Math.min(nw+14,col-160),yy);
        });
      }
      sy+=secBird;
      if(pr.length){
        hline(ctx,M,M+cw,sy,RULE);
        var pc=cw/pr.length;
        pr.forEach(function(p,i){
          var x=M+i*pc;if(i)ctx.fillStyle=RULE2,ctx.fillRect(x,sy,1.5,secPr);
          label(ctx,p.label+(p.hole?' · '+p.hole:''),x+28,sy+42,LABEL,15,4);
          var nm=p.name?shortName(p.name):'Not logged';ctx.fillStyle=p.name?INK:MUTED;fit(ctx,nm,pc-56,32,LORA,18);ctx.fillText(nm,x+28,sy+96);
        });
      }
      footer(ctx);
      return toBlob(cv);
    }).catch(function(){return null;});
  };
})();
