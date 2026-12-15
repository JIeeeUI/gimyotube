const {test}=require('node:test');const assert=require('node:assert/strict');
const {relatedComment}=require('../src/picks');
// Reference copy of the pre-T13 implementation (regex first) for result equivalence.
function previous(text) {
  const chars=[...text], compact=[...text.replace(/\s/g,'')];
  const hasUrl=/(?:[a-z][a-z\d+.-]*:\/\/|www\.|\b[a-z\d][a-z\d.-]*\.(?:com|net|org|kr|io|tv|me|gg)\b)/i.test(text);
  if(chars.length<8 || chars.length>200 || hasUrl || !/[\p{L}\p{N}]/u.test(text)) return false;
  const counts=new Map();for(const c of compact)counts.set(c,(counts.get(c)||0)+1);
  if([...counts.values()].some(n=>n/compact.length>=0.6))return false;
  return !/^(.{1,10})\1{2,}$/u.test(compact.join(''));
}
test('T13-5 relatedComment keeps its behavior and boundaries',()=>{
 assert.equal(relatedComment('이 영상 정말 무섭네요 ㅠㅠ'),true);
 assert.equal(relatedComment('a'.repeat(7)),false);
 assert.equal(relatedComment('abcdefgh'),true);
 assert.equal(relatedComment('가나다라마바사아'),true);
 assert.equal(relatedComment('가나다라 '.repeat(50).slice(0,200)),false); // repeated pattern
 const varied=n=>Array.from({length:n},(_,i)=>String.fromCharCode(0xAC00+(i*37)%400)).join('');
 for(const [n,expected] of [[7,false],[8,true],[200,true],[201,false]])assert.equal(relatedComment(varied(n)),expected,String(n));
 assert.equal(relatedComment('visit www.example.com now'),false);
 assert.equal(relatedComment('!!!!!!!!!!'),false);
});
test('T13-5 oversized comments are rejected without running the URL regex',()=>{
 for(const text of ['a'.repeat(10000),('a.'.repeat(5000)),'a-'.repeat(5000)+'!']){
  const start=performance.now();assert.equal(relatedComment(text),false);
  assert.ok(performance.now()-start<5,'took '+(performance.now()-start)+'ms');
 }
});
test('T13-5 result equals the previous implementation for random inputs',()=>{
 const parts=['a','b','가','나','1','.','-',' ','com','www.','://','http','x.kr','\n','ㅋ','!'];
 let seed=12345;const rnd=()=>(seed=(seed*1103515245+12345)&0x7fffffff)/0x7fffffff;
 for(let i=0;i<3000;i++){
  const n=Math.floor(rnd()*(i%10===0?260:40));let text='';
  for(let j=0;j<n;j++)text+=parts[Math.floor(rnd()*parts.length)];
  assert.equal(relatedComment(text),previous(text),JSON.stringify(text));
 }
});
