/**
 * The redesigned landing page's copy, in one place.
 *
 * One sentence at most per thing. "Apple Home", "accessory". Plain words and
 * plain punctuation: no dashes in anything a visitor reads.
 */

export const HERO = {
  title: 'Do more with your smart home.',
  subtitle: 'Control and share your Apple Home from Android, Windows and the web, with an AI assistant built in.',
};

/**
 * The two shapes the app comes in, and where each one runs. The names are the
 * whole message: shown small beside the switch, they say "everywhere" without
 * a sentence about it.
 */
export const FORMS = {
  desktop: { label: 'Desktop', platforms: ['Mac', 'Windows', 'Linux', 'Web'] },
  mobile: { label: 'Mobile', platforms: ['iPhone', 'iPad', 'Android'] },
} as const;
export type Form = keyof typeof FORMS;

export interface Question {
  q: string;
  a: string;
}

/** The few answers someone needs before signing up. The full set is on the Plans page. */
export const QUESTIONS: Question[] = [
  {
    q: 'Do I need a Mac?',
    a: 'Not if you choose Standard. We connect to your Apple Home for you, and you need an Apple TV or HomePod at home. On Basic and Community, Homecast runs on your own Mac, which has to stay switched on.',
  },
  {
    q: 'Will this change my Apple Home?',
    a: 'No. The Apple Home app, Siri and your automations keep working exactly as they do now.',
  },
  {
    q: 'Can Agent do things without asking me?',
    a: 'It answers questions and makes everyday changes, such as switching a light off, and you can undo each one. It always asks first before unlocking or opening a door, disarming an alarm, deleting anything, sharing your home, running a scene or changing an automation. Nothing happens until you tap to confirm.',
  },
  {
    q: "Is my home's data safe?",
    a: 'Yes. Every connection is encrypted, and you can sign any device out at any time. We only store what your accessories are doing if you turn on History.',
  },
];
