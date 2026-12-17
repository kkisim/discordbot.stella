const { sources, enabled } = require('./news');
const { PermissionFlagsBits } = require('discord.js');

const privacy = [
  '**스텔봇 · 비공식 비영리 팬봇**',
  '스텔라이브 및 소속 멤버가 운영하는 서비스가 아닙니다.',
  '개인 설정을 쓰면 Discord 사용자 ID, 즐겨찾기, DM 구독, 방해금지 시간, 최근 알림 식별자와 재시도 시각을 운영 PC에 저장합니다.',
  '개인 설정은 모든 서버에 공통입니다. 서버에서 나가도 남으므로 탈퇴 전에 **!내정보삭제 확인**으로 삭제할 수 있습니다.',
  '서버별 채널 설정과 중복 방지용 최근 글 번호도 저장합니다. 봇은 대화 내용을 파일에 보관하지 않습니다.',
  '채널에 직접 입력한 명령과 이미 전송된 메시지는 별도입니다. 개인 설정은 !목록 메뉴 사용을 권합니다.',
  '문의 및 게시 중단 요청은 이 서버 관리자에게 전달해 주세요.',
].join('\n');

function commit(state, key, value, save) {
  const old = state[key];
  state[key] = value;
  try { save(); } catch {
    state[key] = old;
    return false;
  }
  return true;
}
function serviceCommand(message, state, save, env, reply) {
  const [verb, arg, extra] = message.content.trim().split(/\s+/);
  const user = message.author.id;
  if (verb === '!개인정보' || verb === '!봇정보') return reply(privacy);
  if (verb === '!내정보삭제') {
    if (arg !== '확인' || extra) return reply('모든 서버에서 내 즐겨찾기와 DM 구독을 지우려면 **!내정보삭제 확인**을 입력하세요. 이미 전송된 메시지는 남습니다.');
    const users = { ...state.users };
    delete users[user];
    return reply(commit(state, 'users', users, save) ? '내 즐겨찾기와 방해금지·DM 설정을 삭제했습니다.' : '삭제에 실패했습니다. 관리자에게 문의해 주세요.');
  }
  const source = ({ '!공지': '공지', '!트윗': 'X', '!카페': '카페' })[verb];
  if (typeof source === 'string') return reply(sources[source].label + '　<' + sources[source].url + '>\n-# 비공식 팬봇');
  const guild = message.guild.id;
  if (!message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) return reply('서버 관리 권한이 필요해요.');
  const config = { ...state[guild], news: { ...state[guild]?.news } };
  if (verb === '!소식상태') {
    return reply(Object.keys(sources).map(key => {
      const sub = config.news[key];
      const status = !enabled(key, env) ? '연동 꺼짐' : !sub ? '미설정' :
        '<#' + sub.channel + '>' + (sub.last === undefined ? ' · 첫 조회 대기' : ' · 설정됨');
      return key + '　' + status;
    }).join('\n'));
  }
  const key = arg === 'x' ? 'X' : arg;
  if (!Object.hasOwn(sources, key) || extra) return reply('예시　!소식설정 공지 / !소식해제 공지　·　종류는 공지, X, 카페입니다.');
  const enable = verb === '!소식설정';
  if (enable) {
    if (!enabled(key, env)) return reply('이 출처의 연동이 꺼져 있어요. 봇 운영자가 설정을 확인해야 합니다.');
    if (message.channel.isThread()) return reply('일반 텍스트 채널에서 설정해 주세요.');
    if (config.news[key]?.channel === message.channelId) return reply('이미 이 채널에 설정돼 있어요.');
    config.news[key] = { channel: message.channelId };
  } else delete config.news[key];
  if (!commit(state, guild, config, save)) return reply('설정 저장 실패');
  return reply(enable ? key + ' 알림을 설정했어요. 최대 10분 뒤 첫 조회가 끝나면 이후 새 글부터 안내합니다.' : key + ' 알림을 껐어요.');
}
const serviceCommands = new Set(['!봇정보','!개인정보','!내정보삭제','!공지','!트윗','!카페','!소식설정','!소식해제','!소식상태']);
module.exports = { serviceCommands, serviceCommand };
