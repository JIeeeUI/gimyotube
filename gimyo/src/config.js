const path = require('node:path');
const defaults = require('../default-channels');
const root = path.resolve(__dirname, '../..');
const split = value => String(value ?? '').split(',').map(s => s.trim()).filter(Boolean);
function allowedHosts(value) {
  if(value===undefined || value==='')return [];
  if(typeof value!=='string')throw new Error('공개 호스트 설정이 올바르지 않습니다.');
  const hosts=value.split(',');
  if(hosts.some(host=>host.length>253 || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/.test(host) || /\s/.test(host)))throw new Error('공개 호스트 설정이 올바르지 않습니다.');
  return [...new Set(hosts)];
}

function loadConfig(env = process.env) {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('포트 설정이 올바르지 않습니다.');
  const youtubeKey = env.YOUTUBE_API_KEY?.trim() || null;
  const tunnelMode = env.TUNNEL_MODE === '1';
  const publicHosts=allowedHosts(env.ALLOWED_HOSTS);
  const googleClientId=env.GOOGLE_CLIENT_ID?.trim() || null;
  if(publicHosts.length && (env.DEV_LOGIN==='1' || !googleClientId))throw new Error('공개 모드는 구글 로그인을 설정하고 시험용 로그인을 꺼야 합니다.');
  return {
    port, host: '127.0.0.1', youtubeKey, allowedHosts:publicHosts,
    googleClientId,
    adminEmails: split(env.ADMIN_EMAILS).map(email => email.toLowerCase()),
    devLogin: !tunnelMode && env.DEV_LOGIN === '1',
    tunnelMode,
    adminPublic: env.ADMIN_PUBLIC === '1',
    naverClientId: env.NAVER_CLIENT_ID?.trim() || null,
    naverClientSecret: env.NAVER_CLIENT_SECRET?.trim() || null,
    naverAdminIds: split(env.NAVER_ADMIN_IDS),
    fixture: env.FIXTURE === '1' || !youtubeKey,
    dbPath: env.DB_PATH || path.join(root, 'data/gimyo.db'),
    webDir: path.join(root, 'gimyo-web'),
    defaultChannels: split(env.DEFAULT_CHANNELS).length ? split(env.DEFAULT_CHANNELS) : defaults.map(c=>c.input),
    defaultChannelNames: Object.fromEntries(defaults.map(c=>[c.input,c.name])),
  };
}
module.exports = { loadConfig };
