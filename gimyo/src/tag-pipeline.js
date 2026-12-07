const {isShortVideo}=require('./short-video');
const normalize=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/\s/g,'');
const compiled=new WeakMap();let cached;
function compile(rules){
 if(compiled.has(rules))return compiled.get(rules);
 const fail=()=>{throw new Error('태그 규칙 형식이 올바르지 않습니다.');};
 if(!rules.meta?.version||rules.meta.max_tags_per_card!==3||!Array.isArray(rules.tag_rules)||!rules.channels)fail();
 const tags=new Set(rules.tag_rules.map(r=>r.tag));
 if(tags.size!==rules.tag_rules.length||[...tags].some(t=>typeof t!=='string'||!t))fail();
 const rx=pattern=>{if(typeof pattern!=='string')fail();return new RegExp(pattern,'iu');};
 const matchers=rules.tag_rules.map(r=>{if(!Number.isFinite(r.priority))fail();return {...r,rx:rx(r.pattern)};}).sort((a,b)=>a.priority-b.priority);
 const channels=new Map(Object.entries(rules.channels).map(([name,c])=>{
  if(!Array.isArray(c.default_tags)||c.default_tags.some(t=>!tags.has(t))||!Array.isArray(c.orig_tag_boilerplate_substrings))fail();
  return [normalize(name),{...c,rx:c.title_boilerplate_regex?new RegExp(c.title_boilerplate_regex,'giu'):null}];
 }));
 for(const key of ['off','on'])if(!Array.isArray(rules.hard_mode_config?.[key]?.ui_filter_chips)||rules.hard_mode_config[key].ui_filter_chips.some(t=>!tags.has(t)))fail();
 if(rules.hard_mode_config.off.blocked_tags.some(t=>!tags.has(t)))fail();
 const value={channels,matchers,excluded:new Set(rules.excluded_channels.map(c=>normalize(c.channel))),
  exclude:rules.off_topic_filter.exclude_patterns.map(rx),override:rules.off_topic_filter.horror_override_patterns.map(rx),
  allowed:new Set(rules.hard_mode_config.off.allowed_channels.map(normalize)),blocked:new Set(rules.hard_mode_config.off.blocked_tags)};
 compiled.set(rules,value);return value;
}
function loadRules(){if(!cached){cached=require('../config/tag-rules.json');compile(cached);}return cached;}
function runPipeline(video,rules=loadRules()){
 const c=compile(rules),name=normalize(video.channelName??video.channel_name),channel=c.channels.get(name);
 const title=String(video.title??'').normalize('NFKC');
 const excluded=c.excluded.has(name),hidden=c.exclude.some(r=>r.test(title))&&!c.override.some(r=>r.test(title));
 const cleanTitle=channel?.rx?title.replace(channel.rx,''):title;
 const raw=Array.isArray(video.tags)?video.tags:[];
 const cleanTags=raw.filter(t=>typeof t==='string').map(t=>t.normalize('NFKC')).filter(t=>!channel?.orig_tag_boilerplate_substrings.some(s=>normalize(t).includes(normalize(s))));
 const short=isShortVideo(video);
 const titleMatches=c.matchers.filter(r=>r.tag==='쇼츠'?short:r.rx.test(cleanTitle)).map(r=>r.tag);
 const origMatches=c.matchers.filter(r=>r.tag!=='쇼츠'&&cleanTags.some(t=>r.rx.test(t))).map(r=>r.tag);
 const tags=titleMatches.slice(0,rules.meta.max_tags_per_card),defaults=(channel?.default_tags||[]).filter(tag=>tag!=='쇼츠'||short);
 if(defaults[0]&&!tags.includes(defaults[0])){if(tags.length===3)tags.pop();tags.push(defaults[0]);}
 for(const tag of [...origMatches,...defaults])if(tags.length<3&&!tags.includes(tag))tags.push(tag);
 return {excluded,hidden,tags,hardOnly:!c.allowed.has(name)||tags.some(t=>c.blocked.has(t))};
}
function parseTags(value){try{const tags=JSON.parse(value);return Array.isArray(tags)?tags:[];}catch{return [];}}
function forRow(row){
 const rules=loadRules();
 if(row.rules_version===rules.meta.version&&row.standard_tags!==null&&row.standard_tags!==undefined){
  const tags=parseTags(row.standard_tags),c=compile(rules);
  if(tags.length<=3&&tags.every(t=>rules.tag_rules.some(r=>r.tag===t)))return {excluded:c.excluded.has(normalize(row.channel_name??row.channelName)),hidden:Boolean(row.pipeline_hidden),tags,hardOnly:Boolean(row.hard_only)};
 }
 return runPipeline({...row,durationSec:row.durationSec??row.duration_sec,channelName:row.channel_name??row.channelName,tags:Array.isArray(row.tags)?row.tags:parseTags(row.tags)},rules);
}
module.exports={loadRules,runPipeline,forRow,normalize};
