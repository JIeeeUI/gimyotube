const { readFile, realpath, stat } = require('node:fs/promises');
const path = require('node:path');
const {logError}=require('./safe-errors');

const messages = {
  bookmark_limit: '보관함에는 영상을 최대 500개까지 저장할 수 있습니다.',
  hidden_limit: '영상은 최대 1000개까지 숨길 수 있습니다.',
  bad_query: '검색어는 50자 이내로 입력하고 쇼츠 제외 값은 1로 지정해 주세요.',
  channel_limit: '직접 추가한 채널은 최대 30개까지 등록할 수 있습니다.',
  bad_tag: '태그는 한 번에 14개까지 선택할 수 있습니다.',
  tunnel_needs_google_for_admin: '터널에서 운영자를 설정하려면 구글 로그인 설정이 필요합니다.',
  bad_offset: '시작 위치는 0부터 10000까지의 정수로 지정해 주세요.',
  seed_required: '이어서 불러오려면 무작위 순서 식별자가 필요합니다.',
  bad_video_id: '영상 ID 형식이 올바르지 않습니다.',
  bad_hard: '하드 모드는 0 또는 1로 지정해 주세요.',
  bad_seed: '무작위 순서 식별자 형식이 올바르지 않습니다.',
  bad_host: '허용되지 않은 서버 주소입니다.', csrf: '허용되지 않은 요청입니다.',
  too_large: '요청 본문이 너무 큽니다.', bad_json: 'JSON 본문이 올바르지 않습니다.',
  bad_content_type: 'JSON 형식으로 보내 주세요.', not_found: '요청한 내용을 찾을 수 없습니다.',
  internal: '서버에서 오류가 발생했습니다.',
  bad_token: '로그인 정보를 확인할 수 없습니다.', google_disabled: '구글 로그인이 설정되지 않았습니다.',
  dev_disabled: '시험용 로그인이 비활성화되어 있습니다.', bad_email: '이메일 형식을 확인해 주세요.',
  login_required: '로그인이 필요합니다.', confirmation_required: '탈퇴 확인이 필요합니다.',
  admin_needs_google: '운영자는 구글 로그인을 사용해 주세요.',
  bad_id: '영상 ID 형식이 올바르지 않습니다.',
  bad_order: '현재 북마크 전체를 중복 없이 보내 주세요.', bad_channel: '채널 이름이나 주소를 입력해 주세요.',
  channel_not_found: '채널을 찾을 수 없습니다.',
  not_candidate: '오늘의 후보 영상이 아닙니다.', already_picked: '오늘은 이미 선택했습니다.',
  bad_text: '댓글은 링크 없이 1자부터 200자까지 입력해 주세요.', rate_limited: '요청 가능 횟수를 초과했습니다. 나중에 다시 시도해 주세요.',
  already_recommended: '이미 추천한 댓글입니다.', bad_reason: '신고 사유는 100자 이내로 입력해 주세요.',
  admin_only: '운영자만 접근할 수 있습니다.', bad_status: '신고 조회 상태를 확인해 주세요.',
  youtube_not_connected: '실제 유튜브 연결이 설정되지 않았습니다.', youtube_refresh_failed: '유튜브 자료를 수집하지 못했습니다.',
};
class HttpError extends Error {
  constructor(status, code) { super(messages[code]); this.status = status; this.code = code; }
}
const tunnelHost = /^[a-z0-9-]+\.trycloudflare\.com$/;
const proxyHeaders = new Set([
  'cf-connecting-ip','cf-ray','x-forwarded-for','x-forwarded-host','forwarded',
  'x-real-ip','true-client-ip','x-client-ip','via','x-forwarded-proto',
]);
function isProxied(req) {
  if (Object.keys(req?.headers || {}).some(name=>proxyHeaders.has(name.toLowerCase()))) return true;
  return (req?.rawHeaders || []).some((name,index)=>index%2===0 && proxyHeaders.has(name.toLowerCase()));
}
function hostGuard(req, { tunnelMode = false, allowedHosts = [] } = {}) {
  const host=req.headers.host || '';
  if (!/^(localhost|127\.0\.0\.1)(?::\d{1,5})?$/.test(host) && !(tunnelMode && tunnelHost.test(host)) && !allowedHosts.includes(host)) throw new HttpError(403, 'bad_host');
}
function csrfGuard(req, { tunnelMode = false, allowedHosts = [] } = {}) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return;
  const origin = req.headers.origin;
  const tunnelOrigin=tunnelMode && tunnelHost.test(req.headers.host || '') && origin===`https://${req.headers.host}`;
  const publicOrigin=allowedHosts.includes(req.headers.host) && req.headers['x-forwarded-proto']==='https' && origin===`https://${req.headers.host}`;
  if (req.headers['x-gimyo'] !== '1' || (origin !== undefined && (origin !== `http://${req.headers.host}` || allowedHosts.includes(req.headers.host)) && !tunnelOrigin && !publicOrigin)) throw new HttpError(403, 'csrf');
}
function securityHeaders(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://www.youtube.com https://accounts.google.com; frame-src https://www.youtube.com https://accounts.google.com; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; img-src 'self' data: https://i.ytimg.com; connect-src 'self' https://accounts.google.com/gsi/; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style");
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
}
function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    const limit = 16384;
    function tooLarge() {
      req.pause();
      chunks.length = 0;
      reject(new HttpError(413, 'too_large'));
    }
    req.on('error', reject);
    req.on('aborted', () => reject(new HttpError(400, 'bad_json')));
    if (Number(req.headers['content-length']) > limit) return tooLarge();
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) return tooLarge();
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > limit) return;
      if (!size) { resolve(null); return; }
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') { reject(new HttpError(415, 'bad_content_type')); return; }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new HttpError(400, 'bad_json')); }
    });
  });
}
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp' };
function adminAsset(pathname) {
  const canonical = path.posix.normalize(pathname.replaceAll('\\','/')).toLowerCase().replace(/[/. ]+$/,'');
  return canonical === '/admin.html' || canonical === '/admin.js';
}
async function serveStatic(req, res, pathname, webDir, protectAdmin) {
  if (!webDir || !['GET','HEAD'].includes(req.method) || pathname.startsWith('/api/')) return false;
  try {
    const root = await realpath(webDir);
    const target = await realpath(path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname)));
    const relative = path.relative(root, target);
    if (relative.startsWith('..') || path.isAbsolute(relative) || !(await stat(target)).isFile()) return false;
    if (adminAsset('/' + path.basename(target))) protectAdmin();
    const data = await readFile(target);
    res.setHeader('Content-Type', mime[path.extname(target).toLowerCase()] || 'application/octet-stream');
    res.setHeader('Content-Length', data.length);
    res.end(req.method === 'HEAD' ? undefined : data);
    return true;
  } catch (error) {
    if (['ENOENT','ENOTDIR','EACCES','EPERM'].includes(error.code)) return false;
    throw error;
  }
}
function bodyUnread(req) {
  const length = Number(req.headers['content-length']);
  const hasBody = /(^|,)\s*chunked\s*$/i.test(req.headers['transfer-encoding'] || '') || length > 0;
  return hasBody && !req.readableEnded;
}
function createRouter() {
  const routes = [];
  return {
    add(method, pattern, handler) { routes.push({ method: method.toUpperCase(), parts: pattern.split('/'), handler }); },
    async handle(req, res, { webDir, resolveUser, guardAdmin, tunnelMode = false, allowedHosts = [], adminPublic = false } = {}) {
      securityHeaders(res);
      try {
        hostGuard(req,{tunnelMode,allowedHosts}); csrfGuard(req,{tunnelMode,allowedHosts});
        // Inspect the raw target before URL normalization can erase traversal.
        let pathname, parts;
        try {
          const rawPath = req.url.split('?')[0];
          pathname = decodeURIComponent(rawPath);
          // Decode parameters after splitting so an encoded slash stays within
          // one opaque channel key rather than becoming a route separator.
          parts = rawPath.split('/').map(decodeURIComponent);
        }
        catch { throw new HttpError(404, 'not_found'); }
        if (!pathname.startsWith('/') || pathname.includes('\x00')) throw new HttpError(404, 'not_found');
        const query = new URLSearchParams(req.url.includes('?') ? req.url.slice(req.url.indexOf('?') + 1) : '');
        const user = resolveUser ? await resolveUser(req) : null;
        // Opt-in: the local HTTPS proxy on an allowed host may carry admin requests.
        const publicAdmin = adminPublic && allowedHosts.includes(req.headers.host) && req.headers['x-forwarded-proto'] === 'https';
        const protectAdmin = () => {
          if (!publicAdmin && (allowedHosts.includes(req.headers.host) || isProxied(req))) throw new HttpError(403,'admin_only');
          if (!guardAdmin) throw new HttpError(user ? 403 : 401,user ? 'admin_only' : 'login_required');
          // Keep socket identity: forwarded IP headers are not trusted for authorization or rate limits.
          guardAdmin({req,res,user,publicAdmin,remoteAddress:req.socket.remoteAddress});
        };
        if (pathname.startsWith('/api/admin/') || adminAsset(pathname)) protectAdmin();
        if (pathname.startsWith('/api/me/') && !user) throw new HttpError(401, 'login_required');
        if (!user && ((pathname === '/api/me' && req.method === 'DELETE') || (req.method === 'POST' && (pathname === '/api/picks' || pathname === '/api/comments' || pathname.startsWith('/api/comments/'))))) throw new HttpError(401, 'login_required');
        const body = await readBody(req);
        for (const route of routes) {
          if (route.method !== req.method || route.parts.length !== parts.length) continue;
          const params = {};
          if (!route.parts.every((p, i) => p.startsWith(':') ? (params[p.slice(1)] = parts[i], parts[i] !== '') : p === parts[i])) continue;
          await route.handler({ req, res, params, query, body, user, publicAdmin, remoteAddress: req.socket.remoteAddress,
            json: (status, obj) => json(res, status, obj), noContent: () => { res.statusCode = 204; res.end(); } });
          return;
        }
        if (/[\\:]/.test(pathname) || pathname.split('/').some(p => p.startsWith('.'))) throw new HttpError(404, 'not_found');
        if (await serveStatic(req, res, pathname, webDir, protectAdmin)) return;
        throw new HttpError(404, 'not_found');
      } catch (error) {
        if(!(error instanceof HttpError)||error.status>=500)logError(error);
        const known = error instanceof HttpError;
        // An unread upload (413, or any rejection before readBody) is never drained: close instead.
        const closeAfter = (known && error.status === 413) || bodyUnread(req);
        if (!closeAfter) req.resume();
        if (res.headersSent) { res.destroy(); return; }
        if (closeAfter) {
          const socket = req.socket;
          res.setHeader('Connection', 'close');
          res.once('finish', () => {
            // Let the 413 flush before destroying a socket with unread input on Windows.
            socket.end();
            setImmediate(() => socket.destroy());
          });
        }
        const code = known ? error.code : 'internal';
        json(res, known ? error.status : 500, { error: { code, message: messages[code] } });
      }
    },
  };
}
module.exports = { createRouter, hostGuard, csrfGuard, securityHeaders, HttpError, isProxied };
