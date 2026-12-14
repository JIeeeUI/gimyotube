const path = require('node:path');
const defaults = require('../default-channels');
const root = path.resolve(__dirname, '../..');
const split = value => String(value ?? '').split(',').map(s => s.trim()).filter(Boolean);

function loadConfig(env = process.env) {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('포트 설정이 올바르지 않습니다.');
  const youtubeKey = env.YOUTUBE_API_KEY?.trim() || null;
  const tunnelMode = env.TUNNEL_MODE === '1';
  return {
    port, host: '127.0.0.1', youtubeKey,
    googleClientId: env.GOOGLE_CLIENT_ID?.trim() || null,
    adminEmails: split(env.ADMIN_EMAILS).map(email => email.toLowerCase()),
    devLogin: !tunnelMode && env.DEV_LOGIN === '1',
    tunnelMode,
    fixture: env.FIXTURE === '1' || !youtubeKey,
    dbPath: env.DB_PATH || path.join(root, 'data/gimyo.db'),
    webDir: path.join(root, 'gimyo-web'),
    defaultChannels: split(env.DEFAULT_CHANNELS).length ? split(env.DEFAULT_CHANNELS) : defaults.map(c=>c.input),
    defaultChannelNames: Object.fromEntries(defaults.map(c=>[c.input,c.name])),
  };
}
module.exports = { loadConfig };
