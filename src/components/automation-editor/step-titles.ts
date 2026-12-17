/**
 * What each kind of step is, in the words a person would use for it.
 *
 * The step's own sentence ("Front Door opens") says what this one does. This
 * says what kind of thing it is, for the heading of its settings: "An accessory
 * changes". Keyed by node type, which is a fixed vocabulary.
 */
export const STEP_TITLES: Record<string, string> = {
  device_changed: 'An accessory changes',
  schedule: 'A time of day',
  webhook: 'A web address is called',
  error: 'Another automation fails',
  device_offline: 'An accessory stops responding',
  set_device: 'Set an accessory',
  run_scene: 'Run a scene',
  delay: 'Wait a while',
  notify: 'Send a notification',
  agent: 'Ask the Agent',
  http_request: 'Send a web request',
  code: 'Run code',
  virtual: 'Set a virtual accessory',
  if: 'If, otherwise',
  wait: 'Wait until something happens',
  wait_for_template: 'Wait until a formula is true',
  merge: 'Bring two paths together',
  sub_workflow: 'Run another automation',
  repeat: 'Repeat',
  choose: 'Choose one path',
  parallel: 'At the same time',
  variables: 'Remember a value',
  stop: 'Stop here',
  state: 'An accessory is in a state',
  numeric_state: 'A reading is in a range',
  time: 'A time of day',
  template: 'A formula is true',
  sun: 'Daylight',
  trigger: 'Started by',
  condition_group: 'A group of conditions',
};
