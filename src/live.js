const { escapeMarkdown } = require('discord.js');
const channels = require('./channels');

async function listLives(getStatus) {
  const found = new Map();
  const closed = new Map();
  const errors = new Map();
  for (const ch of channels) {
    try {
      const info = await getStatus(ch.id);
      if (info?.channelId !== ch.id || !['OPEN', 'CLOSE'].includes(info.status)) throw Error('Invalid status');
      if (info.status === 'CLOSE') closed.set(ch.id, info);
      if (info.status === 'OPEN') {
        if (!info.openDate) throw Error('Missing openDate');
        found.set(ch.id, { ...info, liveId: info.openDate });
      }
    } catch (error) {
      errors.set(ch.id, error.response?.status || '조회 실패');
    }
  }
  return { found, errors, closed };
}

function describe(ch, live) {
  if (!live) return '⚪ ' + ch.name;
  const title = String(live.liveTitle || '제목 없음').replace(/[\r\n]/g, ' ').slice(0, 150);
  const viewers = live.concurrentUserCount?.toLocaleString('ko-KR') ?? '?';
  return '🔴 **' + ch.name + '** · ' + viewers + '명 · ' + (live.liveCategoryValue || '기타').slice(0, 50)
    + '\n' + escapeMarkdown(title) + '\n<https://chzzk.naver.com/live/' + ch.id + '>';
}

function pages(lines) {
  const result = [];
  for (const line of lines) {
    if (!result.length || result.at(-1).length + line.length >= 2000) result.push(line);
    else result[result.length - 1] += '\n' + line;
  }
  return result;
}

async function notify(sent, lives, send, save) {
  let firstFailure;
  for (const ch of channels) {
    const live = lives.get(ch.id);
    if (!live || sent[ch.id] === live.liveId) continue;
    try {
      await send(ch, live);
    } catch (error) {
      firstFailure ??= error;
      continue;
    }
    sent[ch.id] = live.liveId;
    save();
  }
  if (firstFailure) throw firstFailure;
}

module.exports = { listLives, describe, pages, notify };
