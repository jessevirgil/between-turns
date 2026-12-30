import { element, button, picture, setText } from './activity-ui.js';

const other = 'Something else';
const pass = 'I’ll pass';
function choiceLabel(vote, options) {
  return vote === 'other' ? other : vote === 'pass' ? 'Pass' : options[vote];
}

function setup({ board, move }) {
  const wrapper = element('div', 'stories');
  const story = element('div', 'story-scene');
  const visual = element('div', 'story-picture');
  const title = element('h3', 'story-text');
  story.append(visual, title);
  const choices = element('div', 'story-choices');
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', 'Choose an idea');
  const values = [0, 1, 2, 'other', 'pass'];
  const buttons = values.map(choice => {
    const control = button('story-choice', '', () => move({ action: 'vote', choice }));
    control.dataset.choice = choice;
    choices.append(control);
    return control;
  });
  const waiting = element('p', 'story-waiting');
  const revealed = element('div', 'story-reveal');
  revealed.setAttribute('aria-live', 'polite');
  const results = [0, 1].map(player => {
    const card = element('div', 'story-result');
    const name = element('strong');
    const action = element('p');
    const skill = element('span', 'story-skill');
    card.dataset.player = player;
    card.append(name, action, skill);
    revealed.append(card);
    return { name, action, skill };
  });
  const talk = element('details', 'story-talk');
  const cue = element('p');
  talk.append(element('summary', '', 'Talk it over (optional)'), cue);
  const footer = element('div', 'story-actions');
  const next = button('action-button primary-button', 'Next story', () => move({ action: 'next' }));
  const finish = button('action-button quiet-button', 'Finish', () => move({ action: 'finish' }));
  footer.append(next, finish);
  wrapper.append(story, choices, waiting, revealed, talk, footer);
  board.append(wrapper);

  let storyNumber;
  return (state, canMove, room) => {
    const { scene, art, options, votes, ownVote, number, result, skills, followUp } = state;
    if (number !== storyNumber) {
      visual.replaceChildren(picture(art));
      setText(title, scene);
      talk.open = false;
      storyNumber = number;
    }
    const finished = Boolean(result);
    choices.hidden = finished || Boolean(votes);
    buttons.forEach((control, i) => {
      const choice = values[i];
      setText(control, options[i] ?? (i === 3 ? other : pass));
      control.disabled = !canMove || ownVote !== null;
      control.setAttribute('aria-pressed', String(ownVote === choice));
    });
    waiting.hidden = finished || ownVote === null || Boolean(votes);
    setText(waiting, 'Your choice is hidden until your partner picks.');
    revealed.hidden = !votes;
    results.forEach(({ name, action, skill }, player) => {
      const vote = votes?.[player];
      setText(name, player === room.player ? 'You' : 'Your partner');
      setText(action, votes ? choiceLabel(vote, options) : '');
      skill.hidden = !skills?.[vote];
      setText(skill, skills?.[vote] ?? '');
    });
    talk.hidden = !followUp;
    setText(cue, followUp ?? '');
    footer.hidden = finished;
    finish.disabled = next.disabled = !canMove;
    next.hidden = !votes;
  };
}

export const strengths = {
  title: 'Discover Your Strengths',
  kind: 'Play together · Story choices',
  rules: 'Choose a way to help. There’s no wrong answer.',
  hint(state) {
    if (state.votes) return 'Compare ideas if you like, or try the next story.';
    if (state.ownVote !== null) return 'Waiting for your partner to choose or pass.';
    return 'Pick an idea or pass. You’ll see both choices together.';
  },
  freePlay: true, cooperative: true, setup,
};
