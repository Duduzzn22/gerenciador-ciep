/* ---------------------------------------------------------------------
   CONSTANTES E FUNÇÕES PURAS DE FORMATAÇÃO (iguais ao app anterior)
--------------------------------------------------------------------- */
var ICONS = {
  box: '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7.5 12 3l9 4.5M3 7.5v9L12 21m-9-4.5L12 12m9-4.5v9L12 21m9-4.5L12 12m0 0V3"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m0 0 4-4m-4 4-4-4M4 19.5h16"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V9m0 0 4 4m-4-4-4 4M4 4.5h16"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  report: '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3.5h7l3 3V20a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 6 20V5A1.5 1.5 0 0 1 7.5 3.5Z"/><path d="M14 3.5V7h3.5M9 11h6M9 15h6M9 18h3"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.5" r="3.3"/><path d="M4.5 20c1.4-4 4-6 7.5-6s6.1 2 7.5 6"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2.6"/><path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l1.9-1.4-2-3.4-2.2.8a7.6 7.6 0 0 0-2.6-1.5L14 2.5h-4l-.5 2.5a7.6 7.6 0 0 0-2.6 1.5l-2.2-.8-2 3.4L4.6 10.5a7.6 7.6 0 0 0 0 3L2.7 14.9l2 3.4 2.2-.8a7.6 7.6 0 0 0 2.6 1.5l.5 2.5h4l.5-2.5a7.6 7.6 0 0 0 2.6-1.5l2.2.8 2-3.4z"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.9" stroke-linecap="round"><path d="M5 5l14 14M19 5 5 19"/></svg>'
};
var UNITS_PADRAO = ['kg','L','un','pacote','cx','garrafa'];
var REASONS_SAIDA = ['Preparo de refeição','Vencimento/Descarte','Perda ou quebra','Outro motivo'];

function escHtml(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function fmtQty(n){ var v = Math.round(n*100)/100; return v.toLocaleString('pt-BR', {maximumFractionDigits:2}); }
function round2(n){ return Math.round(n*100)/100; }
function normalizar(s){ return String(s==null?'':s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
function statusOf(item){ if(item.qty <= 0) return 'critico'; if(item.qty <= item.min) return 'baixo'; return 'ok'; }
function statusLabel(s){ return s==='critico' ? 'Em falta' : (s==='baixo' ? 'Estoque baixo' : 'Estoque ok'); }
function areaLabel(a){ return a==='ambas' ? 'Cozinha e Limpeza' : (a==='limpeza' ? 'Limpeza' : 'Cozinha'); }
function fmtDateTime(iso){ var d = new Date(iso); return d.toLocaleDateString('pt-BR') + ' às ' + d.toLocaleTimeString('pt-BR', {hour:'2-digit', minute:'2-digit'}); }
function fmtTime(iso){ return new Date(iso).toLocaleTimeString('pt-BR', {hour:'2-digit', minute:'2-digit'}); }
function fmtWeekdayDate(iso){
  var d = new Date(iso);
  var wd = d.toLocaleDateString('pt-BR', {weekday:'long'});
  wd = wd.charAt(0).toUpperCase() + wd.slice(1);
  return wd + ' · ' + d.toLocaleDateString('pt-BR', {day:'2-digit', month:'2-digit', year:'numeric'});
}
function dayKey(iso){ var d = new Date(iso); function pad(n){ return n<10 ? '0'+n : ''+n; } return d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate()); }
function monthKey(iso){ var d = new Date(iso); function pad(n){ return n<10 ? '0'+n : ''+n; } return d.getFullYear() + '-' + pad(d.getMonth()+1); }
var NOMES_MES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];

function categoriasEstado(state){ return (state && state.categorias) || []; }
function nomeCategoria(c){ return (c && typeof c === 'object') ? c.nome : c; }
function catOrderIndex(state, cat){
  var cats = categoriasEstado(state);
  for(var i=0;i<cats.length;i++){ if(nomeCategoria(cats[i])===cat) return i; }
  return 9999;
}
function areaDaCategoria(state, nomeCat){
  var cats = categoriasEstado(state);
  for(var i=0;i<cats.length;i++){ if(nomeCategoria(cats[i])===nomeCat) return cats[i].area || 'cozinha'; }
  return 'cozinha';
}
function categoriaVisivel(state, cat, ui){
  var area = areaAtual(state, ui);
  if(area==='todos') return true;
  return areaDaCategoria(state, cat) === area;
}
function unidadesEstado(state){
  var us = (state && state.unidades) || [];
  return us.length ? us : UNITS_PADRAO.map(function(nome){ return {nome:nome}; });
}
function nomeUnidade(u){ return (u && typeof u === 'object') ? u.nome : u; }

