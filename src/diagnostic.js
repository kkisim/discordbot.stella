const hints = {
  'Invalid state': '.stella.json을 읽을 수 없습니다. 기존 설정을 보호하기 위해 시작을 중단했습니다.',
  'Used disallowed intents': 'Discord 4014 · Developer Portal → Bot → Privileged Gateway Intents에서 Message Content Intent를 켜고 저장하세요.',
  'Used invalid intents': 'Discord 4013 · 요청한 Gateway Intents 설정을 확인하세요.',
  'Authentication failed': 'Discord 인증 실패 · DISCORD_TOKEN을 확인하세요.',
  'POLL_INTERVAL_MS': 'POLL_INTERVAL_MS는 10000~2147483647 사이의 정수여야 합니다.',
  'Destination changed': '알림 채널이 변경되어 전송을 중단했습니다.',
  'Timeout': '디스코드 연결 시간 초과 · 네트워크를 확인하세요.',
};

function diagnostic(error) {
  if (Object.hasOwn(hints, error.message)) return hints[error.message];
  if (error.code === 4014) return hints['Used disallowed intents'];
  if (error.code === 50013 || error.code === 50001) return '봇의 채널 접근 및 메시지 전송 권한을 확인하세요.';
  if (error.code === 'DISCORD_TOKEN 설정 필요') return error.code;
  const code = error.response?.status || error.code || error.cause?.code;
  if (/^(?:[A-Z_]{2,30}|[0-9]{3,6}|[A-Za-z]+Error)$/.test(String(code))) return String(code);
  return '원인 미확인 · npm.cmd run doctor로 연결 상태를 점검하세요.';
}
module.exports = { diagnostic };
