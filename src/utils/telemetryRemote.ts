/**
 * 远程遥测（Sentry / Firebase Analytics）总开关。
 * 默认关闭：构建与运行都不初始化、不上报；本地诊断日志不受影响。
 * 仅当显式设置 EXPO_PUBLIC_TELEMETRY_REMOTE_ENABLED=true 时才允许远程上报。
 */
export function isTelemetryRemoteEnabled(): boolean {
  return process.env.EXPO_PUBLIC_TELEMETRY_REMOTE_ENABLED === 'true';
}
