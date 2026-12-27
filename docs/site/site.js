const grid = document.querySelector('.grid');
for (const [part, steps] of Object.entries({ Kick:[1,5,9,13], Snare:[5,13], Hat:[3,7,11,15] })) {
  const name = document.createElement('b');
  name.textContent = part;
  grid.append(name);
  for (let step=1; step<=16; step++) {
    const cell = document.createElement('span');
    if (steps.includes(step)) cell.className = 'hit';
    grid.append(cell);
  }
}

const demo = document.querySelector('.demo');
const panels = document.querySelectorAll('[data-view]');
for (const panel of panels) {
  panel.addEventListener('toggle', () => {
    if (!panel.open) return;
    demo.src = 'site/' + panel.dataset.view + '.png';
    demo.alt = panel.querySelector('summary').textContent;
  });
}

function followAnchor() {
  const target = document.getElementById(location.hash.slice(1));
  if (target instanceof HTMLDetailsElement) target.open = true;
}
addEventListener('hashchange',followAnchor);
followAnchor();

if (navigator.clipboard) {
  for (const pre of document.querySelectorAll('pre')) {
    const button = document.createElement('button');
    button.textContent = 'Kopieren';
    button.addEventListener('click',async () => {
      try {
        await navigator.clipboard.writeText(pre.querySelector('code').textContent);
        button.textContent = 'Kopiert ✓';
      } catch {
        button.textContent = 'Bitte manuell kopieren';
      }
      setTimeout(() => { button.textContent = 'Kopieren'; },2000);
    });
    pre.append(button);
  }
}
