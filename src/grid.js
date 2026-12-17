const { createCanvas, loadImage } = require('@napi-rs/canvas');
const axios = require('axios');
const { attachPreview, profiles } = require('./cards');

const pages = new WeakMap();
async function avatar(url) {
  if (!url?.startsWith('https://nng-phinf.pstatic.net/')) return;
  const { data } = await axios.get(url, {
    responseType: 'arraybuffer', maxContentLength: 2500000,
    maxRedirects: 0, signal: AbortSignal.timeout(3000),
  });
  if (![0xffd8, 0x8950, 0x5249, 0x4749].includes(data.readUInt16BE(0))) return;
  return loadImage(data);
}

async function artwork(card, live) {
  const profile = profiles.get(live) || {};
  const file = card.thumbnail && attachPreview({ url: card.url, image: card.thumbnail }, live);
  const [photo, face] = await Promise.all([
    Promise.resolve(file).then(f => f && loadImage(f.attachment)).catch(() => null),
    avatar(profile.avatar).catch(() => null),
  ]);
  return { profile, photo, face };
}

const columns = 3;
function paint(items) {
  const cols = Math.min(columns, items.length);
  const w = 384, h = 216, pitch = 386;
  const canvas = createCanvas(cols * 404 + 20, Math.ceil(items.length / cols) * pitch + 12);
  const g = canvas.getContext('2d');
  g.fillStyle = '#141517';
  g.fillRect(0, 0, canvas.width, canvas.height);
  const font = (size, bold = true) => {
    g.font = (bold ? 'bold ' : '') + size + 'px "Malgun Gothic", "Noto Sans CJK KR", sans-serif';
  };
  function text(s, x, y, color = '#f1f2f6') {
    g.fillStyle = color;
    g.fillText(s, x, y);
  }
  function box(x, y, width, height, radius, color) {
    g.beginPath();
    g.roundRect(x, y, width, height, radius);
    g.fillStyle = color;
    g.fill();
  }
  function cover(img, x, y, width, height) {
    g.save();
    g.clip();
    const scale = Math.max(width / img.width, height / img.height);
    g.drawImage(img, x + (width - img.width * scale) / 2, y + (height - img.height * scale) / 2,
      img.width * scale, img.height * scale);
    g.restore();
  }
  const width = s => g.measureText(s).width;
  function fit(s, limit) {
    let line = '';
    for (const c of s) {
      if (width(line + c) > limit) break;
      line += c;
    }
    return line;
  }
  items.forEach(({ ch, live, profile, photo, face }, i) => {
    g.save();
    g.translate(20 + (i % cols) * 404, 20 + Math.floor(i / cols) * pitch);
    box(0, 0, w, h, 14, '#252939');
    if (photo) cover(photo, 0, 0, w, h);
    else {
      font(22);
      const message = live.adult ? '연령 제한' : '미리보기 준비 중';
      text(message, (w - width(message)) / 2, 118, '#afb6d2');
    }
    font(24);
    box(10, 10, 76, 36, 8, '#ed2029');
    text('LIVE', 20, 37, '#ffffff');
    const viewers = (live.concurrentUserCount ?? 0).toLocaleString('ko-KR') + '명';
    box(91, 10, width(viewers) + 20, 36, 8, 'rgba(0,0,0,0.85)');
    text(viewers, 101, 37, '#ffffff');

    font(23);
    box(w - 59, 10, 49, 36, 9, 'rgba(14,16,22,0.88)');
    text(String(i + 1).padStart(2, '0'), w - 48, 37, '#ffffff');

    box(0, 228, 54, 54, 27, '#414369');
    if (face) cover(face, 0, 228, 54, 54);
    else {
      font(26);
      text(ch.name.split(' ').at(-1)[0], 14, 265);
    }
    font(26);
    text(ch.name, 65, 264, '#d9dfea');
    let end = 65 + width(ch.name);
    if (profile.verified) {
      const x = end + 17;
      box(x - 11, 243, 22, 22, 11, '#00e7ad');
      g.beginPath();
      g.moveTo(x - 6, 254);
      g.lineTo(x - 1, 259);
      g.lineTo(x + 6, 249);
      g.strokeStyle = '#123c39';
      g.lineWidth = 3;
      g.stroke();
      end += 30;
    }
    font(21);
    const category = String(live.liveCategoryValue || '기타');
    const limit = w - end - 30;
    const tag = width(category) > limit ? fit(category, limit - 22) + '…' : category;
    const size = width(tag) + 18;
    box(w - size, 237, size, 34, 8, '#30343d');
    text(tag, w - size + 9, 262, '#c9d1df');

    font(28);
    const title = String(live.liveTitle || '제목 없음').replace(/\s+/g, ' ').trim().slice(0, 180);
    const first = fit(title, w - 2);
    text(first, 0, 318);
    const tail = title.slice(first.length).trim();
    if (tail) text(width(tail) > w - 2 ? fit(tail, w - 32) + '…' : tail, 0, 355);
    g.restore();
  });
  return canvas.toBuffer('image/jpeg', 92);
}

async function grid(lives, visible, cards) {
  const first = lives.get(visible[0].id);
  if (!pages.has(first)) pages.set(first, new Map());
  const layouts = pages.get(first);
  const key = visible.map(c => c.id).join();
  if (!layouts.has(key)) {
    const render = Promise.all(visible.map(async (ch, i) => {
      const live = lives.get(ch.id);
      return { ch, live, ...await artwork(cards[i], live) };
    })).then(paint);
    layouts.set(key, render);
    render.catch(() => layouts.delete(key));
  }
  return layouts.get(key);
}
module.exports = { grid, columns };
