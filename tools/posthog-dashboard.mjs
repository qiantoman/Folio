// Owner-only setup utility. Never imported by Folio or its distribution builds.
import {pathToFileURL} from 'node:url';

const hosts={us:'https://us.posthog.com',eu:'https://eu.posthog.com'};
const tag='folio-usage-v1';
const midnight="toStartOfDay(toTimeZone(now(), 'UTC'))";
const recent=`timestamp >= ${midnight} - interval 6 day AND timestamp <= now()`;
const day="formatDateTime(toTimeZone(timestamp, 'UTC'), '%Y-%m-%d')";
const count=event=>`countIf(event = 'folio_${event}')`;
const outcome=type=>`countIf(properties.outcome = '${type}')`;
const success=`round(100.0 * ${outcome('success')} / nullIf(count(), 0), 1)`;
const selection=events=>`event IN (${events.map(e=>"'folio_"+e+"'").join(', ')})`;
const usage=['opt_in','active_day','active_week','first_success'];
function totals(events){
  return `SELECT ${events.map(e=>count(e)+' AS '+e).join(',\n       ')}
FROM events WHERE ${recent} AND ${selection(events)}`;
}
function tile(key,title,description,query){
  return {name:'Folio · '+title,description,tags:[tag+'-'+key],
    query:{kind:'DataVisualizationNode',source:{kind:'HogQLQuery',query}}};
}

export function plan(){
  const dashboard={name:'Folio · 使用情况',tags:[tag],
    description:'近 7 个 UTC 日，含今天。按匿名事件计数。同一安装每天、每自然周各记一次首次活跃。第 7 日回访另按已结束的日期计算。'};
  const insights=[
    tile('overview','参与统计与首次成功','同意收集、活跃日、自然周首次活跃、首次成功的事件总数。跨日或跨周相加会重复计算同一安装。',totals(usage)),
    tile('daily','每日活跃','按 UTC 日期列出有活动的日子。自然周从星期一开始。',
      `SELECT ${day} AS utc_day, ${count('active_day')} AS active_day,
       ${count('active_week')} AS active_week, ${count('opt_in')} AS opt_in,
       ${count('first_success')} AS first_success
FROM events WHERE ${recent} AND ${selection(usage)}
GROUP BY utc_day ORDER BY utc_day DESC`),
    tile('generation','生成次数与成功率','成功率为成功次数除以全部已结束请求，包括失败和取消。没有请求时留空。',
      `SELECT count() AS generation, ${outcome('success')} AS successes,
       ${outcome('failure')} AS failures, ${outcome('cancelled')} AS cancelled,
       ${success} AS success_pct
FROM events WHERE ${recent} AND event = 'folio_generation'`),
    tile('skills','各 Skill 使用情况','按类别统计生成次数与成功率。自定义 Skill 合并显示为 custom。项目地图单独统计。',
      `SELECT properties.skill AS skill_name, count() AS generation, ${success} AS success_pct
FROM events WHERE ${recent} AND event = 'folio_generation'
GROUP BY skill_name ORDER BY generation DESC`),
    tile('sessions','活跃分钟与会话','期间累计活跃分钟除以期间开始的会话数。跨日会话可能影响比值。',
      `SELECT ${count('active_minute')} AS active_minutes, ${count('session')} AS sessions,
       round(${count('active_minute')} / nullIf(${count('session')}, 0), 2) AS minutes_per_session
FROM events WHERE ${recent} AND ${selection(['active_minute','session'])}`),
    // Today is D. The seven most recent complete D7s are D-7 ... D-1.
    // Their opt-in dates are D-14 ... D-8. Grouping both events preserves zero returns.
    tile('day7','第 7 日回访 · 已满 7 天的队列','按同意统计的 UTC 日期分组。分母是当日同意数，分子是恰好第 7 日回访数。仅显示第 7 日已结束的最近 7 个日期。',
      `SELECT if(event = 'folio_opt_in', ${day}, properties.cohort) AS joined_utc,
       ${count('opt_in')} AS opt_ins, ${count('day_7')} AS returned,
       round(100.0 * ${count('day_7')} / nullIf(${count('opt_in')}, 0), 1) AS day7_pct
FROM events
WHERE (event = 'folio_opt_in' AND timestamp >= ${midnight} - interval 14 day
       AND timestamp < ${midnight} - interval 7 day)
   OR (event = 'folio_day_7' AND timestamp >= ${midnight} - interval 7 day
       AND timestamp < ${midnight}
       AND properties.cohort = formatDateTime(toTimeZone(timestamp, 'UTC') - interval 7 day, '%Y-%m-%d'))
GROUP BY joined_utc HAVING countIf(event = 'folio_opt_in') > 0 ORDER BY joined_utc DESC`),
    tile('map','项目地图','打开项目地图的次数，不计入模型生成。',totals(['map'])),
    tile('demo','应用内示例','课件和代码示例的打开次数，不计入模型生成。',totals(['demo_lecture','demo_project'])),
    tile('site','官网访问与点击','浏览、课件示例、代码示例和下载点击次数。点击下载并不代表完成安装。',totals(['site_view','site_lecture','site_project','site_download']))
  ];
  return {dashboard,insights};
}

function requireValue(ok,message='PostHog 返回了意外数据，已停止。'){
  if(!ok)throw new Error(message);
}
const validId=id=>Number.isSafeInteger(id)&&id>0;

function api(env,http){
  const {FOLIO_POSTHOG_REGION:region,FOLIO_POSTHOG_PROJECT_ID:project,POSTHOG_PERSONAL_API_KEY:key}=env;
  requireValue(Object.hasOwn(hosts,region),'请设置 FOLIO_POSTHOG_REGION 为 us 或 eu。');
  requireValue(/^[1-9]\d*$/.test(project)&&validId(Number(project)),'请设置数字 FOLIO_POSTHOG_PROJECT_ID。');
  requireValue(/^phx_[a-zA-Z0-9_-]{16,256}$/.test(key),'请通过环境变量 POSTHOG_PERSONAL_API_KEY 提供个人密钥。');
  const host=hosts[region];
  async function request(path,data){
    let response;
    try{
      response=await http(`${host}/api/projects/${project}/${path}`,{
        method:data?'POST':'GET',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000),
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
        body:data?JSON.stringify(data):undefined
      });
    }catch{throw new Error('连接 PostHog 失败。请检查网络及区域后重试。');}
    // API errors, redirects and response bodies can contain sensitive data.
    if(!response.ok){
      const code=Number.isInteger(response.status)?response.status:'unknown';
      throw new Error(`PostHog HTTP ${code}。请检查区域、项目、权限和配额后重试。`);
    }
    try{return await response.json();}catch{throw new Error('PostHog 响应格式异常。');}
  }
  async function list(path){
    const items=[];
    for(let i=0;i<100;i++){
      // Never forward credentials to a URL from a pagination response.
      const page=await request(`${path}/?limit=100&offset=${items.length}&include_dashboards=true`);
      requireValue(Array.isArray(page?.results)&&Object.hasOwn(page,'next'));
      items.push(...page.results);
      if(page.next===null)return items.filter(item=>!item.deleted);
      requireValue(page.results.length>0);
    }
    throw new Error('项目过大，未能完整检查重名项。请使用独立项目。');
  }
  return {list,request,url:id=>`${host}/project/${project}/dashboard/${id}`};
}

// Never modify an existing object, even when its title matches our template.
function match(items,spec){
  const matches=items.filter(item=>item.name===spec.name||item.tags?.includes(spec.tags[0]));
  if(!matches.length)return null;
  const [item]=matches;
  requireValue(matches.length===1&&validId(item.id)&&item.tags?.includes(spec.tags[0]),
    '存在重名或重复的看板或图表。请检查名称和 Folio 标签后重试。');
  return item;
}

export async function run(args=[],env=process.env,http=fetch){
  requireValue(args.length===0||(args.length===1&&['--dry-run','--apply'].includes(args[0])),
    '用法：node tools/posthog-dashboard.mjs [--dry-run | --apply]');
  const {dashboard,insights}=plan();
  if(args[0]!=='--apply')return {dryRun:true,dashboard,insights};
  const {list,request,url}=api(env,http);
  const board=match(await list('dashboards'),dashboard);
  const charts=await list('insights');
  const missing=insights.filter(spec=>{
    const existing=match(charts,spec);
    if(!existing)return true;
    requireValue(board&&existing.dashboards?.length===1&&existing.dashboards[0]===board.id&&
      existing.query?.source?.query===spec.query.source.query,'已有图表关联或查询发生变化，已停止，未覆盖。');
    return false;
  });
  const target=board||await request('dashboards/',dashboard);
  requireValue(validId(target?.id)&&target.is_shared===false,'未能确认看板已关闭公开分享，已停止。');
  for(const spec of missing){
    const result=await request('insights/?include_dashboards=true',{...spec,dashboards:[target.id]});
    requireValue(validId(result?.id)&&result.dashboards?.includes(target.id),'无法确认图表已添加到看板，请在项目内检查。');
  }
  return {dashboard:url(target.id),created:missing.length,kept:insights.length-missing.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(await run(process.argv.slice(2)),null,2));}
  catch(error){console.error(error.message);process.exitCode=1;}
}
