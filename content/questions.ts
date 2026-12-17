/**
 * All game content lives here. Edit freely: the build validates it
 * (tests/content.test.ts runs before every `npm run build`).
 *
 * Rules:
 * - Questions are written in the ASKER's voice, in sentence case. The UI uppercases them.
 * - Wildcards are written WITHOUT a "WILDCARD:" prefix. The UI adds the tag.
 * - Blank-fill questions use `__________` (10 underscores).
 * - Every round needs at least 14 questions and 2 wildcards, with no duplicates or empty strings.
 * - Finale: the first 4 questions are played in order, then the first wildcard.
 */

export type RoundId = 'perception' | 'connection' | 'reflection';

export type Round = {
  id: RoundId;
  num: 1 | 2 | 3;
  name: string;
  blurb: string;
  questions: string[];
  wildcards: string[];
};

export type Finale = { name: string; blurb: string; questions: string[]; wildcards: string[] };

export const ROUNDS: Round[] = [
  {
    id: 'perception',
    num: 1,
    name: 'Perception',
    blurb: 'First impressions and the stories we tell ourselves about each other. Guess boldly; being wrong is half the fun.',
    questions: [
      'What do you think I was like as a kid?',
      'What was your very first impression of me?',
      'What do you think I do on a slow Sunday morning?',
      'What kind of music do you think I play when nobody is listening?',
      'Do you think I am a morning person or a night owl? Why?',
      'What do you think my friends tease me about?',
      'What do you think I would be famous for, if I were famous?',
      'What do you think my comfort food is?',
      'Do you think I keep my plants alive?',
      'What job do you think I would be secretly great at?',
      'What do you think my phone lock screen looks like?',
      'What do you think I was like in high school?',
      'What do you think is the most spontaneous thing I have ever done?',
      'If I had a theme song, what would it be?',
      'What do you think I spend too much money on?',
      'Do you think I cry at movies? Which kind?',
      'What do you think my love language is?',
      'What do you think I am most proud of?',
      'What city do you think I would move to if I could start over?',
      'What do you think my biggest pet peeve is?',
      'What do you think I order at a coffee shop?',
      'What do you think I was nervous about the first time we met?',
      'Do you think I am more of a planner or a go-with-the-flow person?',
      'What fictional character do you think I relate to most?',
      'What do you think I would do with a free afternoon and no phone?',
      'What do you think is the last thing that made me laugh really hard?',
      'Which of my habits do you think I picked up from my family?',
      'What do you think I look for in a friend?',
      'What do you think I am secretly competitive about?',
      'Finish this sentence: you seem like the kind of person who __________.',
    ],
    wildcards: [
      'Both of you: on the count of three, say the first word that comes to mind when you think of the other person.',
      'Swap phones for 30 seconds and look at each other\'s most recent photo. Explain the story behind it.',
      'Both of you: describe the other person using only three emojis, then explain your picks.',
      'Each of you guesses the other\'s middle name or nickname. Closest guess wins bragging rights.',
      'Sit in silence and look each other in the eyes for 30 seconds. Laughing is allowed.',
    ],
  },
  {
    id: 'connection',
    num: 2,
    name: 'Connection',
    blurb: 'Questions about who you are, together and apart. Answer honestly; nobody is keeping score.',
    questions: [
      'What is something you have never told me but wish I knew?',
      'When did you last feel truly at home, and where were you?',
      'What is a small thing I do that you notice?',
      'What is a lesson you learned the hard way?',
      'What do you think we have most in common?',
      'What is something about me you are still curious about?',
      'What is a memory you return to when you need comfort?',
      'What part of your day do you look forward to most?',
      'Who in your life has shaped you the most, and how?',
      'What is one thing you are working on about yourself right now?',
      'When do you feel most like yourself?',
      'What does a perfect day with me look like to you?',
      'What is something you changed your mind about recently?',
      'What is a compliment you received that stuck with you?',
      'What do you wish people asked you about more often?',
      'What is something that always makes you feel cared for?',
      'What is a dream you have quietly given up on, or not yet?',
      'What do you think I could teach you?',
      'What is something you could teach me?',
      'What tradition would you like to start with someone you love?',
      'How do you usually show someone that you like them?',
      'What is something you are afraid I might think about you?',
      'What do you need from people when you are having a bad day?',
      'What is the kindest thing a stranger has ever done for you?',
      'What makes you feel brave?',
      'What is a question you are afraid to ask me?',
      'What is something you admire about the way I live my life?',
      'When have you felt closest to me so far?',
      'What would you want to do together that we have not done yet?',
      'I feel most connected to people when __________.',
    ],
    wildcards: [
      'Both of you: share a song that reminds you of the other person, then play ten seconds of it.',
      'Write down one word that describes how you feel right now. Reveal at the same time.',
      'Both of you: say one thing you appreciate about this moment.',
      'Text or call someone you love and tell them why you are grateful for them. Skip freely if you would rather not.',
      'Each of you plans the first hour of a dream day together, in one minute or less.',
    ],
  },
  {
    id: 'reflection',
    num: 3,
    name: 'Reflection',
    blurb: 'The deep end. Take your time with these, and remember you can always pass.',
    questions: [
      'What is something you are still healing from?',
      'What do you think you deserve more of in your life?',
      'What does love look like to you, day to day?',
      'What part of yourself do you find hardest to show people?',
      'What do you think your younger self would think of you now?',
      'What is something you forgive yourself for?',
      'What do you think I am most afraid of?',
      'What is a version of yourself you are trying to grow into?',
      'When did you last surprise yourself?',
      'What is a fear that has held you back, and is it still true?',
      'What does it feel like to be really seen by someone?',
      'What do you hope people say about you when you are not in the room?',
      'What is something you wish you could say to someone from your past?',
      'What do you think you are here to learn?',
      'What has been the hardest goodbye of your life so far?',
      'What do you want to be remembered for?',
      'What is something you are proud of that nobody congratulated you for?',
      'Where in your life do you feel stuck?',
      'What would you do differently if you knew nobody would judge you?',
      'What does it mean to you to feel safe with someone?',
      'What is a belief about yourself that you are learning to let go of?',
      'What do you think I need to hear right now?',
      'What part of your story are you still writing?',
      'What do you think holds you back from asking for help?',
      'When have you felt most alone, and what got you through it?',
      'What is a promise you made to yourself that you intend to keep?',
      'What do you hope I take away from tonight?',
      'What do you think makes you hard to love, and why might you be wrong?',
      'If you could go back to any moment in your life and stay a little longer, which would it be?',
      'The bravest thing I have ever done is __________.',
    ],
    wildcards: [
      'Hug each other for ten seconds, if you are both up for it.',
      'Both of you: finish the sentence "Right now, I feel..." without stopping to think.',
      'Each of you writes a one-line note to the other to read later. Exchange them now.',
      'Both of you: share the moment from tonight that you will remember most.',
    ],
  },
];

export const FINALE: Finale = {
  name: 'Closing',
  blurb: 'A few final questions to close the game. Thank each other for showing up.',
  questions: [
    'What do you think I should know about myself?',
    'What did you learn about me tonight that surprised you?',
    'How do you feel about me now compared to when we started?',
    'What would you like to ask me that you have not asked yet?',
    'What is one thing you hope we do again?',
    'What part of tonight would you keep forever?',
  ],
  wildcards: [
    'Both of you: write a short note to the other and read it only when you are apart.',
  ],
};

export const CARDS_PER_ROUND = { short: 6, standard: 10, long: 14 } as const;
export type GameLength = keyof typeof CARDS_PER_ROUND;

export const LENGTH_LABELS: Record<GameLength, string> = {
  short: 'Short · ~25 min',
  standard: 'Standard · ~45 min',
  long: 'Long · 1 hr+',
};
