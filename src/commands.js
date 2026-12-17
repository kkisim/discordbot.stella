const { PermissionFlagsBits } = require('discord.js');
const { events, profile } = require('./extras');
const { statistics } = require('./history');
const channels = require('./channels');
const descriptions = {
  live:'방송 중인 멤버 보기', 목록:'전체 멤버와 개인 알림', 도움말:'명령어 안내',
  즐겨찾기:'즐겨찾기 관리', 알림:'방송 시작 DM 설정', 프로필:'멤버 채널과 기념일',
  기념일:'다가오는 생일과 데뷔일', 통계:'최근 7일 방송 기록', 방해금지:'DM 중지 시간 설정 (한국 시간)',
  설정:'서버 알림 패널', 공지:'공식 공지 열기', 트윗:'공식 X 열기', 카페:'팬카페 열기',
  개인정보:'개인정보 안내', 내정보삭제:'개인 설정 삭제', 소식상태:'서버 알림 상태',
};
const commands = Object.entries(descriptions).map(([name,description])=>{
  const data = { name, description, dm_permission:false };
  if (['설정','소식상태'].includes(name)) data.default_member_permissions = String(PermissionFlagsBits.ManageGuild);
  if (name === '프로필') data.options = [{ type:3, name:'멤버', description:'멤버 선택', required:true,
    choices:channels.map(c=>({name:c.name,value:c.name})) }];
  if (name === '방해금지') data.options = [{type:3,name:'시간',description:'예시 23-07 또는 해제, 생략하면 현재 설정'}];
  if (name === '내정보삭제') data.options = [{type:3,name:'삭제',description:'삭제하려면 확인 선택',choices:[{name:'확인',value:'확인'}]}];
  return data;
});
async function register(client) {
  const manager = client.application.commands;
  const registered = await manager.fetch();
  for (const spec of commands) {
    const old = registered.find(c=>c.type === 1 && c.name === spec.name);
    if (!old) await manager.create(spec);
    else if (!old.equals(spec,true)) await manager.edit(old.id,spec);
  }
}

async function slash(i, handle) {
  if (!i.inGuild() || !Object.hasOwn(descriptions,i.commandName)) return;
  const privateReply = !['live','목록','프로필','기념일','통계'].includes(i.commandName);
  await i.deferReply(privateReply ? {flags:64} : {});
  const reply = async payload => {
    const options = typeof payload === 'string' ? { content:payload } : payload;
    return i.editReply({ ...options, allowedMentions:{parse:[]} });
  };
  const msg = {
    inGuild:()=>true, guild:i.guild, author:i.user, member:{permissions:i.memberPermissions},
    channelId:i.channelId, channel:i.channel, reply, slash:true,
    content:['!' + i.commandName, ...i.options.data.map(o=>o.value)].join(' '),
  };
  try { await handle(msg); }
  catch (error) { await reply('처리하지 못했습니다. 봇 권한과 설정을 확인해 주세요.'); throw error; }
}

const labels = { channelId:'방송', youtube:'유튜브', calendar:'기념일', 공지:'공식 공지', X:'X', 카페:'카페' };
function panel(config = {}) {
  const rows = Object.entries(labels).map(([key,label])=>{
    const id = config[key] ?? config.news?.[key]?.channel;
    return label + '　' + (id ? '<#' + id + '>' : id === false ? '꺼짐' : '기본 설정');
  });
  return { content:'**서버 알림 관리**\n' + rows.join('\n') + '\n이 채널에서 받을 소식을 선택하세요.',
    components:['on','off'].map(action=>({type:1,components:[{
      type:3,custom_id:'admin:' + action,placeholder:action==='on'?'이 채널에 연결':'서버에서 알림 끄기',
      options:Object.entries(labels).map(([value,label])=>({label,value})),
    }]})) };
}
async function manage(i, state, save, env) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return i.reply({content:'서버 관리 권한이 필요합니다.',flags:64});
  const key = i.values[0];
  if (!Object.hasOwn(labels,key)) return;
  const on = i.customId === 'admin:on';
  const id = i.guild.id;
  const old = state[id];
  const next = {...old};
  const reject = content => i.reply({content,flags:64});
  if (on && (i.channel.isThread() || !i.appPermissions?.has(PermissionFlagsBits.SendMessages))) return reject('봇이 메시지를 보낼 수 있는 일반 채널에서 설정하세요.');
  if (['공지','카페','X'].includes(key)) {
    if (on && !require('./news').enabled(key,env)) return reject('운영자가 해당 연동을 켜야 합니다.');
    next.news = {...old?.news};
    if (!on) delete next.news[key];
    else if (next.news[key]?.channel !== i.channelId) next.news[key] = {channel:i.channelId};
  } else {
    if (key === 'youtube' && next.youtube !== i.channelId) delete next.videos;
    if (key === 'channelId' && next.channelId !== i.channelId) { delete next.active; delete next.sent; }
    next[key] = on && i.channelId;
  }
  state[id] = next;
  try { save(); } catch { state[id] = old; return reject('설정 저장 실패'); }
  return i.update(panel(next));
}

function extraCommand(message, state, save, verb, args) {
  const reply = value=>message.reply(value);
  if (verb === '!기념일') return reply(['**다가오는 기념일 · 한국 시간**', ...events().slice(0,10).map(e=>
    (e.days?'D-'+e.days:'오늘') + '　' + e.date + '　' + e.name + ' ' + e.title)].join('\n'));
  if (verb === '!프로필') return reply(profile(args.join(' ')));
  if (verb === '!통계') return reply(statistics(state));
  if (verb === '!설정') {
    if (!message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) return reply('서버 관리 권한이 필요합니다.');
    return reply(panel(state[message.guild.id]));
  }
  const id = message.author.id;
  const users = state.users ??= {};
  const old = users[id];
  if (!args.length) return reply('한국 시간 기준　' + (old?.quiet ? old.quiet.join('시 ~ ') + '시' : '꺼짐') +
    '\n설정 예시　!방해금지 23-07 / !방해금지 해제');
  if (args[0] === '해제') {
    if (Object.keys(old?.dm || {}).length || Object.keys(old?.fav || {}).length) { users[id] = {...old}; delete users[id].quiet; }
    else delete users[id];
  } else {
    const range = args[0].split('-').map(Number);
    if (!/^([01]?\d|2[0-3])-([01]?\d|2[0-3])$/.test(args[0]) || range[0] === range[1]) return reply('예시　!방해금지 23-07');
    users[id] = {...old,quiet:range};
  }
  try { save(); } catch { users[id] = old; return reply('설정 저장 실패'); }
  return reply(users[id]?.quiet ? '방해금지　' + users[id].quiet.join('시 ~ ') + '시 (한국 시간)' : '방해금지를 해제했습니다.');
}
module.exports = { commands, register, slash, panel, manage, extraCommand };
