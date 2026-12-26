// The two shelves beside the wheel: lumps of each material, and glaze tiles.
import { glazeColors, glazeCSS } from './clay/glaze.js';
import { MATERIAL_KINDS } from './scene/clay-shader.js';

const press = (buttons, chosen) =>
  buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === chosen)));

function sample(name, shelf, onChoose, before = null) {
  const button = document.createElement('button');
  button.type = 'button';
  button.title = name;
  button.setAttribute('aria-label', name);
  button.onclick = onChoose;
  shelf.insertBefore(button, before);
  return button;
}

export function setupMaterialShelf(onChoose) {
  const shelf = document.getElementById('materials');
  const buttons = MATERIAL_KINDS.map((name) => sample(name, shelf, () => onChoose(name)));
  return {
    show: (material) => press(buttons, MATERIAL_KINDS.indexOf(material)),
    addSwatch: (material, canvas) => buttons[MATERIAL_KINDS.indexOf(material)].replaceChildren(canvas),
  };
}

export function setupGlazeShelf() {
  const shelf = document.getElementById('glazes');
  const intensity = document.getElementById('intensity');
  let chosen = 0;
  const choose = (i) => {
    chosen = i;
    press(buttons, i);
    shelf.style.setProperty('--chosen', glazeCSS(...glazeColors[i].slice(1)));
  };
  const buttons = glazeColors.map(([name, ...hsl], i) => {
    const button = sample(name, shelf, () => choose(i), intensity);
    button.style.setProperty('--glaze', glazeCSS(...hsl));
    return button;
  });
  choose(0);
  return { color: () => chosen, intensity: () => intensity.valueAsNumber };
}
