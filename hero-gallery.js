/* ============================================================
   BCI page header photos.

   Each page's .page-hero gets a photo chosen for that page (PAGE_PHOTOS
   below). The photo is handed to CSS as --hero-photo; the overlay, type
   and layout live in theme-coastal.css so every header matches.

   Pages not listed fall back to one random photo from the Marbella 2026
   and Algarve 2027 galleries in Supabase storage, and keep the plain
   green header if that fetch fails. The homepage runs its own slideshow
   and is skipped.
   Include with: <script src="hero-gallery.js"></script>
   ============================================================ */
(function(){
  var PAGE_PHOTOS={
    'leaderboard.html':'images/course4.webp',
    'editions.html':'images/photo4.jpeg',
    'players.html':'images/home/hero-1.webp',
    'gallery.html':'images/home/hero-3.webp',
    'stats.html':'images/course3.webp',
    'competitions.html':'images/photo2.webp',
    'payment.html':'images/hotel1.webp',
    'scoring_rules.html':'images/course1.webp',
    'upload.html':'images/photo1.jpeg',
    'login.html':'images/course1.webp',
    'signup.html':'images/photo7.jpeg'
  };
  // Where to focus each photo when it's cropped into a wide header.
  var FOCUS={'editions.html':'center 35%','players.html':'center 42%','upload.html':'center 35%'};

  var hero=document.querySelector('.page-hero, .hero');
  if(!hero||hero.hasAttribute('data-slideshow'))return;
  var page=(location.pathname.split('/').pop())||'index.html';

  function apply(src){
    var img=new Image();
    img.onload=function(){
      hero.style.setProperty('--hero-photo','url("'+src+'")');
      if(FOCUS[page])hero.style.setProperty('--hero-focus',FOCUS[page]);
      hero.classList.add('has-photo');
    };
    img.src=src; // only swap in once loaded, so there's no flash of a broken image
  }

  if(PAGE_PHOTOS[page]){apply(PAGE_PHOTOS[page]);return;}

  var SB_URL='https://ccczckdewwlpofgjigdi.supabase.co';
  var SB_KEY='sb_publishable_9ZVOAL9qqv8uaLBq-DM_iA_ODMnweui';
  var BUCKET='bci-images';
  var FOLDERS=['algarve-2027','marbella-2026'];

  function listFolder(folder){
    return fetch(SB_URL+'/storage/v1/object/list/'+BUCKET,{
      method:'POST',
      headers:{
        'apikey':SB_KEY,
        'Authorization':'Bearer '+SB_KEY,
        'Content-Type':'application/json'
      },
      body:JSON.stringify({prefix:folder+'/',limit:200,sortBy:{column:'name',order:'asc'}})
    })
      .then(function(r){return r.json();})
      .then(function(data){
        if(!Array.isArray(data))return [];
        return data.filter(function(o){
          if(!o.name||o.name.indexOf('.')===0||o.name==='.emptyFolderPlaceholder')return false;
          var mimetype=(o.metadata&&o.metadata.mimetype)||'';
          var isVideo=mimetype.indexOf('video')===0||/\.(mp4|mov|webm|m4v)$/i.test(o.name);
          return !isVideo;
        }).map(function(o){
          return SB_URL+'/storage/v1/object/public/'+BUCKET+'/'+folder+'/'+o.name;
        });
      }).catch(function(){return [];});
  }

  Promise.all(FOLDERS.map(listFolder)).then(function(lists){
    var all=lists[0].concat(lists[1]);
    if(!all.length)return;
    apply(all[Math.floor(Math.random()*all.length)]);
  }).catch(function(){/* leave the plain green header */});
})();
