(() => {
  'use strict';
  const popupStyle = document.createElement('style');
  popupStyle.textContent = `
    .yg-chat-overlay{position:fixed;inset:0;z-index:10050;background:rgba(18,32,52,.28)}
    .yg-chat-panel{position:absolute;right:20px;top:90px;width:min(820px,calc(100vw - 28px));height:min(660px,calc(100vh - 108px));min-height:420px;display:flex;flex-direction:column;background:var(--card,#fff);color:var(--tx,#1c2a44);border:1px solid var(--bd,#dbe6f6);border-radius:18px;box-shadow:0 24px 70px rgba(9,25,48,.28);overflow:hidden}
    .yg-chat-popup-header{height:64px;flex:0 0 64px;padding:10px 14px 10px 18px;display:flex;align-items:center;gap:12px;border-bottom:1px solid var(--bd,#dbe6f6);background:var(--card,#fff)}
    .yg-chat-popup-title{min-width:0;margin-right:auto}.yg-chat-popup-title strong{font-size:17px}.yg-chat-popup-title small{display:block;color:var(--mu,#62718c);font-size:11px;margin-top:2px}
    .yg-chat-popup-actions{display:flex;align-items:center;gap:7px}.yg-chat-popup .btn{border:1px solid var(--bd,#dbe6f6);background:var(--card,#fff);color:var(--tx,#1c2a44);border-radius:9px;padding:8px 11px;font:600 12px system-ui,sans-serif;cursor:pointer}.yg-chat-popup .btn.primary{background:var(--pr,#1e4fa3);border-color:var(--pr,#1e4fa3);color:#fff}.yg-chat-popup .btn.icon{width:36px;height:36px;padding:0;font-size:21px}
    .yg-chat-popup .count{display:inline-grid;place-items:center;min-width:19px;height:19px;padding:0 5px;border-radius:99px;background:#d43f49;color:#fff;font:700 10px system-ui,sans-serif;margin-left:4px}
    .yg-chat-popup .notice,.yg-chat-popup .error{padding:9px 12px;font-size:12px;border-bottom:1px solid var(--bd,#dbe6f6);white-space:pre-wrap}.yg-chat-popup .notice{background:#fff8e9;color:#705315}.yg-chat-popup .error{background:#fff2f2;color:#8d3030}
    .yg-chat-popup-shell{min-height:0;flex:1;display:grid;grid-template-columns:305px minmax(0,1fr)}.yg-chat-popup aside{min-width:0;min-height:0;display:flex;flex-direction:column;border-right:1px solid var(--bd,#dbe6f6)}
    .yg-chat-popup .side-head{padding:13px;border-bottom:1px solid var(--bd,#dbe6f6)}.yg-chat-popup .search,.yg-chat-popup .compose input,.yg-chat-popup .group-title{width:100%;min-width:0;border:1px solid var(--bd,#dbe6f6);border-radius:9px;padding:10px 11px;background:var(--bg,#f5f8fc);color:var(--tx,#1c2a44);font:inherit;outline:none}.yg-chat-popup .search:focus,.yg-chat-popup .compose input:focus,.yg-chat-popup .group-title:focus{border-color:var(--pr,#1e4fa3);box-shadow:0 0 0 3px color-mix(in srgb,var(--pr,#1e4fa3) 16%,transparent)}
    .yg-chat-popup .side-tabs{display:flex;gap:6px;margin-top:9px}.yg-chat-popup .side-tabs .btn{flex:1;padding:7px 5px;font-size:11px}
    .yg-chat-popup .list{min-height:0;overflow:auto;padding:7px}.yg-chat-popup .conversation,.yg-chat-popup .person{width:100%;display:flex;align-items:center;gap:10px;text-align:left;border:0;background:transparent;color:inherit;padding:9px;border-radius:10px;cursor:pointer}.yg-chat-popup .conversation:hover,.yg-chat-popup .person:hover,.yg-chat-popup .conversation.active{background:color-mix(in srgb,var(--pr,#1e4fa3) 8%,var(--card,#fff))}
    .yg-chat-popup .avatar{position:relative;flex:0 0 39px;width:39px;height:39px;border-radius:50%;display:grid;place-items:center;background:color-mix(in srgb,var(--pr,#1e4fa3) 12%,var(--card,#fff));color:var(--pr,#1e4fa3);font-weight:750;font-size:12px}.yg-chat-popup .online{position:absolute;right:0;bottom:0;width:11px;height:11px;border-radius:50%;background:#31ae61;border:2px solid var(--card,#fff)}
    .yg-chat-popup .person-main,.yg-chat-popup .conversation-main{flex:1;min-width:0}.yg-chat-popup .person-name,.yg-chat-popup .conversation-name{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:700}.yg-chat-popup .person-role,.yg-chat-popup .preview,.yg-chat-popup .small{display:block;color:var(--mu,#62718c);font-size:11px;margin-top:3px}.yg-chat-popup .preview{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.yg-chat-popup .unread{height:19px;min-width:19px;padding:0 5px;border-radius:99px;background:#d43f49;color:#fff;display:grid;place-items:center;font-size:10px;font-weight:750}
    .yg-chat-popup .content{min-width:0;min-height:0;display:flex;flex-direction:column}.yg-chat-popup .empty{margin:auto;padding:25px;text-align:center;color:var(--mu,#62718c);font-size:13px}.yg-chat-popup .empty strong{display:block;color:var(--tx,#1c2a44);font-size:17px;margin-bottom:6px}
    .yg-chat-popup .thread-head{padding:10px 14px;min-height:59px;border-bottom:1px solid var(--bd,#dbe6f6);display:flex;align-items:center;gap:10px}.yg-chat-popup .thread-meta{flex:1;min-width:0}.yg-chat-popup .thread-title{font-size:14px;font-weight:750}.yg-chat-popup .thread-sub{margin-top:2px;color:var(--mu,#62718c);font-size:11px}.yg-chat-popup .group-actions{display:flex;gap:5px}
    .yg-chat-popup #load-older{align-self:center;margin:8px 0 0;font-size:11px}.yg-chat-popup .messages{flex:1;min-height:0;overflow:auto;padding:13px;display:flex;flex-direction:column;gap:9px;background:color-mix(in srgb,var(--bg,#f5f8fc) 48%,var(--card,#fff))}.yg-chat-popup .msg{max-width:82%;align-self:flex-start;background:var(--card,#fff);border:1px solid var(--bd,#dbe6f6);border-radius:12px;padding:8px 10px}.yg-chat-popup .msg.mine{align-self:flex-end;background:color-mix(in srgb,var(--pr,#1e4fa3) 12%,var(--card,#fff))}.yg-chat-popup .msg-head{display:flex;gap:8px;margin-bottom:4px;color:var(--mu,#62718c);font-size:10px}.yg-chat-popup .msg-body{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.4;font-size:13px}.yg-chat-popup .msg.deleted .msg-body{font-style:italic;color:var(--mu,#62718c)}.yg-chat-popup .msg-actions{display:flex;gap:10px;margin-top:6px}.yg-chat-popup .tiny{padding:0;border:0;background:none;color:var(--mu,#62718c);font-size:10px;text-decoration:underline;cursor:pointer}
    .yg-chat-popup .compose{display:flex;gap:7px;padding:10px;border-top:1px solid var(--bd,#dbe6f6)}.yg-chat-popup .compose input{flex:1}.yg-chat-popup .compose button{min-width:64px}
    .yg-chat-popup .modal-backdrop{position:absolute;inset:0;z-index:2;background:rgba(18,32,52,.4);display:grid;place-items:center;padding:16px}.yg-chat-popup .modal{width:min(520px,100%);max-height:86%;display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--bd,#dbe6f6);border-radius:14px;background:var(--card,#fff);box-shadow:0 20px 60px rgba(9,25,48,.25)}.yg-chat-popup .modal-head,.yg-chat-popup .modal-foot{padding:11px 13px;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--bd,#dbe6f6)}.yg-chat-popup .modal-head strong{margin-right:auto}.yg-chat-popup .modal-body{padding:12px;overflow:auto}.yg-chat-popup .group-title{margin-bottom:9px}.yg-chat-popup .check-person{display:flex;align-items:center;gap:8px;padding:7px;border-radius:8px}.yg-chat-popup .check-person:hover{background:var(--bg,#f5f8fc)}.yg-chat-popup .check-person input{accent-color:var(--pr,#1e4fa3)}.yg-chat-popup .modal-foot{justify-content:space-between;border:0;border-top:1px solid var(--bd,#dbe6f6)}
    .yg-chat-overlay{opacity:0;visibility:hidden;pointer-events:none;transition:opacity 190ms ease,visibility 0s linear 190ms}
    .yg-chat-overlay.is-open{opacity:1;visibility:visible;pointer-events:auto;transition:opacity 190ms ease,visibility 0s}
    .yg-chat-panel{opacity:0;transform:translateY(12px) scale(.985);transition:opacity 190ms ease,transform 190ms cubic-bezier(.2,.8,.2,1)}
    .yg-chat-overlay.is-open .yg-chat-panel{opacity:1;transform:translateY(0) scale(1)}
    .yg-chat-overlay.hidden,.yg-chat-popup .hidden{display:none!important}
    @media(max-width:760px){.yg-chat-panel{transform:translateY(14px) scale(1)}.yg-chat-overlay.is-open .yg-chat-panel{transform:translateY(0) scale(1)}}
    @media(prefers-reduced-motion:reduce){.yg-chat-overlay,.yg-chat-panel{transition:none!important}}
    @media(max-width:760px){.yg-chat-panel{inset:0!important;width:100vw!important;height:100dvh!important;min-height:0!important;border:0;border-radius:0}.yg-chat-popup-header{height:58px;flex-basis:58px;padding:8px 10px}.yg-chat-popup-shell{grid-template-columns:1fr;grid-template-rows:minmax(150px,38%) minmax(0,1fr)}.yg-chat-popup aside{border-right:0;border-bottom:1px solid var(--bd,#dbe6f6)}.yg-chat-popup .side-head{padding:8px}.yg-chat-popup .list{padding:3px}.yg-chat-popup .conversation,.yg-chat-popup .person{padding:6px}.yg-chat-popup .avatar{width:33px;height:33px;flex-basis:33px}.yg-chat-popup .thread-head{padding:8px}.yg-chat-popup .messages{padding:9px}.yg-chat-popup .msg{max-width:90%}.yg-chat-popup .compose{padding:7px}.yg-chat-popup .group-actions .btn{padding:6px}.yg-chat-popup .popup-action-label{display:none}}
  `;
  popupStyle.textContent += '\n#ygChatToggle .yg-chat-nav-badge{position:absolute;right:5px;top:3px;z-index:3;min-width:18px;height:18px;padding:0 4px;border-radius:99px;background:#d43f49;color:#fff;display:grid;place-items:center;font:700 10px/1 system-ui,sans-serif;box-shadow:0 0 0 2px #fff}';
  document.head.appendChild(popupStyle);
  const popupHost=document.createElement('div');
  popupHost.innerHTML=`<div class="yg-chat-overlay hidden" aria-hidden="true" id="ygChatPopup">
    <section class="yg-chat-panel yg-chat-popup" role="dialog" aria-modal="true" aria-label="Pesan" id="yg-chat-panel">
      <header class="yg-chat-popup-header"><div class="yg-chat-popup-title"><strong>Pesan</strong> <span class="count hidden" id="global-unread">0</span><small id="account-role"></small></div><div class="yg-chat-popup-actions"><button class="btn" id="new-direct" type="button">Chat baru</button><button class="btn primary" id="new-group" type="button">Grup</button><button class="btn icon" id="close-popup" type="button" aria-label="Tutup pesan">×</button></div></header>
      <div id="startup-error" class="error hidden"></div><div id="startup-notice" class="notice hidden"></div>
      <div class="yg-chat-popup-shell"><aside><div class="side-head"><input class="search" id="directory-search" type="search" placeholder="Cari percakapan atau pengguna…" autocomplete="off"><div class="side-tabs"><button class="btn primary" id="show-conversations" type="button">Semua</button><button class="btn" id="show-directory" type="button">Pengguna</button></div></div><div class="list" id="conversation-list"></div><div class="list hidden" id="directory-list"></div></aside>
        <main class="content"><div class="empty" id="empty-thread"><strong>Pilih percakapan</strong>Chat langsung dengan akun aktif atau buat grup.</div><section class="content hidden" id="active-thread"><header class="thread-head"><div class="avatar" id="thread-avatar">Y<span class="online hidden" id="thread-online"></span></div><div class="thread-meta"><div class="thread-title" id="thread-title"></div><div class="thread-sub" id="thread-sub"></div></div><div class="group-actions hidden" id="group-actions"><button class="btn" id="rename-group" type="button">Nama</button><button class="btn" id="manage-group" type="button">Anggota</button></div></header><button class="btn hidden" id="load-older" type="button">Muat pesan sebelumnya</button><div class="messages" id="messages"></div><form class="compose" id="compose-form"><input id="message-input" maxlength="2000" autocomplete="off" placeholder="Tulis pesan…"><button class="btn primary" type="submit">Kirim</button></form></section></main>
      </div>
      <div class="modal-backdrop hidden" id="group-modal"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="group-modal-title"><header class="modal-head"><strong id="group-modal-title">Buat grup</strong><button class="btn" id="close-group-modal" type="button">Tutup</button></header><div class="modal-body"><input class="group-title" id="group-title" maxlength="80" placeholder="Nama grup"><input class="search" id="group-search" type="search" placeholder="Cari akun aktif…"><div id="group-choices"></div></div><footer class="modal-foot"><span class="small" id="group-count"></span><button class="btn primary" id="save-group" type="button">Buat grup</button></footer></section></div>
    </section></div>`;
  document.body.appendChild(popupHost.firstElementChild);
  const $ = (s, root = document) => root.querySelector(s);
  const ui = Object.fromEntries([
    'ygChatPopup yg-chat-panel startup-error startup-notice conversation-list directory-list directory-search show-conversations show-directory account-role empty-thread active-thread thread-avatar thread-online thread-title thread-sub group-actions messages compose-form message-input global-unread group-modal group-modal-title close-group-modal new-direct new-group close-popup group-title group-search group-choices group-count save-group rename-group manage-group load-older'
  ][0].split(' ').map(id => [id.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), $(`#${id}`)]));
  const s = { sb:null, me:null, directory:[], inbox:[], profiles:new Map(), online:new Set(), mode:'conversations', activeId:null, active:null, messages:[], hasOlder:false, olderBusy:false, groupMode:'create', groupTarget:null, groupMembers:[], groupSelected:new Set(), dataChannel:null, searchTimer:0, inboxTimer:0, readTimer:0, pollTimer:0, live:false, pending:[], sendQueue:Promise.resolve(), tmp:0, hiddenIds:new Set() };
  let popupCloseTimer=0,popupOpenRaf=0;
  const hidden = (el, yes) => el?.classList.toggle('hidden', !!yes);
  const el = (tag, cls='', text) => { const n=document.createElement(tag); if(cls)n.className=cls; if(text!==undefined)n.textContent=text; return n; };
  const roleName = r => ({master:'Master Admin',sensei:'Sensei',admin:'Pengawas',pengawas:'Pengawas',tester:'Tester'}[r]||'Pengguna');
  const pkey = (cid, uid) => `${cid}:${uid}`;
  const getProfile = (cid, uid) => s.profiles.get(pkey(cid,uid));
  const online = uid => s.online.has(uid);
  const initials = name => String(name||'?').trim().split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase()||'?';
  const showError = message => {
    let text=String(message||'Terjadi kendala.');
    if(/yg_chat_inbox/i.test(text)&&/schema cache|could not find the table/i.test(text))text='Chat belum aktif: struktur database chat belum diterapkan.';
    ui.startupError.textContent=text;hidden(ui.startupError,false);
  };
  const showNotice = message => { ui.startupNotice.textContent=String(message||''); hidden(ui.startupNotice,!message); };
  const avatar = (name, isOn) => { const a=el('span','avatar',initials(name)); if(isOn)a.appendChild(el('span','online')); return a; };
  const unreadTotal = () => s.inbox.reduce((n,x)=>n+(Number(x.unread_count)||0),0);
  const paintNavBadge=()=>{
    const button=document.querySelector('#ygChatToggle');if(!button)return;button.style.position='relative';
    let badge=button.querySelector('.yg-chat-nav-badge');
    if(!unreadCount){badge?.remove();return;}
    if(!badge){badge=document.createElement('span');badge.className='yg-chat-nav-badge';button.appendChild(badge);}
    const value=unreadCount>99?'99+':String(unreadCount);
    if(badge.textContent!==value)badge.textContent=value;
    badge.setAttribute('aria-label',unreadCount+' pesan belum dibaca');
  };
  let unreadCount=0;
  const setTotal = n => {
    unreadCount=Math.max(0,Number(n)||0);
    ui.globalUnread.textContent=unreadCount>99?'99+':String(unreadCount);
    hidden(ui.globalUnread,unreadCount===0);
    paintNavBadge();
  };
  document.addEventListener('yg:app-rendered',paintNavBadge);
  const peerFor = row => [...s.profiles.values()].find(p=>p.conversation_id===row.conversation_id&&p.user_id!==s.me.id&&p.left_at==null);
  const titleFor = row => row.kind==='group'?(row.title||'Grup'):(peerFor(row)?.display_name||'Chat pribadi');

  async function fetchDirectory(query='') {
    const {data,error}=await s.sb.rpc('yg_chat_directory',{p_query:query||null});
    if(error)throw error; s.directory=data||[]; renderDirectory(); return s.directory;
  }
  async function fetchInbox() {
    const {data,error}=await s.sb.from('yg_chat_inbox').select('*');
    if(error)throw error;
    s.inbox=(data||[]).sort((a,b)=>String(b.latest_message_at||b.created_at).localeCompare(String(a.latest_message_at||a.created_at)));
    s.profiles=new Map();
    const cids=s.inbox.map(x=>x.conversation_id);
    if(cids.length){
      const {data:people,error:profileError}=await s.sb.rpc('yg_chat_inbox_profiles',{p_conversation_ids:cids});
      if(profileError)throw profileError;
      for(const p of people||[])s.profiles.set(pkey(p.conversation_id,p.user_id),p);
    }
    setTotal(unreadTotal()); renderInbox();
  }
  function renderInbox(){
    ui.conversationList.replaceChildren();
    if(!s.inbox.length){ui.conversationList.appendChild(el('div','empty','Belum ada percakapan. Pilih Semua pengguna untuk mulai chat.'));return;}
    for(const row of s.inbox){
      const name=titleFor(row), peer=peerFor(row), b=el('button',`conversation${s.activeId===row.conversation_id?' active':''}`);
      b.type='button';b.setAttribute('aria-label',`Buka percakapan ${name}`);b.appendChild(avatar(name,peer&&online(peer.user_id)));
      const main=el('span','conversation-main');main.appendChild(el('span','conversation-name',name));
      const preview=row.latest_message_deleted_at?'Pesan dihapus':(row.latest_message_body||'Belum ada pesan');
      main.appendChild(el('span','preview',`${row.latest_sender_id===s.me.id?'Anda: ':''}${preview}`));b.appendChild(main);
      const count=Number(row.unread_count)||0;if(count)b.appendChild(el('span','unread',count>99?'99+':String(count)));
      b.onclick=()=>openConversation(row.conversation_id);ui.conversationList.appendChild(b);
    }
  }
  function renderDirectory(){
    ui.directoryList.replaceChildren();
    const rows=s.directory.filter(x=>x.user_id!==s.me.id);
    if(!rows.length){ui.directoryList.appendChild(el('div','empty','Tidak ada akun aktif yang cocok.'));return;}
    for(const user of rows){
      const name=user.display_name||'Pengguna',b=el('button','person');b.type='button';b.appendChild(avatar(name,online(user.user_id)));
      const main=el('span','person-main');main.appendChild(el('span','person-name',name));main.appendChild(el('span','person-role',roleName(user.user_role)));
      b.appendChild(main);b.appendChild(el('span','small','Chat'));b.onclick=()=>createDirect(user.user_id);ui.directoryList.appendChild(b);
    }
  }
  function renderHeader(row){
    const name=titleFor(row);ui.threadTitle.textContent=name;ui.threadAvatar.textContent=initials(name);ui.threadAvatar.appendChild(ui.threadOnline);
    if(row.kind==='group'){
      const count=[...s.profiles.values()].filter(p=>p.conversation_id===row.conversation_id&&p.left_at==null).length;
      ui.threadSub.textContent=`${count} anggota`;hidden(ui.threadOnline,true);hidden(ui.groupActions,row.member_role!=='owner');
    }else{const peer=peerFor(row);ui.threadSub.textContent=peer?roleName(peer.user_role):'Chat pribadi';hidden(ui.threadOnline,!peer||!online(peer.user_id));hidden(ui.groupActions,true);}
  }
  function renderMessages(){
    ui.messages.replaceChildren();
    for(const m of s.messages){
      const item=el('article',`msg${m.sender_id===s.me.id?' mine':''}${m.deleted_at?' deleted':''}`),head=el('div','msg-head');
      head.appendChild(el('strong','',m.sender_id===s.me.id?'Anda':(getProfile(s.activeId,m.sender_id)?.display_name||'Pengguna')));
      head.appendChild(el('time','',new Date(m.created_at).toLocaleString('id-ID',{dateStyle:'short',timeStyle:'short'})));item.appendChild(head);
      item.appendChild(el('div','msg-body',m.deleted_at?'Pesan dihapus':(m.body||'')));
      if(!m.deleted_at){const actions=el('div','msg-actions'),hide=el('button','tiny','Hapus untuk saya');hide.type='button';hide.onclick=()=>hideMessage(m.id);actions.appendChild(hide);
        if(m.sender_id===s.me.id){const all=el('button','tiny','Hapus untuk semua');all.type='button';all.onclick=()=>deleteForEveryone(m.id);actions.appendChild(all);}item.appendChild(actions);}
      ui.messages.appendChild(item);
    }
    for(const p of s.pending.filter(x=>x.cid===s.activeId)){
      const item=el('article','msg mine pending'),head=el('div','msg-head');
      head.appendChild(el('strong','','Anda'));head.appendChild(el('time','',p.failed?'Gagal terkirim':'Mengirim…'));
      item.appendChild(head);item.appendChild(el('div','msg-body',p.body));
      if(p.failed){const actions=el('div','msg-actions'),retry=el('button','tiny','Kirim ulang'),drop=el('button','tiny','Buang');retry.type=drop.type='button';
        retry.onclick=()=>{p.failed=false;renderMessages();deliver(p);};drop.onclick=()=>{s.pending=s.pending.filter(x=>x!==p);renderMessages();};
        actions.append(retry,drop);item.appendChild(actions);}
      ui.messages.appendChild(item);
    }
  }
  const nearBottom=()=>ui.messages.scrollHeight-ui.messages.scrollTop-ui.messages.clientHeight<80;
  const toBottom=()=>{ui.messages.scrollTop=ui.messages.scrollHeight;};
  const isViewing=()=>ui.ygChatPopup.getAttribute('aria-hidden')==='false'&&document.visibilityState==='visible';
  const byTime=(a,b)=>String(a.created_at).localeCompare(String(b.created_at))||String(a.id).localeCompare(String(b.id),undefined,{numeric:true});
  function repaint(forceBottom){const stick=forceBottom||nearBottom(),top=ui.messages.scrollTop;renderMessages();if(stick)toBottom();else ui.messages.scrollTop=top;}
  function mergeMessages(rows){
    const map=new Map(s.messages.map(m=>[m.id,m]));
    for(const m of rows)if(!s.hiddenIds.has(m.id))map.set(m.id,m);
    s.messages=[...map.values()].sort(byTime);
  }
  const scheduleInbox=()=>{clearTimeout(s.inboxTimer);s.inboxTimer=setTimeout(()=>fetchInbox().then(()=>{if(s.activeId){s.active=s.inbox.find(x=>x.conversation_id===s.activeId)||s.active;if(s.active)renderHeader(s.active);}}).catch(e=>showNotice(`Percakapan belum dapat diperbarui: ${e.message||e}`)),250);};
  const scheduleRead=()=>{clearTimeout(s.readTimer);s.readTimer=setTimeout(()=>{if(s.activeId&&isViewing())markRead(s.activeId).catch(e=>showNotice(e.message||e));},300);};

  async function loadMessages(cid,older=false){
    let q=s.sb.from('yg_chat_messages').select('id,conversation_id,sender_id,body,created_at,deleted_at,deleted_by').eq('conversation_id',cid).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(50);
    if(older&&s.messages.length){const first=s.messages[0];q=q.or(`created_at.lt.${first.created_at},and(created_at.eq.${first.created_at},id.lt.${first.id})`);}
    const {data,error}=await q;if(error)throw error;
    if(cid!==s.activeId)return;
    const {data:hiddenRows,error:hiddenError}=await s.sb.from('yg_chat_message_hides').select('message_id').eq('user_id',s.me.id);if(hiddenError)throw hiddenError;
    const hiddenIds=s.hiddenIds=new Set((hiddenRows||[]).map(x=>x.message_id)),rows=(data||[]).reverse().filter(x=>!hiddenIds.has(x.id));
    if(older){const height=ui.messages.scrollHeight,known=new Set(s.messages.map(x=>x.id));s.messages=[...rows.filter(x=>!known.has(x.id)),...s.messages];renderMessages();ui.messages.scrollTop=ui.messages.scrollHeight-height;}
    else{s.messages=rows;renderMessages();ui.messages.scrollTop=ui.messages.scrollHeight;}
    s.hasOlder=(data||[]).length===50;hidden(ui.loadOlder,!s.hasOlder);
  }
  async function catchUp(){
    const cid=s.activeId;if(!cid)return;
    const {data,error}=await s.sb.from('yg_chat_messages').select('id,conversation_id,sender_id,body,created_at,deleted_at,deleted_by').eq('conversation_id',cid).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(50);
    if(error)throw error;if(cid!==s.activeId)return;
    const rows=data||[],known=new Set(s.messages.map(m=>m.id));
    if(rows.length===50&&!rows.some(m=>known.has(m.id))){await loadMessages(cid);return;}
    mergeMessages(rows);repaint();
  }
  async function openConversation(cid){
    const row=s.inbox.find(x=>x.conversation_id===cid);if(!row)return;
    if(s.activeId!==cid){s.messages=[];s.hasOlder=false;hidden(ui.loadOlder,true);}
    s.activeId=cid;s.active=row;renderMessages();hidden(ui.emptyThread,true);hidden(ui.activeThread,false);renderInbox();renderHeader(row);
    await loadMessages(cid);await markRead(cid);ui.messageInput.focus();
  }
  async function markRead(cid){
    const {error}=await s.sb.rpc('yg_chat_mark_read',{p_conversation_id:cid});if(error)throw error;
    await fetchInbox();if(s.activeId===cid){s.active=s.inbox.find(x=>x.conversation_id===cid)||s.active;if(s.active)renderHeader(s.active);}
  }
  async function createDirect(userId){try{const {data,error}=await s.sb.rpc('yg_chat_create_direct',{p_other_user_id:userId});if(error)throw error;await fetchInbox();setMode('conversations');await openConversation(data);}catch(e){showError(e.message||e);}}
  function deliver(p){
    s.sendQueue=s.sendQueue.then(async()=>{
      try{
        const {data,error}=await s.sb.from('yg_chat_messages').insert({conversation_id:p.cid,sender_id:s.me.id,body:p.body}).select('id,conversation_id,sender_id,body,created_at,deleted_at,deleted_by').single();
        if(error)throw error;
        s.pending=s.pending.filter(x=>x!==p);
        if(s.activeId===p.cid){mergeMessages([data]);repaint();}
        scheduleInbox();
      }catch(e){p.failed=true;if(s.activeId===p.cid)repaint();showError(`Pesan belum terkirim: ${e.message||e}`);}
    });
  }
  function sendMessage(event){
    event.preventDefault();const body=ui.messageInput.value.trim();if(!body||!s.activeId||!s.me)return;
    const p={key:++s.tmp,cid:s.activeId,body,failed:false};s.pending.push(p);
    ui.messageInput.value='';hidden(ui.startupError,true);repaint(true);deliver(p);
  }
  async function hideMessage(id){try{const {error}=await s.sb.rpc('yg_chat_hide_message',{p_message_id:id});if(error)throw error;s.hiddenIds.add(id);s.messages=s.messages.filter(m=>m.id!==id);repaint();scheduleInbox();}catch(e){showError(e.message||e);}}
  async function deleteForEveryone(id){if(!window.confirm('Hapus pesan ini untuk semua peserta?'))return;try{const {error}=await s.sb.rpc('yg_chat_delete_message_for_everyone',{p_message_id:id});if(error)throw error;await loadMessages(s.activeId);await fetchInbox();}catch(e){showError(e.message||e);}}
  function setMode(mode){s.mode=mode;hidden(ui.conversationList,mode!=='conversations');hidden(ui.directoryList,mode!=='directory');ui.showConversations.classList.toggle('primary',mode==='conversations');ui.showDirectory.classList.toggle('primary',mode==='directory');}
  async function showDirectory(query=''){setMode('directory');try{await fetchDirectory(query);}catch(e){showError(e.message||e);}}
  async function openGroup(mode,row=null){
    s.groupMode=mode;s.groupTarget=row;s.groupMembers=mode==='manage'?[...s.profiles.values()].filter(p=>p.conversation_id===row.conversation_id):[];s.groupSelected=new Set(mode==='manage'?s.groupMembers.filter(p=>p.left_at==null&&p.user_id!==s.me.id).map(p=>p.user_id):[]);
    ui.groupModalTitle.textContent=mode==='create'?'Buat grup':'Kelola anggota grup';ui.saveGroup.textContent=mode==='create'?'Buat grup':'Simpan anggota';ui.groupTitle.value=mode==='create'?'':(row?.title||'');hidden(ui.groupTitle,mode!=='create');ui.groupCount.textContent='';
    try{await fetchDirectory('');renderGroupChoices();hidden(ui.groupModal,false);ui.groupTitle.focus();}catch(e){showError(e.message||e);}
  }
  function updateGroupCount(){ui.groupCount.textContent=`${s.groupSelected.size} anggota dipilih`;}
  function renderGroupChoices(){
    const filter=ui.groupSearch.value.trim().toLocaleLowerCase('id');
    const rows=s.directory.filter(x=>x.user_id!==s.me.id&&`${x.display_name} ${x.user_role}`.toLocaleLowerCase('id').includes(filter));ui.groupChoices.replaceChildren();
    for(const user of rows){const line=el('label','check-person'),input=document.createElement('input');input.type='checkbox';input.value=user.user_id;input.checked=s.groupSelected.has(user.user_id);line.appendChild(input);line.appendChild(avatar(user.display_name,online(user.user_id)));line.appendChild(el('span','person-main',`${user.display_name||'Pengguna'} · ${roleName(user.user_role)}`));ui.groupChoices.appendChild(line);}
    updateGroupCount();
  }
  async function saveGroup(){
    const checked=[...s.groupSelected];ui.saveGroup.disabled=true;
    try{
      if(s.groupMode==='create'){
        const title=ui.groupTitle.value.trim();if(!title||!checked.length){showError('Isi nama grup dan pilih sedikitnya satu anggota lain.');return;}
        const {data,error}=await s.sb.rpc('yg_chat_create_group',{p_title:title,p_member_ids:checked});if(error)throw error;hidden(ui.groupModal,true);await fetchInbox();setMode('conversations');await openConversation(data);
      }else{
        const current=new Set(s.groupMembers.filter(x=>x.left_at==null).map(x=>x.user_id)),chosen=new Set(checked),add=checked.filter(id=>!current.has(id)),remove=[...current].filter(id=>id!==s.me.id&&!chosen.has(id));
        if(add.length){const {error}=await s.sb.rpc('yg_chat_group_add_members',{p_conversation_id:s.groupTarget.conversation_id,p_user_ids:add});if(error)throw error;}
        for(const uid of remove){const {error}=await s.sb.rpc('yg_chat_group_remove_member',{p_conversation_id:s.groupTarget.conversation_id,p_user_id:uid});if(error)throw error;}
        hidden(ui.groupModal,true);await fetchInbox();await openConversation(s.groupTarget.conversation_id);
      }
    }catch(e){showError(e.message||e);}finally{ui.saveGroup.disabled=false;}
  }
  async function renameGroup(){const title=window.prompt('Nama grup baru:',s.active?.title||'');if(title==null||!title.trim())return;try{const {error}=await s.sb.rpc('yg_chat_group_rename',{p_conversation_id:s.activeId,p_title:title.trim()});if(error)throw error;await fetchInbox();await openConversation(s.activeId);}catch(e){showError(e.message||e);}}
  async function updatePresence(){
    const {data,error}=await s.sb.from('app_docs').select('id,data').eq('collection','presence');
    if(error)throw error;
    const now=Date.now();s.online=new Set();
    for(const row of data||[]){const at=Date.parse(row.data?.at);const userId=row.data?.byId;if(userId&&Number.isFinite(at)&&now-at<120000)s.online.add(userId);}
    renderDirectory();renderInbox();if(s.active)renderHeader(s.active);
  }
  function startRealtime(){
    if(s.dataChannel||!s.me)return;
    // The per-account topic is authorized by realtime.messages; source rows also use table RLS.
    s.dataChannel=s.sb.channel(`yg-chat-data-${s.me.id}`,{config:{private:true}})
      .on('postgres_changes',{event:'*',schema:'public',table:'yg_chat_messages'},payload=>{
        const m=payload.new;
        if(m&&m.id!==undefined&&s.activeId&&m.conversation_id===s.activeId){
          const exists=s.messages.some(x=>x.id===m.id);
          if(payload.eventType==='INSERT'||exists){mergeMessages([m]);repaint();}
          if(payload.eventType==='INSERT'&&m.sender_id!==s.me.id)scheduleRead();
        }
        scheduleInbox();
      })
      .on('postgres_changes',{event:'*',schema:'public',table:'yg_chat_members'},scheduleInbox)
      .on('postgres_changes',{event:'*',schema:'public',table:'yg_chat_conversations'},scheduleInbox)
      .on('postgres_changes',{event:'*',schema:'public',table:'app_docs',filter:'collection=eq.presence'},()=>updatePresence().catch(e=>showNotice(`Status online belum dapat diperbarui: ${e.message||e}`)))
      .subscribe(status=>{if(status==='CHANNEL_ERROR'||status==='TIMED_OUT')showNotice('Koneksi chat langsung bermasalah. Coba buka kembali halaman Pesan.');s.live=status==='SUBSCRIBED';if(s.live){showNotice('');scheduleInbox();catchUp().catch(e=>showNotice(e.message||e));}});
    // Cadangan hanya saat koneksi langsung terputus.
    s.pollTimer=setInterval(()=>{if(!s.live&&s.me&&isViewing()){scheduleInbox();catchUp().catch(()=>{});}},8000);
    updatePresence().catch(e=>showNotice(`Status online belum dapat dimuat: ${e.message||e}`));
  }
  async function setSession(session){
    if(!session){
      if(s.dataChannel)s.sb.removeChannel(s.dataChannel);
      clearInterval(s.pollTimer);s.live=false;s.pending=[];s.messages=[];s.activeId=null;s.active=null;
      hidden(ui.activeThread,true);hidden(ui.emptyThread,false);
      s.dataChannel=null;s.me=null;closePopup();return;
    }
    const {data:me,error}=await s.sb.from('app_users').select('id,name,role,active').eq('id',session.user.id).maybeSingle();
    if(error)throw error;
    if(!me||me.active===false){s.me=null;await s.sb.auth.signOut();closePopup();return;}
    s.me=me;ui.accountRole.textContent=roleName(me.role);
    if(s.dataChannel)return;
    await fetchInbox();startRealtime();
  }
  async function boot(){
    if(!window.ygSupabase)throw new Error(window.ygConfigError||'Konfigurasi Supabase tidak tersedia.');s.sb=window.ygSupabase;
    s.sb.auth.onAuthStateChange((_event,session)=>setTimeout(()=>setSession(session).catch(e=>showError(e.message||e)),0));
    const {data:{session},error:sessionError}=await s.sb.auth.getSession();if(sessionError)throw sessionError;await setSession(session);
  }
  function closePopup(){
    clearTimeout(popupCloseTimer);
    if(popupOpenRaf){cancelAnimationFrame(popupOpenRaf);popupOpenRaf=0;}
    document.querySelector('#ygChatToggle')?.setAttribute('aria-expanded','false');
    ui.ygChatPopup.setAttribute('aria-hidden','true');
    if(ui.ygChatPopup.classList.contains('hidden')){
      document.dispatchEvent(new Event('yg:dialog-close'));
      return;
    }
    ui.ygChatPopup.classList.remove('is-open');
    popupCloseTimer=setTimeout(()=>{
      hidden(ui.ygChatPopup,true);
      popupCloseTimer=0;
      document.dispatchEvent(new Event('yg:dialog-close'));
    },200);
  }
  async function openPopup(){
    clearTimeout(popupCloseTimer);popupCloseTimer=0;
    hidden(ui.ygChatPopup,false);
    ui.ygChatPopup.setAttribute('aria-hidden','false');
    document.querySelector('#ygChatToggle')?.setAttribute('aria-expanded','true');
    if(popupOpenRaf)cancelAnimationFrame(popupOpenRaf);
    popupOpenRaf=requestAnimationFrame(()=>{popupOpenRaf=0;if(!ui.ygChatPopup.classList.contains('hidden'))ui.ygChatPopup.classList.add('is-open');});
    const trigger=document.querySelector('#ygChatToggle'),rect=trigger?.getBoundingClientRect();
    if(rect&&window.innerWidth>760){const top=Math.min(rect.bottom+10,Math.max(10,window.innerHeight-440));ui.ygChatPanel.style.top=`${top}px`;ui.ygChatPanel.style.right=`${Math.max(12,window.innerWidth-rect.right)}px`;}
    if(!s.me){showError('Silakan masuk ke akun aktif untuk membuka pesan.');return;}
    setMode('conversations');
    try{await fetchInbox();if(!s.dataChannel)startRealtime();if(s.activeId){await catchUp();toBottom();await markRead(s.activeId);}}catch(e){showError(`Chat belum siap: ${e.message||e}`);}
  }
  window.YGChat={open:openPopup,close:closePopup,toggle:()=>ui.ygChatPopup.classList.contains('hidden')?openPopup():closePopup()};
  document.addEventListener('visibilitychange',()=>{if(isViewing()&&s.activeId&&s.me){catchUp().catch(()=>{});scheduleRead();}});
  ui.closePopup.onclick=closePopup;
  ui.ygChatPopup.addEventListener('click',e=>{if(e.target===ui.ygChatPopup)closePopup();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!ui.ygChatPopup.classList.contains('hidden'))closePopup();});
  ui.showConversations.onclick=()=>setMode('conversations');ui.showDirectory.onclick=()=>showDirectory(ui.directorySearch.value.trim());
  ui.newDirect.onclick=()=>{ui.directorySearch.value='';showDirectory('');};ui.newGroup.onclick=()=>openGroup('create');ui.closeGroupModal.onclick=()=>hidden(ui.groupModal,true);
  ui.groupModal.addEventListener('click',e=>{if(e.target===ui.groupModal)hidden(ui.groupModal,true);});ui.groupSearch.oninput=renderGroupChoices;ui.groupChoices.onchange=e=>{const input=e.target;if(!(input instanceof HTMLInputElement)||input.type!=='checkbox')return;if(input.checked)s.groupSelected.add(input.value);else s.groupSelected.delete(input.value);updateGroupCount();};ui.saveGroup.onclick=saveGroup;
  ui.renameGroup.onclick=renameGroup;ui.manageGroup.onclick=()=>s.active&&openGroup('manage',s.active);ui.composeForm.onsubmit=sendMessage;
  ui.loadOlder.onclick=async()=>{if(s.olderBusy||!s.activeId)return;s.olderBusy=true;ui.loadOlder.disabled=true;try{await loadMessages(s.activeId,true);}catch(e){showError(e.message||e);}finally{s.olderBusy=false;ui.loadOlder.disabled=false;}};
  ui.directorySearch.oninput=()=>{setMode('directory');clearTimeout(s.searchTimer);s.searchTimer=setTimeout(()=>fetchDirectory(ui.directorySearch.value.trim()).catch(e=>showError(e.message||e)),220);};
  boot().catch(e=>showError(`Chat belum siap: ${e.message||e}`));
})();

