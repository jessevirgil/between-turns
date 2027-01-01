const sceneSteps = [
  "Pick a picture, then tap where you want it. You can drag it there, too.",
  "Tap a picture on the board to move it, change its size or remove it.",
  "Using a keyboard? Pick a picture with Enter. Move with the arrow keys and press Enter to place it. Escape cancels.",
];

export const gameGuides = {
  "build-a-world": {
    goal: "Make a place together. It can be real or made up.",
    steps: [...sceneSteps, "You can tell a story about your world or just build quietly."],
    end: "Stop whenever you like. Your world stays in this room when you switch games. “Clear board” starts over for both of you.",
  },
  "vision-board": {
    goal: "Make a picture of things you like, places you’d love to go and things you want to try.",
    steps: [...sceneSteps, "You can each add a favorite thing. Share why you picked it if you like."],
    end: "Decide together when you’re done. You can come back to this board in the same room or choose “Clear board” to start over.",
  },
  "discover-your-strengths": {
    goal: "Find different ways to help the characters in a story. There’s no wrong choice.",
    steps: [
      "Pick an idea, choose “Something else” or pass. Your choice stays hidden until you both pick.",
      "See your ideas together. You can talk about them, or go straight to the next story.",
    ],
    end: "Either of you can choose “Finish” at any time. Pick “New round” for a fresh story.",
  },
  "wildwood-cards": {
    goal: "You each start with seven cards. Be the first to play them all.",
    steps: [
      "Tap a card that matches the color, number or action in the middle. Each color has its own picture.",
      "Skip and Reverse both let you play again because there are just two players.",
      "Play either Wild on any color. You pick the next color.",
      "With Draw Two (+2) or Wild Draw Four (+4), your partner draws that many cards and loses a turn. You go again.",
      "No match? Draw one. If it fits, you can play it now or tap “Pass.” Otherwise your turn ends.",
      "Down to one card? Say “Un!” It means “one” in French. You can also let the game say it for you.",
    ],
    end: "The first player with an empty hand wins. If you both have to pass, it’s a tie.",
  },
  "block-builder": {
    goal: "Make a picture together out of colorful squares.",
    steps: [
      "Pick a color and tap a square to fill it. You can both build at once.",
      "To clear a square, pick the eraser (×) and tap the square.",
    ],
    end: "Decide together when your picture is done. Choose “New round” for a blank board.",
  },
  "category-challenge": {
    goal: "Think of words that start with the letter on the screen.",
    steps: [
      "Read the category. For an animal starting with B, try “bear.”",
      "Type your idea and tap “Suggest answer.”",
      "Your partner picks “Use this answer” or “Try another.”",
    ],
    end: "You finish together when you agree on an answer for each of the four categories.",
  },
  checkers: {
    goal: "Take all your partner’s checkers or block their moves.",
    steps: [
      "Tap a checker, then a dark square one step diagonally forward.",
      "If you can jump over your partner’s checker, you must take it. Keep jumping with that piece if you can.",
      "Reach the far side and your turn ends. Your checker becomes a king and can move backward, too.",
    ],
    end: "You win if the other player can’t move. It’s a tie after 80 moves in a row without a jump or a new king.",
  },
  "color-links": {
    goal: "Be the first to play all your cards.",
    steps: [
      "Pick a card, then tap a trail with the same color or symbol.",
      "No match? Draw a card to end your turn. If the pile is empty, tap “Pass.”",
    ],
    end: "Play your last card to win. If you both pass in a row, the player with fewer cards wins. Equal hands mean a tie.",
  },
  "dots-boxes": {
    goal: "Claim more boxes than the other player.",
    steps: [
      "Tap between two dots to draw a line.",
      "Draw the last side of a box to claim it and go again. One line can close two boxes!",
    ],
    end: "When all nine boxes are full, the player with the most boxes wins.",
  },
  "draw-guess": {
    goal: "Help your partner figure out a secret word from a drawing.",
    steps: [
      "If you see the word, draw it without writing letters.",
      "If you’re guessing, type your idea and tap “Guess.” Try as many times as you like.",
    ],
    end: "You win together when the guess is right. Choose “New round” to trade jobs.",
  },
  "feelings-bingo": {
    goal: "Make a line of three feelings on your shared board.",
    steps: [
      "Tap “Draw a feeling.” If that feeling is on the board, tap it.",
      "Missed one? Either of you can mark a feeling from the list of earlier draws.",
    ],
    end: "You both win when three marked feelings line up across, down, or on a slant.",
  },
  "fleet-search": {
    goal: "Find all five spaces where the other player’s ships are hiding.",
    steps: [
      "On “Their chart,” tap a space you haven’t tried yet.",
      "A star means you found part of a ship. A circle means water. Then your partner plays.",
    ],
    end: "The first player to find all five hidden spaces wins.",
  },
  "four-in-a-row": {
    goal: "Connect four of your pieces in a straight line.",
    steps: [
      "Choose a column with room in it. Your piece drops to the lowest open spot.",
      "Watch where your partner drops their piece. Can you block their line?",
    ],
    end: "Your line can go across, up and down, or on a slant. The first line of four wins. A full board with no winner is a tie.",
  },
  "go-fish": {
    goal: "Collect pairs of matching cards, like two 7s.",
    steps: [
      "Tap a card to ask for its match. If your partner has it, you get the pair.",
      "If not, the game draws a card for you from the pond.",
      "Go again if you get the card you asked for.",
    ],
    end: "When all ten pairs are found, the player with more pairs wins. Five pairs each is a tie.",
  },
  mancala: {
    goal: "Collect more seeds in your store than your partner does.",
    steps: [
      "Tap a pit with seeds on your side. The seeds drop one by one around the board, skipping your partner’s store.",
      "If your last seed lands in your store, go again.",
      "If it lands in an empty pit on your side, look across. If there are seeds there, you get them and your last seed.",
    ],
    end: "When one side is empty, the other player keeps their leftover seeds. The player with more seeds wins. Equal scores mean a tie.",
  },
  "meadow-trail": {
    goal: "Race along the path from Start to Finish.",
    steps: [
      "Tap “Roll the die.” Your piece moves that many spaces.",
      "Land on a shortcut and you’ll jump ahead.",
    ],
    end: "The first player to reach Finish wins. You don’t need an exact roll.",
  },
  "mirror-drawing": {
    goal: "Make a drawing together using only spoken clues.",
    steps: [
      "If you see the picture, describe its shapes and colors. Try “Draw a blue square in the middle.”",
      "If you’re drawing, listen, sketch, and ask questions.",
    ],
    end: "When you’re both ready, tap “Reveal original” to compare pictures. They don’t have to match. Choose “New round” to swap jobs.",
  },
  "music-lab": {
    goal: "Build a short tune that repeats.",
    steps: [
      "Tap a square to add a note. Tap it again to take it away. You can both change the tune.",
      "Tap “Play” on each device to listen.",
    ],
    end: "Tap “Stop” to end the loop on your device. Decide together when the tune is finished.",
  },
  "mystery-guest": {
    goal: "Use clues to find the hidden guest in three guesses or fewer.",
    steps: [
      "Read the clues and look at each guest’s card. You can reveal another clue without using a guess.",
      "When you agree, pick a guest and tap “Make guess.”",
    ],
    end: "Guess right and you both win. After three wrong guesses, the game shows you the mystery guest.",
  },
  "picture-puzzle": {
    goal: "Put the pieces together to match the finished picture.",
    steps: [
      "Look at the finished picture. Try finding the corners first.",
      "Tap one piece, then another to swap them. Either of you can move pieces.",
    ],
    end: "You both win when all nine pieces are in the right places.",
  },
  "prompt-wheel": {
    goal: "Let the wheel pick something to talk about or try together.",
    steps: [
      "Either of you can tap “Spin wheel.” Read what it lands on. You can answer, listen, or pass.",
      "Choose “Edit labels” to add your own ideas.",
    ],
    end: "Spin again if you like, or stop whenever you’re ready. There’s no score.",
  },
  "tic-tac-toe": {
    goal: "Get three of your marks in a line before the other player does.",
    steps: [
      "One player has X and the other has O.",
      "Tap an empty square to put your mark there. Then it’s your partner’s turn.",
    ],
    end: "The first line of three wins. It can go across, down, or on a slant. If the board fills up with no winner, it’s a tie.",
  },
  "tile-match": {
    goal: "Work together to find all eight pairs of pictures.",
    steps: [
      "Flip two tiles. If they match, they stay face up and you go again.",
      "If they’re different, remember where they are before they flip back. Then your partner plays.",
    ],
    end: "You finish together when all the tiles are face up in matching pairs.",
  },
  "tumble-tower": {
    goal: "See how many blocks you can pull out together while keeping the tower standing.",
    steps: [
      "Tap one block below the top two layers to pull it out. Try to keep both sides balanced.",
      "A block with a star may give you a question. You can always pass.",
    ],
    end: "The round ends when the tower falls. Choose “New round” to build it back up and try again.",
  },
  "ultimate-tic-tac-toe": {
    goal: "Win three small boards in a line across, down or on a slant.",
    steps: [
      "You’re X or O. On every turn, tap an empty square on any open board. You can switch boards whenever you like.",
      "Get three of your marks in a line to win that board. It closes and shows your mark.",
      "A full board with no winner closes as a tie. It doesn’t count for either player.",
    ],
    end: "The first player to win three boards in a line wins the game. If all nine close without a line, it’s a tie.",
  },
  "word-guess": {
    goal: "Figure out the hidden word together.",
    steps: [
      "Read the clue and pick a letter. If it’s in the word, it appears everywhere it fits.",
      "A wrong letter counts as one miss. Your partner picks the next letter either way.",
    ],
    end: "Find all the letters and you both win. After six misses between you, the round ends and you see the word.",
  },
  "would-you-rather": {
    goal: "Find out what you each like. There’s no right answer.",
    steps: [
      "Pick an answer or tap “I’ll pass” to let your partner answer. Choices stay hidden until you’ve both picked or passed.",
      "After you both choose or pass, tap “Next question.” Tap “Skip for both” to move on right away.",
    ],
    end: "There are five questions and no score. On the last one, tap “Finish round” or “Skip for both.”",
  },
};
