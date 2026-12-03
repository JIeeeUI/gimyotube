// The separately approved unconditional vlog exclusion remains independent
// of the configurable tag pipeline and its horror overrides.
const isVlog=title=>/vlog|브이로그/i.test(String(title??'').normalize('NFKC'));
module.exports={isVlog};
