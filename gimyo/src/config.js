const path = require('node:path');
const defaults = require('../default-channels');
const root = path.resolve(__dirname, '../..');
const split = value => String(value ?? '').split(',').map(s => s.trim()).filter(Boolean);

function loadConfig(env = process.env) {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('포트 설정이 올바르지 않습니다.');
  const youtubeKey = env.YOUTUBE_API_KEY?.trim() || null;
  const tags = [...new Set(String(env.FEATURED_TAGS ?? '').split(',')
    .filter(s => !/[\x00-\x1f\x7f-\x9f]/.test(s))
    .map(s => s.replace(/^[#\s]+/, '').trim())
    .filter(s => [...s].length >= 1 && [...s].length <= 30))].slice(0,12);
  return {
    port, host: '127.0.0.1', youtubeKey,
    featuredTags: tags.length ? tags : '공포,괴담,무서운이야기,미스테리,귀신,실화,흉가,공포라디오,공포툰,아날로그호러,공포게임,사건사고'.split(','),
    googleClientId: env.GOOGLE_CLIENT_ID?.trim() || null,
    adminEmails: split(env.ADMIN_EMAILS).map(email => email.toLowerCase()),
    devLogin: env.DEV_LOGIN === '1',
    tunnelMode: env.TUNNEL_MODE === '1',
    fixture: env.FIXTURE === '1' || !youtubeKey,
    dbPath: env.DB_PATH || path.join(root, 'data/gimyo.db'),
    webDir: path.join(root, 'gimyo-web'),
    defaultChannels: split(env.DEFAULT_CHANNELS).length ? split(env.DEFAULT_CHANNELS) : defaults.map(c=>c.input),
    defaultChannelNames: Object.fromEntries(defaults.map(c=>[c.input,c.name])),
  };
}
module.exports = { loadConfig };
