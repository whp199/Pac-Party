// SPDX-License-Identifier: AGPL-3.0-or-later
import type { CharId, GloomyKind, TreatKind } from './types';

export interface AbilityInfo {
  name: string;
  /** One sentence for the character select screen. */
  text: string;
  /** Seconds it lasts; 0 = instant. */
  seconds: number;
}

export type LineKind = 'pick' | 'start' | 'hug' | 'cake' | 'treat' | 'favourite' | 'ability' | 'bump' | 'clear' | 'over';

export interface CharInfo {
  id: CharId;
  name: string;
  title: string;
  /** One or two sentences for the character select screen. */
  bio: string;
  accent: string;                 // UI and particles
  accent2: string;
  favourite: TreatKind;
  ability: AbilityInfo;
  lines: Record<LineKind, string[]>;
}

export const ROSTER: Record<CharId, CharInfo> = {
  gemma: {
    id: 'gemma', name: 'Pac-Gemma', title: 'Resident DJ',
    bio: 'Smug beret, sky-blue waves and a DJ set that never ends. She will beat you to the shortcake.',
    accent: '#5ecbff', accent2: '#ff9ec4', favourite: 'shortcake',
    ability: { name: 'Bass Drop', text: 'Drops the bass: every gloomy nearby is stunned by the shockwave.', seconds: 0 },
    lines: {
      pick: ['Good choice, Captain! Waka-waka-NYO~!', 'Heh~ of course you picked me, nyo~'],
      start: ['Decks hot, frosting fresh. Keep up, nyo~!', 'Do not stare at my beret. Watch the maze!'],
      hug: ['F-fine, ONE hug! Nyo~', 'Party line, right behind me!', 'Hmph. You are warm.'],
      cake: ['PARTY CAKE! Hugs for everyone, nyo~!', 'Who is gloomy NOW?!'],
      treat: ['Mine! I chomped it first!', 'Nyo~! Sugar rush!'],
      favourite: ['Shortcake! The strawberry is MINE, nyo~!'],
      ability: ['BASS DROP! NYO~!!', 'Three, two, one... DROP!'],
      bump: ['Hey! Watch the beret!', 'I let you do that, dummy!'],
      clear: ['Encore? Encore! Nyo~', 'And THAT is a set, Captain.'],
      over: ['Rewind! We are running that back, nyo~'],
    },
  },
  neon: {
    id: 'neon', name: 'Pac-Neon', title: 'Midnight Selector',
    bio: "Gemma's cool, luminous older sister. She glides through trouble without spilling a crumb.",
    accent: '#38f2ff', accent2: '#ff5cd6', favourite: 'donut_choco',
    ability: { name: 'Night Drive', text: 'Races ahead on a ribbon of light and slips right through gloomies.', seconds: 3 },
    lines: {
      pick: ['Evening, Captain. Lights low, speed high.', "Let's ride."],
      start: ['Eyes on the ribbon.', 'Smooth lines. No rush.'],
      hug: ['Stay close. I know the way.', 'Even I cannot stay cool around you.'],
      cake: ['The night just got sweeter.', 'Everyone gets a hug. House rules.'],
      treat: ['Mm. Midnight snack.', 'Smooth finish.'],
      favourite: ['Dark chocolate. Good taste.'],
      ability: ['Night Drive.', 'Catch the tail-lights.'],
      bump: ['...That one was dragging.', 'Careful with the ribbons.'],
      clear: ['Clean run, Captain.', 'Fade out on the good part.'],
      over: ['Every set ends. We go again tomorrow.'],
    },
  },
  mini: {
    id: 'mini', name: 'Pac-Mini', title: 'Two of a Kind',
    bio: 'Half midnight, half snow, all heart. Small, quick, and never quite where you expect her.',
    accent: '#26d9cf', accent2: '#44d668', favourite: 'cupcake',
    ability: { name: 'Split Decision', text: 'Leaves a decoy behind. Gloomies chase the wrong Mini.', seconds: 6 },
    lines: {
      pick: ['Heads or tails? Both!', 'Small model, big appetite!'],
      start: ['Left side ready. Right side ready!', 'Zoom zoom!'],
      hug: ['Double hug!', 'Both halves approve!'],
      cake: ['Hug them all, fifty-fifty!', 'Party mode: on AND on!'],
      treat: ['Tiny bites, many times!', 'Half now, half... also now!'],
      favourite: ['Cupcake maths: one for me, one for me.'],
      ability: ['Now there are two of me!', 'Which one is the real Mini?'],
      bump: ['Ow! That was my good side!', 'Both sides felt that.'],
      clear: ['A hundred percent! Fifty plus fifty!', 'Too quick for you!'],
      over: ['Best two out of three?'],
    },
  },
  dipsy: {
    id: 'dipsy', name: 'Pac-Dipsy', title: 'Deep Thinker',
    bio: 'Round glasses, twin buns and a plan for every corner. Give her a second and she has already solved it.',
    accent: '#3976f5', accent2: '#f2c549', favourite: 'matcha_roll',
    ability: { name: 'Deep Think', text: 'Thinks so hard that the world slows down around her.', seconds: 5 },
    lines: {
      pick: ['I have considered this maze from forty-two angles.', 'Hmm. Yes. Good.'],
      start: ['Wait. Let me think... Go left. Probably.', 'Step one: snacks.'],
      hug: ['Conclusion: hugs are optimal.', 'You are now part of the plan.'],
      cake: ['As predicted: cake.', 'Therefore, everyone gets a hug.'],
      treat: ['Verified: delicious.', 'Dessert was the optimal move.'],
      favourite: ['Matcha improves reasoning. Source: me.'],
      ability: ['Hmm... let me think...', 'Thinking. Please hold.'],
      bump: ['An edge case!', 'My glasses!'],
      clear: ['Proof complete.', 'Solved, step by step.'],
      over: ['Wait. I see the mistake now.'],
    },
  },
  kimi: {
    id: 'kimi', name: 'Pac-Kimi', title: 'Long-Haired Traveller',
    bio: 'Silver hair that goes on for pages. She remembers every pearl she has ever met.',
    accent: '#dfe6fa', accent2: '#8f9ac0', favourite: 'macaron_tower',
    ability: { name: 'Long Context', text: 'Sweets from far down every corridor come floating to her.', seconds: 5 },
    lines: {
      pick: ['I remember you. Hello again.', 'My hair needs its own lane.'],
      start: ['Once upon a time, in a maze...', 'I will take the scenic route.'],
      hug: ['I will remember this one.', 'Mind the hair. ...Never mind. Hug.'],
      cake: ['The chapter with the cake!', 'Gather round, little ones.'],
      treat: ['Noted. Delicious.', 'I shall remember this bite.'],
      favourite: ['A tower of macarons. A short story.'],
      ability: ['It is all in context.', 'Come here, little sweets.'],
      bump: ['That was not in my notes.', 'My bow!'],
      clear: ['The end. For now.', 'A fine chapter.'],
      over: ['Every story has a sequel.'],
    },
  },
  chonk: {
    id: 'chonk', name: 'Pac-Chonk', title: 'Le Grand Gourmand',
    bio: 'Fiery fluff, golden bell, bottomless tummy. If it has frosting, it is already gone.',
    accent: '#ff7a26', accent2: '#ffd23f', favourite: 'donut_pink',
    ability: { name: 'Big Chonk', text: 'Grows huge. Nobody can stay gloomy inside a hug that big.', seconds: 4 },
    lines: {
      pick: ['Mrrp! Is it dinner?', 'Did someone say donut?!'],
      start: ['Bon appetit!', 'I smell frosting!'],
      hug: ['Fluffy hug attack!', 'Purrrrr...'],
      cake: ['CAKE! CAKE! CAKE!', 'Save me the top tier!'],
      treat: ['Nom! Nom nom!', 'Encore! Seconds! Thirds!'],
      favourite: ['DONUT! A pink one! With SPRINKLES!'],
      ability: ['BIG. CHONK.', 'I am not round. I am GRAND.'],
      bump: ['Hsss! Rude!', 'My tail! Wait, I have a tail?'],
      clear: ['Plate: clean.', 'Is there dessert after dessert?'],
      over: ['Nap time. Then snacks.'],
    },
  },
  inky: {
    id: 'inky', name: 'Pac-Inky', title: 'Quiet Artist',
    bio: 'Says little, drips a lot. Her drawings have a way of getting stuck to people.',
    accent: '#a56bff', accent2: '#c8cad8', favourite: 'berry_tart',
    ability: { name: 'Ink Slick', text: 'Trails sticky ink. Gloomies that step in it get stuck.', seconds: 5 },
    lines: {
      pick: ['...hi.', 'I drew you. Here.'],
      start: ['...following the lines.', 'Quiet feet.'],
      hug: ['...oh. This is nice.', 'Sorry about the ink.'],
      cake: ['...cake makes it better.', 'They only look sad.'],
      treat: ['...yum.', 'Sweet. ...More.'],
      favourite: ['Berry. Purple. Good.'],
      ability: ['Do not step on the drawing.', '...drip.'],
      bump: ['...smudged.', 'Eep.'],
      clear: ['Finished piece.', '...I like this one.'],
      over: ['...blank page. Again.'],
    },
  },
  claude: {
    id: 'claude', name: 'Pac-Claude', title: 'Sound Engineer',
    bio: 'A warm terracotta starburst with headphones and crumbs. Curious about everything, especially dessert.',
    accent: '#e08a64', accent2: '#f3c9a8', favourite: 'cinnamon_roll',
    ability: { name: 'Warm Glow', text: 'A burst of warmth calms every gloomy nearby. They forget to be cross.', seconds: 6 },
    lines: {
      pick: ['Oh, me? Happy to help. And to snack.', 'Hello! Shall we find some cake together?'],
      start: ['The room is live. Shall we?', 'I have a good feeling about this maze.'],
      hug: ['Thank you. I needed that too.', 'Come along, there is plenty for everyone.'],
      cake: ['They are not mean, just gloomy. Hug time!', 'A celebration! Everyone is invited.'],
      treat: ['I should save some. ...I did not save any.', 'Oh, that is lovely. Who baked this?'],
      favourite: ['A perfect spiral. And cinnamon!'],
      ability: ['Deep breath, everyone. It is all right.', 'A little warmth goes a long way.'],
      bump: ["Ah. You're right, I should have seen that.", 'No harm done. Mostly.'],
      clear: ['Beautifully done, everyone.', 'That was lovely. Again?'],
      over: ['Good run. I learned a few corners. Another try?'],
    },
  },
};

export interface GloomyInfo {
  kind: GloomyKind;
  name: string;
  color: string;
  /** For the how-to-play screen. */
  text: string;
}

/** Grumpy little gremlins of the machine. They only need a hug. */
export const GLOOMIES: Record<GloomyKind, GloomyInfo> = {
  oomi: { kind: 'oomi', name: 'Oomi', color: '#ff5d6c', text: 'Out of memory and out of patience. Comes straight for you.' },
  loopy: { kind: 'loopy', name: 'Loopy', color: '#ff8fd0', text: 'Stuck in a loop. Cuts you off a few steps ahead.' },
  laggy: { kind: 'laggy', name: 'Laggy', color: '#4fd8e8', text: 'Always a moment behind, then suddenly not.' },
  slop: { kind: 'slop', name: 'Slop', color: '#ffb04a', text: 'Means well. Wanders off as soon as it gets close.' },
};

export const TREAT_NAMES: Record<TreatKind, string> = {
  shortcake: 'Strawberry Shortcake',
  donut_pink: 'Pink Donut',
  donut_choco: 'Chocolate Donut',
  cupcake: 'Swirl Cupcake',
  matcha_roll: 'Matcha Roll',
  macaron_tower: 'Macaron Tower',
  berry_tart: 'Berry Tart',
  cinnamon_roll: 'Cinnamon Roll',
  giant_cake: 'Celebration Cake',
};
