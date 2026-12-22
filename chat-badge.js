(() => {
  'use strict';
  let channel=null,observer=null,timer=0,userId=null,count=0;
  const sb=()=>window.ygSupabase;
  const style=document.createElement('style');
  style.textContent='.yg-chat-nav-badge{position:absolute;right:5px;top:3px;z-index:3;min-width:18px;height:18px;padding:0 4px;border-radius:99px;background:#d43f49;color:#fff;display:grid;place-items:center;font:700 10px/1 system-ui,sans-serif;box-shadow:0 0 0 2px #fff}';
  document.head.appendChild(style);
  const paint=()=>{
    for(const button of document.querySelectorAll('#ygChatToggle')){
      button.style.position='relative';
      let badge=button.querySelector('.yg-chat-nav-badge');
      if(!count){badge?.remove();continue;}
      if(!badge){badge=document.createElement('span');badge.className='yg-chat-nav-badge';button.appendChild(badge);}
      const value=count>99?'99+':String(count),label=`${count} pesan belum dibaca`;
      if(badge.textContent!==value)badge.textContent=value;
      if(badge.getAttribute('aria-label')!==label)badge.setAttribute('aria-label',label);
    }
  };
  const refresh=async()=>{if(!userId||!sb())return;try{const {data,error}=await sb().from('yg_chat_inbox').select('unread_count');if(error)return;count=(data||[]).reduce((n,x)=>n+(Number(x.unread_count)||0),0);paint();}catch(_){/* Chat migration may not exist yet. */}};
  const schedule=()=>{clearTimeout(timer);timer=setTimeout(refresh,180);};
  const stop=()=>{if(channel&&sb())sb().removeChannel(channel);channel=null;userId=null;count=0;paint();};
  const start=async session=>{stop();if(!session?.user?.id||!sb())return;userId=session.user.id;await refresh();channel=sb().channel(`yg-chat-badge-${userId}`).on('postgres_changes',{event:'*',schema:'public',table:'yg_chat_messages'},schedule).on('postgres_changes',{event:'*',schema:'public',table:'yg_chat_members'},schedule).subscribe();};
  const init=async()=>{if(!sb())return;const {data:{session}}=await sb().auth.getSession();await start(session);sb().auth.onAuthStateChange((_event,next)=>setTimeout(()=>start(next),0));observer=new MutationObserver(paint);observer.observe(document.body,{childList:true,subtree:true});};
  init().catch(()=>{});
})();

