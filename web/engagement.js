/* Anonymous section totals, once per document. No storage or user identifiers. */
(function(){
  'use strict';
  var allowed=['first_command','start_here','track_started','library_opened','game_started'];
  var sent=Object.create(null);
  window.spacecatEngagement=function(event){
    if(location.hostname!=='spacecat.watch'||allowed.indexOf(event)<0||sent[event]||
       navigator.doNotTrack==='1'||navigator.globalPrivacyControl===true)return;
    sent[event]=true;
    try{
      fetch('/api/engagement',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({event:event}),credentials:'omit',
        referrerPolicy:'no-referrer',cache:'no-store',keepalive:true
      }).catch(function(){/* Measurement must never affect the terminal. */});
    }catch(e){}
  };
})();
