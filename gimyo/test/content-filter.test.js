const {test}=require('node:test');const assert=require('node:assert/strict');
const {openDb}=require('../src/db');const {createFeed}=require('../src/feed');const {createPicks}=require('../src/picks');const {createUserData}=require('../src/userdata');
test('S-C clear everyday titles are excluded, horror wins and ambiguous cooking/travel stay visible',()=>{
 const {classifyContent}=require('../src/content-filter');
 const words=['맛집','바이럴맛집','레시피','홈메이드','쇼핑','하울','카페','운동','다이어트','메이크업','코디','룩북','언박싱','마인크래프트','minecraft','GTA','발로란트','오버워치','롤체','피파','vlog'];
 for(const word of words){assert.equal(classifyContent({title:word}),'non_horror',word);assert.equal(classifyContent({title:`귀신 ${word}`}),word==='vlog'?'non_horror':'horror',word);}
 assert.equal(classifyContent({title:'눈 뜨고 코베이는 뉴욕시 크리스마스 시즌 브라이언트 파크 마켓 바이럴맛집들 가보기+홈메이드 펌프킨파이 만들기'}),'non_horror');
 for(const title of ['살아있는 새끼 쥐를 먹는 요리','2005년 8월, 가족 계곡 여행 기록'])assert.equal(classifyContent({title}),'unknown');
});
test('H1 horror overrides everyday and game titles except V1 vlog, including NFKC and case',()=>{
 const {classifyContent}=require('../src/content-filter');
 const signals='공포 괴담 심령 백룸 좀비 귀신 저주 유령 소름 살인 폐가 흉가 폐교 폐병원 오싹 으스스 무서 섬뜩 악령 퇴마 무당 영안 오컬트 도시전설 실종 납치 미스터리 미스테리 고스트 괴물 ghost haunted scary creepy cryptid creepypasta horror backrooms zombies GHOST ScArY ＨＡＵＮＴＥＤ'.split(' ');
 for(const signal of signals) for(const ordinary of ['일상','브이로그','먹방','배그','롤']) {
  const title=`${signal} ${ordinary}`;assert.equal(classifyContent({title}),ordinary==='브이로그'?'non_horror':'horror',title);
 }
 for(const title of ['무서운 일상','저주받은 배그 맵'])assert.equal(classifyContent({title}),'horror',title);
 assert.equal(classifyContent({title:'귀신이 나오는 브이로그'}),'non_horror');
 for(const title of ['실화 브이로그','오늘의 일상','ＰＵＢＧ gameplay'])assert.equal(classifyContent({title}),'non_horror',title);
 for(const title of ['실화','오늘의 영상','ghostwriter'])assert.equal(classifyContent({title}),'unknown',title);
});
test('H1 four observed exclusions remain excluded despite generic horror tags',()=>{
 const {classifyContent}=require('../src/content-filter');
 for(const title of ['한국방문 브이로그🇰🇷역이민 온다면 살고싶은 동네, 먹고싶었던 한국음식 잔뜩 먹고 올리브영 털기+어려운 코리안 결혼식 하객룩','광기의 뉴욕 거리 vlog','배그 한국맵에만 존재하는 방탄차를 아시나요ㄷㄷ..? 미쳤습니다','연예인 정혁님이 배그 제자가 되었습니다.. 알고보니 내 후배?'])assert.equal(classifyContent({title,tags:['공포','공포게임']}),'non_horror',title);
});
test('non-horror titles are excluded before limits regardless of generic horror tags; originals remain accessible',t=>{
 const db=openDb(':memory:');t.after(()=>db.close());const now=()=>Date.parse('2026-12-03');
 const add=(id,title)=>db.prepare('INSERT INTO videos(id,title,channel_id,channel_name,duration_sec,published_at,fetched_at,made_for_kids,embeddable,tags) VALUES(?,?,\'default\',\'default\',60,?,?,0,1,?)').run(id,title,new Date(now()).toISOString(),new Date(now()).toISOString(),JSON.stringify(['수탉','공포','공포게임']));
 for(let i=0;i<105;i++)add('bad'+String(i).padStart(4,'0'),'배그 실황');
 const keep=['배신이 일상인 멤버들과 좀비 게임','공포 브이로그','롤러코스터','오늘은 이것','괴담 먹방'];keep.forEach((title,i)=>add('keep00'+i,title));
 const feed=createFeed({db,defaultChannels:['default'],now,fixture:false});
 for(const opts of [{},{limit:100},{shuffle:true,seed:'one'},{tag:'공포'}])assert.equal(feed.feedFor(opts).videos.length,4);
 assert.equal(feed.videoById('bad0000').video.title,'배그 실황');
 db.exec("INSERT INTO users(id,email) VALUES(1,'test@test.test');INSERT INTO bookmarks(user_id,video_id) VALUES(1,'bad0000')");
 const data=createUserData({db,feed,config:{defaultChannels:['default']}});assert.equal(data.state(1).bookmarks[0].video.id,'bad0000');
 const picks=createPicks({db,feed,now});const pair=picks.today({}).pair;assert.ok(pair.every(v=>v.id.startsWith('keep')));
 picks.pick(1,pair[0].id);const frozen=db.prepare('SELECT * FROM daily_pair_sets').get();
 db.prepare('UPDATE videos SET title=? WHERE id=?').run('일상 브이로그',pair[0].id);
 assert.equal(picks.today({}).pair,null);assert.deepEqual(db.prepare('SELECT * FROM daily_pair_sets').get(),frozen);assert.equal(db.prepare('SELECT count(*) n FROM picks').get().n,1);
 assert.equal(db.prepare('SELECT count(*) n FROM videos').get().n,110);
});
test('conservative classifier retains unknown and horror overrides, ignores promotional metadata',()=>{
 const {classifyContent}=require('../src/content-filter');
 for(const title of ['일상','오늘 브이로그','먹방','배그','배틀그라운드','롤 랭크','LOL ranked','리그 오브 레전드'])assert.equal(classifyContent({title,tags:['공포'],description:'공포게임 전문 채널 구독해주세요'}),'non_horror',title);
 for(const title of ['공포 먹방','백룸 일상','배신이 일상인 멤버들과 좀비 게임'])assert.equal(classifyContent({title}),'horror',title);
 assert.equal(classifyContent({title:'심령 브이로그'}),'non_horror');
 for(const title of ['롤러코스터','트롤 이야기','오늘의 영상',''])assert.equal(classifyContent({title,description:'매일 공포게임과 배그 방송',tags:['공포게임']}),'unknown',title);
});
test('default roster replaces only the two requested channels',()=>{
 const entries=require('../default-channels');assert.equal(entries.length,26);
 assert.equal(entries[15].input,'UCw-JzmPsjRcbzJLncr4pIIA');assert.equal(entries[16].input,'UCPI40-XQA9-GBGj2k8PPqfg');
});
