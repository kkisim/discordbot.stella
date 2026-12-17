const path = require('node:path');
const { PermissionFlagsBits } = require('discord.js');
const channels = require('./channels');
const { liveCards, attachPreview } = require('./cards');
const banner = path.join(__dirname, '../assets/banner.png');
const name = ch => ch.name.split(' ').at(-1);
const { grid, columns } = require('./grid');

function watchLabel(ch, index) {
  const number = String(index + 1).padStart(2, '0');
  const member = name(ch).padEnd(3, '　');
  return number + '　' + member + ' ›';
}

async function board(data, all, requested, permissions, load, zoom = !all) {
  const { lives, errors, updated, failed } = data;
  const online = channels.filter(c => lives.has(c.id));
  const useGrid = !all && online.length && permissions?.has(PermissionFlagsBits.AttachFiles);
  if (!all) online.sort((a,b) => (lives.get(b.id).concurrentUserCount || 0) - (lives.get(a.id).concurrentUserCount || 0));
  const perPage = useGrid && !zoom ? columns * 2 : 2;
  const count = Math.max(1, Math.ceil(online.length / perPage));
  const page = Math.min(requested, count - 1);
  const start = page * perPage;
  const visible = online.slice(start, start + perPage);
  const payload = { embeds: [], components: [], files: [], allowedMentions: { parse: [], repliedUser: false } };
  const embed = permissions?.has(PermissionFlagsBits.EmbedLinks);
  const attach = permissions?.has(PermissionFlagsBits.AttachFiles);
  const summary = ['🔴 **방송 중 ' + online.length + '명**　·　<t:' + updated + ':R> 기준'];
  if (failed) summary.push('⚠️ 최근 조회에 실패해 이전 결과를 표시합니다.');
  if (errors.size) summary.push('조회 실패　' + channels.filter(c => errors.has(c.id)).map(name).join(' · '));
  if (all) {
    const off = channels.filter(c => !lives.has(c.id) && !errors.has(c.id));
    if (off.length) summary.push('⚪ 오프라인　' + off.map(name).join(' · '));
  }
  if (!online.length && !errors.size) summary.push('다음 방송을 기다리고 있어요.');
  if (useGrid) {
    const cards = await liveCards(lives, load, visible);
    const attachment = await grid(lives, visible, cards);
    if (summary.length > 1) payload.content = summary.slice(1).join('\n');
    payload.files.push({ attachment, name: 'stellive-' + page + '.jpg',
      description: visible.map(c => c.name + ' · ' + String(lives.get(c.id).liveTitle || '').slice(0, 70)).join('\n') });
  } else if (embed) {
    if (attach) {
      payload.files.push({ attachment: banner, name: 'stella.png' });
      payload.embeds.push({ color: 0x9688ff, image: { url: 'attachment://stella.png' } });
    }
    payload.embeds.push({ color: 0x9688ff, description: summary.join('\n') });
    const cards = await liveCards(lives, load, visible);
    await Promise.all(cards.map(async (card, index) => {
      if (card.thumbnail) {
        card.image = card.thumbnail;
        delete card.thumbnail;
        if (attach) {
          const file = await attachPreview(card, lives.get(visible[index].id));
          if (file) payload.files.push(file);
        }
      } else card.footer.text += '   ·   미리보기 없음';
    }));
    payload.embeds.push(...cards);
  } else {
    payload.content = ['## ✦ STELLIVE', ...summary, ...visible.map(c => '**' + c.name + '**  ·  ' +
      String(lives.get(c.id).liveTitle || '').replace(/[\r\n]/g, ' ').slice(0, 120)),
      '-# 카드 표시에는 봇의 링크 첨부 권한이 필요해요.'].join('\n');
  }
  for (let offset = 0; offset < visible.length; offset += columns) {
    const row = visible.slice(offset, offset + columns);
    payload.components.push({ type: 1, components: row.map((c, index) => ({
      type: 2, style: 5,
      label: useGrid ? watchLabel(c, offset + index) : name(c),
      url: 'https://chzzk.naver.com/live/' + c.id,
    })) });
  }
  const button = (action, label, disabled = false) => ({
    type: 2, style: action === 'next' ? 1 : 2, label, disabled,
    custom_id: ['stella', all ? 'all' : zoom ? 'zoom' : 'live', page, action].join(':'),
  });
  payload.components.push({ type: 1, components: [
    button('prev', '‹ 이전', page === 0),
    button('current', (page + 1) + ' / ' + count, true),
    button('next', '다음 ›', page >= count - 1),
    button('refresh', '새로고침'),
    ...(useGrid && online.length > 2 ? [button('toggle', zoom ? '모아보기' : '크게 보기')] : []),
  ] });
  return payload;
}

function navigation(id) {
  const match = /^stella:(all|live|zoom):(\d{1,2}):(prev|next|refresh|toggle)$/.exec(id);
  if (!match) return;
  const zoom = match[1] === 'zoom';
  if (match[3] === 'toggle') {
    if (match[1] === 'all') return;
    const page = Number(match[2]);
    return { all: false, zoom: !zoom, page: zoom ? Math.floor(page / columns) : page * columns };
  }
  const offset = { prev: -1, next: 1, refresh: 0 }[match[3]];
  return { ...(match[1] !== 'all' && { zoom }), all: match[1] === 'all', page: Math.max(0, Number(match[2]) + offset) };
}
module.exports = { board, navigation };

function roster(data, permissions) {
  const { controls } = require('./personal');
  const lines = ['**전체 멤버　·　' + channels.length + '명**'];
  for (const live of [true, false]) {
    const group = channels.filter(c => !data.errors.has(c.id) && data.lives.has(c.id) === live);
    if (group.length) lines.push((live ? '🔴 방송 중' : '⚪ 오프라인') + '　' + group.length + '명\n' +
      group.map(c => '[' + name(c) + '](https://chzzk.naver.com/live/' + c.id + ')').join(' ・ '));
  }
  if (data.errors.size) lines.push('❔ 조회 실패　' + channels.filter(c => data.errors.has(c.id)).map(name).join(' ・ '));
  lines.push('방송 화면은 **!live**　·　아래에서 멤버를 다시 선택하면 해제돼요.');
  const result = { components: controls(), allowedMentions: { parse: [], repliedUser: false } };
  if (permissions?.has(PermissionFlagsBits.EmbedLinks)) {
    result.embeds = [{ color: 0x9688ff, description: lines.join('\n\n') }];
    if (permissions.has(PermissionFlagsBits.AttachFiles)) {
      result.files = [{ attachment: banner, name: 'stella.png' }];
      result.embeds.unshift({ color: 0x9688ff, image: { url: 'attachment://stella.png' } });
    }
  } else result.content = lines.join('\n\n').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  return result;
}
module.exports.roster = roster;
