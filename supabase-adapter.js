(() => {
  const cfg = window.YOSHIDA_CONFIG || {};
  if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || cfg.SUPABASE_URL.includes('YOUR-PROJECT')) {
    window.ygConfigError = 'Konfigurasi Supabase belum diisi. Salin config.example.js menjadi config.js dan isi URL serta anon key.';
    return;
  }
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  window.ygSupabase = sb;
  const snapshot = rows => ({ docs: rows.map(row => ({ id: row.__id, data: () => row.__data })) });
  class Query {
    constructor(name, sort = null, max = null) { this.name = name; this.sort = sort; this.max = max; }
    orderBy(field, direction = 'asc') { return new Query(this.name, {field, direction}, this.max); }
    limit(n) { return new Query(this.name, this.sort, n); }
    async rows() {
      const isUsers = this.name === 'users';
      const table = isUsers ? 'app_users' : 'app_docs';
      const maxRows = Number.isInteger(this.max) && this.max >= 0 ? this.max : Infinity;
      const pageSize = 1000;
      if (maxRows === 0) return [];

      const all = [];
      for (let offset = 0; offset < maxRows; offset += pageSize) {
        const take = Math.min(pageSize, maxRows - offset);
        let q = isUsers
          ? sb.from(table).select('*')
          : sb.from(table).select('id,data').eq('collection', this.name);

        if (!isUsers && this.sort) {
          const field = String(this.sort.field || '');
          if (!/^[a-zA-Z0-9_]+$/.test(field)) throw new Error('Field pengurutan tidak valid.');
          q = q.order(`data->>${field}`, {ascending: this.sort.direction !== 'desc'});
          q = q.order('id', {ascending: this.name !== 'audit'});
        } else {
          q = q.order('id', {ascending: this.name !== 'audit'});
        }

        const {data,error} = await q.range(offset, offset + take - 1);
        if (error) throw error;
        const rows = data || [];
        all.push(...rows);
        if (rows.length < take || all.length >= maxRows) break;
      }

      return isUsers
        ? all.map(x => ({__id:x.email,__data:x}))
        : all.map(x => ({__id:x.id,__data:x.data || {}}));
    }
    async page(offset=0, limit=100, filters=null) {
      if (!['audit','students'].includes(this.name)) throw new Error('Pagination belum tersedia untuk koleksi ini.');
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Parameter halaman tidak valid.');
      if (this.name === 'audit') {
        let q = sb.from('app_docs').select('id,data').eq('collection',this.name)
          .order('data->>at',{ascending:false}).order('id',{ascending:false})
          .range(offset,offset+limit);
        const {data,error}=await q;
        if(error) throw error;
        const rows=data||[];
        return {docs:rows.slice(0,limit).map(x=>({id:x.id,data:()=>x.data||{}})),hasMore:rows.length>limit};
      }
      const classIds=[...new Set((Array.isArray(filters?.classIds)?filters.classIds:[])
        .filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim()))];
      if (!classIds.length) return {docs:[],total:0,hasMore:false};
      let q=sb.from('app_docs').select('id,data',{count:'exact'})
        .eq('collection','students')
        .in('data->>classId',classIds);
      if (filters?.activeOnly === true) q=q.neq('data->>status','Nonaktif');
      const search=String(filters?.search??'').trim().slice(0,80)
        .replace(/[^\p{L}\p{N}\s@._'-]/gu,' ')
        .replace(/\s+/g,' ').trim();
      if(search) q=q.or(`id.ilike.%${search}%,data->>name.ilike.%${search}%`);
      q=q.order('data->>classId',{ascending:true})
        .order('data->>name',{ascending:true})
        .order('id',{ascending:true})
        .range(offset,offset+limit-1);
      const {data,error,count}=await q;
      if(error) throw error;
      const rows=data||[],total=Number(count)||0;
      return {
        docs:rows.map(x=>({id:x.id,data:()=>x.data||{}})),
        total,
        hasMore:offset+rows.length<total
      };
    }
    onSnapshot(callback, onError) {
      const isUsers = this.name === 'users';
      let dead = false, initialized = false, loading = false;
      const pendingEvents = [];
      const cache = new Map();
      const maxRows = Number.isInteger(this.max) && this.max >= 0 ? this.max : Infinity;

      const normalize = row => {
        if (!row) return null;
        const id = isUsers ? row.email : row.id;
        if (id === undefined || id === null || id === '') return null;
        return {__id:String(id), __data:isUsers ? row : (row.data || {})};
      };

      const orderedRows = () => {
        const rows = [...cache.values()];
        if (this.sort) {
          const field = String(this.sort.field || '');
          const ascending = this.sort.direction !== 'desc';
          rows.sort((a,b) => {
            const av = String(a.__data?.[field] ?? '');
            const bv = String(b.__data?.[field] ?? '');
            const cmp = av.localeCompare(bv);
            if (cmp) return ascending ? cmp : -cmp;
            return String(a.__id).localeCompare(String(b.__id)) * (ascending ? 1 : -1);
          });
        }
        return Number.isFinite(maxRows) ? rows.slice(0,maxRows) : rows;
      };

      const publish = () => {
        if (!dead) callback(snapshot(orderedRows()));
      };

      const load = async (force = false) => {
        if (dead || loading || (initialized && !force)) return;
        loading = true;
        try {
          const rows = await this.rows();
          if (dead) return;
          cache.clear();
          rows.forEach(row => cache.set(String(row.__id), row));
          initialized = true;
        } catch (e) {
          if (!dead && onError) onError(e);
        } finally {
          loading = false;
          if (!dead && initialized) {
            const queued = pendingEvents.splice(0);
            queued.forEach(applyEvent);
            publish();
          }
        }
      };

      const applyEvent = payload => {
        if (dead) return;
        if (!initialized || loading) {
          pendingEvents.push(payload);
          return;
        }

        const eventType = payload?.eventType || payload?.event;
        if (eventType === 'DELETE') {
          const oldRow = payload.old || {};
          if (isUsers || oldRow.id === undefined || oldRow.id === null) {
            load(true);
            return;
          }
          cache.delete(String(oldRow.id));
          if (Number.isFinite(maxRows)) load(true);
          else publish();
          return;
        }

        const row = payload?.new;
        if (!row) return;
        if (!isUsers && row.collection && row.collection !== this.name) return;
        const normalized = normalize(row);
        if (!normalized) return;
        // Re-keyed app_docs rows (notably students and attendance) must leave
        // the old primary-key entry behind in the incremental Realtime cache.
        const oldId = payload?.old?.id;
        if (!isUsers && oldId !== undefined && oldId !== null && String(oldId) !== normalized.__id) {
          cache.delete(String(oldId));
        }
        cache.set(normalized.__id, normalized);
        publish();
      };

      const table = isUsers ? 'app_users' : 'app_docs';
      const filter = isUsers ? undefined : `collection=eq.${this.name}`;
      // Register fallback before subscribing; the status callback may run immediately.
      const initialLoadTimer = setTimeout(() => load(), 1200);
      let hasSubscribed = false;
      const channel = sb.channel(`yg-${this.name}-${Math.random().toString(36).slice(2)}`)
        .on('postgres_changes', {event:'*',schema:'public',table,...(filter?{filter}:{})}, applyEvent)
        // Event DELETE tidak bisa difilter Supabase: dengarkan tanpa filter, lalu cek collection dari primary key.
        .on('postgres_changes', {event:'DELETE',schema:'public',table}, payload => {
          if (!isUsers && payload?.old?.collection !== this.name) return;
          applyEvent(payload);
        })
        .subscribe((status,error) => {
          if (status === 'SUBSCRIBED') {
            clearTimeout(initialLoadTimer);
            // Rehydrate after reconnect so writes made while offline are not missed.
            load(hasSubscribed);
            hasSubscribed = true;
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            clearTimeout(initialLoadTimer);
            if (onError) onError(error || new Error(`Realtime ${this.name} tidak tersambung.`));
            load(initialized);
          }
        });
      return () => {
        dead = true;
        clearTimeout(initialLoadTimer);
        pendingEvents.length = 0;
        cache.clear();
        sb.removeChannel(channel);
      };
    }
  }
  class Doc {
    constructor(collection,id) { this.collection=collection; this.id=String(id); }
    async set(value) {
      if (this.collection === 'users') throw new Error('Akun Sensei harus dikelola melalui fungsi admin.');
      const {error} = await sb.from('app_docs').upsert({collection:this.collection,id:this.id,data:value,updated_at:new Date().toISOString()},{onConflict:'collection,id'});
      if (error) throw error;
    }
    async update(patch) {
      const {data,error} = await sb.from('app_docs').select('data').eq('collection',this.collection).eq('id',this.id).single();
      if (error) throw error;
      await this.set({...data.data,...patch});
    }
    async delete() {
      if (this.collection === 'users') throw new Error('Akun Sensei harus dikelola melalui fungsi admin.');
      const {error} = await sb.from('app_docs').delete().eq('collection',this.collection).eq('id',this.id);
      if (error) throw error;
    }
  }
  // Satu request untuk banyak baris: semuanya tersimpan atau semuanya gagal.
  const setMany = async (collection, entries) => {
    if (collection === 'users') throw new Error('Akun Sensei harus dikelola melalui fungsi admin.');
    if (!entries.length) return;
    const now = new Date().toISOString();
    const {error} = await sb.from('app_docs').upsert(entries.map(([id,data]) => ({collection,id:String(id),data,updated_at:now})),{onConflict:'collection,id'});
    if (error) throw error;
  };
  window.ygDb = { setMany, collection: name => ({
    doc: id => new Doc(name,id),
    orderBy: (field,direction) => new Query(name,{field,direction},null).orderBy(field,direction),
    limit: n => new Query(name,null,n),
    page: (offset,limit,filters) => new Query(name).page(offset,limit,filters),
    onSnapshot: (cb,err) => new Query(name).onSnapshot(cb,err)
  }) };
  window.ygDownloads = { save: async ({filename,data}) => {
    const blob = new Blob([data],{type:'text/csv;charset=utf-8'});
    const url = URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download=filename; a.click(); URL.revokeObjectURL(url);
  }};
})();
