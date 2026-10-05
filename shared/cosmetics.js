// Cosmetic catalogue shared by client (rendering, UI) and server (validation).
// Every item is drawn in the wearer's own operative colours, so team/character identity stays readable.
export const COSMETIC_SLOTS = [
  { id: 'hat', name: 'Hat' },
  { id: 'face', name: 'Face' },
  { id: 'back', name: 'Back' },
  { id: 'buddy', name: 'Buddy' },
];

export const COSMETICS = {
  hat: [
    { id: 'none', name: 'None' },
    { id: 'party', name: 'Party Hat' },
    { id: 'propeller', name: 'Propeller Cap' },
    { id: 'viking', name: 'Viking Helm' },
    { id: 'tophat', name: 'Fancy Top Hat' },
    { id: 'cone', name: 'Traffic Cone' },
    { id: 'crown', name: 'Tiny Crown' },
    { id: 'bunny', name: 'Bunny Ears' },
    { id: 'halo', name: 'Halo' },
    { id: 'chef', name: 'Chef Hat' },
    { id: 'duck', name: 'Rubber Duck' },
    { id: 'antenna', name: 'Boing Antennae' },
  ],
  face: [
    { id: 'none', name: 'None' },
    { id: 'mustache', name: 'Handlebar Mustache' },
    { id: 'shades', name: 'Deal-With-It Shades' },
    { id: 'clown', name: 'Clown Nose' },
    { id: 'googly', name: 'Googly Eyes' },
    { id: 'monocle', name: 'Distinguished Monocle' },
    { id: 'beard', name: 'Wizard Beard' },
    { id: 'snorkel', name: 'Snorkel' },
  ],
  back: [
    { id: 'none', name: 'None' },
    { id: 'cape', name: 'Hero Cape' },
    { id: 'wings', name: 'Angel Wings' },
    { id: 'fin', name: 'Shark Fin' },
    { id: 'windup', name: 'Wind-Up Key' },
    { id: 'teddy', name: 'Teddy Backpack' },
    { id: 'rocket', name: 'Toy Rocket' },
    { id: 'flag', name: 'Victory Flag' },
  ],
  buddy: [
    { id: 'none', name: 'None' },
    { id: 'drone', name: 'Mini Drone' },
    { id: 'duckling', name: 'Floaty Duckling' },
    { id: 'ghost', name: 'Lil Ghost' },
    { id: 'cube', name: 'Companion Cube' },
    { id: 'sun', name: 'Pocket Sun' },
    { id: 'bee', name: 'Bumble Bee' },
  ],
};

export const DEFAULT_COSMETICS = { hat: 'none', face: 'none', back: 'none', buddy: 'none' };

export function sanitizeCosmetics(c) {
  const out = { ...DEFAULT_COSMETICS };
  if (!c || typeof c !== 'object') return out;
  for (const { id } of COSMETIC_SLOTS) {
    const v = c[id];
    if (typeof v === 'string' && COSMETICS[id].some((x) => x.id === v)) out[id] = v;
  }
  return out;
}

export function randomCosmetics(rng = Math.random) {
  const out = {};
  for (const { id } of COSMETIC_SLOTS) {
    const list = COSMETICS[id];
    out[id] = rng() < 0.25 ? 'none' : list[1 + Math.floor(rng() * (list.length - 1))].id;
  }
  return out;
}
