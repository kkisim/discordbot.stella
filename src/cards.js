const axios = require('axios');
const channels = require('./channels');
const { escapeMarkdown } = require('discord.js');

const profiles = new WeakMap();
async function thumbnail(id, live) {
  if (process.env.PREVIEWS_DISABLED === 'true' || live.adult || live.blindType === 'BLIND') return;
  const fetchPreview = async version => {
    const { data } = await axios.get('https://api.chzzk.naver.com/service/' + version + '/channels/' + id + '/live-detail', {
      headers: {
        Origin: 'https://chzzk.naver.com',
        Referer: 'https://chzzk.naver.com/',
        'User-Agent': 'StellaBot/1.0',
      },
      timeout: 3500, signal: AbortSignal.timeout(3500), maxRedirects: 0,
    });
    const detail = data?.content;
    if (detail?.status !== 'OPEN' || detail.adult || detail.channel?.channelId !== id) throw Error('No preview');
    profiles.set(live, { avatar: detail.channel.channelImageUrl, verified: detail.channel.verifiedMark, tags: detail.tags });
    const url = detail.liveImageUrl || detail.defaultThumbnailImageUrl;
    if (!url?.startsWith('https://')) throw Error('No image');
    return url.replace('{type}', '480');
  };
  try {
    return await fetchPreview('v3.3');
  } catch {
    return fetchPreview('v2');
  }
}

const cache = new WeakMap();
async function liveCards(lives, load = thumbnail, selected = channels) {
  return Promise.all(selected.filter(ch => lives.has(ch.id)).map(async ch => {
    const live = lives.get(ch.id);
    if (!cache.has(live)) {
      cache.set(live, load(ch.id, live).catch(error => {
        console.warn('미리보기 조회 실패', ch.name, error.response?.status || error.code || '이미지 정보 없음');
        cache.delete(live);
        return undefined;
      }));
    }
    const image = await cache.get(live);
    return makeCard(ch, live, image);
  }));
}

// 멤버별로 같은 색을 유지합니다.
const colors = [0x88caff, 0xf299b9, 0xffb66d, 0x87dfbe, 0x809cff,
  0xc7a1ff, 0xff787e, 0xff95c6, 0xb892ff, 0x69d9e7,
  0xb4c2ff, 0xff9ec2, 0x94a5ff, 0xffce72, 0xd5a0ff];

function makeCard(ch, live, image) {
  const viewers = live.concurrentUserCount?.toLocaleString('ko-KR');
  const category = String(live.liveCategoryValue || '기타').slice(0, 50);
  return {
    color: colors[channels.indexOf(ch)] ?? 0xa59bff,
    title: ch.name + '  ↗',
    url: 'https://chzzk.naver.com/live/' + ch.id,
    description: escapeMarkdown(String(live.liveTitle || '제목 없음').replace(/\s+/g, ' ').slice(0, 160)),
    footer: { text: category + (viewers ? '   •   ' + viewers + '명 시청 중' : '') },
    ...(image && { thumbnail: { url: image } }),
  };
}

// 같은 방송 조회 주기 안에서는 이미지 파일을 재사용합니다.
const images = new WeakMap();
async function attachPreview(card, live, download = axios.get) {
  if (!card.image) return;
  const url = card.image.url;
  if (!/^https:\/\/livecloud-thumb\.akamaized\.net\/chzzk\/[\w/.-]+\.jpg$/.test(url)) return;
  if (!images.has(live)) {
    images.set(live, download(url, {
      responseType: 'arraybuffer', maxContentLength: 2 * 1024 * 1024,
      maxRedirects: 0, signal: AbortSignal.timeout(4000),
    }).then(({ data }) => {
      if (!Buffer.isBuffer(data) || data.length < 4 || data.readUInt16BE(0) !== 0xffd8) throw Error();
      return data;
    }).catch(() => {
      images.delete(live);
      return undefined;
    }));
  }
  const attachment = await images.get(live);
  if (!attachment) return;
  const name = 'preview-' + card.url.split('/').pop() + '.jpg';
  card.image = { url: 'attachment://' + name };
  return { attachment, name };
}

async function announcement(ch, live, load, canAttach = true) {
  const [card] = await liveCards(new Map([[ch.id, live]]), load);
  card.author = { name: '✦  스텔봇 · 비공식 팬봇    /    🔴 방송 시작' };
  if (card.thumbnail) {
    card.image = card.thumbnail;
    delete card.thumbnail;
  }
  const file = canAttach && await attachPreview(card, live);
  return {
    ...(file && { files: [file] }),
    embeds: [card],
    components: [{ type: 1, components: [
      { type: 2, style: 5, label: '치지직에서 시청하기', url: card.url },
    ] }],
  };
}
module.exports = { liveCards, announcement, attachPreview, profiles };
