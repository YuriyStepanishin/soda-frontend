import {useEffect,useRef,useState} from 'react';

const format = (value: number) => value.toLocaleString('uk-UA',{maximumFractionDigits:2})+' ₴';

/** Animate presentation only. Initial, unavailable and reduced-motion values stay exact. */
export default function AnimatedSales({value,loading}:{value:number|null;loading:boolean}) {
  const [display,setDisplay]=useState(value);
  const current=useRef(value);
  useEffect(()=>{
    const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
    const start=current.current;
    let frame=0;
    const finish=()=>{
      if(frame) cancelAnimationFrame(frame);
      current.current=value;
      setDisplay(value);
    };
    if(loading || value==null || start==null || start===value || motion.matches || document.hidden) {
      finish();
      return;
    }
    const began=performance.now();
    const tick=(now:number)=>{
      const elapsed=Math.min(1,Math.max(0,(now-began)/420));
      if(elapsed>=1){finish();return;}
      const next=start+(value-start)*(1-(1-elapsed)**3);
      current.current=next;
      setDisplay(next);
      frame=requestAnimationFrame(tick);
    };
    const onPreference=()=>{if(motion.matches)finish();};
    const onVisibility=()=>{if(document.hidden)finish();};
    motion.addEventListener('change',onPreference);
    document.addEventListener('visibilitychange',onVisibility);
    frame=requestAnimationFrame(tick);
    return ()=>{
      cancelAnimationFrame(frame);
      motion.removeEventListener('change',onPreference);
      document.removeEventListener('visibilitychange',onVisibility);
    };
  },[value,loading]);
  if(loading)return <strong>…</strong>;
  if(value==null)return <strong>—</strong>;
  return <strong aria-label={format(value)}><span aria-hidden="true">{format(display??value)}</span></strong>;
}
