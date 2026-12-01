/* ============================================================
   BCI final result picture (1080 x 1350, for WhatsApp).

   window.bciResultCard(data) draws the picture and resolves with a PNG
   Blob, or null if it couldn't be made. data:
     blue, green        points (numbers, halves allowed)
     headline           e.g. "Blue retain the BCI"
     winner             'blue' | 'green' | null
     note               small line under the score, or ''
     days               [{label:'Day 1 · Pairs', blue:3, green:3}, ...]
     scorers            [{name, team:'blue'|'green', pts, photo}] best first
   Same look as the teams picture: course photo, crest, Cormorant for
   titles, Lora for numbers, Public Sans in spaced capitals for labels.
   Include with: <script src="result-card.js"></script>
   ============================================================ */
(function(){
  var W=1080,H=1350;
  var SERIF='"Cormorant Garamond",Georgia,serif',LORA='Lora,Georgia,serif',SANS='"Public Sans",Arial,sans-serif';
  var BLUE=['#1f4f7e','#2f6fae'],GREEN=['#1f6040','#2f8a55'];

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
  function grad(ctx,x,c){var g=ctx.createLinearGradient(x,0,x+460,0);g.addColorStop(0,c[0]);g.addColorStop(1,c[1]);return g;}
  function centre(ctx,t,x,y){ctx.textAlign='center';ctx.fillText(t,x,y);ctx.textAlign='left';}

  window.bciResultCard=function(d){
    var fonts=document.fonts?Promise.all(['700 120px "Cormorant Garamond"','700 60px Lora','700 20px "Public Sans"','600 16px "Public Sans"']
      .map(function(f){return document.fonts.load(f).catch(function(){});})):Promise.resolve();
    var scorers=(d.scorers||[]).slice(0,3);
    return Promise.all([fonts,loadImg('images/course4.webp'),loadImg('images/logo.jpeg')].concat(scorers.map(function(s){return loadImg(s.photo);})))
      .then(function(r){
        var bg=r[1],crest=r[2],faces=r.slice(3);
        var cv=document.createElement('canvas');cv.width=W;cv.height=H;var ctx=cv.getContext('2d');
        ctx.fillStyle='#07100b';ctx.fillRect(0,0,W,H);
        if(bg){ctx.save();ctx.filter='blur(4px)';cover(ctx,bg,-20,-20,W+40,H+40);ctx.restore();}
        var g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,'rgba(6,14,9,.78)');g.addColorStop(.5,'rgba(6,14,9,.86)');g.addColorStop(1,'rgba(6,14,9,.96)');
        ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
        // Winner's colour washes in from the top.
        if(d.winner){var wg=ctx.createRadialGradient(W/2,0,40,W/2,0,760);var c=d.winner==='blue'?'47,111,174':'47,138,85';
          wg.addColorStop(0,'rgba('+c+',.55)');wg.addColorStop(1,'rgba('+c+',0)');ctx.fillStyle=wg;ctx.fillRect(0,0,W,H);}

        // Crest and kicker
        if(crest){var cw=104,ch=104*crest.height/crest.width;ctx.save();rr(ctx,W/2-cw/2,64,cw,ch,16);ctx.clip();ctx.drawImage(crest,W/2-cw/2,64,cw,ch);ctx.restore();}
        ctx.textBaseline='alphabetic';
        ctx.fillStyle='#c9a84c';ctx.font='700 22px '+SANS;spaced(ctx,8);centre(ctx,'ALGARVE 2027 · FINAL RESULT',W/2,232);spaced(ctx,0);
        // Headline
        ctx.fillStyle='#f4f2ec';var hs=104;ctx.font='700 '+hs+'px '+SERIF;
        while(hs>64&&ctx.measureText(d.headline).width>W-120){hs-=4;ctx.font='700 '+hs+'px '+SERIF;}
        centre(ctx,d.headline,W/2,340);
        ctx.fillStyle='#c9a84c';ctx.fillRect(W/2-75,372,150,5);

        // The score: two team panels
        var py=420,ph=250,pw=430,gap=40,lx=(W-pw*2-gap)/2;
        [['blue',d.blue,BLUE,'BLUE'],['green',d.green,GREEN,'GREEN']].forEach(function(t,i){
          var x=lx+i*(pw+gap),win=d.winner===t[0];
          ctx.save();rr(ctx,x,py,pw,ph,18);ctx.clip();
          ctx.fillStyle=win?grad(ctx,x,t[2]):'rgba(255,255,255,.06)';ctx.fillRect(x,py,pw,ph);ctx.restore();
          ctx.strokeStyle=win?'rgba(230,207,143,.9)':'rgba(255,255,255,.14)';ctx.lineWidth=win?3:1.5;rr(ctx,x+1,py+1,pw-2,ph-2,18);ctx.stroke();
          ctx.fillStyle=win?'#fff':(t[0]==='blue'?'#7db3e6':'#7fcf9f');ctx.font='700 20px '+SANS;spaced(ctx,6);centre(ctx,t[3],x+pw/2,py+58);spaced(ctx,0);
          ctx.fillStyle='#fff';ctx.font='700 150px '+LORA;centre(ctx,pts(t[1]),x+pw/2,py+205);
        });
        if(d.note){ctx.fillStyle='rgba(244,242,236,.7)';ctx.font='600 20px '+SANS;centre(ctx,d.note,W/2,py+ph+48);}

        // Day by day
        var dy=py+ph+(d.note?86:62);
        (d.days||[]).forEach(function(day,i){
          var y=dy+i*64;
          ctx.fillStyle='rgba(255,255,255,.05)';rr(ctx,90,y,W-180,52,12);ctx.fill();
          ctx.fillStyle='rgba(244,242,236,.75)';ctx.font='700 17px '+SANS;spaced(ctx,4);ctx.fillText(day.label.toUpperCase(),120,y+33);spaced(ctx,0);
          ctx.font='700 30px '+LORA;ctx.textAlign='right';
          var gw=ctx.measureText(pts(day.green)).width;
          ctx.fillStyle='#7fcf9f';ctx.fillText(pts(day.green),W-120,y+37);
          ctx.fillStyle='rgba(244,242,236,.5)';ctx.fillText('–',W-130-gw,y+37);
          ctx.fillStyle='#7db3e6';ctx.fillText(pts(day.blue),W-160-gw,y+37);
          ctx.textAlign='left';
        });

        // Top points scorers
        if(scorers.length){
          var sy=dy+(d.days||[]).length*64+40;
          ctx.fillStyle='#c9a84c';ctx.font='700 18px '+SANS;spaced(ctx,6);centre(ctx,'TOP POINTS SCORERS',W/2,sy);spaced(ctx,0);
          var cwid=260,cx0=(W-cwid*scorers.length-30*(scorers.length-1))/2;
          scorers.forEach(function(s,i){
            var x=cx0+i*(cwid+30),y=sy+26,fs=96,fx=x+cwid/2-fs/2;
            var ring=s.team==='blue'?BLUE[1]:GREEN[1];
            ctx.save();ctx.beginPath();ctx.arc(fx+fs/2,y+fs/2,fs/2,0,Math.PI*2);ctx.clip();
            ctx.fillStyle='#24392c';ctx.fillRect(fx,y,fs,fs);
            if(faces[i])cover(ctx,faces[i],fx,y,fs,fs);
            else{ctx.fillStyle='#ddc27e';ctx.font='700 34px '+LORA;centre(ctx,ini(s.name).toUpperCase(),fx+fs/2,y+fs/2+12);}
            ctx.restore();
            ctx.strokeStyle=ring;ctx.lineWidth=5;ctx.beginPath();ctx.arc(fx+fs/2,y+fs/2,fs/2+2,0,Math.PI*2);ctx.stroke();
            ctx.fillStyle='#f4f2ec';var ns=28;ctx.font='700 '+ns+'px '+LORA;
            while(ns>18&&ctx.measureText(s.name).width>cwid){ns--;ctx.font='700 '+ns+'px '+LORA;}
            centre(ctx,s.name,x+cwid/2,y+fs+42);
            ctx.fillStyle='#ddc27e';ctx.font='700 22px '+LORA;centre(ctx,pts(s.pts)+(s.pts===1?' point':' points'),x+cwid/2,y+fs+74);
          });
        }

        ctx.fillStyle='rgba(244,242,236,.55)';ctx.font='700 18px '+SANS;spaced(ctx,5);
        ctx.fillText('BOOK CLUB INVITATIONAL',56,H-44);ctx.textAlign='right';ctx.fillText('BCINVITATIONAL.COM',W-56,H-44);ctx.textAlign='left';spaced(ctx,0);
        return new Promise(function(res){cv.toBlob(function(b){res(b);},'image/png');});
      }).catch(function(){return null;});
  };
})();
