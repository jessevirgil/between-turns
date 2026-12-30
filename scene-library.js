// Only keys from these libraries can go into a room. The artwork lives in
// scene-art.svg and all labels are readable without the illustrations.
export const libraries = {
  'build-a-world': {
    Friends: { explorer: 'Explorer', robot: 'Robot', wizard: 'Wizard', skater: 'Skater', dragon: 'Dragon' },
    Animals: { fox: 'Fox', bunny: 'Rabbit', cat: 'Cat', bird: 'Bird', whale: 'Whale' },
    Places: { cottage: 'House', fort: 'Treehouse', tent: 'Tent', castle: 'Castle', bridge: 'Bridge' },
    Nature: { tree: 'Tree', garden: 'Flowers', mountain: 'Mountain', pond: 'Pond', sun: 'Sun' },
  },
  'vision-board': {
    Interests: { art: 'Art', ball: 'Sports', book: 'Reading', guitar: 'Music', cupcake: 'Baking' },
    Places: { mountain: 'Mountains', shore: 'Beach', tree: 'Forest', city: 'City', fort: 'Treehouse' },
    Strengths: { heart: 'Kindness', puzzle: 'Teamwork', bulb: 'Creativity', hourglass: 'Patience', lens: 'Curiosity' },
    'To try': { tent: 'Camping', garden: 'Gardening', bike: 'Cycling', boat: 'Sailing', rocket: 'Space travel' },
  },
};

export const sceneLimit = 32;
export const sceneSizes = ['Small', 'Medium', 'Large'];

export function sceneLabels(game) {
  return Object.assign({}, ...Object.values(libraries[game]));
}
