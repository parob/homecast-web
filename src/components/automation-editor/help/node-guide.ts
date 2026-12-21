// Where the docs explain each automation step

/** The steps that have help of their own: node type → its file in the docs. */
export const HELP_FILES: Record<string, string> = {
  device_changed: 'device-changed',
  schedule: 'schedule',
  webhook: 'webhook',
  set_device: 'set-device',
  run_scene: 'run-scene',
  virtual: 'virtual',
  delay: 'delay',
  notify: 'notify',
  http_request: 'http-request',
  code: 'code',
  agent: 'agent',
  if: 'if',
  wait: 'wait',
  merge: 'merge',
  sub_workflow: 'sub-workflow',
};

const GUIDE = 'https://docs.homecast.cloud/guides/automations';

/** The guide page about a step, or the guide's front page for one that has none. */
export function nodeGuideUrl(nodeType: string): string {
  const file = HELP_FILES[nodeType];
  if (!file) return `${GUIDE}/`;
  return `${GUIDE}/${file === 'virtual' ? 'set-virtual-accessory' : file}`;
}
