const { createHash } = require('node:crypto');
const { kstDate } = require('./db');
const { HttpError } = require('./http');
const DAY=864e5;
function relatedComment(text) {
  const chars=[...text], compact=[...text.replace(/\s/g,'')];
  // Cheap checks first: the URL regex is slow on long YouTube comments.
  if(chars.length<8 || chars.length>200 || !/[\p{L}\p{N}]/u.test(text)) return false;
  const hasUrl=/(?:[a-z][a-z\d+.-]*:\/\/|www\.|\b[a-z\d][a-z\d.-]*\.(?:com|net|org|kr|io|tv|me|gg)\b)/i.test(text);
  if(hasUrl) return false;
  const counts=new Map();for(const c of compact)counts.set(c,(counts.get(c)||0)+1);
  if([...counts.values()].some(n=>n/compact.length>=0.6))return false;
  return !/^(.{1,10})\1{2,}$/u.test(compact.join(''));
}
function createPicks({ db, feed, now = Date.now }) {
  const dateNow=()=>kstDate(new Date(Number(now())));
  function fixed(date,hard) {
    let row=db.prepare('SELECT * FROM daily_pair_sets WHERE date=? AND hard=?').get(date,Number(hard));
    if(row){
      const ids=JSON.parse(row.video_ids);
      const hidden=id=>Boolean(db.prepare('SELECT 1 FROM hidden_videos WHERE video_id=? AND hidden=1').get(id));
      if(!ids.some(hidden))return row;
      // Votes are stored per video/date, shared across modes. Any vote for either slot freezes the pair.
      if(ids.some(id=>db.prepare('SELECT 1 FROM picks WHERE date=? AND video_id=? LIMIT 1').get(date,id)))return row;
      const hash=id=>createHash('sha256').update(`${date}:${Number(hard)}:${id}`).digest('hex');
      const replacements=feed.feedFor({userId:null,limit:100,hard,noShorts:true}).videos.map(v=>v.id)
        .filter(id=>!ids.includes(id)).sort((a,b)=>hash(a).localeCompare(hash(b))||a.localeCompare(b));
      if(replacements.length<ids.filter(hidden).length)return row;
      const next=ids.map(id=>hidden(id)?replacements.shift():id);
      db.prepare('UPDATE daily_pair_sets SET video_ids=? WHERE date=? AND hard=?').run(JSON.stringify(next),date,Number(hard));
      return {...row,video_ids:JSON.stringify(next)};
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      row=db.prepare('SELECT * FROM daily_pair_sets WHERE date=? AND hard=?').get(date,Number(hard));
      if(!row){
        const candidates=feed.feedFor({userId:null,limit:100,hard,noShorts:true}).videos;
        if(candidates.length>=2){
          const hash=id=>createHash('sha256').update(`${date}:${Number(hard)}:${id}`).digest('hex');
          const ids=candidates.map(v=>v.id).sort((a,b)=>hash(a).localeCompare(hash(b))||a.localeCompare(b)).slice(0,2);
          db.prepare('INSERT INTO daily_pair_sets(date,hard,video_ids) VALUES(?,?,?)').run(date,Number(hard),JSON.stringify(ids));
          row=db.prepare('SELECT * FROM daily_pair_sets WHERE date=? AND hard=?').get(date,Number(hard));
        }
      }
      db.exec('COMMIT');return row;
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  function pairFor(row){
    if(!row)return null;
    const pair=JSON.parse(row.video_ids).map(id=>feed.videoById(id)?.video??null);
    return pair.some(v=>!v||!feed.discoveryEligible(v)||(!row.hard&&!feed.offVisible(v)))?null:pair;
  }
  function isCandidate(videoId){
    return db.prepare('SELECT * FROM daily_pair_sets WHERE date=?').all(dateNow()).some(row=>pairFor(row)?.some(v=>v.id===videoId));
  }
  function youtubeFor(id){
    return db.prepare('SELECT id,text,time_links FROM yt_comments WHERE video_id=? AND fetched_at>=? ORDER BY like_count DESC,id').all(id,new Date(Number(now())-30*DAY).toISOString()).flatMap(c=>{
      let links;try{links=JSON.parse(c.time_links);}catch{links=[];}
      links=Array.isArray(links)?links.filter(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0):[];
      return relatedComment(c.text)&&links.length<5?[{id:c.id,text:c.text,timeLinks:links}]:[];
    }).slice(0,3);
  }
  function today({userId=null,hard=true}={}){
    const date=dateNow(),pair=pairFor(fixed(date,hard));
    const myPick=userId===null?null:db.prepare('SELECT video_id FROM picks WHERE user_id=? AND date=?').get(userId,date)?.video_id??null;
    const result={date,pair,picks:{},myPick,featured:{},youtube:{}};
    if(!pair)return result;
    for(const {id} of pair){
      result.picks[id]=db.prepare('SELECT count(*) n FROM picks WHERE date=? AND video_id=?').get(date,id).n;
      result.featured[id]=db.prepare(`SELECT c.id,c.text,c.created_at,
        (SELECT count(*) FROM comment_recs WHERE comment_id=c.id) AS n,
        EXISTS(SELECT 1 FROM comment_recs WHERE comment_id=c.id AND user_id=?) AS mine
        FROM gimyo_comments c WHERE video_id=? AND hidden=0 ORDER BY n DESC,created_at DESC,id DESC LIMIT 3`).all(userId,id)
        .map(c=>({id:c.id,text:c.text,recommendCount:c.n,createdAt:c.created_at,iRecommended:Boolean(c.mine)}));
      result.youtube[id]=youtubeFor(id);
    }
    return result;
  }
  function pick(userId,videoId){
    if(!Number.isInteger(userId)||!db.prepare('SELECT id FROM users WHERE id=?').get(userId))throw new HttpError(401,'login_required');
    if(!isCandidate(videoId))throw new HttpError(400,'not_candidate');
    const date=dateNow();
    try{db.prepare('INSERT INTO picks(user_id,date,video_id,created_at) VALUES(?,?,?,?)').run(userId,date,videoId,new Date(Number(now())).toISOString());}
    catch(error){if([1555,2067].includes(error.errcode))throw new HttpError(409,'already_picked');throw error;}
    const row=db.prepare('SELECT * FROM daily_pair_sets WHERE date=? ORDER BY hard').all(date).find(r=>JSON.parse(r.video_ids).includes(videoId));
    const current=today({userId,hard:Boolean(row.hard)});return {picks:current.picks,myPick:current.myPick};
  }
  return {today,pick,isCandidate};
}
module.exports={createPicks,relatedComment};
