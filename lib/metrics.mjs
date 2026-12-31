// No SDK, identifiers across events, IP enrichment, replay, text fields or offline queue.
import {randomUUID} from 'node:crypto';
import config from './analytics-config.json' with {type:'json'};
import pkg from '../package.json' with {type:'json'};
import {check} from './state.mjs';

const dayMs=86400000;
const hosts={us:'https://us.i.posthog.com/i/v0/e/',eu:'https://eu.i.posthog.com/i/v0/e/'};
const utc=day=>new Date(day*dayMs).toISOString().slice(0,10);
const skills=new Set(['summary','translate','explain','route','trace','custom']);
const deckModes=new Set(['summary','review','visual','quiz']);
export function skillCategory(input){
  if(input.action==='slides'&&deckModes.has(input.study))return 'slides_'+input.study;
  if(!skills.has(input.action))return null;
  if(input.kind==='github'&&input.action==='explain')return 'project';
  return input.action;
}

export function metrics(store,http,{
  token=process.env.FOLIO_POSTHOG_PROJECT_TOKEN||config.projectToken,
  region=process.env.FOLIO_POSTHOG_REGION||config.region,now=Date.now
}={}){
  const enabled=Object.hasOwn(hosts,region)&&typeof token==='string'&&/^phc_[A-Za-z0-9_-]{16,120}$/.test(token);
  let state={},session=false,lastMinute=0,epoch=0;
  try{state=store.read('metrics',{})||{};}catch{/* corrupt preferences deny processing */}
  const pending=new Set();
  const allowed=()=>enabled&&state.consent===true;
  const status=()=>({available:enabled,allowed:allowed(),answered:typeof state.consent==='boolean',region:enabled?region:null});
  function emit(event,properties={}){
    if(!allowed()||pending.size>=16)return;
    const ctl=new AbortController();
    pending.add(ctl);
    const body=JSON.stringify({api_key:token,event:'folio_'+event,distinct_id:randomUUID(),properties:{
      $process_person_profile:false,$geoip_disable:true,$ip:null,version:pkg.version,...properties
    }});
    void (async()=>{
      try{
        const response=await http(hosts[region],{method:'POST',headers:{'Content-Type':'application/json'},
          credentials:'omit',redirect:'error',signal:AbortSignal.any([ctl.signal,AbortSignal.timeout(4000)]),body});
        await response.body?.cancel();
      }catch{/* drop failures; reading always works offline */}
      finally{pending.delete(ctl);}
    })();
  }
  function stop(){epoch++;for(const ctl of pending)ctl.abort();session=false;lastMinute=0;}
  function update(fields){state=store.write('metrics',{...state,...fields});}
  // Compute daily and calendar-week counts on device. Never upload the local state.
  function visit(){
    if(!allowed())return;
    const d=Math.floor(now()/dayMs),week=Math.floor((d+3)/7);
    if(state.lastDay!==d){
      const first=!Number.isInteger(state.firstDay),newWeek=state.week!==week;
      const joined=first?d:state.firstDay;
      try{update({firstDay:joined,lastDay:d,week});}catch{return;}
      if(first)emit('opt_in');
      emit('active_day');
      if(newWeek)emit('active_week');
      if(d-joined===7)emit('day_7',{cohort:utc(joined)});
    }
    if(!session){session=true;lastMinute=now();emit('session');}
  }
  function consent(value){
    check(typeof value==='boolean'&&(!value||enabled),'统计服务未配置，已保持关闭。');
    if(!value){
      stop();state={consent:false};store.write('metrics',state);
    }else{
      if(!allowed()){state=store.write('metrics',{consent:true});epoch++;}
      visit();
    }
    return status();
  }
  function local(event){
    if(!allowed())return;
    if(event==='minute'){
      if(!session||now()-lastMinute<55000)return;
      lastMinute=now();visit();emit('active_minute');return;
    }
    if(['demo_lecture','demo_project','map'].includes(event)){visit();emit(event);}
  }
  function startRun(input){
    const skill=skillCategory(input);
    if(!allowed()||!skill)return ()=>{};
    visit();
    const begun=epoch,started=now();
    let done=false;
    return outcome=>{
      if(done||begun!==epoch||!allowed()||!['success','failure','cancelled'].includes(outcome))return;
      done=true;
      visit();
      const elapsed=Math.max(0,now()-started);
      emit('generation',{skill,outcome,latency:elapsed<5000?'under_5s':elapsed<30000?'5_to_30s':'30s_plus'});
      if(outcome==='success'&&!state.activated){
        try{update({activated:true});emit('first_success');}catch{}
      }
    };
  }
  return {visit,consent,local,startRun,status,stop};
}
