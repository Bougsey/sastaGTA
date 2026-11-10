/**
 * Pedestrian personas (pure, unit tested): a stable name / job / mood per ped from a seed
 * and the current city. Only whitelisted ids (npcPrompt.ts) so the server can validate them.
 */
import { CITY_FLAVOR, JOBS, MOODS, type ChatCityId, type Job, type LangStyle, type Persona } from '../online/shared/npcPrompt';

const NAMES: Record<LangStyle, string[]> = {
  english: ['Mike', 'Tanya', 'Dwayne', 'Rosa', 'Kevin', 'Brenda', 'Luis', 'Megan', 'Darnell', 'Kim', 'Earl', 'Jess', 'Marco', 'Shirley', 'Tyler', 'Grace'],
  hinglish: ['Raju', 'Pinky', 'Sunil', 'Asha', 'Bunty', 'Meena', 'Vikram', 'Kavita', 'Pappu', 'Sneha', 'Ganesh', 'Rekha', 'Imran', 'Pooja', 'Santosh', 'Farah'],
  kanglish: ['Manju', 'Lakshmi', 'Ravi', 'Divya', 'Suresh', 'Shwetha', 'Prakash', 'Ananya', 'Girish', 'Kavya', 'Naveen', 'Roopa', 'Arjun', 'Deepa', 'Kiran', 'Nandini'],
};

/** jobs that fit each city (all from the shared whitelist) */
const CITY_JOBS: Record<ChatCityId, Job[]> = {
  sasta: ['office worker', 'student', 'shopkeeper', 'delivery rider', 'security guard', 'retired teacher', 'mechanic', 'nurse', 'tourist', 'construction worker', 'barista', 'street musician', 'taxi driver'],
  mumbai: ['street food vendor', 'auto driver', 'office worker', 'student', 'shopkeeper', 'delivery rider', 'security guard', 'retired teacher', 'construction worker', 'taxi driver', 'nurse'],
  bengaluru: ['software engineer', 'auto driver', 'student', 'shopkeeper', 'delivery rider', 'security guard', 'retired teacher', 'street food vendor', 'barista', 'office worker'],
};

/** mulberry32: tiny deterministic PRNG */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function cityIdFor(themeId: string): ChatCityId {
  return Object.prototype.hasOwnProperty.call(CITY_FLAVOR, themeId) ? (themeId as ChatCityId) : 'sasta';
}

export function langFor(city: ChatCityId): LangStyle {
  return CITY_FLAVOR[city].lang;
}

export function makePersona(seed: number, themeId: string, district = ''): Persona {
  const city = cityIdFor(themeId);
  const r = rng(seed);
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(r() * a.length) % a.length];
  const name = pick(NAMES[langFor(city)]);
  const job = pick(CITY_JOBS[city]);
  const mood = pick(MOODS);
  const age = job === 'student' ? 17 + Math.floor(r() * 8) : job === 'retired teacher' ? 60 + Math.floor(r() * 18) : 20 + Math.floor(r() * 40);
  return { name, job, mood, age, city, district: district.replace(/[^\p{L}\p{N} .'-]/gu, '').slice(0, 32) };
}

export { JOBS };
