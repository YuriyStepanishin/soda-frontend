export type SalesGroup = {group:string;amount:number};
type GroupRep = {salesGroups?: SalesGroup[]|null;turnover:number|null};

const palette: Record<string,string> = {
  'Морозиво та лід':'#58795e','Напівфабрикати':'#d6a14a','Риба та морепродукти':'#aa6b91',
  'Бакалія та напої':'#507fa5','Овочі та фрукти':'#6a9d9b','М’ясо та птиця':'#cd7763',
  'Хлібобулочні товари (заморозка)':'#8580aa','Кондитерські вироби':'#9b885a',
  'Молочні продукти':'#a6b86c','Непродовольчі товари':'#b2b3aa',
};
export function summarizeDashboardGroups(reps:GroupRep[], turnover:number|null) {
  if(!reps.length || turnover===null || !Number.isFinite(turnover)) return null;
  const totals=new Map<string,number>();
  for(const rep of reps){
    if(!Array.isArray(rep.salesGroups)||rep.turnover===null||!Number.isFinite(rep.turnover))return null;
    let sum=0;
    for(const row of rep.salesGroups){
      if(!row || typeof row.group!=='string'||typeof row.amount!=='number'||!Number.isFinite(row.amount))return null;
      const name=row.group.trim()==='Ignore'?'Без групи':row.group.trim()||'Без групи';
      totals.set(name,(totals.get(name)??0)+row.amount);sum+=row.amount;
    }
    // Do not present an incomplete group snapshot as a full chart.
    if(Math.abs(sum-rep.turnover)>0.02)return null;
  }
  const groups=[...totals.entries()].filter(([,amount])=>amount!==0).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'uk'));
  const positiveTotal=groups.reduce((sum,[,amount])=>sum+Math.max(0,amount),0);
  if(Math.abs(groups.reduce((sum,[,amount])=>sum+amount,0)-turnover)>Math.max(.02,.02*reps.length))return null;
  return {positiveTotal,hasReturns:groups.some(([,amount])=>amount<0),groups:groups.map(([group,amount])=>({group,amount,color:palette[group]??'#8b8d86',share:positiveTotal>0&&amount>0?amount/positiveTotal*100:0}))};
}
