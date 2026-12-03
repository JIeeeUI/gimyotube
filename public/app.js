// All dynamic text goes through textContent; never innerHTML.
let data = null; // last response shown (ok result, or error.last)
let err = null;
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// older saved results have no count: show nothing instead of "undefined"
const evidenceLabel = (x) => (x.count ? ` · 댓글 ${x.count}개가 이 장면을 언급` : '');

function render() {
  const out = $('out');
  out.replaceChildren();
  if (err) {
    out.append(el('p', err.message, 'err'), el('p', `다음 조치: ${err.action}`, 'muted'));
  }
  if (!data) return;
  const head = el('h2', data.video.title);
  if (data.stale) head.append(' ', el('span', '오래된 값(stale)', 'badge'));
  out.append(head);
  if (data.notice) out.append(el('p', data.notice, 'muted'));

  if (!$('creator').checked) {
    const bar = el('div', null, 'bar');
    for (const m of data.moments) {
      const i = el('i');
      i.style.left = `${(m.start / data.video.durationSec) * 100}%`;
      i.style.width = `${Math.max(((m.end - m.start) / data.video.durationSec) * 100, 0.5)}%`;
      bar.append(i);
    }
    const ol = el('ol');
    for (const m of data.moments) {
      const li = el('li');
      const a = el('a', `${fmt(m.start)}부터 보기`);
      a.href = `https://youtu.be/${encodeURIComponent(data.video.id)}?t=${Math.floor(m.start)}`;
      a.target = '_blank'; a.rel = 'noopener';
      li.append(a, evidenceLabel(m));
      if (m.sample) li.append(el('div', `“${m.sample}”`, 'muted'));
      if (m.why) li.append(el('div', m.why, 'muted'));
      ol.append(li);
    }
    out.append(bar, ol);
  } else {
    const ul = el('ul');
    for (const c of data.clips) {
      const li = el('li', `${fmt(c.start)} ~ ${fmt(c.end)}${evidenceLabel(c)} `);
      const b = el('button', '시간 복사');
      b.type = 'button';
      b.onclick = () => navigator.clipboard.writeText(`${fmt(c.start)}~${fmt(c.end)}`).then(() => { b.textContent = '복사됨'; });
      li.append(b);
      if (c.sample) li.append(el('div', `“${c.sample}”`, 'muted'));
      ul.append(li);
    }
    out.append(ul);
  }
}

$('creator').addEventListener('change', render); // no refetch: redraws the stored response

$('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('go').disabled = true;
  try {
    const res = await fetch(`/api/analyze?url=${encodeURIComponent($('url').value)}`);
    const body = await res.json();
    if (body.status === 'ok') { data = body; err = null; }
    else { err = body.error; data = body.last; }
  } catch {
    // server unreachable: keep the previous result, mark it stale
    err = { message: '서버에 연결할 수 없어요. (offline)', action: '서버가 켜져 있는지 확인하고 다시 시도해 주세요.' };
    if (data) data = { ...data, stale: true };
  } finally {
    $('go').disabled = false;
    render();
  }
});
