(() => {
  'use strict';
  const $ = (s, root = document) => root.querySelector(s);
  const ui = Object.fromEntries([
    'startup-error startup-notice conversation-list directory-list directory-search show-conversations show-directory account-role empty-thread active-thread thread-avatar thread-online thread-title thread-sub group-actions messages compose-form message-input global-unread group-modal group-modal-title close-group-modal new-direct new-group sign-out group-title group-search group-choices group-count save-group rename-group manage-group load-older'
  ][0].split(' ').map(id => [id.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), $(`#${id}`)]));
  const s = { sb:null, me:null, directory:[], inbox:[], profiles:new Map(), online:new Set(), mode:'conversations', activeId:null, active:null, messages:[], hasOlder:false, olderBusy:false, groupMode:'create', groupTarget:null, groupMembers:[], dataChannel:null, presence:null, searchTimer:0, refreshTimer:0, sending:false };
  const hidden = (el, yes) => el?.classList.toggle('hidden', !!yes);
  const el = (tag, cls='', text) => { const n=document.createElement(tag); if(cls)n.className=cls; if(text!==undefined)n.textContent=text; return n; };
  const roleName = r => ({master:'Master Admin',sensei:'Sensei',admin:'Pengawas',pengawas:'Pengawas',tester:'Tester'}[r]||'Pengguna');
  const pkey = (cid, uid) => `${cid}:${uid}`;
  const getProfile = (cid, uid) => s.profiles.get(pkey(cid,uid));
  const online = uid => s.online.has(uid);
  const initials = name => String(name||'?').trim().split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase()||'?';
  const showError = message => { ui.startupError.textContent=String(message||'Terjadi kendala.'); hidden(ui.startupError,false); };
  const showNotice = message => { ui.startupNotice.textContent=String(message||''); hidden(ui.startupNotice,!message); };
  const avatar = (name, isOn) => { const a=el('span','avatar',initials(name)); if(isOn)a.appendChild(el('span','online')); return a; };
  const unreadTotal = () => s.inbox.reduce((n,x)=>n+(Number(x.unread_count)||0),0);
  const setTotal = n => { n=Math.max(0,Number(n)||0); ui.globalUnread.textContent=n>99?'99+':String(n); hidden(ui.globalUnread,n===0); };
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
  }
  async function loadMessages(cid,older=false){
    let q=s.sb.from('yg_chat_messages').select('id,conversation_id,sender_id,body,created_at,deleted_at,deleted_by').eq('conversation_id',cid).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(50);
    if(older&&s.messages.length){const first=s.messages[0];q=q.or(`created_at.lt.${first.created_at},and(created_at.eq.${first.created_at},id.lt.${first.id})`);}
    const {data,error}=await q;if(error)throw error;
    const {data:hiddenRows,error:hiddenError}=await s.sb.from('yg_chat_message_hides').select('message_id').eq('user_id',s.me.id);if(hiddenError)throw hiddenError;
    const hiddenIds=new Set((hiddenRows||[]).map(x=>x.message_id)),rows=(data||[]).reverse().filter(x=>!hiddenIds.has(x.id));
    if(older){const height=ui.messages.scrollHeight,known=new Set(s.messages.map(x=>x.id));s.messages=[...rows.filter(x=>!known.has(x.id)),...s.messages];renderMessages();ui.messages.scrollTop=ui.messages.scrollHeight-height;}
    else{s.messages=rows;renderMessages();ui.messages.scrollTop=ui.messages.scrollHeight;}
    s.hasOlder=(data||[]).length===50;hidden(ui.loadOlder,!s.hasOlder);
  }
  async function openConversation(cid){
    const row=s.inbox.find(x=>x.conversation_id===cid);if(!row)return;
    s.activeId=cid;s.active=row;hidden(ui.emptyThread,true);hidden(ui.activeThread,false);renderInbox();renderHeader(row);
    await loadMessages(cid);await markRead(cid);ui.messageInput.focus();
  }
  async function markRead(cid){
    const {error}=await s.sb.rpc('yg_chat_mark_read',{p_conversation_id:cid});if(error)throw error;
    await fetchInbox();if(s.activeId===cid){s.active=s.inbox.find(x=>x.conversation_id===cid)||s.active;if(s.active)renderHeader(s.active);}
  }
  async function createDirect(userId){try{const {data,error}=await s.sb.rpc('yg_chat_create_direct',{p_other_user_id:userId});if(error)throw error;await fetchInbox();setMode('conversations');await openConversation(data);}catch(e){showError(e.message||e);}}
  async function sendMessage(event){
    event.preventDefault();const body=ui.messageInput.value.trim();if(!body||s.sending||!s.activeId)return;
    s.sending=true;const button=ui.composeForm.querySelector('button[type="submit"]');button.disabled=true;
    try{const {data,error}=await s.sb.from('yg_chat_messages').insert({conversation_id:s.activeId,sender_id:s.me.id,body}).select('id,conversation_id,sender_id,body,created_at,deleted_at,deleted_by').single();if(error)throw error;
      ui.messageInput.value='';if(!s.messages.some(x=>x.id===data.id))s.messages.push(data);s.messages.sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)));renderMessages();ui.messages.scrollTop=ui.messages.scrollHeight;await fetchInbox();
    }catch(e){showError(`Pesan belum terkirim: ${e.message||e}`);}finally{s.sending=false;button.disabled=false;}
  }
  async function hideMessage(id){try{const {error}=await s.sb.rpc('yg_chat_hide_message',{p_message_id:id});if(error)throw error;await loadMessages(s.activeId);await fetchInbox();}catch(e){showError(e.message||e);}}
  async function deleteForEveryone(id){if(!window.confirm('Hapus pesan ini untuk semua peserta?'))return;try{const {error}=await s.sb.rpc('yg_chat_delete_message_for_everyone',{p_message_id:id});if(error)throw error;await loadMessages(s.activeId);await fetchInbox();}catch(e){showError(e.message||e);}}
  function setMode(mode){s.mode=mode;hidden(ui.conversationList,mode!=='conversations');hidden(ui.directoryList,mode!=='directory');ui.showConversations.classList.toggle('primary',mode==='conversations');ui.showDirectory.classList.toggle('primary',mode==='directory');}
  async function showDirectory(query=''){setMode('directory');try{await fetchDirectory(query);}catch(e){showError(e.message||e);}}
  async function openGroup(mode,row=null){
    s.groupMode=mode;s.groupTarget=row;s.groupMembers=mode==='manage'?[...s.profiles.values()].filter(p=>p.conversation_id===row.conversation_id):[];
    ui.groupModalTitle.textContent=mode==='create'?'Buat grup':'Kelola anggota grup';ui.saveGroup.textContent=mode==='create'?'Buat grup':'Simpan anggota';ui.groupTitle.value=mode==='create'?'':(row?.title||'');hidden(ui.groupTitle,mode!=='create');ui.groupCount.textContent='';
    try{await fetchDirectory('');renderGroupChoices();hidden(ui.groupModal,false);ui.groupTitle.focus();}catch(e){showError(e.message||e);}
  }
  function renderGroupChoices(){
    const filter=ui.groupSearch.value.trim().toLocaleLowerCase('id'),current=new Set(s.groupMembers.filter(x=>x.left_at==null).map(x=>x.user_id));
    const rows=s.directory.filter(x=>x.user_id!==s.me.id&&`${x.display_name} ${x.user_role}`.toLocaleLowerCase('id').includes(filter));ui.groupChoices.replaceChildren();
    for(const user of rows){const line=el('label','check-person'),input=document.createElement('input');input.type='checkbox';input.value=user.user_id;input.checked=s.groupMode==='manage'&&current.has(user.user_id);line.appendChild(input);line.appendChild(avatar(user.display_name,online(user.user_id)));line.appendChild(el('span','person-main',`${user.display_name||'Pengguna'} · ${roleName(user.user_role)}`));ui.groupChoices.appendChild(line);}
    ui.groupCount.textContent=`${ui.groupChoices.querySelectorAll('input:checked').length} anggota dipilih`;
  }
  async function saveGroup(){
    const checked=[...ui.groupChoices.querySelectorAll('input:checked')].map(x=>x.value);ui.saveGroup.disabled=true;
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
  function updatePresence(){
    s.online=new Set();if(s.presence){for(const [key,sessions] of Object.entries(s.presence.presenceState()||{})){if(key)s.online.add(key);for(const session of sessions||[])if(session.user_id)s.online.add(session.user_id);}}
    renderDirectory();renderInbox();if(s.active)renderHeader(s.active);
  }
  function startRealtime(){
    // Postgres Changes visibility is enforced by table RLS; keep this channel public.
    s.dataChannel=s.sb.channel(`yg-chat-data-${s.me.id}`)
      .on('postgres_changes',{event:'*',schema:'public',table:'yg_chat_messages'},payload=>{
        clearTimeout(s.refreshTimer);s.refreshTimer=setTimeout(async()=>{try{await fetchInbox();if(s.activeId&&payload.new?.conversation_id===s.activeId){await loadMessages(s.activeId);await markRead(s.activeId);}}catch(e){showNotice(`Percakapan belum dapat diperbarui: ${e.message||e}`);}},120);
      })
      .on('postgres_changes',{event:'*',schema:'public',table:'yg_chat_members'},()=>{clearTimeout(s.refreshTimer);s.refreshTimer=setTimeout(()=>fetchInbox().catch(e=>showNotice(e.message||e)),250);})
      .on('postgres_changes',{event:'*',schema:'public',table:'yg_chat_conversations'},()=>{clearTimeout(s.refreshTimer);s.refreshTimer=setTimeout(()=>fetchInbox().catch(e=>showNotice(e.message||e)),250);})
      .subscribe(status=>{if(status==='CHANNEL_ERROR'||status==='TIMED_OUT')showNotice('Koneksi chat langsung bermasalah. Coba buka kembali halaman Pesan.');if(status==='SUBSCRIBED')showNotice('');});
    s.presence=s.sb.channel('yg-online-users',{config:{private:true,presence:{key:s.me.id}}});
    s.presence.on('presence',{event:'sync'},updatePresence).on('presence',{event:'join'},updatePresence).on('presence',{event:'leave'},updatePresence)
      .subscribe(async status=>{if(status==='SUBSCRIBED'){try{const sessionId=crypto.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;await s.presence.track({user_id:s.me.id,session_id:sessionId});updatePresence();}catch(e){showNotice(`Status online belum tersambung: ${e.message||e}`);}}else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT')showNotice('Status online belum tersambung. Periksa izin Presence Realtime.');});
  }
  async function boot(){
    if(!window.ygSupabase)throw new Error(window.ygConfigError||'Konfigurasi Supabase tidak tersedia.');s.sb=window.ygSupabase;
    const {data:{session},error:sessionError}=await s.sb.auth.getSession();if(sessionError)throw sessionError;if(!session){window.location.replace('index.html');return;}
    const {data:me,error}=await s.sb.from('app_users').select('id,name,role,active').eq('id',session.user.id).maybeSingle();if(error)throw error;if(!me||me.active===false){await s.sb.auth.signOut();window.location.replace('index.html');return;}
    s.me=me;ui.accountRole.textContent=roleName(me.role);await fetchInbox();startRealtime();s.sb.auth.onAuthStateChange((_event,next)=>{if(!next)window.location.replace('index.html');});
  }
  ui.showConversations.onclick=()=>setMode('conversations');ui.showDirectory.onclick=()=>showDirectory(ui.directorySearch.value.trim());
  ui.newDirect.onclick=()=>{ui.directorySearch.value='';showDirectory('');};ui.newGroup.onclick=()=>openGroup('create');ui.closeGroupModal.onclick=()=>hidden(ui.groupModal,true);
  ui.groupModal.addEventListener('click',e=>{if(e.target===ui.groupModal)hidden(ui.groupModal,true);});ui.groupSearch.oninput=renderGroupChoices;ui.groupChoices.onchange=renderGroupChoices;ui.saveGroup.onclick=saveGroup;
  ui.renameGroup.onclick=renameGroup;ui.manageGroup.onclick=()=>s.active&&openGroup('manage',s.active);ui.composeForm.onsubmit=sendMessage;
  ui.loadOlder.onclick=async()=>{if(s.olderBusy||!s.activeId)return;s.olderBusy=true;ui.loadOlder.disabled=true;try{await loadMessages(s.activeId,true);}catch(e){showError(e.message||e);}finally{s.olderBusy=false;ui.loadOlder.disabled=false;}};
  ui.directorySearch.oninput=()=>{clearTimeout(s.searchTimer);s.searchTimer=setTimeout(()=>fetchDirectory(ui.directorySearch.value.trim()).catch(e=>showError(e.message||e)),220);};
  ui.signOut.onclick=async()=>{await s.sb?.auth.signOut();window.location.replace('index.html');};
  boot().catch(e=>showError(`Chat belum siap: ${e.message||e}`));
})();

