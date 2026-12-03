// Conservative discovery filter, not a semantic classifier. Repeated channel
// tags and promotional descriptions cannot override a video's title evidence.
// Unknown metadata stays visible. No original metadata is changed or deleted.
function classifyContent({title} = {}) {
  const text = typeof title === 'string' ? title.normalize('NFKC') : '';
  if (/vlog|브이로그/i.test(text)) return 'non_horror';
  if (/공포|괴담|심령|백룸|좀비|귀신|저주|유령|소름|살인|폐가|흉가|폐교|폐병원|오싹|으스스|무서|섬뜩|악령|퇴마|무당|영안|오컬트|도시전설|실종|납치|미스터리|미스테리|고스트|괴물|\b(?:horror|backrooms?|zombies?|ghost|haunted|scary|creepy|cryptid|creepypasta)\b/i.test(text)) return 'horror';
  // Bare cooking/travel terms also occur in horror stories and found-footage titles.
  if (/일상|브이로그|먹방|배그|배틀그라운드|맛집|레시피|홈메이드|쇼핑|하울|카페|운동|다이어트|메이크업|코디|룩북|언박싱|마인크래프트|minecraft|발로란트|오버워치|롤체|피파|리그\s*오브\s*레전드|(?<![\p{L}\p{N}])롤(?![\p{L}\p{N}])|\b(?:pubg|vlog|mukbang|gta)\b|\bLOL\s+(?:ranked|gameplay)\b/iu.test(text)) return 'non_horror';
  return 'unknown';
}
function classifyTone({title='',tags=[]} = {}, channelTone) {
  const normalize = value => String(value).normalize('NFKC').toLowerCase();
  const text=normalize(title);
  if (/괴생명체|섬뜩|귀신|공포|흉가|폐가|폐교|괴물|좀비|백룸|심령|저주|유령|악령|악귀|퇴마|무당|오싹|소름|무서운|호러|고스트|\b(?:ghost|haunted|scary|creepy|cryptid|horror|backrooms?|zombies?)\b/i.test(text)) return 'hard';
  if (typeof tags === 'string') {try {tags=JSON.parse(tags);} catch {tags=[];}}
  const tagTexts=Array.isArray(tags)?tags.filter(tag=>typeof tag==='string').map(tag=>normalize(tag).replace(/\s/g,'')):[];
  if (channelTone!=='soft' && tagTexts.some(tag=>/귀신|흉가|폐가|지박령|악귀|백룸|\bscp\b|아날로그호러|공포/i.test(tag))) return 'hard';
  if ([text.replace(/\s/g,''),...tagTexts].some(value=>/사건|실화|사회|사이비|그것이알고싶다|그알|범죄|미제|살인사건|납치|실종|재판|법정|수사|판결|피해자|가해자|사건사고|논란|사기|학폭|불륜|가정폭력|트루크라임|미스터리|미스테리|괴담|도시전설|기묘한이야기|스토리텔링/.test(value))) return 'soft';
  return 'unknown';
}
function visibleInOff(video,channelTone) {
  if(classifyContent(video)==='non_horror')return false;
  const tone=classifyTone(video,channelTone);
  if(tone==='hard'||channelTone==='hard')return false;
  return tone==='soft'||channelTone!=='mixed';
}
function isHardTagText(tag) {
  return /공포|귀신|흉가|폐가|폐교|괴물|좀비|백룸|심령|저주|유령|악령|악귀|퇴마|무당|오싹|소름|무서운|호러|고스트|괴생명체|섬뜩|지박령|scp|ghost|haunted|scary|creepy|cryptid|horror|zombie/i.test(String(tag??'').normalize('NFKC').replace(/\s/g,''));
}
module.exports = {classifyContent,classifyTone,visibleInOff,isHardTagText};
