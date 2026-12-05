import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../api/client';
import { getUserRole } from '../../config/userRoles';
import Loader from '../Loader/Loader';
import styles from './RouteSalesPage.module.css';

type Agent = { id: string; name: string; departments: string[] };
type Point = { agent_key: string; agent_name: string; store_code: string; store_name: string; locality_name: string | null; day: string; is_seasonal: boolean; weeks: number[] };
type Report = { agents: Agent[]; groups: string[]; selectedAgent: string; currentWeek: string; rows: Point[] };
const days = ['ПН','ВТ','СР','ЧТ','ПТ','СБ','НД'];
const difference = (n:number) => (n>0?'+':'')+money(n);
const money = (n: number) => n.toLocaleString('uk-UA', { maximumFractionDigits: 2, minimumFractionDigits: 0 });
const avg = (p: Point) => p.weeks.slice(0,10).reduce((a,b)=>a+b,0)/10;
const active = (p: Point) => p.weeks.slice(0,10).filter(v=>v>0).length;
const total = (rows: Point[], i: number) => rows.reduce((a,p)=>a+(p.weeks[i]??0),0);
const labelsFor = (monday: string) => Array.from({length:11},(_,i)=>{
  const d = new Date(monday+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+(i-10)*7);
  const thursday = new Date(d); thursday.setUTCDate(d.getUTCDate()+3);
  const yearStart = Date.UTC(thursday.getUTCFullYear(),0,1);
  return 'W'+String(Math.ceil(((thursday.getTime()-yearStart)/86400000+1)/7)).padStart(2,'0');
});

export default function RouteSalesPage({email}:{email:string}) {
  const role=getUserRole(email);
  const selectDepartment=role==='admin'||role==='manager';
  const selectAgent=selectDepartment||role==='supervisor';
  const [department,setDepartment]=useState('');
  const [agent,setAgent]=useState('');
  const [group,setGroup]=useState('');
  const [selectedLocalities,setSelectedLocalities]=useState<ReadonlySet<string>>(()=>new Set());
  const [search,setSearch]=useState('');
  const [day,setDay]=useState('');
  const [seasonal,setSeasonal]=useState(false);
  const [zero,setZero]=useState(false);
  const [decline,setDecline]=useState(false);
  const [view,setView]=useState<'auto'|'table'|'cards'>('auto');
  const [historyOpen,setHistoryOpen]=useState(false);
  const [metric,setMetric]=useState<'uah'|'kg'>('uah');
  const unit=metric==='kg'?'кг':'грн';
  const [exporting,setExporting]=useState(false);
  const [exportError,setExportError]=useState('');
  const report=useQuery({
    queryKey:['laska-route-sales',email,department,agent,group,metric],
    queryFn:({signal})=>apiGet<Report>('/api/laska/route-sales',{
      authenticated:true,signal,query:{department:selectDepartment?department||undefined:undefined,agent:selectAgent?agent||undefined:undefined,group:group||undefined,metric}
    }),retry:false,staleTime:60_000
  });
  const data=report.data;
  const rows=useMemo(()=>data?.rows??[],[data]);
  const agents=data?.agents??[];
  const departments=[...new Set(agents.flatMap(a=>a.departments).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'uk'));
  const availableAgents=agents.filter(a=>!department||a.departments.includes(department));
  const localities=[...new Set(rows.map(r=>r.locality_name??'').filter(Boolean))].sort((a,b)=>a.localeCompare(b,'uk'));
  const labels=data?labelsFor(data.currentWeek):[];
  const visible=rows.filter(r=>(seasonal||!r.is_seasonal)&&(!day||r.day===day)&&(!selectedLocalities.size||selectedLocalities.has(r.locality_name??''))&&(!zero||r.weeks[10]<=0)&&(!decline||r.weeks[9]<avg(r))&&search.trim().toLocaleLowerCase('uk-UA').split(/\s+/).every(q=>[r.store_name,r.store_code,r.locality_name].join(' ').toLocaleLowerCase('uk-UA').includes(q)));
  const unique=new Set(visible.map(r=>r.agent_key+':'+r.store_code)).size;
  const totals=Array.from({length:11},(_,i)=>total(visible,i));
  const average=totals.slice(0,10).reduce((a,b)=>a+b,0)/10;
  const changeAgent=(value:string)=>{setAgent(value);setSelectedLocalities(new Set());};
  const toggleLocality=(name:string,checked:boolean)=>setSelectedLocalities(previous=>{
    const next=new Set(previous);
    if(checked)next.add(name);
    else next.delete(name);
    return next;
  });
  async function exportExcel(){
    if(!data||!visible.length)return;
    setExporting(true);setExportError('');
    try{
      const {Workbook}=await import('exceljs');
      const wb=new Workbook();
      const ws=wb.addWorksheet((agents.find(a=>a.id===data.selectedAgent)?.name??'Маршрути').slice(0,31),{views:[{state:'frozen',xSplit:3,ySplit:3}]});
      ws.addRow(['Продажі по маршрутах, '+unit]);
      ws.addRow(['Група: '+(group||'Усі')+' | Поточний тиждень незавершений']);
      ws.addRow(['День тижня','Торгова точка','Населений пункт',...labels.slice(0,10),'Сер.',labels[10],'+/−','Акт.']);
      ws.mergeCells('A1:Q1');ws.mergeCells('A2:Q2');
      ws.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'},size:15};
      ws.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF217346'}};
      ws.getRow(3).font={bold:true,color:{argb:'FFFFFFFF'}};
      ws.getRow(3).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF217346'}};
      for(const p of visible){
        const r=ws.addRow([p.day,p.store_name,p.locality_name??'',...p.weeks.slice(0,10),avg(p),p.weeks[10],p.weeks[10]-avg(p),active(p)]);
        for(let i=4;i<=16;i++)r.getCell(i).numFmt='#,##0.00';
        for(let i=4;i<=13;i++)if(r.getCell(i).value===0)r.getCell(i).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFFBE3E3'}};
        if(p.is_seasonal)for(let i=1;i<=3;i++)r.getCell(i).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFFFF0B3'}};
        r.getCell(15).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFDCEAFF'}};
      }
      const end=ws.rowCount;
      ws.autoFilter={from:{row:3,column:1},to:{row:end,column:17}};
      const sum=ws.addRow(['','РАЗОМ','','','','','','','','','','','','','','']);
      for(const i of [...Array.from({length:10},(_,j)=>j+4),15]){const c=ws.getColumn(i).letter;sum.getCell(i).value={formula:'SUBTOTAL(109,'+c+'4:'+c+end+')',result:totals[i===15?10:i-4]};sum.getCell(i).numFmt='#,##0.00';}
      sum.getCell(14).value={formula:'AVERAGE(D'+sum.number+':M'+sum.number+')',result:average};
      sum.getCell(16).value={formula:'O'+sum.number+'-N'+sum.number,result:totals[10]-average};
      for(const i of [14,16])sum.getCell(i).numFmt='#,##0.00';
      sum.font={bold:true};sum.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFD5EBD7'}};
      ws.columns.forEach((c,i)=>{c.width=i===1?42:i===2?18:i===0?8:12;});
      ws.properties.outlineProperties={summaryRight:true,summaryBelow:true};
      for(let i=4;i<=13;i++){ws.getColumn(i).outlineLevel=1;ws.getColumn(i).hidden=true;}
      ws.pageSetup={paperSize:9,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:'1:3'};
      const buffer=await wb.xlsx.writeBuffer();
      const url=URL.createObjectURL(new Blob([new Uint8Array(buffer)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      const link=document.createElement('a');link.href=url;link.download='SODA_Продажі_маршрути_'+data.currentWeek+'_'+metric+'.xlsx';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch{setExportError('Не вдалося сформувати Excel. Спробуйте ще раз.');}finally{setExporting(false);}
  }
  return <section className={styles.page}>
    <header className={styles.header}><div><h2>Продажі по маршрутах</h2><p>10 завершених тижнів + поточний · {unit}</p></div><button type="button" disabled={exporting||!visible.length||report.isFetching} onClick={()=>void exportExcel()}>{exporting?'Експорт…':'Завантажити в Excel'}</button></header>
    <details className={styles.filterBox} open><summary>Фільтри</summary><div className={styles.filters}>
      {selectDepartment&&<label>Відділ<select value={department} onChange={e=>{setDepartment(e.target.value);changeAgent('');}}><option value="">Усі відділи</option>{departments.map(d=><option key={d}>{d}</option>)}</select></label>}
      {selectAgent&&<label>Торговий представник<select value={agent||data?.selectedAgent||''} onChange={e=>changeAgent(e.target.value)}>{!availableAgents.length&&<option value="">Немає маршрутів</option>}{availableAgents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
      <details className={styles.localityFilter}>
        <summary>Населений пункт <span>{selectedLocalities.size?('Обрано: '+selectedLocalities.size):'Усі'}</span></summary>
        <div className={styles.localityOptions}>
          <button type="button" disabled={!selectedLocalities.size} onClick={()=>setSelectedLocalities(new Set())}>Скинути вибір</button>
          {!localities.length&&<small>Немає населених пунктів</small>}
          {localities.map(name=><label key={name}><input type="checkbox" checked={selectedLocalities.has(name)} onChange={e=>toggleLocality(name,e.target.checked)}/><span>{name}</span></label>)}
        </div>
      </details>
      <label>Група товарів<select value={group} onChange={e=>setGroup(e.target.value)}><option value="">Усі групи</option>{data?.groups.map(g=><option key={g}>{g}</option>)}</select></label>
      <label>Пошук ТТ<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Назва або код"/></label>
    </div><div className={styles.buttons}>{['',...days.slice(0,5)].map(d=><button type="button" key={d} aria-pressed={day===d} onClick={()=>setDay(d)}>{d||'Усі дні'}</button>)}</div>
    <div className={styles.toggles}>
      <label><input type="checkbox" role="switch" checked={seasonal} onChange={e=>setSeasonal(e.target.checked)}/> Показати сезонних клієнтів</label>
      <label><input type="checkbox" role="switch" checked={zero} onChange={e=>setZero(e.target.checked)}/> Без продажів поточного тижня</label>
      <label title="Останній завершений тиждень нижчий за середнє"><input type="checkbox" role="switch" checked={decline} onChange={e=>setDecline(e.target.checked)}/> Падіння продажів</label>
    </div></details>
    {report.isPending&&<Loader inline label="Завантажуємо продажі…"/>}
    {report.isError&&<div role="alert">{report.error.message} <button type="button" onClick={()=>void report.refetch()}>Повторити</button></div>}
    {exportError&&<p role="alert">{exportError}</p>}
    {data&&<><div className={styles.metrics}>
      <div><small>ТТ у вибірці</small><strong>{unique}</strong><small>{visible.length} маршрутних позицій</small></div>
      <div><small>Середнє за тиждень</small><strong>{money(average)} {unit}</strong></div>
      <div><small>Поточний тиждень</small><strong>{money(totals[10])} {unit}</strong><small>Незавершений</small></div>
    </div>
    <div className={styles.buttons}>{(['uah','kg'] as const).map(m=><button type="button" key={m} aria-pressed={metric===m} onClick={()=>setMetric(m)}>{m==='uah'?'грн':'кг'}</button>)}{(['auto','table','cards'] as const).map(v=><button type="button" key={v} aria-pressed={view===v} onClick={()=>setView(v)}>{{auto:'Авто',table:'Таблиця',cards:'Картки'}[v]}</button>)}<button type="button" aria-expanded={historyOpen} onClick={()=>setHistoryOpen(v=>!v)}>{historyOpen?'− Згорнути історію':'+ Розгорнути історію'}</button></div>
    {!visible.length&&<p>Торгових точок за фільтрами немає.</p>}
    <div className={styles[view]}><div className={styles.tableWrap}><table className={styles.table} data-history-open={historyOpen}><thead><tr><th>День</th><th>Торгова точка</th><th>Населений пункт</th>{historyOpen&&labels.slice(0,10).map(l=><th key={l}>{l}</th>)}<th>Сер.</th><th className={styles.current}>{labels[10]}</th><th title="Поточний мінус середнє за 10 завершених тижнів">+/−</th><th>Акт.</th></tr></thead><tbody>
      {days.map(d=>{const rr=visible.filter(r=>r.day===d);return rr.length>0&&<DayRows key={d} day={d} rows={rr} historyOpen={historyOpen}/>;})}
      </tbody><tfoot><tr><th colSpan={3}>Разом</th>{historyOpen&&totals.slice(0,10).map((v,i)=><th key={i}>{money(v)}</th>)}<th>{money(average)}</th><th className={styles.current}>{money(totals[10])}</th><th className={totals[10]-average>0?styles.positive:totals[10]-average<0?styles.negative:undefined}>{difference(totals[10]-average)}</th><th>—</th></tr></tfoot></table></div>
      <div className={styles.cardsWrap}>{days.map(d=>{const rr=visible.filter(r=>r.day===d);return rr.length>0&&<section key={d}><h3>{d} · {rr.length} ТТ · {money(total(rr,10))} {unit}</h3>{rr.map(p=><details className={styles.point} key={p.agent_key+':'+p.store_code+':'+p.day}><summary><strong>{p.store_name}</strong><small>{p.locality_name||'Без населеного пункту'}{p.is_seasonal?' · Сезонна':''}</small><div className={styles.cardMetrics}><span>Середнє <b>{money(avg(p))}</b></span><span>Поточний <b>{money(p.weeks[10])}</b></span><span>+/− <b className={p.weeks[10]>avg(p)?styles.positive:p.weeks[10]<avg(p)?styles.negative:undefined}>{difference(p.weeks[10]-avg(p))}</b></span><span>{active(p)}/10</span></div><div className={styles.heat}>{p.weeks.map((v,i)=><span key={i} title={labels[i]+': '+money(v)} className={i===10?styles.current:v>0?styles.good:styles.missing}/>)}</div></summary><div className={styles.chart}>{p.weeks.map((v,i)=><div key={i}><small>{money(v)}</small><span className={i===10?styles.current:v>0?styles.good:styles.missing} style={{height:Math.max(3,Math.max(0,v)/Math.max(1,...p.weeks)*64)}}/><small>{labels[i].slice(0,5)}</small></div>)}</div></details>)}</section>;})}</div>
    </div></>}
  </section>;
}
function DayRows({day,rows,historyOpen}:{day:string;rows:Point[];historyOpen:boolean}){
 return <>{rows.map(p=><tr key={p.agent_key+':'+p.store_code+':'+p.day}><td>{day}</td><td className={p.is_seasonal?styles.seasonal:undefined}>{p.store_name}</td><td>{p.locality_name}</td>{historyOpen&&p.weeks.slice(0,10).map((v,i)=><td key={i} className={v===0?styles.missing:undefined}>{money(v)}</td>)}<td>{money(avg(p))}</td><td className={styles.current}>{money(p.weeks[10])}</td><td className={p.weeks[10]>avg(p)?styles.positive:p.weeks[10]<avg(p)?styles.negative:undefined}>{difference(p.weeks[10]-avg(p))}</td><td>{active(p)}/10</td></tr>)}<tr className={styles.subtotal}><th colSpan={3}>Разом {day}</th>{historyOpen&&Array.from({length:10},(_,i)=><td key={i}>{money(total(rows,i))}</td>)}<td>{money(rows.reduce((s,p)=>s+avg(p),0))}</td><td className={styles.current}>{money(total(rows,10))}</td><td className={total(rows,10)>rows.reduce((s,p)=>s+avg(p),0)?styles.positive:total(rows,10)<rows.reduce((s,p)=>s+avg(p),0)?styles.negative:undefined}>{difference(total(rows,10)-rows.reduce((s,p)=>s+avg(p),0))}</td><td>—</td></tr></>;
}
