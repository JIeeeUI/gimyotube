const {loadRules,normalize}=require('./src/tag-pipeline');
const excluded=new Set(loadRules().excluded_channels.map(c=>normalize(c.channel)));
const entries = [
 ['돌비공포라디오','UC9aUIOFL_OeARVA6MtBTZAQ'],
 ['썸머썸머','썸머썸머'],['기묘한 밤','기묘한 밤'],
 ['공포라디오0.4MHz 쌈무이','UCsIlEiZosJUAtSfNADFiJSg'],
 ['이정푼','UCzYORdWbWWh5keq2YrXQxLg'],['윤시원','UCBXWqgmDszukzW-Tbd-Ur_w'],
 ['P.H여우','UCmdBA1aN06wlUl29x0MYf5w'],['철멍뭉','UCh9Hs6LCnksZbSs2SqSdfqg'],
 ['강여름','UCxhRaP7gMELgT8Xkzf065Tw'],['홍시네마 𝘏𝘰𝘯𝘨𝘊𝘪𝘯𝘦𝘮𝘢','UCtwxuughKbSAV0e4bnz4ORg'],
 ['백룸 한글자막','UCXXLrghvZaTO1lP3xu6cyEA'],['Cryptid Lab','UC62KCCkKkefIuOXCY_0Y-LQ'],
 ['림툰_limtoon','UC5IRvBJPLTMF4-FhyVmbBbQ'],['여우괴담','UCnbBXCT66uOndisRXu8TeLA'],
 ['으스스괴담극장','UCCQ6GOMXHQuubh7E1aV6WQw'],['수탉','UCw-JzmPsjRcbzJLncr4pIIA'],
 ['김왼팔','UCPI40-XQA9-GBGj2k8PPqfg'],['딱봐도','UCW9tJihvs6ela9zdduwaqPg'],
 ['종이필름','@Jongie_film'],['선오고등학교','@seono_official'],
 ['그것이 알고 싶다','@sbstruth'],['궁금한이야기 Y','@sbswhystory'],
 ['스케줄','@SCHZUL'],['시니컬','@cynicalism'],['슈말코','@sumalco'],
 ['알론 공포 라디오','@알론공포라디오'],
].map(([name,input])=>({name,input,...(name==='썸머썸머'?{excludedPlaylistId:'PL4Q4wmoD74BmzIi5Y3sekgRwHzlwzwRAu'}:{})}));
module.exports=entries.filter(c=>!excluded.has(normalize(c.name)));
// Retain retired inputs only to recognize pre-removal collection signatures.
Object.defineProperty(module.exports,'retiredInputs',{value:entries.filter(c=>excluded.has(normalize(c.name))).map(c=>c.input)});
