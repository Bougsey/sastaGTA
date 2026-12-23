/** Full-screen "that didn't work" card with plain-language choices (title bundle: keep it tiny). */
export interface CrashChoice {
  label: string;
  primary?: boolean;
  run: () => void;
}

export function showCrash(heading: string, text: string, choices: CrashChoice[]): void {
  hideCrash();
  const el = document.createElement('section');
  el.id = 'oops';
  el.setAttribute('role', 'alertdialog');
  const box = document.createElement('div');
  const h = document.createElement('h2');
  h.textContent = heading;
  const p = document.createElement('p');
  p.textContent = text;
  const row = document.createElement('div');
  row.className = 'title-buttons';
  for (const c of choices) {
    const b = document.createElement('button');
    b.textContent = c.label;
    if (c.primary) b.className = 'primary';
    b.addEventListener('click', () => {
      hideCrash();
      c.run();
    });
    row.appendChild(b);
  }
  box.append(h, p, row);
  el.appendChild(box);
  document.body.appendChild(el);
  row.querySelector<HTMLButtonElement>('.primary')?.focus();
}

export function hideCrash(): void {
  document.getElementById('oops')?.remove();
}
