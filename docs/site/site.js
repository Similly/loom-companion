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
    demo.alt = panel.dataset.alt;
  });
}

function followAnchor() {
  const moved = new Map([["#setup","connect"],["#usb","connect"],["#firmware","install"],["#app","start"],["#hilfe","checks"],["#rueckweg","recovery"]]);
  if (moved.has(location.hash)) return location.replace("app/guide.html#" + moved.get(location.hash));
  const target = document.getElementById(location.hash.slice(1));
  if (target instanceof HTMLDetailsElement) target.open = true;
}
addEventListener('hashchange',followAnchor);
followAnchor();

// Isolated preview using four CC0 one-shots from the Studio library.
const kit = [
  ['Kick',612821,[1,5,8,11,13]],
  ['Snare',612824,[5,13]],
  ['Hi-hat',612819,[1,3,5,7,9,11,14,15]],
  ['Clap',388430,[13]]
];
const play = document.querySelector('#play');
const tempo = document.querySelector('#tempo');
const caption = document.querySelector('figcaption');
const hint = caption.textContent;
let selected = 0;
let pattern, context, buffers, timer, current;
let playing = false;

function sound(track, time) {
  const source = context.createBufferSource();
  source.buffer = buffers[track];
  const level = context.createGain();
  level.gain.value = [0.55,0.32,0.18,0.22][track];
  source.connect(level).connect(context.destination);
  source.start(time);
}

async function prepare() {
  context ??= new AudioContext();
  await context.resume();
  buffers ??= Promise.all(kit.map(async ([,id]) => {
    const response = await fetch('app/samples/hit-' + id + '.wav');
    return context.decodeAudioData(await response.arrayBuffer());
  }));
  buffers = await buffers;
}

function reportError() {
  buffers = null;
  stopBeat();
  caption.textContent = 'Audio unavailable. Check your connection and try again.';
}

function button(parent, label, action) {
  const item = document.createElement('button');
  item.textContent = label;
  item.onclick = action;
  document.querySelector(parent).append(item);
  return item;
}

const tracks = kit.map(([name], index) => button('.tracks', name, () => {
  selected = index;
  render();
}));
const pads = Array.from({length:16}, (_,index) => button('.pads',index+1, () => {
  const track = selected;
  const steps = pattern[track];
  if (!steps.delete(index+1)) {
    steps.add(index+1);
    if (!playing) prepare().then(() => sound(track,0)).catch(reportError);
  }
  render();
}));

function render() {
  tracks.forEach((track,i) => track.setAttribute('aria-pressed',i===selected));
  pads.forEach((pad,i) => {
    pad.setAttribute('aria-label',kit[selected][0]+' step '+(i+1));
    pad.setAttribute('aria-pressed',pattern[selected].has(i+1));
  });
  document.querySelector('.screen strong').textContent = '0'+(selected+1)+' / '+kit[selected][0];
  const bars = Array.from({length:150},(_,i) => {
    const height = 2+37*Math.exp(-(i%[50,30,15,75][selected])/16)*(.4+.6*Math.abs(Math.sin(i*12.32)));
    return 'M'+(2*i)+' '+(40-height)+'v'+2*height;
  });
  document.querySelector('.screen svg').innerHTML = '<path stroke="currentColor" stroke-width="1.5" d="'+bars.join('')+'"/>';
}

function stopBeat() {
  playing = false;
  clearTimeout(timer);
  current?.classList.remove('current');
  play.textContent = '▶';
  play.setAttribute('aria-label','Play beat');
}

play.onclick = async () => {
  if (playing) return stopBeat();
  playing = true;
  play.textContent = '■';
  play.setAttribute('aria-label','Stop beat');
  caption.textContent = hint;
  play.disabled = true;
  try {
    await prepare();
    let next = context.currentTime;
    let step = 0;
    function tick() {
      if (!playing) return;
      next = Math.max(next,context.currentTime);
      pattern.forEach((steps,i) => {
        if (steps.has(step+1)) sound(i,next);
      });
      current?.classList.remove('current');
      current = pads[step];
      current.classList.add('current');
      step = (step+1)%16;
      next += 15/tempo.value;
      timer = setTimeout(tick,(next-context.currentTime)*1000-12);
    }
    tick();
  } catch {
    reportError();
  } finally {
    play.disabled = false;
  }
};
tempo.oninput = () => document.querySelector('output').value = tempo.value;
function resetPattern() {
  stopBeat();
  selected = 0;
  pattern = kit.map(([, ,steps]) => new Set(steps));
  tempo.value = tempo.defaultValue;
  tempo.oninput();
  render();
}
document.querySelector('#reset').onclick = resetPattern;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopBeat();
});
resetPattern();
