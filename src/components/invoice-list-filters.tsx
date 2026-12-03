"use client";
import {useDeferredValue,useState,type ReactNode} from 'react';
import {Search,X} from 'lucide-react';
const groups=[{key:'all',label:'Todas',statuses:[]},{key:'authorized',label:'Autorizadas',statuses:['authorized']},{key:'running',label:'Em andamento',statuses:['queued','preparing','sending','reconciling']},{key:'attention',label:'Precisa de atenção',statuses:['blocked','uncertain','rejected','intervention']}];
export function InvoiceListFilters({rows,header}:{rows:{id:string;name:string;status:string;competence:string;node:ReactNode}[];header:ReactNode}){
 const [query,setQuery]=useState(''),[selected,setSelected]=useState('all');
 const normalized=useDeferredValue(query.trim().toLocaleLowerCase('pt-BR'));
 const statuses=groups.find(g=>g.key===selected)!.statuses;
 const filtered=rows.filter(row=>(!statuses.length||statuses.includes(row.status))&&`${row.name} ${row.competence} ${row.competence.split("-").reverse().join("/")}`.toLocaleLowerCase('pt-BR').includes(normalized));
 return <section className="invoice-browser" aria-label="Conferir notas desta página">
  <div className="invoice-filter-tabs" aria-label="Filtrar situação">{groups.map(group=><button key={group.key} type="button" aria-pressed={selected===group.key} onClick={()=>setSelected(group.key)}>{group.label}<span>{rows.filter(row=>!group.statuses.length||group.statuses.includes(row.status)).length}</span></button>)}</div>
  <div className="invoice-search-row"><label className="invoice-search"><Search size={16} aria-hidden="true"/><span className="sr-only">Buscar nas notas desta página</span><input type="search" placeholder="Buscar tomador ou competência nesta página" value={query} onChange={event=>setQuery(event.target.value)}/></label>{(query||selected!=='all')&&<button type="button" className="text-link" onClick={()=>{setQuery('');setSelected('all');}}><X size={14} aria-hidden="true"/>Limpar filtros</button>}<span className="field-hint">{filtered.length} de {rows.length} notas nesta página</span></div>
  <div className="fiscal-operation-list">{header}{rows.map(row=><div key={row.id} hidden={!filtered.includes(row)}>{row.node}</div>)}{!filtered.length&&<p className="invoice-filter-empty" role="status">Nenhuma nota corresponde aos filtros desta página.</p>}</div>
 </section>;
}
