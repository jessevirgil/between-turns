// The actions illustrate strengths. Never assign a score or a type to a player.
const stories = [
  {
    art: 'bridge',
    scene: 'A toy bridge falls down just before the parade.',
    paths: [
      ['Try a new shape for the bridge.', 'Creativity'],
      ['Ask a friend to hold one end.', 'Teamwork'],
      ['Look closely at where it broke.', 'Curiosity'],
    ],
    followUp: 'How could two of those ideas work together?',
  },
  {
    art: 'dragon',
    scene: 'A little dragon is learning to fly. So far it can only hop.',
    paths: [
      ['Practice one small jump each day.', 'Persistence'],
      ['Watch how a bird spreads its wings.', 'Curiosity'],
      ['Take a break and rest those wings.', 'Patience'],
    ],
    followUp: 'What might make the next jump a little easier?',
  },
  {
    art: 'garden',
    scene: 'The seeds in the class garden haven’t sprouted yet.',
    paths: [
      ['Give them a few more days.', 'Patience'],
      ['Find out how much sun they need.', 'Curiosity'],
      ['Make a watering team with friends.', 'Teamwork'],
    ],
    followUp: 'What could the class do while it waits?',
  },
  {
    art: 'guitar',
    scene: 'The band has a show today, but the drum is missing.',
    paths: [
      ['Make a drum out of a box.', 'Creativity'],
      ['Get everyone to clap the beat.', 'Teamwork'],
      ['Keep looking, one room at a time.', 'Persistence'],
    ],
    followUp: 'What else could make a good drum sound?',
  },
  {
    art: 'robot',
    scene: 'A robot is stuck. It keeps turning left in the maze.',
    paths: [
      ['Check what each button does.', 'Curiosity'],
      ['Try one more route through the maze.', 'Persistence'],
      ['Draw a new map with a friend.', 'Teamwork'],
    ],
    followUp: 'What would be a fun way for the robot to ask for help?',
  },
  {
    art: 'fox',
    scene: 'A fox wants to join a game but doesn’t know how to play.',
    paths: [
      ['Be the fox’s partner for a round.', 'Teamwork'],
      ['Show one move at a time.', 'Patience'],
      ['Make up a practice game.', 'Creativity'],
    ],
    followUp: 'How might the fox know it’s welcome?',
  },
  {
    art: 'rocket',
    scene: 'A space crew finds a planet where everything floats away.',
    paths: [
      ['Invent sticky shoes for the crew.', 'Creativity'],
      ['Test what happens to a tiny pebble.', 'Curiosity'],
      ['Link arms to stay together.', 'Teamwork'],
    ],
    followUp: 'What might be easier on a floating planet?',
  },
  {
    art: 'art',
    scene: 'A splash of paint lands right in the middle of a picture.',
    paths: [
      ['Turn the splash into a sea monster.', 'Creativity'],
      ['Let the paint dry before deciding.', 'Patience'],
      ['Keep painting around the splash.', 'Persistence'],
    ],
    followUp: 'What else could the splash become?',
  },
  {
    art: 'boat',
    scene: 'A paper boat sinks before it can cross a puddle.',
    paths: [
      ['Fold a second boat and try again.', 'Persistence'],
      ['See where the water got in.', 'Curiosity'],
      ['Build a raft out of sticks instead.', 'Creativity'],
    ],
    followUp: 'What could the boat carry on its next trip?',
  },
  {
    art: 'bunny',
    scene: 'A rabbit is learning a dance and forgets the last step.',
    paths: [
      ['Try that step a few more times.', 'Persistence'],
      ['Dance slowly for a little while.', 'Patience'],
      ['Practice with a friend.', 'Teamwork'],
    ],
    followUp: 'What could a friend say to the rabbit?',
  },
  {
    art: 'tent',
    scene: 'It starts to rain just as the campers sit down for lunch.',
    paths: [
      ['Wait in the tent for the rain to pass.', 'Patience'],
      ['Turn the tent into a tiny café.', 'Creativity'],
      ['Work together to move the picnic.', 'Teamwork'],
    ],
    followUp: 'How could the campers make the afternoon fun?',
  },
  {
    art: 'bird',
    scene: 'A bird hears a new sound on the other side of a hill.',
    paths: [
      ['Explore the other side of the hill.', 'Curiosity'],
      ['Listen quietly for the sound again.', 'Patience'],
      ['Make up a song using that sound.', 'Creativity'],
    ],
    followUp: 'Where might the sound be coming from?',
  },
];

function pickStory(exclude) {
  const pool = stories.map((_, i) => i).filter(i => !exclude.includes(i));
  return pool[Math.floor(Math.random() * pool.length)];
}

export const strengths = {
  freePlay: true,
  create(round, previous) {
    const story = pickStory([previous?.story]);
    return { ...round, story, seen: [story], number: 1, votes: [null, null] };
  },
  move(state, player, { action, choice }) {
    if (action === 'vote') {
      if (state.votes[player] !== null || ![0, 1, 2, 'other', 'pass'].includes(choice)) return false;
      state.votes[player] = choice;
      state.lastMove = state.votes.includes(null) ? null : { kind: 'reveal' };
      return true;
    }
    if (action === 'finish') {
      state.votes = [null, null];
      state.result = 'finished';
    } else if (action === 'next' && !state.votes.includes(null)) {
      if (state.seen.length === stories.length) state.seen = [state.story];
      state.story = pickStory(state.seen);
      state.seen.push(state.story);
      state.number++;
      state.votes = [null, null];
    } else return false;
    state.lastMove = { kind: action, prompt: false };
    return true;
  },
  view(state, player) {
    const { scene, art, paths, followUp } = stories[state.story];
    const revealed = !state.votes.includes(null);
    return {
      scene, art, number: state.number, options: paths.map(([text]) => text),
      ownVote: state.votes[player], otherReady: state.votes[1 - player] !== null,
      votes: revealed ? [...state.votes] : null,
      skills: revealed ? paths.map(([, skill]) => skill) : null,
      followUp: revealed && state.votes.some(v => v !== 'pass') ? followUp : null,
    };
  },
};
