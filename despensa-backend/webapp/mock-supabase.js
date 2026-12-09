/* ============================================================================
   mock-supabase.js — cliente Supabase falso para testes com Playwright.

   Reproduz, em memória, o suficiente da API do @supabase/supabase-js v2
   (auth.*, from().*, rpc(), channel().on().subscribe()) para que o
   index.html rode de ponta a ponta SEM rede real — e, mais importante,
   reproduz as MESMAS regras de permissão que o schema.sql aplica no
   Postgres de verdade (RLS + funções SECURITY DEFINER), para que os
   testes consigam validar que um usuário "padrão" não consegue burlar
   permissões nem pelo DevTools (chamando sb.from(...)/sb.rpc(...) direto).

   Uso (no teste Playwright):
     await page.addInitScript({ path: require.resolve('./mock-supabase.js') });
     await page.addInitScript((seed) => {
       window.__DESPENSA_TEST_CLIENT__ = window.__criarMockSupabase__(seed);
     }, seedData);
============================================================================ */
(function () {
  function uid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      var v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }
  function nowIso() { return new Date().toISOString(); }
  function clone(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }
  function err(message) { return { message: message }; }

  function criarMockSupabase(seed) {
    seed = seed || {};
    var db = {
      users: clone(seed.users) || [],       // {id,email,password,user_metadata}
      profiles: (clone(seed.profiles) || []).map(function(p){return Object.assign({approved:true},p)}), // {id,name,role,area,created_at}
      categories: clone(seed.categories) || [],
      units: seed.units !== undefined ? clone(seed.units) : ['kg', 'L', 'un', 'pacote', 'cx', 'garrafa'].map(function (nome) { return { id: uid(), nome: nome, created_at: nowIso() }; }),
      items: clone(seed.items) || [],
      movements: clone(seed.movements) || [],
      recibos_movimento: clone(seed.recibos_movimento) || [],
      audit_log: clone(seed.audit_log) || [],
      settings: clone(seed.settings) || { id: true, school_name: 'Cozinha da escola', arquivo_meses: 12, ultima_exportacao_em: null },
      fornecedor_produtos: clone(seed.fornecedor_produtos) || [],
      notas_fiscais_importadas: clone(seed.notas_fiscais_importadas) || [],
      planilha_merenda_mapa: clone(seed.planilha_merenda_mapa) || [],
    };
    var session = null;
    var authListeners = [];
    var channels = [];
    // Respostas simuladas de Edge Functions (ex.: "ler-nf") — não são dados
    // do banco, por isso NÃO passam por clone() (podem ser funções JS).
    var functionMocks = seed.functionMocks || {};

    function fireAuthChange(event) {
      authListeners.forEach(function (cb) { try { cb(event, session ? clone(session) : null); } catch (e) {} });
    }
    function fireRealtime(table) {
      channels.forEach(function (ch) {
        (ch.callbacks[table] || []).forEach(function (cb) {
          try { cb({ table: table }); } catch (e) {}
        });
      });
    }
    function myProfile() {
      if (!session) return null;
      var p = db.profiles.filter(function (p) { return p.id === session.user.id; })[0];
      return p || null;
    }
    function isApproved(){var p=myProfile();return !!p&&p.approved===true;}
    function isAdmin() { var p = myProfile(); return isApproved() && p.role === 'admin'; }
    function myArea() { var p = myProfile(); return isApproved() ? p.area : null; }
    function categoriaArea(categoryId) {
      var c = db.categories.filter(function (c) { return c.id === categoryId; })[0];
      return c ? c.area : null;
    }
    function itemArea(itemId) {
      var it = db.items.filter(function (i) { return i.id === itemId; })[0];
      if (!it) return null;
      return categoriaArea(it.category_id);
    }
    function movimentoArea(mov) {
      return itemArea(mov.item_id);
    }
    function podeVerArea(area) {
      return isApproved() && (isAdmin() || area === 'ambas' || myArea() === 'ambas' || myArea() === area);
    }
    function contarAdmins() {
      return db.profiles.filter(function (p) { return p.approved && p.role === 'admin'; }).length;
    }

    // ---- provisionamento de novo usuário (equivalente ao trigger handle_new_user) ----
    function provisionarPerfil(user) {
      var areaEscolhida = (user.user_metadata && user.user_metadata.area) || 'cozinha';
      if (areaEscolhida !== 'cozinha' && areaEscolhida !== 'limpeza') areaEscolhida = 'cozinha';
      var perfil = {
        id: user.id,
        name: (user.user_metadata && (user.user_metadata.name || '').trim()) || user.email.split('@')[0],
        role: 'padrao',
        area: areaEscolhida,
        approved: false,
        created_at: nowIso(),
      };
      db.profiles.push(perfil);
      return perfil;
    }

    // ---- query builder (equivalente ao PostgREST + RLS) ----
    function QueryBuilder(table) {
      this.table = table;
      this.op = 'select';
      this.payload = null;
      this.filters = [];
      this.orderCol = null;
      this.orderDesc = false;
      this.limitN = null;
      this.singleMode = false;
    }
    QueryBuilder.prototype.select = function () { return this; };
    QueryBuilder.prototype.insert = function (obj) { this.op = 'insert'; this.payload = obj; return this; };
    QueryBuilder.prototype.upsert = function (obj, opts) { this.op = 'upsert'; this.payload = obj; this.upsertOpts = opts; return this; };
    QueryBuilder.prototype.update = function (obj) { this.op = 'update'; this.payload = obj; return this; };
    QueryBuilder.prototype.delete = function () { this.op = 'delete'; return this; };
    QueryBuilder.prototype.eq = function (col, val) { this.filters.push([col, val]); return this; };
    QueryBuilder.prototype.order = function (col, opts) { this.orderCol = col; this.orderDesc = !!(opts && opts.ascending === false); return this; };
    QueryBuilder.prototype.limit = function (n) { this.limitN = n; return this; };
    QueryBuilder.prototype.single = function () { this.singleMode = true; return this; };
    function snapshotAuditoria(){
      var out={};['profiles','categories','units','items','movements','settings','fornecedor_produtos','planilha_merenda_mapa','notas_fiscais_importadas'].forEach(function(t){out[t]=clone(db[t]||[]);});return out;
    }
    function registrarDiferencas(snapshot,ator){
      Object.keys(snapshot).forEach(function(t){
        var antes=Array.isArray(snapshot[t])?snapshot[t]:[snapshot[t]],depois=Array.isArray(db[t])?db[t]:[db[t]];
        var old=new Map(antes.map(x=>[String(x.id),x])),cur=new Map(depois.map(x=>[String(x.id),x]));
        Array.from(new Set([...old.keys(),...cur.keys()])).forEach(function(id){
          var a=old.get(id)||null,b=cur.get(id)||null;if(JSON.stringify(a)===JSON.stringify(b))return;
          var op=!a?'INSERT':!b?'DELETE':'UPDATE',r=b||a,tipo='config',desc=op+' — '+t+' · '+(r.name||r.nome||r.item_nome_historico||id);
          if(t==='items'){tipo=op==='UPDATE'?'ajuste':'produto';desc=({INSERT:'Produto cadastrado: ',UPDATE:'Produto alterado: ',DELETE:'Produto removido: '})[op]+r.name;}
          if(t==='profiles'){tipo='perfil';if(a&&b&&a.approved!==b.approved)desc=(b.approved?'Acesso aprovado: ':'Acesso revogado: ')+b.name;}
          if(t==='categories')tipo='categoria';if(t==='units')tipo='unidade';
          if(t==='movements')tipo=a&&b&&a.arquivado_em!==b.arquivado_em?'arquivamento':'ajuste';
          if(t==='notas_fiscais_importadas')tipo='produto';
          db.audit_log.push({id:uid(),tipo:tipo,descricao:desc,origem:'gatilho_servidor',tabela:t,operacao:op,registro_id:id,antes:a,depois:clone(b),actor_uuid:ator&&ator.id,actor_nome:ator&&ator.name,actor_contexto:ator?'usuario':'sistema_banco',actor_id:ator&&db.profiles.some(p=>p.id===ator.id)?ator.id:null,em:nowIso()});
        });
      });
    }
    function rpcConsultarAuditoria(args){
      if(!isAdmin())return {data:[],error:null};
      var rows=db.audit_log.filter(a=>!args.p_antes_em&&!args.p_antes_id||a.em<args.p_antes_em||(a.em===args.p_antes_em&&a.id<args.p_antes_id));
      rows.sort((a,b)=>a.em===b.em?(a.id<b.id?1:a.id>b.id?-1:0):(a.em<b.em?1:-1));
      return {data:clone(rows.slice(0,Math.min(100,Math.max(1,Number(args.p_limite)||100)))),error:null};
    }
    QueryBuilder.prototype.then = function (resolve) {
      var out;
      try { var antes=this.op==='select'?null:snapshotAuditoria(),ator=myProfile()?clone(myProfile()):null;out = executarQuery(this);if(antes&&!out.error)registrarDiferencas(antes,ator); }
      catch (e) { out = { data: null, error: err(e.message) }; }
      resolve(out);
    };

    function linhasBase(table) {
      return db[table] ? db[table].slice() : [];
    }
    function aplicaFiltros(rows, filters) {
      filters.forEach(function (f) { rows = rows.filter(function (r) { return r[f[0]] === f[1]; }); });
      return rows;
    }
    function checarSelectRLS(table, rows) {
      if (!session) return [];
      if (table === 'profiles') return rows.filter(function(p){return p.id===session.user.id||isAdmin()||(isApproved()&&p.approved===true)});
      if (!isApproved()) return [];
      if (table === 'categories' || table === 'units' || table === 'settings') return rows;
      if (table === 'items') return rows.filter(function (i) { return podeVerArea(categoriaArea(i.category_id)); });
      if (table === 'movements') return rows.filter(function(m){var area=m.item_area_historico||itemArea(m.item_id);return isAdmin()||(!!area&&podeVerArea(area));});
      if (table === 'audit_log') return isAdmin() ? rows : [];
      if (table === 'fornecedor_produtos' || table === 'notas_fiscais_importadas') return isAdmin() ? rows : [];
      if (table === 'planilha_merenda_mapa') return isAdmin() ? rows : [];
      return rows;
    }

    function executarQuery(qb) {
      if (!session) return { data: null, error: err('JWT ausente ou inválido (não autenticado)') };
      var table = qb.table;
      if(table==='audit_log'&&qb.op!=='select')return {data:null,error:err('permission denied for table audit_log')};
      if(qb.op!=='select'&&!isApproved()) return {data:null,error:err('Cadastro pendente de aprovação')};

      if (qb.op === 'select') {
        var rows = checarSelectRLS(table, linhasBase(table));
        rows = aplicaFiltros(rows, qb.filters);
        if (qb.orderCol) {
          rows.sort(function (a, b) {
            if (a[qb.orderCol] < b[qb.orderCol]) return qb.orderDesc ? 1 : -1;
            if (a[qb.orderCol] > b[qb.orderCol]) return qb.orderDesc ? -1 : 1;
            return 0;
          });
        }
        if (qb.limitN) rows = rows.slice(0, qb.limitN);
        if (qb.singleMode) {
          if (!rows.length) return { data: null, error: err('nenhuma linha encontrada') };
          return { data: clone(rows[0]), error: null };
        }
        return { data: clone(rows), error: null };
      }

      if (qb.op === 'insert') {
        if (table === 'items') {
          if (!isAdmin()) return { data: null, error: err('new row violates row-level security policy for table items') };
          var novoItem = Object.assign({ id: uid(), criado_em: nowIso(), ajustado_por: null, ajustado_em: null }, qb.payload);
          db.items.push(novoItem);
          fireRealtime('items');
          return { data: clone(novoItem), error: null };
        }
        if (table === 'categories') {
          if (!isAdmin()) return { data: null, error: err('new row violates row-level security policy for table categories') };
          var jaExisteCat = db.categories.some(function (c) { return c.nome === qb.payload.nome; });
          if (jaExisteCat) return { data: null, error: err('duplicate key value violates unique constraint "categories_nome_key"') };
          var novaCat = Object.assign({ id: uid(), created_at: nowIso() }, qb.payload);
          db.categories.push(novaCat);
          fireRealtime('categories');
          return { data: clone(novaCat), error: null };
        }
        if (table === 'units') {
          if (!isAdmin()) return { data: null, error: err('new row violates row-level security policy for table units') };
          var jaExisteUn = db.units.some(function (u) { return u.nome === qb.payload.nome; });
          if (jaExisteUn) return { data: null, error: err('duplicate key value violates unique constraint "units_nome_key"') };
          var novaUn = Object.assign({ id: uid(), created_at: nowIso() }, qb.payload);
          db.units.push(novaUn);
          fireRealtime('units');
          return { data: clone(novaUn), error: null };
        }
        if (table === 'fornecedor_produtos') {
          if (!isAdmin()) return { data: null, error: err('new row violates row-level security policy for table fornecedor_produtos') };
          var jaExisteMapa = db.fornecedor_produtos.some(function (m) { return m.fornecedor_cnpj === qb.payload.fornecedor_cnpj && m.cod_prod_nf === qb.payload.cod_prod_nf; });
          if (jaExisteMapa) return { data: null, error: err('duplicate key value violates unique constraint "fornecedor_produtos_fornecedor_cnpj_cod_prod_nf_key"') };
          var novoMapa = Object.assign({ id: uid(), criado_em: nowIso(), atualizado_por: null, atualizado_em: null }, qb.payload);
          db.fornecedor_produtos.push(novoMapa);
          return { data: clone(novoMapa), error: null };
        }
        if (table === 'planilha_merenda_mapa') {
          if (!isAdmin()) return { data: null, error: err('new row violates row-level security policy for table planilha_merenda_mapa') };
          var jaExisteMapaPl = db.planilha_merenda_mapa.some(function (m) { return m.item_id === qb.payload.item_id; });
          if (jaExisteMapaPl) return { data: null, error: err('duplicate key value violates unique constraint "planilha_merenda_mapa_item_id_key"') };
          var novoMapaPl = Object.assign({ id: uid(), criado_em: nowIso(), atualizado_por: null, atualizado_em: null }, qb.payload);
          db.planilha_merenda_mapa.push(novoMapaPl);
          return { data: clone(novoMapaPl), error: null };
        }
        return { data: null, error: err('insert não suportado neste mock para ' + table) };
      }

      if (qb.op === 'upsert') {
        if (table === 'fornecedor_produtos') {
          if (!isAdmin()) return { data: null, error: err('new row violates row-level security policy for table fornecedor_produtos') };
          var existenteMapa = db.fornecedor_produtos.filter(function (m) { return m.fornecedor_cnpj === qb.payload.fornecedor_cnpj && m.cod_prod_nf === qb.payload.cod_prod_nf; })[0];
          if (existenteMapa) {
            Object.assign(existenteMapa, qb.payload);
            return { data: clone(existenteMapa), error: null };
          }
          var novoMapaUp = Object.assign({ id: uid(), criado_em: nowIso() }, qb.payload);
          db.fornecedor_produtos.push(novoMapaUp);
          return { data: clone(novoMapaUp), error: null };
        }
        if (table === 'planilha_merenda_mapa') {
          if (!isAdmin()) return { data: null, error: err('new row violates row-level security policy for table planilha_merenda_mapa') };
          var existenteMapaPl = db.planilha_merenda_mapa.filter(function (m) { return m.item_id === qb.payload.item_id; })[0];
          if (existenteMapaPl) {
            Object.assign(existenteMapaPl, qb.payload);
            return { data: clone(existenteMapaPl), error: null };
          }
          var novoMapaPlUp = Object.assign({ id: uid(), criado_em: nowIso() }, qb.payload);
          db.planilha_merenda_mapa.push(novoMapaPlUp);
          return { data: clone(novoMapaPlUp), error: null };
        }
        return { data: null, error: err('upsert não suportado neste mock para ' + table) };
      }

      if (qb.op === 'update') {
        if (table === 'items') {
          var alvoItens = aplicaFiltros(linhasBase('items'), qb.filters);
          if (!alvoItens.length) return { data: null, error: null };
          var podeAtualizarItem = alvoItens.every(function (i) { return podeVerArea(categoriaArea(i.category_id)); });
          if (!podeAtualizarItem) return { data: null, error: err('new row violates row-level security policy for table items') };
          alvoItens.forEach(function (i) {
            var real = db.items.filter(function (x) { return x.id === i.id; })[0];
            Object.assign(real, qb.payload);
          });
          fireRealtime('items');
          return { data: null, error: null };
        }
        if (table === 'categories') {
          if (!isAdmin()) return { data: null, error: err('new row violates row-level security policy for table categories') };
          var alvoCats = aplicaFiltros(linhasBase('categories'), qb.filters);
          alvoCats.forEach(function (c) {
            var real = db.categories.filter(function (x) { return x.id === c.id; })[0];
            Object.assign(real, qb.payload);
          });
          fireRealtime('categories');
          return { data: null, error: null };
        }
        if (table === 'settings') {
          if (!isAdmin()) return { data: null, error: err('new row violates row-level security policy for table settings') };
          Object.assign(db.settings, qb.payload);
          fireRealtime('settings');
          return { data: null, error: null };
        }
        if (table === 'profiles') {
          var alvoPerfis = aplicaFiltros(linhasBase('profiles'), qb.filters);
          if (!alvoPerfis.length) return { data: null, error: null };
          for (var pi = 0; pi < alvoPerfis.length; pi++) {
            var alvo = alvoPerfis[pi];
            var souEu = alvo.id === session.user.id;
            var mudaRoleOuArea = ['role','area','approved','id','created_at'].some(function(k){return k in qb.payload&&qb.payload[k]!==alvo[k]});
            if (!isAdmin() && !(souEu && !mudaRoleOuArea)) {
              return { data: null, error: err('new row violates row-level security policy for table profiles') };
            }
            // Proteção do último admin (equivalente ao trigger proteger_ultimo_admin).
            var novo=Object.assign({},alvo,qb.payload);
            if(!novo.approved&&novo.role==='admin')return {data:null,error:err('Perfil pendente não pode ser administrador')};
            var viraNaoAdmin = alvo.approved && alvo.role === 'admin' && (!novo.approved||novo.role!=='admin');
            if (viraNaoAdmin && contarAdmins() <= 1) {
              return { data: null, error: err('não é possível remover ou rebaixar o único administrador') };
            }
          }
          alvoPerfis.forEach(function (p) {
            var real = db.profiles.filter(function (x) { return x.id === p.id; })[0];
            Object.assign(real, qb.payload);
          });
          fireRealtime('profiles');
          return { data: null, error: null };
        }
        return { data: null, error: err('update não suportado neste mock para ' + table) };
      }

      if (qb.op === 'delete') {
        if (table === 'items') {
          if (!isAdmin()) return { data: null, error: err('new row violates row-level security policy for table items') };
          var idsRemItens = aplicaFiltros(linhasBase('items'), qb.filters).map(function (i) { return i.id; });
          db.items = db.items.filter(function (i) { return idsRemItens.indexOf(i.id) === -1; });
          fireRealtime('items');
          return { data: null, error: null };
        }
        if (table === 'categories') {
          if (!isAdmin()) return { data: null, error: err('new row violates row-level security policy for table categories') };
          var idsRemCats = aplicaFiltros(linhasBase('categories'), qb.filters).map(function (c) { return c.id; });
          db.categories = db.categories.filter(function (c) { return idsRemCats.indexOf(c.id) === -1; });
          fireRealtime('categories');
          return { data: null, error: null };
        }
        if (table === 'units') {
          if (!isAdmin()) return { data: null, error: err('new row violates row-level security policy for table units') };
          var idsRemUns = aplicaFiltros(linhasBase('units'), qb.filters).map(function (u) { return u.id; });
          db.units = db.units.filter(function (u) { return idsRemUns.indexOf(u.id) === -1; });
          fireRealtime('units');
          return { data: null, error: null };
        }
        if (table === 'profiles') {
          var idsRemPerfis = aplicaFiltros(linhasBase('profiles'), qb.filters).map(function (p) { return p.id; });
          if (!isAdmin()) return { data: null, error: err('new row violates row-level security policy for table profiles') };
          var restamAdmins = db.profiles.filter(function (p) { return idsRemPerfis.indexOf(p.id) === -1 && p.role === 'admin'; }).length;
          var tinhaAdminEntreRemovidos = db.profiles.some(function (p) { return idsRemPerfis.indexOf(p.id) !== -1 && p.role === 'admin'; });
          if (tinhaAdminEntreRemovidos && restamAdmins < 1) {
            return { data: null, error: err('não é possível remover ou rebaixar o único administrador') };
          }
          db.profiles = db.profiles.filter(function (p) { return idsRemPerfis.indexOf(p.id) === -1; });
          fireRealtime('profiles');
          return { data: null, error: null };
        }
        if (table === 'planilha_merenda_mapa') {
          if (!isAdmin()) return { data: null, error: err('new row violates row-level security policy for table planilha_merenda_mapa') };
          var idsRemMapaPl = aplicaFiltros(linhasBase('planilha_merenda_mapa'), qb.filters).map(function (m) { return m.id; });
          db.planilha_merenda_mapa = db.planilha_merenda_mapa.filter(function (m) { return idsRemMapaPl.indexOf(m.id) === -1; });
          return { data: null, error: null };
        }
        return { data: null, error: err('delete não suportado neste mock para ' + table) };
      }

      return { data: null, error: err('operação desconhecida') };
    }

    // ---- RPCs (equivalentes às funções SECURITY DEFINER do schema.sql) ----
    function rpcRegistrarMovimento(args) {
      if (!session) return { data: null, error: err('não autenticado') };
      if (args.p_tipo !== 'entrada' && args.p_tipo !== 'saida') return { data: null, error: err('tipo de movimento inválido') };
      if (!Number.isFinite(Number(args.p_qty)) || !(Number(args.p_qty) > 0)) return { data: null, error: err('quantidade precisa ser finita e maior que zero') };
      if (!isApproved()) return { data: null, error: err('Perfil sem acesso') };
      var item = db.items.filter(function (i) { return i.id === args.p_item_id; })[0];
      if (!item) return { data: null, error: err('item não encontrado') };
      var area = categoriaArea(item.category_id);
      if (!podeVerArea(area)) return { data: null, error: err('sem permissão para esta área') };
      var perfil = myProfile();
      if(args.p_unidade !== item.unit) return {data:null,error:err('Unidade diferente da cadastrada')};
      var delta = args.p_tipo === 'entrada' ? Number(args.p_qty) : -Number(args.p_qty);
      var novaQty = Number(item.qty) + delta;
      if(novaQty<0) return {data:null,error:err('Estoque insuficiente. Saldo disponível: '+item.qty+' '+item.unit+'.')};
      if(!Number.isFinite(novaQty)) return {data:null,error:err('Saldo resultante inválido')};
      item.qty = novaQty;
      item.ajustado_por = perfil ? perfil.name : null;
      item.ajustado_em = nowIso();
      var mov = {
        id: uid(), item_id: item.id, type: args.p_tipo, qty: Number(args.p_qty), unidade: item.unit,
        item_nome_historico:item.name,item_area_historico:area,
        who_id: session.user.id, who_name: perfil ? perfil.name : '', fornecedor: args.p_fornecedor || '',
        motivo: args.p_motivo || '', nota: args.p_nota || '', at: nowIso(), estornado: false,
        estornado_por: null, estornado_por_nome: null, estornado_em: null,
      };
      db.movements.push(mov);
      fireRealtime('items'); fireRealtime('movements');
      return { data: clone(mov), error: null };
    }
    function rpcConfirmarPendencia(args){
      if(!isApproved()||args.p_actor_id!==session.user.id)return {data:null,error:err('Perfil sem acesso à pendência')};
      var payload=clone(args);delete payload.p_cancelar;
      var existente=db.recibos_movimento.find(x=>x.actor===session.user.id&&x.id===args.p_operacao_id);
      if(existente){
        if(JSON.stringify(existente.payload)!==JSON.stringify(payload))return {data:null,error:err('Identificador já utilizado com dados diferentes')};
        return {data:clone(existente.recibo),error:null};
      }
      var recibo={operacao_id:args.p_operacao_id,status:'cancelado',movimento_id:null};
      if(!args.p_cancelar){
        var p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit'}).formatToParts(new Date());
        if(args.p_competencia!==p.find(x=>x.type==='year').value+'-'+p.find(x=>x.type==='month').value)return {data:null,error:err('Competência encerrada')};
        var r=rpcRegistrarMovimento(args);if(r.error)return r;
        recibo.status='aplicado';recibo.movimento_id=r.data.id;
      }
      db.recibos_movimento.push({actor:session.user.id,id:args.p_operacao_id,payload:payload,recibo:clone(recibo)});
      return {data:recibo,error:null};
    }
    function rpcImportarNota(args){
      if(!isAdmin())return {data:null,error:err('Somente administrador aprovado pode importar nota fiscal')};
      var n=args.p_nota||{}, linhas=args.p_itens, chave=String(n.chave||'').replace(/[ .-]/g,'');
      if(!/^\d{44}$/.test(chave))return {data:null,error:err('Chave fiscal inválida')};
      var soma=0,peso=2;for(var i=42;i>=0;i--){soma+=Number(chave[i])*peso;peso=peso===9?2:peso+1}
      var dv=11-soma%11;if(dv>=10)dv=0;
      if(dv!==Number(chave[43])||String(n.fornecedor_cnpj)!==chave.slice(6,20)||String(n.numero).padStart(9,'0')!==chave.slice(25,34))return {data:null,error:err('Identificação fiscal inválida')};
      var existente=db.notas_fiscais_importadas.find(function(x){return x.chave===chave||x.chave.slice(6,34)===chave.slice(6,34)});
      if(existente)return {data:{duplicada:true,nota_id:existente.id,chave:existente.chave,itens:clone(existente.resultado)},error:null};
      if(!Array.isArray(linhas)||!linhas.length||linhas.length>500)return {data:null,error:err('Itens inválidos')};
      var antes=clone(db),resultado=[],codigos=[];
      try{
        linhas.forEach(function(l){
          var qtd=Number(l.quantidade_total),qtdNF=Number(l.quantidade_nf);
          if(!Number.isFinite(qtd)||qtd<=0||!Number.isFinite(qtdNF)||qtdNF<=0||!l.unidade)throw Error('Quantidade ou unidade inválida');
          if(l.cod_prod&&codigos.includes(l.cod_prod))throw Error('Código repetido');
          if(l.cod_prod)codigos.push(l.cod_prod);
          var item=db.items.find(function(i){return i.id===l.item_id});
          if(l.item_id&&!item)throw Error('Produto vinculado não encontrado');
          if(!item){
            if(!l.nome||!db.categories.some(function(c){return c.id===l.category_id})||!Number.isFinite(Number(l.minimo))||Number(l.minimo)<0)throw Error('Cadastro inválido');
            if(db.items.some(function(i){return i.category_id===l.category_id&&i.name.trim().toLowerCase()===l.nome.trim().toLowerCase()}))throw Error('Produto já cadastrado');
            item={id:uid(),name:l.nome.trim(),category_id:l.category_id,unit:l.unidade,qty:0,min:Number(l.minimo),criado_por:myProfile().name,criado_em:nowIso()};
            db.items.push(item);db.audit_log.push({id:uid(),tipo:'produto',descricao:'Produto cadastrado via NF: '+item.name,actor_id:session.user.id,em:nowIso()});
          }
          var r=rpcRegistrarMovimento({p_item_id:item.id,p_tipo:'entrada',p_qty:qtd,p_unidade:l.unidade,p_fornecedor:n.fornecedor_nome,p_nota:'NF-e chave '+chave});
          if(r.error)throw Error(r.error.message);
          if(l.cod_prod){
            var mapa=db.fornecedor_produtos.find(function(x){return x.fornecedor_cnpj===n.fornecedor_cnpj&&x.cod_prod_nf===l.cod_prod});
            if(!mapa){mapa={id:uid(),fornecedor_cnpj:n.fornecedor_cnpj,cod_prod_nf:l.cod_prod};db.fornecedor_produtos.push(mapa)}
            Object.assign(mapa,{fornecedor_nome:n.fornecedor_nome,item_id:item.id,item_nome:item.name,descricao_nf:l.descricao_nf,unidade_nf:l.unidade_nf,unidades_por_embalagem:qtd/qtdNF});
          }
          resultado.push({item_id:item.id,movimento_id:r.data.id,nome:item.name,quantidade:qtd,unidade:item.unit,cod_prod:l.cod_prod});
        });
        var nota={id:uid(),chave:chave,resultado:resultado};db.notas_fiscais_importadas.push(nota);
        db.audit_log.push({id:uid(),tipo:'produto',descricao:'NF importada: '+chave,actor_id:session.user.id,em:nowIso()});
        return {data:{duplicada:false,nota_id:nota.id,chave:chave,itens:clone(resultado)},error:null};
      }catch(e){Object.keys(antes).forEach(function(k){db[k]=antes[k]});return {data:null,error:err(e.message)}}
    }
    function rpcEstornarMovimento(args) {
      if (!session) return { data: null, error: err('não autenticado') };
      var mov = db.movements.filter(function (m) { return m.id === args.p_mov_id; })[0];
      if (!mov) return { data: null, error: err('movimentação não encontrada') };
      if (mov.estornado) return { data: null, error: err('movimentação já foi estornada') };
      var area = movimentoArea(mov);
      if (!podeVerArea(area)) return { data: null, error: err('sem permissão para esta área') };
      var item = db.items.filter(function (i) { return i.id === mov.item_id; })[0];
      if (!isApproved()) return {data:null,error:err('Perfil sem acesso')};
      if (!item) return {data:null,error:err('Não é possível estornar: produto removido')};
      if (mov.sincronizado_planilha_em) return {data:null,error:err('Movimentação já sincronizada com Excel; solicite conciliação administrativa')};
      if (mov.unidade!==item.unit) return {data:null,error:err('Unidade do produto mudou desde a movimentação')};
      var deltaInverso = mov.type === 'entrada' ? -Number(mov.qty) : Number(mov.qty);
      var novaQty=Number(item.qty)+deltaInverso;
      if(novaQty<0) return {data:null,error:err('Estoque insuficiente para estornar a entrada')};
      if(!Number.isFinite(novaQty)) return {data:null,error:err('Saldo resultante inválido')};
      var perfil = myProfile();
      item.qty=novaQty;item.ajustado_por=perfil.name;item.ajustado_em=nowIso();
      mov.estornado = true;
      mov.estornado_por = session.user.id;
      mov.estornado_por_nome = perfil ? perfil.name : '';
      mov.estornado_em = nowIso();
      fireRealtime('items'); fireRealtime('movements');
      return { data: clone(mov), error: null };
    }
    function rpcMarcarMovimentosSincronizados(args) {
      return { data: null, error: err('Sincronização deve ser confirmada pelo servidor; acesso direto não permitido ao administrador') };
    }
    function rpcConsultarMovimentos(args){
      if(!isApproved())return {data:[],error:null};
      var filtro=args.p_filtro||'todos',limite=Math.min(250,Math.max(1,Number(args.p_limite)||250));
      var rows=checarSelectRLS('movements',db.movements).filter(function(m){
        if(filtro==='ativos'&&m.arquivado_em)return false;
        if(filtro==='arquivados'&&!m.arquivado_em)return false;
        if(!['ativos','arquivados','todos'].includes(filtro))return false;
        if(args.p_antes_at&&args.p_antes_id)return m.at<args.p_antes_at||(m.at===args.p_antes_at&&m.id<args.p_antes_id);
        return !args.p_antes_at&&!args.p_antes_id;
      }).sort(function(a,b){return a.at===b.at?(a.id<b.id?1:a.id>b.id?-1:0):(a.at<b.at?1:-1)});
      return {data:clone(rows.slice(0,limite)),error:null};
    }
    function rpcResumoArquivamento(){
      if(!isAdmin())return {data:{pendentes:0,arquivadas:0},error:null};
      var limite=new Date();limite.setMonth(limite.getMonth()-(db.settings.arquivo_meses||12));
      return {data:{pendentes:db.movements.filter(m=>!m.arquivado_em&&new Date(m.at)<limite).length,arquivadas:db.movements.filter(m=>!!m.arquivado_em).length},error:null};
    }
    function rpcArquivarMovimentosAntigos() {
      if (!session) return { data: null, error: err('não autenticado') };
      if (!isAdmin()) return { data: null, error: err('apenas administradores podem arquivar movimentações') };
      var meses = db.settings.arquivo_meses || 12;
      var limite = new Date();
      limite.setMonth(limite.getMonth() - meses);
      var total=0;
      db.movements.forEach(function(m){
        if(!m.arquivado_em&&new Date(m.at)<limite){
          var item=db.items.find(i=>i.id===m.item_id);
          if(item){m.item_nome_historico=m.item_nome_historico||item.name;m.item_area_historico=m.item_area_historico||itemArea(item.id);}
          m.arquivado_em=nowIso();m.arquivado_por=session.user.id;total++;
        }
      });
      if (total > 0) {
        db.audit_log.push({
          id: uid(), tipo: 'arquivamento',
          descricao: total + ' movimentação(ões) com mais de ' + meses + ' meses foram arquivadas.',
          actor_id: session.user.id, em: nowIso(),
        });
      }
      fireRealtime('movements');
      return { data: total, error: null };
    }

    // ---- objeto cliente exposto como window.__DESPENSA_TEST_CLIENT__ ----
    var client = {
      _db: db, // exposto só para inspeção nos testes
      from: function (table) { return new QueryBuilder(table); },
      rpc: function (name, args) {
        args = args || {};
        var res,antes=snapshotAuditoria(),ator=myProfile()?clone(myProfile()):null;
        if(name==='consultar_auditoria')res=rpcConsultarAuditoria(args);
        else if (name === 'importar_nota_fiscal') res = rpcImportarNota(args);
        else if (name === 'registrar_movimento') res = rpcRegistrarMovimento(args);
        else if (name === 'confirmar_movimento_pendente') res = rpcConfirmarPendencia(args);
        else if (name === 'estornar_movimento') res = rpcEstornarMovimento(args);
        else if (name === 'consultar_movimentos') res = rpcConsultarMovimentos(args);
        else if (name === 'resumo_arquivamento') res = rpcResumoArquivamento();
        else if (name === 'arquivar_movimentos_antigos') res = rpcArquivarMovimentosAntigos();
        else if (name === 'marcar_movimentos_sincronizados') res = rpcMarcarMovimentosSincronizados(args);
        else res = { data: null, error: err('função rpc desconhecida: ' + name) };
        if(!res.error&&!['consultar_auditoria','consultar_movimentos','resumo_arquivamento'].includes(name))registrarDiferencas(antes,ator);
        return { then: function (resolve) { resolve(res); } };
      },
      channel: function (name) {
        var ch = { name: name, callbacks: {} };
        var api = {
          on: function (event, filter, cb) {
            var table = filter && filter.table;
            ch.callbacks[table] = ch.callbacks[table] || [];
            ch.callbacks[table].push(cb);
            return api;
          },
          subscribe: function () { channels.push(ch); return api; },
        };
        return api;
      },
      removeChannel: function (ch) {
        channels = channels.filter(function (c) { return c !== ch; });
      },
      functions: {
        // Simula sb.functions.invoke('nome-da-funcao', { body }). Configure
        // a resposta via seed.functionMocks = { 'ler-nf': {data:{...}} } ou
        // client.__setFunctionMock('ler-nf', function(body){ return {...}; }).
        invoke: function (name, opts) {
          if (!session || !isApproved()) return Promise.resolve({ data: null, error: err('Cadastro pendente ou não autenticado') });
          var handler = functionMocks[name];
          if (handler === undefined) {
            return Promise.resolve({ data: null, error: err('função "' + name + '" não tem resposta simulada configurada neste teste (seed.functionMocks)') });
          }
          var body = opts && opts.body;
          var resultado = (typeof handler === 'function') ? handler(body) : handler;
          return Promise.resolve(resultado);
        },
      },
      auth: {
        signInWithPassword: function (creds) {
          var user = db.users.filter(function (u) { return u.email === creds.email; })[0];
          if (!user || user.password !== creds.password) {
            return Promise.resolve({ data: { session: null, user: null }, error: err('Invalid login credentials') });
          }
          session = { access_token: 'mock-token-' + user.id, user: { id: user.id, email: user.email, user_metadata: user.user_metadata } };
          fireAuthChange('SIGNED_IN');
          return Promise.resolve({ data: { session: clone(session), user: clone(session.user) }, error: null });
        },
        signUp: function (opts) {
          var jaExiste = db.users.some(function (u) { return u.email === opts.email; });
          if (jaExiste) return Promise.resolve({ data: { session: null, user: null }, error: err('User already registered') });
          if (!opts.password || opts.password.length < 6) {
            return Promise.resolve({ data: { session: null, user: null }, error: err('Password should be at least 6 characters') });
          }
          var novoUser = { id: uid(), email: opts.email, password: opts.password, user_metadata: (opts.options && opts.options.data) || {} };
          db.users.push(novoUser);
          var antes=snapshotAuditoria();provisionarPerfil(novoUser);registrarDiferencas(antes,null);
          session = { access_token: 'mock-token-' + novoUser.id, user: { id: novoUser.id, email: novoUser.email, user_metadata: novoUser.user_metadata } };
          fireAuthChange('SIGNED_IN');
          return Promise.resolve({ data: { session: clone(session), user: clone(session.user) }, error: null });
        },
        signOut: function () {
          session = null;
          fireAuthChange('SIGNED_OUT');
          return Promise.resolve({ error: null });
        },
        getSession: function () {
          return Promise.resolve({ data: { session: session ? clone(session) : null }, error: null });
        },
        onAuthStateChange: function (cb) {
          authListeners.push(cb);
          return { data: { subscription: { unsubscribe: function () { authListeners = authListeners.filter(function (l) { return l !== cb; }); } } } };
        },
        resetPasswordForEmail: function (email, opts) {
          // Igual ao Supabase de verdade: não revela se o e-mail existe ou
          // não (a tela sempre mostra a mesma mensagem genérica).
          return Promise.resolve({ data: {}, error: null });
        },
        updateUser: function (attrs) {
          if (!session) return Promise.resolve({ data: null, error: err('Auth session missing!') });
          var user = db.users.filter(function (u) { return u.id === session.user.id; })[0];
          if (!user) return Promise.resolve({ data: null, error: err('Auth session missing!') });
          if (attrs && 'password' in attrs) {
            if (!attrs.password || attrs.password.length < 6) {
              return Promise.resolve({ data: null, error: err('Password should be at least 6 characters') });
            }
            user.password = attrs.password;
          }
          return Promise.resolve({ data: { user: clone(session.user), session: clone(session) }, error: null });
        },
      },
    };
    // Gatilho só de teste (não existe no supabase-js de verdade): simula o
    // que acontece quando a pessoa clica no link de recuperação de senha do
    // e-mail — ela chega de volta no app já autenticada temporariamente, e
    // o evento PASSWORD_RECOVERY dispara (é isso que index.html escuta pra
    // mostrar a tela de "criar nova senha").
    client.__setFunctionMock = function (name, handler) { functionMocks[name] = handler; };
    client.__dispararRecuperacaoSenha = function (email) {
      var user = db.users.filter(function (u) { return u.email === email; })[0];
      if (!user) return false;
      session = { access_token: 'mock-recovery-token-' + user.id, user: { id: user.id, email: user.email, user_metadata: user.user_metadata } };
      fireAuthChange('PASSWORD_RECOVERY');
      return true;
    };
    return client;
  }

  window.__criarMockSupabase__ = criarMockSupabase;
})();
