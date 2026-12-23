/**
 * "What's new" (lazy chunk): shown once on the title screen after an update with new things to
 * try, and any time from the ✨ button. `NEWS_ID` goes up with each batch of notes.
 */
export const NEWS_ID = 49;
const SEEN_KEY = 'sasta.news.seen';

const NOTES: [string, string][] = [
  ['🏎 Smoother Mumbai', 'The game no longer re-measures thousands of buildings, signs and wires that never move, so the Indian cities run noticeably smoother. The street you start on also has people on it from the first second.'],
  ['🥻 Dressed for the street', 'Up close, people in India now wear what they should: sarees, salwar kameez, kurtas, lungis, burqas, turbans and proper beards, all moving as they walk. No more ragged sleeves or trouser hems on anyone, you included.'],
  ['⚡ No more frozen start', 'The game used to hang for several seconds after pressing Play on a first visit. That work now happens behind the loading bar.'],
  ['🌇 Real sunsets, real masks', 'On Medium and High graphics the evening sky now turns orange and red instead of staying midday blue. On High, robbers wear their masks, crews their colours and police their uniforms. Indian streets draw about a third less geometry, with no change in looks.'],
  ['📖 A proper guide', 'How to play, on the title screen: how the cops think, how to make steady money, how to get to the US, and every control.'],
  ['🇮🇳 You start in India now', 'New games begin in Mumbai or Bengaluru: pick on the title screen. The US is a trip: get a visa at the consulate, buy a ticket, then fly or sail. Old saves stay where they were.'],
  ['🛺 Streets that look the part', 'Black-and-yellow kerbs, zig-zag pavers, potholes with water in them, speed breakers, dust, patched roads, shaded avenues and shops stacked to the ceiling. A metro runs over the main avenue. Mumbai has its arch and sea link, Bengaluru its grand assembly house and rows of trees.'],
  ['🎵 A soundtrack', 'The music follows what you are doing: easy when you wander, tense when shots go off, all drums when the cops are on you. Two new radio stations too. Settings has a music slider.'],
  ['🚨 The US got rough', 'Muggings, armed hold-ups and crew shootouts break out around you. Crooks wear masks or crew colours and show red on the map. Stop them for cash, or catch them running for a bigger reward.'],
  ['🙏 Street life in India', 'People ask for help outside temples and at signals: F gives a few rupees and gets you a blessing. Now and then two men come to blows over a scooter; F breaks it up.'],
  ['💰 Double your pay', 'After a job, press Y to watch a short ad and get paid twice. The pause menu has more free stuff: coins, ammo, a car repair, and losing the cops.'],
  ['🛟 Fewer crashes', 'If one part of the game trips up, the rest keeps running. Falling through the map puts you back on the street, and if the game does stop you get a clear message and your save is safe.'],
  ['🧢 Hats & shades', 'The Look tab in your profile now has a cap, beanie, fedora, straw hat or bandana in seven colours, plus sunglasses. They show up on your character straight away.'],
  ['🎯 Rifles held properly', 'Rifles, shotguns, SMGs and the sniper are now carried across the chest in both hands, and when you aim the stock tucks into your shoulder with your other hand on the foregrip. The bazooka rides on your shoulder. Reloading lowers the gun while your other hand swaps the magazine, and sprinting widens the view a touch.'],
  ['👮 Slip the search', 'Once the cops lose sight of you they search with their eyes forward: their sight cones show on the minimap in yellow. Stay out of the cones (and out of the red search circle) and the stars fade. Right up close they still notice you.'],
  ['🚶 Smoother on foot', 'Your character now speeds up and slows down with a little weight instead of snapping, keeps momentum through a jump, and C (or Caps Lock) toggles a proper walk. Kerbs and steps no longer stop you dead, and the rare freeze in the middle of the street is gone. Aiming while moving keeps the gun up: you strafe and backpedal, and your body follows the aim up and down. Jumps are more forgiving: Space just after stepping off a ledge still jumps, a press just before landing jumps again on touchdown, and a stray press in mid-air no longer makes you hop seconds later.'],
  ['🧍 Real people up close', 'On Low and Medium graphics the people nearest you now use the full 3D models (dressed in their own clothes) instead of the blocky stand-ins; the crowd further off stays light so the game keeps running smoothly.'],
  ['🏙️ Street-level shops', 'Downtown towers now have glass shopfronts at street level that glow after dark, with stone ledges and cornices.'],
  ['💥 Hits that land', 'Headshots, kills, big crashes and blasts you set off get a split-second freeze-frame, kills flash a red X, and red arcs show which way the shots are coming from. Turn the camera effects off under Settings, Camera feel.'],
  ['🔊 Gunfire that echoes', 'Shots, blasts and horns now ring off the buildings: a sharp slap-back in narrow streets and alleys, almost nothing out in the open. Rounds that just miss you crack past your head.'],
  ['🏎️ Drift cam & near misses', 'In a slide the camera swings toward where you are really going, and leans into hard corners. Scrape past moving traffic at speed without touching it for NEAR MISS cash; chain them for a combo.'],
  ['🏃 New walk and run', 'Heel-to-toe walking with a hip sway, driving arms when you run, high knees when you sprint. You lean into turns and into the push-off, and look around while standing.'],
  ['🏠 A real safehouse', 'Sleep till morning (saves and heals), raid the fridge, restock from the weapon locker once a day, change your look at the wardrobe, or watch TV.'],
  ['🍸 Nights out', 'Clubs: ask the DJ for another track, or book a VIP booth. Pubs: arm-wrestle the regulars for a bet. A few drinks and the steering wheel has a mind of its own.'],
  ['⭐ Seven stars & the army', 'Wanted levels now go to 7. At 6-7 stars army squads hunt you on foot. Fly your own plane or helicopter into a country without a visa and you arrive over the city with the army already scrambled.'],
  ['👀 People notice things', 'Point a gun at someone facing you and they panic (or pull their own); backs turned, they never see it. People in the path of your car dive left or right, and a few vault the bonnet and roll over the windscreen.'],
  ['🚁 Helicopters with weight', 'Lift off before you can fly forward; it takes a few seconds to reach top speed and keeps drifting when you let go.'],
  ['🚀 Bazooka & marksman rifle', 'Gun shops in every city now sell a Bazooka (7) that fires real rockets and a Marksman Rifle (6) with a deep scope, plus parachutes and a grappling rope. Tanks laugh at bullets; it takes rockets.'],
  ['🧗 Climb, rope, parachute', 'Climb walls up to 3 m, grab ledges mid-jump, and with a rope press Z at a roof edge to get hauled up. You only have a parachute if you bought one or took the one under an aircraft seat.'],
  ['🏍️ Bikes feel alive', 'Space locks the rear wheel: it squeals and slides out (overdo it and you go down). The rider hangs off in corners and tucks at speed. Diving out of a fast car hurts.'],
  ['📞 Your phone (N)', 'Press N, then 1-3 to call: the mechanic fixes the car you are sitting in, the lawyer talks one wanted star away (up to 3), the doctor patches you up. Each costs money and needs a breather between calls. On a touch screen, tap 📱.'],
  ['📯 Horns that work', 'Honk (H) and people in the road step aside, strays scatter, and a cow lying in the road gets up and ambles off. On foot next to an auto, H haggles the fare down (or he refuses to go).'],
  ['📱 Play on your phone', 'Touch controls: left thumb moves / steers, drag on the right to look, big buttons for fire, jump, enter and run (resize them in Settings). Install the game (⬇ on the title screen) to play offline like an app.'],
  ['👤 Profile & character creator', 'Your profile has career stats, achievements, a daily streak and a Look tab: pick body, skin, hair and clothes. Share a stats card with friends.'],
  ['💃 B: street dance', 'Dance anywhere: people stop to watch, some dance along and toss tips. Dance next to a wedding baraat and they pull you in.'],
  ['🐕 Adopt a street dog', 'Press F next to a stray. Sheru (or Buddy) follows you around, keeps up when you run and bites anyone who picks a fight with you.'],
  ['🚓 Vigilante', 'Get in a police car and press J: chase down fleeing criminals for cash. Every catch makes the next one faster.'],
  ['💸 Bribe the cops', 'At 1-2 stars, press F next to an officer or a stopped police car. Indian cops usually take it. Some don\'t…'],
  ['👜 Stop, thief!', 'Now and then someone gets their bag snatched near you. Catch the thief (red marker) for a reward.'],
  ['🏏 Gully cricket', 'Stand at the stumps of a street cricket match and press F to bat an over. Time your F as the ball arrives.'],
  ['🎆 Nights & storms', 'Fireworks over the rooftops, lightning and thunder in heavy rain, and breaking news about your exploits.'],
  ['🏎 Car meets & tyres', 'Sasta City car meets park loud fast cars nearby (orange blip). Shoot out tyres, and watch out: cops go for yours at 3 stars.'],
  ['⚙ Graphics', 'A Graphics button on the title screen: it detects your device and lets you set resolution, shadows, crowds, view distance and an FPS limit.'],
];

export function shouldShowNews(storage: Pick<Storage, 'getItem'> | null): boolean {
  try {
    return Number(storage?.getItem(SEEN_KEY) ?? 0) < NEWS_ID;
  } catch {
    return false;
  }
}

export function openWhatsNew(storage: Pick<Storage, 'setItem'> | null): void {
  if (document.querySelector('.wn-modal')) return;
  try {
    storage?.setItem(SEEN_KEY, String(NEWS_ID));
  } catch {
    /* storage blocked */
  }
  const m = document.createElement('div');
  m.className = 'wn-modal';
  m.style.cssText = 'position:fixed;inset:0;z-index:40;display:grid;place-items:center;background:rgba(0,0,0,.62)';
  m.innerHTML = `<div style="width:min(620px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;scrollbar-color:rgba(255,255,255,.25) transparent;scrollbar-width:thin;background:var(--panel,#0b0f15);border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:22px;color:var(--text,#fff);position:relative">
    <button data-x style="position:absolute;top:10px;right:12px;background:none;border:0;color:inherit;font-size:24px;cursor:pointer" aria-label="Close">×</button>
    <h2 style="margin:0 0 12px;letter-spacing:.08em;text-transform:uppercase">What's new</h2>
    ${NOTES.map(([t, d]) => `<div style="margin:0 0 12px"><b style="font-size:17px">${t}</b><div style="color:var(--muted,#9aa);font-size:14px;line-height:1.45;margin-top:2px">${d}</div></div>`).join('')}
    <button data-x class="primary" style="margin-top:6px">Let's go</button></div>`;
  document.body.appendChild(m);
  const close = () => {
    m.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  document.addEventListener('keydown', onKey, true);
  m.addEventListener('click', (e) => {
    if (e.target === m || (e.target as HTMLElement).closest('[data-x]')) close();
  });
}
