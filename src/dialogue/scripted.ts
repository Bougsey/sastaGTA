/**
 * Scripted small talk for free players (pure, unit tested): a tiny keyword → intent →
 * line tree, flavoured by the persona's city language and mood. Premium players get the
 * AI (`/api/npc-chat`); this is also the fallback when the AI is unavailable.
 */
import { CITY_FLAVOR, type LangStyle, type Persona } from '../online/shared/npcPrompt';
import { langFor } from './persona';

export type Intent = 'greet' | 'name' | 'job' | 'howAreYou' | 'directions' | 'police' | 'money' | 'weather' | 'food' | 'threat' | 'compliment' | 'bye' | 'other';

const KEYWORDS: [Intent, RegExp][] = [
  ['bye', /\b(bye|goodbye|see ya|later|cya|chalo|alvida|tata)\b/i],
  ['threat', /\b(kill|shoot|gun|knife|rob|punch|die|hurt|maar|marunga)\b/i],
  ['police', /\b(cops?|police|wanted|pandu|thulla|law)\b/i],
  ['name', /\b(your name|who are you|naam|hesaru|called)\b/i],
  ['job', /\b(job|work|do for a living|kaam|profession)\b/i],
  ['howAreYou', /\b(how are you|how's it going|kaise ho|kya haal|how r u|sup|wassup|what's up)\b/i],
  ['directions', /\b(where|direction|go to|find|way to|kidhar|kahan|airport|beach|harbor|garage)\b/i],
  ['money', /\b(money|cash|rich|loan|paisa|paise|rupee|dollar|broke)\b/i],
  ['weather', /\b(weather|rain|hot|sunny|cold|baarish|garmi)\b/i],
  ['food', /\b(food|eat|hungry|chai|coffee|vada|pizza|burger|dosa|khana)\b/i],
  ['compliment', /\b(nice|cool|love|great|awesome|beautiful|mast|badhiya)\b/i],
  ['greet', /\b(hi|hello|hey|yo|namaste|namaskara|salaam|hola|oi)\b/i],
];

export function classify(message: string): Intent {
  for (const [intent, re] of KEYWORDS) if (re.test(message)) return intent;
  return 'other';
}

type Lines = Record<Intent, string[]>;

const EN: Lines = {
  greet: ['Hey there. Can I help you?', 'Oh, hi. Didn\'t see you there.', 'Hello, stranger.'],
  name: ['I\'m {name}. And you are?', 'Name\'s {name}. Don\'t wear it out.'],
  job: ['I\'m a {job}. Pays the bills. Barely.', '{job}. Long hours, short pay, you know how it is.'],
  howAreYou: ['Honestly? I\'m {mood}. It\'s been a day.', 'Can\'t complain. Well, I could, but who\'d listen?'],
  directions: ['Check your map, pal. Press M, it\'s all there.', 'Head toward downtown and ask again. Everybody gets lost here.'],
  police: ['Cops? Don\'t drag me into whatever you did.', 'If the police ask, I never saw you.'],
  money: ['Money? Ha. If I had any I wouldn\'t be standing here.', 'Try doing some jobs around town. The orange markers.'],
  weather: ['Weather in {city} changes every five minutes.', 'At least it\'s not raining. Yet.'],
  food: ['There\'s a decent place two blocks down. Don\'t ask what\'s in the hot dogs.', 'I could eat. I could always eat.'],
  threat: ['Whoa, whoa. I don\'t want any trouble!', 'Back off or I\'m calling the cops!'],
  compliment: ['Aw, thanks. You\'re alright too.', 'Flattery gets you nowhere. Okay, maybe somewhere.'],
  bye: ['See you around.', 'Take care. Drive safe, if that\'s even possible here.'],
  other: ['Uh huh. Sure.', 'Not sure what you mean, but okay.', 'You\'re a strange one, you know that?', 'Interesting. Anyway...'],
};

const HI: Lines = {
  greet: ['Arre, namaste! Bolo, kya chahiye?', 'Haan bhai, kya hua?', 'Hello ji! Kaise yaad kiya?'],
  name: ['Mera naam {name} hai. Aapka?', '{name}. Poora mohalla jaanta hai mujhe, yaar.'],
  job: ['Main {job} hoon. Kaam hai, chal raha hai.', '{job}, bhai. Subah se raat tak, bas yahi.'],
  howAreYou: ['Bas, chal raha hai yaar. Thoda {mood} hoon aaj.', 'Ekdum mast! Well... almost.'],
  directions: ['Map dekho na, M dabao. Sab wahan hai.', 'Seedha jao, phir left, phir kisi aur se poocho. Simple!'],
  police: ['Police? Arre baba, mujhe kuch nahi pata!', 'Pandu log se door hi raho, bhai. Sach bol raha hoon.'],
  money: ['Paisa? Mere paas hota toh main yahan khada hota kya?', 'Kaam karo yaar, orange markers wale jobs. Paisa aayega.'],
  weather: ['{city} ka mausam? Garmi, baarish, aur phir garmi.', 'Aaj toh ekdum humid hai, yaar.'],
  food: ['Vada pav khao, best cheez hai. Cutting chai ke saath.', 'Bhook lagi? Corner pe ek stall hai, ekdum zabardast.'],
  threat: ['Arre arre! Mujhe koi lafda nahi chahiye!', 'Door raho! Main police bula dunga!'],
  compliment: ['Arre wah, thank you ji!', 'Accha laga sunke, bhai.'],
  bye: ['Chalo, milte hain!', 'Theek hai, dhyaan se jaana. Traffic dekh ke!'],
  other: ['Accha... theek hai.', 'Kya bol rahe ho, samajh nahi aaya yaar.', 'Hmm, interesting. Chalo.'],
};

const KN: Lines = {
  greet: ['Namaskara! Enu beku, guru?', 'Hello maga, what happened?', 'Oh, hi hi. Swalpa busy, but tell.'],
  name: ['I am {name}. Nimma hesaru?', '{name}. Everyone in this area knows me, guru.'],
  job: ['I am a {job}. Life is going on, swalpa adjust maadi.', '{job}. Traffic is the real job here, maga.'],
  howAreYou: ['Chennagiddini, but feeling bit {mood} today.', 'Super! Just this traffic, no?'],
  directions: ['Map nodi, press M. Everything is there, guru.', 'Go straight, take right at the signal, then ask again. Swalpa adjust maadi.'],
  police: ['Police? Ayyo, I don\'t know anything!', 'Don\'t bring police matters to me, maga.'],
  money: ['Money? This city is very costly, guru. Rent itself is sakkath.', 'Do those orange marker jobs, you will get money.'],
  weather: ['{city} weather is the best, no? Little rain, nice breeze.', 'Pleasant only. Take a jacket in the evening.'],
  food: ['Go have filter coffee and a masala dosa. Sakkath combo.', 'Hungry? There is a darshini at the corner. Banni, try.'],
  threat: ['Ayyo! I don\'t want any problem!', 'Stay away! I will call police, I\'m telling!'],
  compliment: ['Thank you, guru! Very kind.', 'Aha, nice of you, maga.'],
  bye: ['Okay, hogbanni! Take care.', 'Bye bye, see you. Careful in traffic!'],
  other: ['Hmm... okay okay.', 'Enu helthidiya? Not getting, guru.', 'Interesting, interesting.'],
};

const BY_LANG: Record<LangStyle, Lines> = { english: EN, hinglish: HI, kanglish: KN };

function fill(line: string, p: Persona): string {
  return line.replace(/\{name\}/g, p.name).replace(/\{job\}/g, p.job).replace(/\{mood\}/g, p.mood).replace(/\{city\}/g, CITY_FLAVOR[p.city].name);
}

/** Deterministic for (persona, message, turn) so tests are stable. */
export function scriptedReply(p: Persona, message: string, turn: number): { text: string; intent: Intent; ends: boolean } {
  const intent = classify(message);
  const lines = BY_LANG[langFor(p.city)][intent];
  let h = turn * 31 + message.length;
  for (let i = 0; i < message.length; i++) h = (h * 33 + message.charCodeAt(i)) | 0;
  let text = fill(lines[Math.abs(h) % lines.length], p);
  // grumpy / in-a-hurry people cut you off after a while
  if ((p.mood === 'grumpy' || p.mood === 'in a hurry') && turn >= 4 && intent !== 'bye') {
    text = langFor(p.city) === 'hinglish' ? 'Bas yaar, mujhe jaana hai. Bye!' : langFor(p.city) === 'kanglish' ? 'Sari, I have to go now, guru. Bye!' : 'Look, I gotta go. Bye.';
    return { text, intent: 'bye', ends: true };
  }
  return { text, intent, ends: intent === 'bye' || intent === 'threat' };
}

export function greeting(p: Persona): string {
  return fill(BY_LANG[langFor(p.city)].greet[p.age % BY_LANG[langFor(p.city)].greet.length], p);
}
