/** Pieces of the optional daily background sync, one per operating system. */
export const TASK = 'TokenTrack daily sync';
export const LABEL = 'local.tokentrack.sync';
const MARK = '# tokentrack-daily-sync';

export const windowsArgs = (node: string, script: string) =>
  ['/Create', '/F', '/SC', 'DAILY', '/ST', '12:30', '/TN', TASK, '/TR', `"${node}" "${script}" sync`];

const xml = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export const macPlist = (node: string, script: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(script)}</string><string>sync</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>12</integer><key>Minute</key><integer>30</integer></dict>
</dict></plist>
`;

const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`.replaceAll('%', '\\%');
/** The crontab with our line removed and, when turning on, added again. Other lines are kept. */
export function crontab(current: string, on: boolean, node = '', script = ''): string {
  const lines = current.split('\n').filter(l => l !== '' && !l.endsWith(MARK));
  if (on) lines.push(`30 12 * * * ${quote(node)} ${quote(script)} sync >/dev/null 2>&1 ${MARK}`);
  return lines.length ? lines.join('\n') + '\n' : '';
}
