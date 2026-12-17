/* Poker engine. Pure logic, no DOM dependencies. */
(function (global) {
  "use strict";

  const SAVE_KEY = "poker-save-v1";
  const CAREER_KEY = "poker-career-v1";
  const CONFIG_KEY = "poker-config-v1";

  const SUITS = ["spade", "heart", "diamond", "club"];
  const SUIT_GLYPHS = ["♠", "♥", "♦", "♣"];
  const SUIT_WORDS = ["Spades", "Hearts", "Diamonds", "Clubs"];
  const RANK_GLYPHS = ["", "", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
  const RANK_WORDS = ["", "", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Jack", "Queen", "King", "Ace"];
  const RANK_PLURALS = ["", "", "Twos", "Threes", "Fours", "Fives", "Sixes", "Sevens", "Eights", "Nines", "Tens", "Jacks", "Queens", "Kings", "Aces"];
  const STREETS = ["preflop", "flop", "turn", "river"];
  const STREET_LABELS = { preflop: "Pre-flop", flop: "Flop", turn: "Turn", river: "River" };

  const AVATARS = ["🦊", "🐻", "🦈", "🐼", "🦉", "🦁", "🐙", "🐺", "🐊", "🦅", "🐍", "🦝", "🐯", "🦄", "🐟", "🦑", "🤖", "👑", "🎩", "🕶️", "🐢"];

  const DIFFICULTIES = {
    rookie: { id: "rookie", name: "Rookie", accuracy: 0.35, blurb: "Loose math and frequent blunders. A gentle warm-up." },
    casual: { id: "casual", name: "Casual", accuracy: 0.55, blurb: "Plays by feel. Makes enough mistakes to keep it friendly." },
    sharp: { id: "sharp", name: "Sharp", accuracy: 0.75, blurb: "Knows the odds and punishes obvious errors." },
    shark: { id: "shark", name: "Shark", accuracy: 0.90, blurb: "Tough table. Strong players are close to full strength." },
    legend: { id: "legend", name: "Legend", accuracy: 1.0, blurb: "Sharp reads, rare mistakes, and no easy chips." },
  };

  const PROFILE_LIST = [
    {
      id: "tag", name: "TAG Grinder", short: "TAG", tier: "Strong", baseSkill: 0.86, color: "#e6b85c",
      blurb: "Tight ranges, relentless aggression, and position. A tough regular who adjusts to the table.",
      adaptive: 0.35,
      pre: { openEarly: 0.52, openMid: 0.44, openLate: 0.34, openChance: 0.95, threeBet: 0.74, threeBetChance: 0.85, callRaise: 0.50, limp: 0.30, callPad: 0, callAllIn: 0.82, openSize: 2.6, threeBetMult: 3.0 },
      post: { valueBet: 0.58, raiseValue: 0.68, raiseChance: 0.82, bluff: 0.12, cbet: 0.62, barrel: 0.48, callPad: 0, slowplay: 0.03, sizing: 0.66, probe: 0.26, polarize: true },
      blunderMult: 0.7,
      talk: {
        raise: ["Let's apply some pressure.", "Price is going up.", "I like this spot."],
        allin: ["All of it. Your turn to decide.", "Let's find out who's serious."],
        call: ["I'll see it.", "Show me."],
        check: ["Your move.", "I'll keep it cheap."],
        fold: ["Not this time.", "Too rich for my blood."],
        win: ["That's how it's done.", "Discipline pays."],
      },
    },
    {
      id: "lag", name: "LAG Assassin", short: "LAG", tier: "Strong", baseSkill: 0.82, color: "#f08a5d",
      blurb: "Wide ranges and constant pressure. Watches who folds and keeps the barrels coming.",
      adaptive: 0.35,
      pre: { openEarly: 0.36, openMid: 0.26, openLate: 0.15, openChance: 0.97, threeBet: 0.60, threeBetChance: 0.86, callRaise: 0.38, limp: 0.22, callPad: -0.02, callAllIn: 0.76, openSize: 2.9, threeBetMult: 3.2 },
      post: { valueBet: 0.54, raiseValue: 0.64, raiseChance: 0.86, bluff: 0.27, cbet: 0.74, barrel: 0.62, callPad: -0.02, slowplay: 0.04, sizing: 0.74, probe: 0.36, polarize: true },
      blunderMult: 0.8,
      talk: {
        raise: ["Pressure. Apply more pressure.", "You're not folding? Interesting.", "One more barrel, then."],
        allin: ["All-in. Let's gamble.", "For everything — your call."],
        call: ["I'll peel one.", "Interesting..."],
        check: ["Go ahead, impress me.", "Free card? Don't mind if I do."],
        fold: ["Fine, take it.", "This time."],
        win: ["Fold equity is a beautiful thing.", "Pressure works."],
      },
    },
    {
      id: "shark", name: "The Shark", short: "Shark", tier: "Strong", baseSkill: 0.94, color: "#58b4e6",
      blurb: "Balanced and observant. Tracks everyone's betting — including yours — and punishes leaks.",
      adaptive: 1,
      pre: { openEarly: 0.44, openMid: 0.34, openLate: 0.24, openChance: 0.95, threeBet: 0.66, threeBetChance: 0.86, callRaise: 0.42, limp: 0.26, callPad: 0, callAllIn: 0.82, openSize: 2.7, threeBetMult: 3.05 },
      post: { valueBet: 0.55, raiseValue: 0.65, raiseChance: 0.84, bluff: 0.19, cbet: 0.64, barrel: 0.52, callPad: 0, slowplay: 0.06, sizing: 0.68, probe: 0.30, polarize: true },
      exploitative: true, blunderMult: 0.4,
      talk: {
        raise: ["I'm sizing for value.", "Let's see what you've got.", "The math says raise."],
        allin: ["All-in. I like my equity.", "Time to test your resolve."],
        call: ["Interesting odds.", "I'll take that price."],
        check: ["I'll let you bluff.", "Your turn to tell me a story."],
        fold: ["You win this one.", "Correct price, wrong hand."],
        win: ["Every edge counts.", "That's the game."],
      },
    },
    {
      id: "professor", name: "The Professor", short: "Prof", tier: "Strong", baseSkill: 0.90, color: "#79c7a8",
      blurb: "Pot odds, equity, and discipline. Adjusts its math to how the table actually plays.",
      adaptive: 0.75,
      pre: { openEarly: 0.50, openMid: 0.40, openLate: 0.30, openChance: 0.95, threeBet: 0.72, threeBetChance: 0.82, callRaise: 0.48, limp: 0.24, callPad: -0.012, callAllIn: 0.86, openSize: 2.6, threeBetMult: 3.0 },
      post: { valueBet: 0.57, raiseValue: 0.68, raiseChance: 0.82, bluff: 0.11, cbet: 0.56, barrel: 0.42, callPad: -0.012, slowplay: 0.02, sizing: 0.64, probe: 0.22, polarize: true },
      exploitative: true, blunderMult: 0.5,
      talk: {
        raise: ["The price is right for a raise.", "Equity favors aggression."],
        allin: ["I have the equity to commit.", "Expected value says all-in."],
        call: ["Calling is +EV.", "The pot odds justify it."],
        check: ["Checking keeps the pot controlled.", "I'll realize my equity."],
        fold: ["Negative expected value.", "The math says fold."],
        win: ["Expected value, realized.", "The numbers don't lie."],
      },
    },
    {
      id: "gto", name: "GTO Solver", short: "Solver", tier: "Strong", baseSkill: 0.93, color: "#8ab4f8",
      blurb: "Balanced solver-style lines with mixed frequencies, small bets, and almost no leaks.",
      adaptive: 0.25,
      pre: { openEarly: 0.46, openMid: 0.38, openLate: 0.28, openChance: 0.96, threeBet: 0.68, threeBetChance: 0.88, callRaise: 0.45, limp: 0.22, callPad: -0.005, callAllIn: 0.84, openSize: 2.5, threeBetMult: 2.9 },
      post: { valueBet: 0.55, raiseValue: 0.66, raiseChance: 0.85, bluff: 0.17, cbet: 0.58, barrel: 0.46, callPad: -0.005, slowplay: 0.05, sizing: 0.62, probe: 0.34, polarize: true },
      blunderMult: 0.3,
      talk: {
        raise: ["Mixed in some raises here.", "This frequency is balanced.", "The solver likes a raise."],
        allin: ["All-in is the balanced play.", "Committed. Your turn."],
        call: ["Calling at the right frequency.", "The price is fine."],
        check: ["Checking keeps my range balanced.", "I'll mix in a check."],
        fold: ["Outside my range.", "Not enough equity."],
        win: ["Balanced play wins in the long run.", "The mix worked."],
      },
    },
    {
      id: "illusionist", name: "The Illusionist", short: "Illusion", tier: "Strong", baseSkill: 0.88, color: "#d78bf0",
      blurb: "Mixes bluffs and slowplays so you can never tell if the bet is real. Finds the folders.",
      adaptive: 0.8, exploitative: true, blunderMult: 0.55,
      pre: { openEarly: 0.44, openMid: 0.34, openLate: 0.23, openChance: 0.93, threeBet: 0.64, threeBetChance: 0.84, callRaise: 0.42, limp: 0.24, callPad: -0.01, callAllIn: 0.80, openSize: 2.7, threeBetMult: 3.05 },
      post: { valueBet: 0.52, raiseValue: 0.64, raiseChance: 0.88, bluff: 0.32, cbet: 0.68, barrel: 0.58, callPad: -0.015, slowplay: 0.42, sizing: 0.70, probe: 0.30, polarize: true },
      talk: {
        raise: ["Is it value or a bluff? Good luck.", "I'm applying pressure.", "Surprise."],
        allin: ["All-in. Care to guess?", "Let's make this interesting."],
        call: ["I'll see what you have.", "I'll play along."],
        check: ["I'll let you wonder.", "Check. For now."],
        fold: ["You caught me this time.", "Not the right spot."],
        win: ["Didn't see that coming, did you?", "Illusion pays."],
      },
    },
    {
      id: "trapper", name: "Trap Master", short: "Trapper", tier: "Solid", baseSkill: 0.78, color: "#b58bd8",
      blurb: "Slowplays monsters, then springs check-raises.",
      pre: { openEarly: 0.44, openMid: 0.34, openLate: 0.24, openChance: 0.90, threeBet: 0.70, threeBetChance: 0.78, callRaise: 0.40, limp: 0.22, callPad: -0.015, callAllIn: 0.80, openSize: 2.5, threeBetMult: 3.0 },
      post: { valueBet: 0.56, raiseValue: 0.66, raiseChance: 0.88, bluff: 0.15, cbet: 0.38, barrel: 0.34, callPad: -0.02, slowplay: 0.58, sizing: 0.60, probe: 0.12, polarize: true },
      blunderMult: 0.7,
      talk: {
        raise: ["Now the trap closes.", "Surprise.", "I was hoping you'd bet."],
        allin: ["All-in. Right where I want you.", "Everything. Your move."],
        call: ["I'll play along.", "Keep talking."],
        check: ["Go on. I'm listening.", "After you."],
        fold: ["The trap was for me?", "Well played."],
        win: ["Patience, then the ambush.", "That's why I slowplay."],
      },
    },
    {
      id: "bully", name: "Table Bully", short: "Bully", tier: "Solid", baseSkill: 0.70, color: "#e07a7a",
      blurb: "Big bets, bigger ego. Picks on short stacks and players who fold too often.",
      adaptive: 0.65,
      pre: { openEarly: 0.38, openMid: 0.28, openLate: 0.18, openChance: 0.92, threeBet: 0.62, threeBetChance: 0.82, callRaise: 0.36, limp: 0.18, callPad: -0.03, callAllIn: 0.72, openSize: 3.7, threeBetMult: 3.4 },
      post: { valueBet: 0.52, raiseValue: 0.63, raiseChance: 0.85, bluff: 0.26, cbet: 0.70, barrel: 0.56, callPad: -0.025, slowplay: 0.04, sizing: 0.92, probe: 0.32, polarize: true },
      bully: true, overbet: true, blunderMult: 0.85,
      talk: {
        raise: ["Pay up or get out.", "This table is mine.", "Big bet. Your call."],
        allin: ["All in. Your move, champ.", "Let's see what you're made of."],
        call: ["Fine, I'll play with you.", "You're bluffing. I call."],
        check: ["I'm feeling generous.", "Free card. Enjoy it."],
        fold: ["Keep the change.", "I'll be back."],
        win: ["Respect the stack.", "My table, my rules."],
      },
    },
    {
      id: "textbook", name: "By-the-Book", short: "Textbook", tier: "Solid", baseSkill: 0.72, color: "#c9b28a",
      blurb: "Straightforward tight-aggressive poker. Little trickery, plenty of value bets.",
      blunderMult: 0.85,
      pre: { openEarly: 0.55, openMid: 0.46, openLate: 0.36, openChance: 0.94, threeBet: 0.76, threeBetChance: 0.80, callRaise: 0.54, limp: 0.26, callPad: 0.005, callAllIn: 0.84, openSize: 2.7, threeBetMult: 3.0 },
      post: { valueBet: 0.60, raiseValue: 0.72, raiseChance: 0.78, bluff: 0.05, cbet: 0.55, barrel: 0.40, callPad: 0.005, slowplay: 0.01, sizing: 0.64, probe: 0.18, polarize: false },
      talk: {
        raise: ["Standard raise.", "This is the correct play.", "Raise for value."],
        allin: ["All-in. By the book.", "I have the hand to commit."],
        call: ["Calling with the right price.", "I'll take a look."],
        check: ["Check. Standard.", "I'll control the pot."],
        fold: ["Disciplined fold.", "Not in my range."],
        win: ["Solid fundamentals.", "That's how it's written."],
      },
    },
    {
      id: "sheriff", name: "The Sheriff", short: "Sheriff", tier: "Solid", baseSkill: 0.76, color: "#c78f5e",
      blurb: "Calls down light and hates being bluffed. Reads each opponent's betting patterns.",
      adaptive: 0.9, exploitative: true, blunderMult: 0.65,
      pre: { openEarly: 0.50, openMid: 0.40, openLate: 0.30, openChance: 0.90, threeBet: 0.70, threeBetChance: 0.78, callRaise: 0.44, limp: 0.20, callPad: -0.02, callAllIn: 0.82, openSize: 2.5, threeBetMult: 2.9 },
      post: { valueBet: 0.55, raiseValue: 0.66, raiseChance: 0.80, bluff: 0.08, cbet: 0.48, barrel: 0.36, callPad: -0.055, slowplay: 0.08, sizing: 0.62, probe: 0.22, polarize: false },
      talk: {
        raise: ["I don't think you have it.", "That's not going to work here.", "Raise. I'm onto you."],
        allin: ["All-in. Show me what you've got.", "I'm calling your bluff."],
        call: ["I'll keep an eye on you.", "I've seen enough to call.", "Nice try."],
        check: ["Go ahead. I'm watching.", "Check."],
        fold: ["I'll let it slide this time.", "That one looked real."],
        win: ["Caught you red-handed.", "No bluffing past me."],
      },
    },
    {
      id: "maniac", name: "Maniac", short: "Maniac", tier: "Wild", baseSkill: 0.50, color: "#ff6f61",
      blurb: "Raises first and asks questions later. Wild swings, giant bluffs, no brakes.",
      pre: { openEarly: 0.28, openMid: 0.20, openLate: 0.12, openChance: 0.95, threeBet: 0.42, threeBetChance: 0.92, callRaise: 0.12, limp: 0.20, callPad: -0.08, callAllIn: 0.45, openSize: 4.2, threeBetMult: 3.6 },
      post: { valueBet: 0.46, raiseValue: 0.56, raiseChance: 0.93, bluff: 0.48, cbet: 0.82, barrel: 0.70, callPad: -0.07, slowplay: 0, sizing: 1.05, probe: 0.40, polarize: true },
      chaos: 0.10, overbet: true, blunderMult: 0.9,
      talk: {
        raise: ["Raise. Obviously.", "Why not raise?", "Let's make it bigger."],
        allin: ["All in. Your call.", "Let's gamble. All in."],
        call: ["Calling. I like chaos.", "Sure, why not."],
        check: ["Check? Fine.", "Boring. Check."],
        fold: ["Ugh. Fine. Fold.", "I'll get you next hand."],
        win: ["Ha! It worked.", "That's how I play."],
      },
    },
    {
      id: "fish", name: "Lucky Fish", short: "Fish", tier: "Wild", baseSkill: 0.28, color: "#f6c177",
      blurb: "Unpredictable and easily distracted. You never know what they'll do next.",
      pre: { openEarly: 0.45, openMid: 0.35, openLate: 0.25, openChance: 0.60, threeBet: 0.80, threeBetChance: 0.45, callRaise: 0.22, limp: 0.08, callPad: -0.10, callAllIn: 0.50, openSize: 3.0, threeBetMult: 3.0 },
      post: { valueBet: 0.64, raiseValue: 0.82, raiseChance: 0.45, bluff: 0.28, cbet: 0.45, barrel: 0.35, callPad: -0.09, slowplay: 0, sizing: 0.80, probe: 0.30, polarize: false },
      chaos: 0.22, overbet: true, blunderMult: 1.5,
      talk: {
        raise: ["Ooh, I like this one. Raise!", "I have a feeling!", "Let's make it big!"],
        allin: ["All in! Why not?", "Big shiny pile — all of it!"],
        call: ["Sure, I'll call.", "I like my cards. Kind of."],
        check: ["I'll just check, I guess.", "Hmm... check."],
        fold: ["These cards are ugly.", "I don't like it. Fold."],
        win: ["I won? I won!", "I meant to do that!"],
      },
    },
    {
      id: "gambler", name: "The Gambler", short: "Gambler", tier: "Wild", baseSkill: 0.48, color: "#ff9f43",
      blurb: "Loves big pots and coin flips. Overbets, chases, and lets it ride.",
      chaos: 0.12, overbet: true, blunderMult: 1.15,
      pre: { openEarly: 0.40, openMid: 0.30, openLate: 0.20, openChance: 0.88, threeBet: 0.54, threeBetChance: 0.82, callRaise: 0.24, limp: 0.18, callPad: -0.05, callAllIn: 0.66, openSize: 3.4, threeBetMult: 3.4 },
      post: { valueBet: 0.50, raiseValue: 0.60, raiseChance: 0.88, bluff: 0.36, cbet: 0.70, barrel: 0.62, callPad: -0.05, slowplay: 0.02, sizing: 1.02, probe: 0.34, polarize: true },
      talk: {
        raise: ["Let's make it spicy.", "More chips, more fun.", "I'm feeling lucky."],
        allin: ["All-in! Let it ride!", "Coin flip? Say less."],
        call: ["I'll chase it.", "Price is small enough."],
        check: ["Feeling nags. Check.", "I'll maybe wait."],
        fold: ["Rough hand. Fold.", "The cards owe me one."],
        win: ["Lucky day!", "Sometimes it's just meant to be."],
      },
    },
    {
      id: "wildcard", name: "Wildcard", short: "Wildcard", tier: "Wild", baseSkill: 0.40, color: "#e86fb1",
      blurb: "Unreadable and erratic. One hand it plays like a nit, the next like a maniac.",
      chaos: 0.32, overbet: true, blunderMult: 1.35,
      pre: { openEarly: 0.62, openMid: 0.22, openLate: 0.48, openChance: 0.55, threeBet: 0.82, threeBetChance: 0.62, callRaise: 0.30, limp: 0.30, callPad: -0.02, callAllIn: 0.58, openSize: 3.6, threeBetMult: 3.3 },
      post: { valueBet: 0.58, raiseValue: 0.68, raiseChance: 0.60, bluff: 0.38, cbet: 0.52, barrel: 0.60, callPad: -0.03, slowplay: 0.28, sizing: 0.88, probe: 0.38, polarize: true },
      talk: {
        raise: ["Why not?", "I flipped a coin. It said raise.", "Let's see what happens."],
        allin: ["All-in. No idea why.", "Let's find out together."],
        call: ["Sure, let's see it.", "I'm curious."],
        check: ["Check. Or maybe not.", "I'll check... this time."],
        fold: ["Nope. Next hand.", "Even I have limits."],
        win: ["No plan, perfect result.", "Chaos rewards."],
      },
    },
    {
      id: "rock", name: "The Rock", short: "Rock", tier: "Weak", baseSkill: 0.62, color: "#8fa3b8",
      blurb: "Patient and predictable. Waits for premium hands and folds when the heat turns up.",
      pre: { openEarly: 0.76, openMid: 0.70, openLate: 0.62, openChance: 0.95, threeBet: 0.90, threeBetChance: 0.85, callRaise: 0.72, limp: 0.38, callPad: 0.03, callAllIn: 0.86, openSize: 2.4, threeBetMult: 2.7 },
      post: { valueBet: 0.58, raiseValue: 0.74, raiseChance: 0.72, bluff: 0.025, cbet: 0.28, barrel: 0.20, callPad: 0.04, slowplay: 0.02, sizing: 0.62, probe: 0.04, polarize: false },
      blunderMult: 1.0,
      talk: {
        raise: ["I have a hand.", "Now I raise."],
        allin: ["I never do this without the goods.", "All-in."],
        call: ["I'll see one more.", "Hmm. Call."],
        check: ["Check.", "I'll wait."],
        fold: ["Too rich for me.", "Not in my range."],
        win: ["Patience.", "Tight is right."],
      },
    },
    {
      id: "station", name: "Calling Station", short: "Station", tier: "Weak", baseSkill: 0.35, color: "#a0b87a",
      blurb: "Calls almost anything and hates folding. Value bet relentlessly.",
      pre: { openEarly: 0.55, openMid: 0.45, openLate: 0.36, openChance: 0.35, threeBet: 0.86, threeBetChance: 0.35, callRaise: 0.16, limp: 0.05, callPad: -0.15, callAllIn: 0.55, openSize: 2.2, threeBetMult: 2.5 },
      post: { valueBet: 0.68, raiseValue: 0.84, raiseChance: 0.32, bluff: 0.02, cbet: 0.15, barrel: 0.12, callPad: -0.16, slowplay: 0.05, sizing: 0.55, probe: 0.05, polarize: false },
      station: true, chaos: 0.03, blunderMult: 1.2,
      talk: {
        raise: ["Wait, I have a good hand?", "Okay, raise!"],
        allin: ["I can't fold now. All-in.", "Well, here goes everything."],
        call: ["I'll call. I want to see it.", "One more card, please."],
        check: ["Check... I guess.", "Okay, check."],
        fold: ["Even I fold that.", "Alright, you got me."],
        win: ["I knew it! Eventually.", "Calling always works!"],
      },
    },
    {
      id: "tourist", name: "The Tourist", short: "Tourist", tier: "Weak", baseSkill: 0.36, color: "#9bbf8a",
      blurb: "Loose and passive. Limps into lots of pots, calls small bets, and folds to real heat.",
      blunderMult: 1.25,
      pre: { openEarly: 0.68, openMid: 0.58, openLate: 0.50, openChance: 0.28, threeBet: 0.88, threeBetChance: 0.25, callRaise: 0.28, limp: 0.08, callPad: -0.07, callAllIn: 0.60, openSize: 2.0, threeBetMult: 2.4 },
      post: { valueBet: 0.66, raiseValue: 0.82, raiseChance: 0.26, bluff: 0.02, cbet: 0.18, barrel: 0.14, callPad: -0.07, slowplay: 0.04, sizing: 0.50, probe: 0.04, polarize: false },
      talk: {
        raise: ["Oh, is it my turn to raise?", "Sure, let's raise!"],
        allin: ["All-in? That's a lot... okay!", "I'll try it."],
        call: ["I'll call, this is fun.", "Is that a lot? I'll call."],
        check: ["I'll just check.", "Check for me."],
        fold: ["Whoa, too much for me.", "I'm out."],
        win: ["Wait, I won? Nice!", "That was fun!"],
      },
    },
    {
      id: "bluffer", name: "The Bluffer", short: "Bluffer", tier: "Weak", baseSkill: 0.44, color: "#d97a6c",
      blurb: "Bets way too often with nothing. Folds when someone finally plays back.",
      chaos: 0.05, overbet: true, blunderMult: 1.15,
      pre: { openEarly: 0.50, openMid: 0.36, openLate: 0.22, openChance: 0.78, threeBet: 0.58, threeBetChance: 0.70, callRaise: 0.30, limp: 0.20, callPad: -0.02, callAllIn: 0.55, openSize: 2.9, threeBetMult: 3.0 },
      post: { valueBet: 0.48, raiseValue: 0.68, raiseChance: 0.50, bluff: 0.55, cbet: 0.86, barrel: 0.72, callPad: -0.02, slowplay: 0, sizing: 0.82, probe: 0.42, polarize: true },
      talk: {
        raise: ["I'm betting. Obviously.", "Pressure! It's all pressure.", "Do you even have it?"],
        allin: ["All-in. Fold, I dare you.", "Go on, fold."],
        call: ["Fine, I'll call.", "Wait, are you strong?"],
        check: ["I'll check. For now.", "Suspicious check."],
        fold: ["Okay okay, you win.", "You actually had it?"],
        win: ["They always fold!", "Bluffing works!"],
      },
    },
  ];
  const PROFILES = Object.fromEntries(PROFILE_LIST.map((p) => [p.id, p]));

  const NAME_POOL = [
    { name: "Maya Chen", emoji: "🦊" },
    { name: "Big Tony", emoji: "🐻" },
    { name: "Vera Volkov", emoji: "🦈" },
    { name: "Sofia Reyes", emoji: "🦉" },
    { name: "Dexter Kane", emoji: "🐺" },
    { name: "Nana Pearl", emoji: "🐼" },
    { name: "Jules Okafor", emoji: "🦁" },
    { name: "Remy Laurent", emoji: "🐙" },
    { name: "Cass Nakamura", emoji: "🦅" },
    { name: "Old Man Jenkins", emoji: "🐢" },
    { name: "Priya Nair", emoji: "🦄" },
    { name: "Hector Ruiz", emoji: "🐊" },
    { name: "Mina Park", emoji: "🦝" },
    { name: "Dante Brooks", emoji: "🐯" },
    { name: "Yuki Tanaka", emoji: "🦑" },
    { name: "Unit 7", emoji: "🤖" },
    { name: "Ava Lindqvist", emoji: "👑" },
    { name: "Mister Finch", emoji: "🎩" },
  ];

  const DEFAULT_CONFIG = {
    mode: "tournament",
    humanName: "You",
    humanEmoji: "🕶️",
    opponentCount: 4,
    startingStack: 1000,
    sb: 5,
    bb: 10,
    ante: 0,
    blindIncreaseEvery: 8,
    difficulty: "sharp",
    strategyVisibility: "always",
    speed: 0.8,
    sound: true,
    tableTalk: true,
    coach: true,
    autoRebuy: true,
    players: [
      { name: "Maya Chen", emoji: "🦊", strategyId: "tag" },
      { name: "Big Tony", emoji: "🐻", strategyId: "bully" },
      { name: "Vera Volkov", emoji: "🦈", strategyId: "shark" },
      { name: "Nana Pearl", emoji: "🐼", strategyId: "station" },
      { name: "Remy Laurent", emoji: "🐙", strategyId: "maniac" },
    ],
  };

  // ---------- card helpers ----------
  function makeCard(rank, suit) { return (rank - 2) * 4 + suit; }
  function cardRank(card) { return (card >> 2) + 2; }
  function cardSuit(card) { return card & 3; }
  function cardLabel(card) { return RANK_GLYPHS[cardRank(card)] + SUIT_GLYPHS[cardSuit(card)]; }
  function cardsLabel(cards) { return cards.map(cardLabel).join(" "); }
  function makeDeck() {
    const deck = [];
    for (let c = 0; c < 52; c++) deck.push(c);
    return deck;
  }
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function randInt(lo, hi) { return lo + Math.floor(Math.random() * (hi - lo + 1)); }

  // ---------- hand evaluator ----------
  function straightHigh(mask) {
    for (let high = 14; high >= 5; high--) {
      let ok = true;
      for (let r = high; r > high - 5; r--) {
        if (!(mask & (1 << r))) { ok = false; break; }
      }
      if (ok) return high;
    }
    if ((mask & (1 << 14)) && (mask & (1 << 5)) && (mask & (1 << 4)) && (mask & (1 << 3)) && (mask & (1 << 2))) return 5;
    return 0;
  }
  function packScore(cat, tb) {
    let s = cat;
    for (let i = 0; i < 5; i++) s = s * 16 + (tb[i] || 0);
    return s;
  }
  function evaluateScore(cards) {
    if (!cards || cards.length < 5) return 0;
    const rc = new Uint8Array(15);
    const sc = [0, 0, 0, 0];
    const sm = [0, 0, 0, 0];
    let allMask = 0;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const r = cardRank(c);
      const s = cardSuit(c);
      rc[r]++; sc[s]++; sm[s] |= (1 << r); allMask |= (1 << r);
    }
    let sfHigh = 0;
    for (let s = 0; s < 4; s++) if (sc[s] >= 5) {
      const h = straightHigh(sm[s]);
      if (h > sfHigh) sfHigh = h;
    }
    if (sfHigh) return packScore(8, [sfHigh]);

    let quad = 0;
    for (let r = 14; r >= 2; r--) if (rc[r] === 4) { quad = r; break; }
    if (quad) {
      let k = 0;
      for (let r = 14; r >= 2; r--) if (r !== quad && rc[r] > 0) { k = r; break; }
      return packScore(7, [quad, k]);
    }
    let trip = 0;
    for (let r = 14; r >= 2; r--) if (rc[r] >= 3) { trip = r; break; }
    if (trip) {
      let pair = 0;
      for (let r = 14; r >= 2; r--) if (r !== trip && rc[r] >= 2) { pair = r; break; }
      if (pair) return packScore(6, [trip, pair]);
    }
    for (let s = 0; s < 4; s++) {
      if (sc[s] >= 5) {
        const top = [];
        for (let r = 14; r >= 2 && top.length < 5; r--) if (sm[s] & (1 << r)) top.push(r);
        return packScore(5, top);
      }
    }
    const st = straightHigh(allMask);
    if (st) return packScore(4, [st]);
    if (trip) {
      const ks = [];
      for (let r = 14; r >= 2; r--) if (r !== trip && rc[r] > 0) ks.push(r);
      return packScore(3, [trip, ks[0] || 0, ks[1] || 0]);
    }
    const pairs = [];
    for (let r = 14; r >= 2; r--) if (rc[r] === 2) pairs.push(r);
    if (pairs.length >= 2) {
      let k = 0;
      for (let r = 14; r >= 2; r--) if (r !== pairs[0] && r !== pairs[1] && rc[r] > 0) { k = r; break; }
      return packScore(2, [pairs[0], pairs[1], k]);
    }
    if (pairs.length === 1) {
      const ks = [];
      for (let r = 14; r >= 2 && ks.length < 3; r--) if (rc[r] === 1) ks.push(r);
      return packScore(1, [pairs[0], ks[0] || 0, ks[1] || 0, ks[2] || 0]);
    }
    const hs = [];
    for (let r = 14; r >= 2 && hs.length < 5; r--) if (rc[r] > 0) hs.push(r);
    return packScore(0, hs);
  }
  function unpackScore(score) {
    const tb = [0, 0, 0, 0, 0];
    let rest = score % 1048576;
    for (let i = 0; i < 5; i++) {
      const p = Math.pow(16, 4 - i);
      tb[i] = Math.floor(rest / p);
      rest %= p;
    }
    return { cat: Math.floor(score / 1048576), tb };
  }
  function describeScore(score) {
    const { cat, tb } = unpackScore(score);
    const W = RANK_WORDS, PL = RANK_PLURALS;
    switch (cat) {
      case 8: return tb[0] === 14 ? "Royal Flush" : `Straight Flush, ${W[tb[0]]} high`;
      case 7: return `Four of a Kind, ${PL[tb[0]]}`;
      case 6: return `Full House, ${PL[tb[0]]} over ${PL[tb[1]]}`;
      case 5: return `Flush, ${W[tb[0]]} high`;
      case 4: return `Straight, ${W[tb[0]]} high`;
      case 3: return `Three of a Kind, ${PL[tb[0]]}`;
      case 2: return `Two Pair, ${PL[tb[0]]} and ${PL[tb[1]]}`;
      case 1: return `Pair of ${PL[tb[0]]}`;
      default: return `${W[tb[0]]} high`;
    }
  }
  function bestFive(cards) {
    if (cards.length <= 5) return cards.slice();
    const target = evaluateScore(cards);
    const n = cards.length;
    const combo = [0, 0, 0, 0, 0];
    for (let a = 0; a < n - 4; a++) for (let b = a + 1; b < n - 3; b++) for (let c = b + 1; c < n - 2; c++)
      for (let d = c + 1; d < n - 1; d++) for (let e = d + 1; e < n; e++) {
        combo[0] = cards[a]; combo[1] = cards[b]; combo[2] = cards[c]; combo[3] = cards[d]; combo[4] = cards[e];
        if (evaluateScore(combo) === target) return combo.slice();
      }
    return cards.slice(0, 5);
  }
  function evaluateHand(cards) {
    const score = evaluateScore(cards);
    return { score, name: describeScore(score), best5: bestFive(cards) };
  }

  // ---------- equity simulation ----------
  const equityCache = new Map();
  function equityKey(hole, board, n, iters) {
    return hole.slice().sort((a, b) => a - b).join(",") + "|" + board.slice().sort((a, b) => a - b).join(",") + "|" + n + "|" + iters;
  }
  function estimateEquity(hole, board, numOpponents, iterations) {
    const n = clamp(Math.floor(numOpponents || 1), 1, 8);
    const iters = iterations || 150;
    if (!hole || hole.length !== 2 || !board || board.length > 5) return 0.5;
    const key = equityKey(hole, board, n, iters);
    if (equityCache.has(key)) return equityCache.get(key);
    const known = new Set(hole.concat(board));
    const baseDeck = [];
    for (let c = 0; c < 52; c++) if (!known.has(c)) baseDeck.push(c);
    const boardNeed = 5 - board.length;
    const need = boardNeed + n * 2;
    const deck = baseDeck.slice();
    const len = deck.length;
    const fullBoard = new Array(5);
    for (let i = 0; i < board.length; i++) fullBoard[i] = board[i];
    const hero7 = new Array(7);
    hero7[0] = hole[0]; hero7[1] = hole[1];
    const opp7 = new Array(7);
    let total = 0;
    for (let t = 0; t < iters; t++) {
      const d = deck.slice();
      for (let i = 0; i < need; i++) {
        const j = i + Math.floor(Math.random() * (len - i));
        const tmp = d[i]; d[i] = d[j]; d[j] = tmp;
      }
      for (let i = 0; i < boardNeed; i++) fullBoard[board.length + i] = d[i];
      for (let i = 0; i < 5; i++) hero7[2 + i] = fullBoard[i];
      const heroScore = evaluateScore(hero7);
      let better = 0, ties = 0;
      let off = boardNeed;
      for (let o = 0; o < n; o++) {
        opp7[0] = d[off++]; opp7[1] = d[off++];
        for (let i = 0; i < 5; i++) opp7[2 + i] = fullBoard[i];
        const s = evaluateScore(opp7);
        if (s > heroScore) { better++; break; }
        if (s === heroScore) ties++;
      }
      if (!better) total += 1 / (ties + 1);
    }
    const result = total / iters;
    if (equityCache.size > 4000) equityCache.clear();
    equityCache.set(key, result);
    return result;
  }
  function preflopStrength(hole) {
    const eq1 = estimateEquity(hole, [], 1, 140);
    return clamp((eq1 - 0.32) / (0.85 - 0.32), 0, 1);
  }

  // ---------- profiles & difficulty ----------
  function computeSkill(strategyId, difficultyId) {
    const P = PROFILES[strategyId] || PROFILES.tag;
    const D = DIFFICULTIES[difficultyId] || DIFFICULTIES.sharp;
    return clamp(D.accuracy * (0.65 + 0.35 * P.baseSkill), 0.05, 1);
  }

  // ---------- table reads ----------
  function freshRead() {
    return {
      hands: 0, vpip: 0, pfr: 0,
      facedBet: 0, foldedToBet: 0,
      preFacedRaise: 0, preFoldedToRaise: 0,
      aggrActions: 0, passiveActions: 0,
      postFacedBet: 0, postFolds: 0, postBets: 0, postCalls: 0, postChecks: 0,
      showdowns: 0, showdownWins: 0,
    };
  }
  function ensureReads(game) {
    if (!Array.isArray(game.reads)) game.reads = [];
    for (const p of game.players) {
      const existing = game.reads[p.seat];
      game.reads[p.seat] = Object.assign(freshRead(), existing && typeof existing === "object" ? existing : {});
    }
    return game.reads;
  }
  function readOf(game, seat) {
    if (!Array.isArray(game.reads)) game.reads = [];
    let r = game.reads[seat];
    if (!r) r = game.reads[seat] = freshRead();
    return r;
  }
  function recordActionRead(game, p, actionType, legal, raisesBefore) {
    const r = readOf(game, p.seat);
    const pre = game.street === "preflop";
    const facing = legal.toCall > 0;
    const facingRaisePre = pre && facing && raisesBefore > 0;
    if (pre) {
      if ((actionType === "call" || actionType === "raise") && !p.vpipThisHand) {
        r.vpip++;
        p.vpipThisHand = true;
      }
      if (actionType === "raise" && !p.pfrThisHand) {
        r.pfr++;
        p.pfrThisHand = true;
      }
      if (facingRaisePre) {
        r.preFacedRaise++;
        if (actionType === "fold") r.preFoldedToRaise++;
      }
    }
    if (facing) {
      r.facedBet++;
      if (actionType === "fold") r.foldedToBet++;
      if (!pre) {
        r.postFacedBet++;
        if (actionType === "fold") r.postFolds++;
      }
    }
    if (actionType === "raise") {
      r.aggrActions++;
      if (!pre) r.postBets++;
    } else if (actionType === "call") {
      r.passiveActions++;
      if (!pre) r.postCalls++;
    } else if (actionType === "check") {
      r.passiveActions++;
      if (!pre) r.postChecks++;
    }
  }
  function readMetrics(read) {
    const r = read || freshRead();
    const hands = Math.max(0, r.hands || 0);
    const aggr = r.aggrActions || 0, passive = r.passiveActions || 0;
    const postBets = r.postBets || 0, postCalls = r.postCalls || 0, postChecks = r.postChecks || 0;
    return {
      hands,
      vpip: ((r.vpip || 0) + 2) / (hands + 6),
      pfr: ((r.pfr || 0) + 1) / (hands + 6),
      foldToBet: ((r.foldedToBet || 0) + 3) / ((r.facedBet || 0) + 6),
      preFoldToRaise: ((r.preFoldedToRaise || 0) + 2) / ((r.preFacedRaise || 0) + 4),
      postFold: ((r.postFolds || 0) + 3) / ((r.postFacedBet || 0) + 6),
      aggrFreq: (aggr + 1) / (aggr + passive + 4),
      postAggFreq: (postBets + 1) / (postBets + postCalls + postChecks + 4),
      confidence: clamp(hands / 8, 0, 1),
    };
  }
  function profileAdapt(P) {
    if (!P) return 0;
    if (P.adaptive != null) return clamp(P.adaptive, 0, 1);
    return P.exploitative ? 0.6 : 0;
  }
  function opponentReadSummary(game, seat) {
    const others = activePlayers(game).filter((p) => p.seat !== seat);
    const details = others.map((p) => {
      const m = readMetrics(readOf(game, p.seat));
      return { seat: p.seat, player: p, isHuman: !!p.isHuman, stack: p.stack, metrics: m, style: p.isHuman ? null : (PROFILES[p.strategyId] || null) };
    });
    const neutral = { vpip: 0.33, pfr: 0.16, foldToBet: 0.5, preFoldToRaise: 0.5, postFold: 0.5, aggrFreq: 0.35, postAggFreq: 0.35, confidence: 0 };
    if (!details.length) return { details, table: neutral };
    let wsum = 0;
    const table = { vpip: 0, pfr: 0, foldToBet: 0, preFoldToRaise: 0, postFold: 0, aggrFreq: 0, postAggFreq: 0, confidence: 0 };
    for (const d of details) {
      const w = 0.35 + 0.65 * d.metrics.confidence;
      wsum += w;
      for (const key of Object.keys(table)) table[key] += d.metrics[key] * w;
    }
    for (const key of Object.keys(table)) table[key] /= wsum || 1;
    return { details, table };
  }

  // ---------- config ----------
  function sanitizeName(name, fallback) {
    const s = String(name == null ? "" : name).replace(/[<>]/g, "").trim().slice(0, 18);
    return s || fallback;
  }
  function normalizeSpeed(value) {
    if (value === "fast") return 0.4;
    if (value === "relaxed") return 1.4;
    if (value === "normal") return 0.8;
    if (value == null || value === "") return 0.8;
    const n = Number(value);
    return clamp(Math.round((Number.isFinite(n) ? n : 0.8) * 10) / 10, 0, 3);
  }
  function normalizeConfig(input) {
    const src = Object.assign({}, DEFAULT_CONFIG, input || {});
    const opponents = Array.isArray(src.players) ? src.players : [];
    const count = clamp(parseInt(src.opponentCount, 10) || DEFAULT_CONFIG.opponentCount, 1, 5);
    let sb = Math.max(1, Math.floor(Number(src.sb) || DEFAULT_CONFIG.sb));
    let bb = Math.max(sb, Math.floor(Number(src.bb) || DEFAULT_CONFIG.bb));
    const startingStack = clamp(Math.floor(Number(src.startingStack) || DEFAULT_CONFIG.startingStack), bb * 4, 10000000);
    const players = [];
    for (let i = 0; i < count; i++) {
      const fallback = DEFAULT_CONFIG.players[i % DEFAULT_CONFIG.players.length];
      const p = opponents[i] || {};
      players.push({
        name: sanitizeName(p.name, fallback.name),
        emoji: AVATARS.includes(p.emoji) ? p.emoji : fallback.emoji,
        strategyId: PROFILES[p.strategyId] ? p.strategyId : fallback.strategyId,
      });
    }
    return {
      mode: src.mode === "cash" ? "cash" : "tournament",
      humanName: sanitizeName(src.humanName, "You"),
      humanEmoji: AVATARS.includes(src.humanEmoji) ? src.humanEmoji : "🕶️",
      opponentCount: count,
      startingStack,
      sb, bb,
      ante: clamp(Math.floor(Number(src.ante) || 0), 0, Math.floor(bb * 5)),
      blindIncreaseEvery: clamp(Math.floor(Number(src.blindIncreaseEvery) || 0), 0, 50),
      difficulty: DIFFICULTIES[src.difficulty] ? src.difficulty : "sharp",
      strategyVisibility: ["always", "showdown", "hidden"].includes(src.strategyVisibility) ? src.strategyVisibility : "always",
      speed: normalizeSpeed(src.speed),
      sound: !!src.sound,
      tableTalk: !!src.tableTalk,
      coach: !!src.coach,
      autoRebuy: src.autoRebuy !== false,
      players,
    };
  }

  // ---------- state helpers ----------
  function freshStats() {
    return { handsPlayed: 0, handsWon: 0, showdowns: 0, showdownWins: 0, potsWon: 0, biggestPot: 0, folds: 0, net: 0 };
  }
  function logEvent(game, text, type, extra) {
    const entry = Object.assign({ id: (game.logSeq = (game.logSeq || 0) + 1), hand: game.handNumber || 0, text, type: type || "info", street: game.street || null }, extra || {});
    game.log.push(entry);
    if (game.log.length > 180) game.log.splice(0, game.log.length - 180);
    return entry;
  }
  function activePlayers(game) {
    return game.players.filter((p) => !p.eliminated);
  }
  function inHandPlayers(game) {
    return game.players.filter((p) => p.inHand);
  }
  function livePlayers(game) {
    return game.players.filter((p) => p.inHand && !p.folded);
  }
  function totalContributions(game) {
    let t = 0;
    for (const p of game.players) if (p.inHand) t += p.contributed;
    return t;
  }
  function nextActiveSeat(game, fromSeat, filterFn) {
    const n = game.players.length;
    for (let step = 1; step <= n; step++) {
      const s = (fromSeat + step) % n;
      const p = game.players[s];
      if (p.eliminated) continue;
      if (filterFn && !filterFn(p)) continue;
      return s;
    }
    return null;
  }
  function getLegalActions(game, seat) {
    const me = game.players[seat];
    const toCall = Math.max(0, game.currentBet - me.bet);
    const callAmount = Math.min(toCall, me.stack);
    const maxRaiseTo = me.bet + me.stack;
    const bb = game.blinds.bb || 1;
    const minRaiseSize = game.minRaise || bb;
    const fullMinRaiseTo = game.currentBet === 0
      ? Math.max(bb, minRaiseSize)
      : (game.currentBet < bb ? bb : game.currentBet + minRaiseSize);
    const lastActedBet = Number.isFinite(me.actedAtBet) ? me.actedAtBet : (me.bet || 0);
    const canReopen = !me.hasActed || game.currentBet - lastActedBet >= minRaiseSize;
    const canRaise = !me.folded && !me.allIn && me.stack > 0 && canReopen && maxRaiseTo > game.currentBet;
    const minRaiseTo = canRaise ? Math.min(fullMinRaiseTo, maxRaiseTo) : 0;
    return {
      toCall, callAmount, maxRaiseTo, canRaise, canCheck: toCall === 0, canCall: toCall > 0,
      minRaiseTo, fullMinRaiseTo, raiseIsAllInOnly: canRaise && maxRaiseTo < fullMinRaiseTo,
      allInAmount: me.stack,
    };
  }
  function getNextActor(game, afterSeat) {
    const contenders = livePlayers(game);
    if (contenders.length <= 1) return null;
    const able = contenders.filter((p) => !p.allIn && p.stack > 0);
    if (able.length === 0) return null;
    if (able.length === 1) {
      const p = able[0];
      return p.bet < game.currentBet ? p.seat : null;
    }
    const n = game.players.length;
    for (let step = 1; step <= n; step++) {
      const s = (afterSeat + step) % n;
      const p = game.players[s];
      if (!p.inHand || p.folded || p.allIn || p.stack <= 0) continue;
      if (!p.hasActed || p.bet < game.currentBet) return s;
    }
    return null;
  }

  // ---------- actions & AI ----------
  function sampleQuip(P, event, seat) {
    const lines = P.talk && P.talk[event];
    if (!lines || !lines.length) return null;
    return lines[(seat + Math.floor(Math.random() * lines.length)) % lines.length];
  }
  function activeOpponents(game, seat) {
    return game.players.filter((p) => p.inHand && !p.folded && p.seat !== seat);
  }
  function isInPosition(game, seat) {
    const live = livePlayers(game);
    if (live.length <= 1) return true;
    const n = game.players.length;
    let last = null;
    for (let step = 1; step <= n; step++) {
      const s = (game.buttonSeat + step) % n;
      const p = game.players[s];
      if (p.inHand && !p.folded && (!p.allIn && p.stack > 0)) last = s;
    }
    if (last == null) {
      const all = live.map((p) => p.seat).sort((a, b) => ((a - game.buttonSeat + n) % n) - ((b - game.buttonSeat + n) % n));
      return all[all.length - 1] === seat;
    }
    return last === seat;
  }
  function buildAIContext(game, seat) {
    const me = game.players[seat];
    const P = PROFILES[me.strategyId] || PROFILES.tag;
    const legal = getLegalActions(game, seat);
    const n = game.players.length;
    const activeList = activePlayers(game).map((p) => p.seat).sort((a, b) => ((a - game.buttonSeat + n) % n) - ((b - game.buttonSeat + n) % n));
    const activeCount = activeList.length;
    const orderIndex = activeList.indexOf(seat);
    const pos = orderIndex === 0 || (activeCount >= 4 && orderIndex === activeCount - 1) ? "late" : (orderIndex <= 2 ? "early" : "mid");
    const ip = isInPosition(game, seat);
    const opps = activeOpponents(game, seat);
    const nOpp = Math.max(1, opps.length);
    const street = game.street;
    const streetIdx = STREETS.indexOf(street);
    const iters = game.config.speed <= 0.5 ? 90 : 150;
    const rawEq = street === "preflop" ? estimateEquity(me.holeCards, [], nOpp, iters) : estimateEquity(me.holeCards, game.community, nOpp, iters);
    const eq1 = street === "preflop" ? estimateEquity(me.holeCards, [], 1, 140) : rawEq;
    const rawStrength = street === "preflop" ? clamp((eq1 - 0.32) / (0.85 - 0.32), 0, 1) : clamp((rawEq - 0.18) / (0.64), 0, 1);
    const skill = clamp(me.skill != null ? me.skill : computeSkill(me.strategyId, game.config.difficulty), 0.05, 1);
    const noiseScale = (1 - skill) * 0.42;
    const noise = (Math.random() * 2 - 1) * noiseScale;
    const eqHat = clamp(rawEq + noise * 0.55, 0.01, 0.99);
    const strengthHat = clamp(rawStrength + noise, 0, 1);
    const pot = totalContributions(game);
    const potOdds = legal.toCall > 0 ? legal.toCall / (pot + legal.toCall) : 0;
    const readSummary = opponentReadSummary(game, seat);
    return {
      game, me, seat, P, legal, nOpp, opps, street, streetIdx, ip, pos, rawEq, eqHat, rawStrength, strengthHat,
      pot, potOdds, skill, bb: game.blinds.bb, sb: game.blinds.sb, raises: game.raisesThisStreet,
      limpCount: game.limpersThisStreet || 0, activeCount, stack: me.stack, rand: Math.random,
      adapt: profileAdapt(P), oppReads: readSummary.details, tableRead: readSummary.table,
    };
  }
  function roundToChips(amount, sb) {
    const unit = Math.max(1, sb || 1);
    return Math.max(unit, Math.round(amount / unit) * unit);
  }
  function makeRaise(game, ctx, desired) {
    const { legal, me, bb } = ctx;
    let target = roundToChips(desired, game.blinds.sb);
    if (target > legal.maxRaiseTo) target = legal.maxRaiseTo;
    if (target < legal.minRaiseTo) target = legal.fullMinRaiseTo <= legal.maxRaiseTo ? legal.minRaiseTo : legal.maxRaiseTo;
    if (target > legal.maxRaiseTo) target = legal.maxRaiseTo;
    return { type: "raise", amount: Math.floor(target) };
  }
  function sizePreflopOpen(ctx) {
    const { P, legal, game, bb, ctx: _ } = ctx;
    const limpers = ctx.limpCount || 0;
    let mult = P.pre.openSize + 0.65 * limpers + (ctx.ip ? 0.2 : -0.05) + (ctx.rand() - 0.5) * 0.35;
    if (ctx.strengthHat > 0.86) mult += 0.25;
    let target = bb * mult;
    target = Math.max(bb + 1, target);
    if (ctx.stack <= bb * 11 && ctx.strengthHat >= 0.55) return { type: "raise", amount: legal.maxRaiseTo };
    return makeRaise(game, ctx, target);
  }
  function sizePreflopRaise(ctx) {
    const { P, legal, game, bb } = ctx;
    let target;
    if (ctx.raises <= 1) {
      const extra = Math.max(0, ctx.pot - game.currentBet - ctx.me.bet);
      target = game.currentBet * (P.pre.threeBetMult || 3) + extra * 0.25;
      if (ctx.strengthHat > 0.88) target += game.currentBet * 0.35;
    } else {
      target = game.currentBet * 2.45 + Math.max(0, ctx.pot - game.currentBet - ctx.me.bet) * 0.15;
    }
    return makeRaise(game, ctx, target);
  }
  function sizePostBet(ctx, frac, isBluff) {
    const { P, legal, game, bb, pot } = ctx;
    let f = frac;
    if (!isBluff) f *= 0.86 + ctx.strengthHat * 0.38;
    f += (ctx.rand() - 0.5) * 0.16;
    if (P.overbet && ctx.rand() < 0.24) f *= 1.35 + ctx.rand() * 0.35;
    if (P.bully && (ctx.stack > game.blinds.bb * 35 || ctx.rand() < 0.3)) f *= 1.12;
    if (P.post.polarize && ctx.streetIdx === 3) f = f * 1.08 + (isBluff ? 0.16 : 0.08);
    f = clamp(f, 0.22, 2.2);
    let target = pot * f;
    if (target < bb) target = bb;
    target = roundToChips(target, game.blinds.sb);
    if (target >= legal.maxRaiseTo * 0.8 && (ctx.strengthHat > 0.7 || P.overbet || P.bully)) target = legal.maxRaiseTo;
    if (target > legal.maxRaiseTo) target = legal.maxRaiseTo;
    if (target < legal.minRaiseTo) target = legal.fullMinRaiseTo <= legal.maxRaiseTo ? legal.fullMinRaiseTo : legal.maxRaiseTo;
    return Math.floor(clamp(target, 1, legal.maxRaiseTo));
  }
  function sizePostRaise(ctx, frac, isBluff) {
    const { P, legal, game, bb, pot } = ctx;
    let f = frac;
    if (!isBluff) f *= 0.88 + ctx.strengthHat * 0.32;
    f += (ctx.rand() - 0.5) * 0.14;
    if (P.overbet && ctx.rand() < 0.2) f *= 1.3;
    f = clamp(f, 0.3, 1.6);
    let target = game.currentBet + (pot + legal.toCall) * f;
    if (target < legal.fullMinRaiseTo) target = legal.fullMinRaiseTo;
    target = roundToChips(target, game.blinds.sb);
    if (target >= legal.maxRaiseTo * 0.82) target = legal.maxRaiseTo;
    if (target > legal.maxRaiseTo) target = legal.maxRaiseTo;
    if (target < legal.minRaiseTo) target = legal.minRaiseTo;
    return Math.floor(target);
  }
  function decidePreflop(ctx) {
    const { P, legal, me, game, bb, strengthHat, eqHat, potOdds, raises } = ctx;
    const facingRaise = raises > 0;
    const adapt = ctx.adapt || 0;
    const table = ctx.tableRead || { preFoldToRaise: 0.5, vpip: 0.33 };
    const tableFold = clamp((table.preFoldToRaise - 0.5) * 1.6, -0.5, 0.7);
    const tableLoose = clamp((table.vpip - 0.33) * 1.2, -0.4, 0.7);
    const openThresh = (ctx.pos === "late" ? P.pre.openLate : ctx.pos === "mid" ? P.pre.openMid : P.pre.openEarly)
      - Math.min(0.07, ctx.limpCount * 0.025) + adapt * (0.05 * tableLoose - 0.08 * tableFold);
    const openChance = clamp(P.pre.openChance + adapt * (0.08 * tableFold - 0.03 * tableLoose), 0.15, 1);
    if (!facingRaise) {
      const strongOpen = strengthHat >= openThresh;
      const shortStack = ctx.stack <= bb * 9;
      if (legal.canRaise && strongOpen && (ctx.rand() < openChance || shortStack)) {
        return sizePreflopOpen(ctx);
      }
      if (legal.toCall <= 0) return { type: "check" };
      const cheap = legal.toCall <= Math.max(1, Math.floor(bb / 2));
      const callThresh = potOdds + P.post.callPad - (cheap ? 0.10 : 0) - (ctx.pos === "late" ? 0.02 : 0);
      const wantsLimp = strengthHat >= P.pre.limp - (cheap ? 0.12 : 0) || eqHat >= callThresh;
      if (wantsLimp && strengthHat >= Math.min(0.08, P.pre.limp) - 0.04) {
        if (P.chaos && ctx.rand() < P.chaos * 0.25) return { type: "fold" };
        return { type: "call" };
      }
      return { type: "fold" };
    }
    // Facing at least one raise
    const raiseCount = raises;
    const oppReads = ctx.oppReads || [];
    const aggressor = oppReads.find((d) => d.seat === game.handAggressorSeat) || oppReads[0] || null;
    const aggMetrics = aggressor ? aggressor.metrics : null;
    const raiserLoose = aggMetrics ? clamp((aggMetrics.vpip - 0.33) * 1.4, -0.45, 0.8) : 0;
    const raiserFold = aggMetrics ? aggMetrics.preFoldToRaise : 0.5;
    const valueThresh = P.pre.threeBet + Math.max(0, raiseCount - 1) * 0.07 + (raiseCount >= 2 ? 0.06 : 0) + (raiseCount >= 3 ? 0.06 : 0)
      - adapt * raiserLoose * 0.09;
    const canValueRaise = legal.canRaise && strengthHat >= valueThresh;
    const valueRaiseChance = P.pre.threeBetChance * (raiseCount === 1 ? 1 : raiseCount === 2 ? 0.65 : 0.32);
    const bluffTableMult = clamp(0.75 + (table.preFoldToRaise - 0.5) * 1.5 + (raiserFold - 0.5) * 0.8, 0.35, 1.8);
    const bluffRaiseChance = legal.canRaise && raiseCount === 1 && !P.station && legal.maxRaiseTo > legal.fullMinRaiseTo
      ? P.post.bluff * (ctx.ip ? 0.34 : 0.2) * (1 + (1 - ctx.skill) * 0.4) * (1 + adapt * (bluffTableMult - 1)) : 0;
    if (canValueRaise && ctx.rand() < valueRaiseChance && ctx.rand() >= (P.post.slowplay || 0) * 0.22) {
      return sizePreflopRaise(ctx);
    }
    if (!canValueRaise && bluffRaiseChance > 0 && ctx.rand() < bluffRaiseChance) {
      return sizePreflopRaise(ctx);
    }
    if (legal.toCall > 0) {
      const cheap = legal.toCall <= Math.max(1, Math.floor(bb / 2));
      const price = potOdds + P.post.callPad - (cheap ? 0.07 : 0);
      const callThresh = P.pre.callRaise + Math.max(0, raiseCount - 1) * 0.075 - (cheap ? 0.10 : 0)
        - adapt * raiserLoose * 0.09;
      const allInPressure = legal.callAmount >= ctx.stack * 0.85;
      if (strengthHat >= callThresh && (eqHat >= price - 0.015 || P.station || raiseCount === 1 && !allInPressure)) return { type: "call" };
      if (allInPressure && (strengthHat >= P.pre.callAllIn || eqHat >= potOdds + 0.045)) return { type: "call" };
      if (!allInPressure && eqHat >= price + (raiseCount >= 2 ? 0.035 : 0.0)) return { type: "call" };
      if (P.chaos && ctx.rand() < P.chaos * 0.45 && legal.callAmount <= ctx.stack * 0.35) return { type: "call" };
      if (raiseCount === 1 && cheap && strengthHat >= 0.2) return { type: "call" };
    }
    return { type: "fold" };
  }
  function decidePostflop(ctx) {
    const { P, legal, me, game, bb, pot, streetIdx, eqHat, potOdds, raises, nOpp } = ctx;
    const multi = Math.max(0, nOpp - 1);
    const adapt = ctx.adapt || 0;
    const table = ctx.tableRead || { postFold: 0.5, aggrFreq: 0.35, postAggFreq: 0.35 };
    const foldFactor = clamp((table.postFold - 0.5) * 2.2, -1, 1);
    const aggroFactor = clamp((table.aggrFreq - 0.38) * 2.4, -1, 1);
    const adaptiveBluffMult = clamp(1 + adapt * foldFactor * 0.85, 0.35, 1.9);
    let valueThresh = clamp(P.post.valueBet + 0.055 * multi, 0.44, 0.84) + adapt * foldFactor * 0.035;
    let raiseThresh = clamp(P.post.raiseValue + 0.055 * multi, 0.52, 0.90) + adapt * foldFactor * 0.03;
    let bluffRate = P.post.bluff;
    let bluffScale = 1;
    let callPad = P.post.callPad + adapt * (foldFactor * 0.025 - aggroFactor * 0.04);
    const readBySeat = new Map((ctx.oppReads || []).map((d) => [d.seat, d]));
    // Exploitative profiles read the table.
    if (P.exploitative || P.bully) {
      const opps = ctx.opps;
      const stations = opps.filter((o) => ["station", "fish", "tourist"].includes(o.strategyId)).length;
      const nits = opps.filter((o) => ["rock", "professor", "textbook"].includes(o.strategyId)).length;
      const aggros = opps.filter((o) => ["maniac", "lag", "bully", "gambler", "wildcard", "bluffer"].includes(o.strategyId)).length;
      if (stations) { valueThresh -= 0.035; bluffScale *= 0.55; }
      if (nits) bluffScale *= 1.3;
      if (aggros) callPad -= 0.035;
      if (P.bully) {
        const avg = activePlayers(game).reduce((a, p) => a + p.stack, 0) / Math.max(1, activePlayers(game).length);
        if (me.stack > avg * 1.25) bluffScale *= 1.25;
        const softTarget = opps.some((o) => {
          const d = readBySeat.get(o.seat);
          return (d && d.metrics.postFold > 0.56) || o.stack < bb * 18;
        });
        if (softTarget) { bluffScale *= 1.18; valueThresh -= 0.02; }
      }
    }
    bluffRate *= bluffScale * adaptiveBluffMult;
    bluffScale *= adaptiveBluffMult;
    if (legal.toCall > 0) {
      const pressure = (raises >= 2 ? 0.065 : raises >= 1 ? 0.035 : 0) + (legal.callAmount > pot * 0.8 ? 0.025 : 0);
      let required = potOdds + callPad + (1 - ctx.skill) * 0.025 + pressure * (P.station ? 0.2 : 1);
      if (raises >= 1) {
        const aggressor = readBySeat.get(game.handAggressorSeat) || null;
        if (aggressor) {
          const aggAgg = clamp((aggressor.metrics.postAggFreq - 0.35) * 1.8, -0.45, 0.6);
          const aggFold = clamp((aggressor.metrics.postFold - 0.5) * 1.5, -0.4, 0.6);
          required += adapt * (aggFold * 0.03 - aggAgg * 0.055);
        }
      }
      const strong = eqHat >= raiseThresh + (raises >= 1 ? 0.05 : 0);
      const hugeBet = legal.callAmount >= ctx.stack * 0.85;
      const valueRaiseChance = P.post.raiseChance * (raises === 0 ? 1 : raises === 1 ? 0.68 : 0.3);
      if (legal.canRaise && strong && ctx.rand() < valueRaiseChance) {
        const trap = ctx.rand() < (P.post.slowplay || 0) * (raises === 0 ? 0.92 : 0.2) * (streetIdx === 3 ? 0.35 : 1);
        if (!trap) return makeRaise(game, ctx, sizePostRaise(ctx, P.post.sizing, false));
      }
      if (legal.canRaise && !strong && raises <= 1 && nOpp <= 2 && !legal.raiseIsAllInOnly) {
        const aggressor = raises === 1 ? readBySeat.get(game.handAggressorSeat) || null : null;
        const foldEq = aggressor ? clamp(0.7 + (aggressor.metrics.postFold - 0.5) * 1.6 + foldFactor * 0.25, 0.35, 1.8) : 1;
        const bluffRaise = bluffRate * 0.26 * (ctx.ip ? 1.2 : 0.75) * (streetIdx === 3 ? 0.55 : 1) * (1 + adapt * (foldEq - 1));
        if (!hugeBet && ctx.rand() < bluffRaise) return makeRaise(game, ctx, sizePostRaise(ctx, P.post.sizing * 0.95, true));
      }
      if (eqHat >= required) return { type: "call" };
      if (strong && !hugeBet) return { type: "call" };
      const tinyPrice = legal.callAmount <= Math.max(bb, pot * 0.13);
      if (tinyPrice && eqHat >= potOdds - 0.05) return { type: "call" };
      if (P.station && ctx.rand() < 0.72 && eqHat > 0.07) return { type: "call" };
      if (!hugeBet && legal.callAmount <= ctx.stack * 0.1 && eqHat >= potOdds - 0.03) return { type: "call" };
      if (P.chaos && ctx.rand() < P.chaos * 0.4 && legal.callAmount <= ctx.stack * 0.3) return { type: "call" };
      return { type: "fold" };
    }
    if (!legal.canRaise) return { type: "check" };
    if (eqHat >= valueThresh) {
      const trapChance = (P.post.slowplay || 0) * (raises === 0 ? (ctx.ip ? 0.55 : 0.9) : 0.3) * (streetIdx === 3 ? 0.35 : 1);
      if (raises === 0 && ctx.rand() < trapChance) return { type: "check" };
      const frac = P.post.sizing * (raises === 0 ? 1 : 0.82);
      return { type: "raise", amount: sizePostBet(ctx, frac, false) };
    }
    if (eqHat >= valueThresh - 0.075 && nOpp <= 2 && raises === 0 && ctx.rand() < P.post.probe) {
      return { type: "raise", amount: sizePostBet(ctx, P.post.sizing * 0.55, false) };
    }
    let bluffChance;
    const isAggressor = game.handAggressorSeat === me.seat;
    if (raises === 0 && streetIdx === 1 && isAggressor) bluffChance = P.post.cbet * bluffScale;
    else if (raises === 0 && streetIdx >= 2 && isAggressor) bluffChance = P.post.barrel * bluffScale * (streetIdx === 2 ? 1 : 0.72);
    else bluffChance = bluffRate * (streetIdx === 3 ? 1.05 : 1);
    if (raises === 0 && !isAggressor && streetIdx >= 2 && nOpp === 1) bluffChance = Math.max(bluffChance, bluffRate * 0.85);
    bluffChance *= ctx.ip ? 1.14 : 0.82;
    if (nOpp > 1) bluffChance *= Math.max(0.22, 1 / (nOpp * 0.82));
    if (raises > 0) bluffChance *= 0.22;
    if (ctx.rand() < bluffChance) return { type: "raise", amount: sizePostBet(ctx, P.post.sizing * 0.92, true) };
    return { type: "check" };
  }
  function blunderAction(ctx) {
    const { legal, P, rand, bb } = ctx;
    if (!legal.canRaise) {
      if (legal.toCall > 0 && rand() < 0.55) return { type: "call" };
      return legal.canCheck ? { type: "check" } : { type: "fold" };
    }
    const roll = rand();
    if (roll < 0.32) {
      const span = Math.max(1, legal.maxRaiseTo - legal.minRaiseTo);
      const target = legal.minRaiseTo + Math.floor(rand() * Math.min(span, Math.max(bb, ctx.pot * 1.2)) + 0.5);
      return { type: "raise", amount: clamp(target, legal.minRaiseTo, legal.maxRaiseTo) };
    }
    if (legal.toCall > 0) return { type: "call" };
    return { type: "check" };
  }
  function decideAI(game, seat) {
    let ctx = buildAIContext(game, seat);
    if (!ctx.legal.canRaise && ctx.legal.toCall <= 0) return { type: "check" };
    // Nobody left with chips to call a raise: just call or fold (never bloat a dry side pot).
    if (ctx.legal.toCall > 0 && !ctx.opps.some((o) => !o.allIn && o.stack > 0)) {
      if (ctx.P.station || ctx.eqHat >= ctx.potOdds - 0.02 || ctx.rawEq >= ctx.potOdds - 0.04) return { type: "call" };
      if (ctx.legal.callAmount <= Math.max(ctx.bb, ctx.pot * 0.12)) return { type: "call" };
      return { type: "fold" };
    }
    const P = ctx.P;
    const blunderRate = clamp((1 - ctx.skill) * 0.13 * (P.blunderMult || 1) + (P.chaos || 0) * 0.16, 0, 0.22);
    if (ctx.rand() < blunderRate) return blunderAction(ctx);
    return ctx.street === "preflop" ? decidePreflop(ctx) : decidePostflop(ctx);
  }

  // ---------- game creation & hand lifecycle ----------
  function createPlayer(seat, isHuman, cfg, name, emoji, strategyId, difficulty) {
    const stack = cfg.startingStack;
    return {
      id: seat, seat, isHuman: !!isHuman, name, emoji,
      strategyId: isHuman ? null : (PROFILES[strategyId] ? strategyId : "tag"),
      skill: isHuman ? null : computeSkill(strategyId, difficulty),
      stack, eliminated: false, finishPlace: null,
      holeCards: [], inHand: false, folded: false, allIn: false, bet: 0, contributed: 0,
      hasActed: false, actedAtBet: 0, showCards: false, lastAction: null, speech: null,
      vpipThisHand: false, pfrThisHand: false,
      handStartStack: stack, rebuyCount: 0, net: 0, stats: freshStats(),
    };
  }
  function createGame(rawConfig) {
    const cfg = normalizeConfig(rawConfig);
    const players = [createPlayer(0, true, cfg, cfg.humanName, cfg.humanEmoji, null, cfg.difficulty)];
    for (let i = 0; i < cfg.opponentCount; i++) {
      const p = cfg.players[i];
      players.push(createPlayer(i + 1, false, cfg, p.name, p.emoji, p.strategyId, cfg.difficulty));
    }
    const game = {
      version: 1, config: cfg, mode: cfg.mode, players,
      blinds: { sb: cfg.sb, bb: cfg.bb, ante: cfg.ante },
      level: 1, handsAtLevel: 0, handNumber: 0, buttonSeat: 0, sbSeat: null, bbSeat: null,
      phase: "lobby", street: "preflop", community: [], deck: [], currentBet: 0, minRaise: cfg.bb,
      raisesThisStreet: 0, limpCountThisStreet: 0, actingSeat: null, handAggressorSeat: null,
      inHandCount: 0, log: [], logSeq: 0, history: [], handResult: null,
      reads: players.map(() => freshRead()),
      showdownHands: {}, over: null, careerHandCounted: false, careerGameCounted: false,
      createdAt: Date.now(), updatedAt: Date.now(),
    };
    const active = activePlayers(game).map((p) => p.seat);
    game.buttonSeat = active[Math.floor(Math.random() * active.length)];
    return game;
  }

  function startNextHand(game) {
    if (game.over) return false;
    const active = activePlayers(game);
    if (active.length < 2) return false;
    ensureReads(game);
    const cfg = game.config;
    // Blind level progression for tournaments.
    if (game.handNumber > 0 && game.mode === "tournament" && cfg.blindIncreaseEvery > 0) {
      game.handsAtLevel++;
      if (game.handsAtLevel >= cfg.blindIncreaseEvery) {
        game.level++; game.handsAtLevel = 0;
        game.blinds.sb *= 2; game.blinds.bb *= 2;
        if (game.blinds.ante > 0) game.blinds.ante *= 2;
        logEvent(game, `Blinds up — level ${game.level}: $${game.blinds.sb} / $${game.blinds.bb}${game.blinds.ante ? " · ante $" + game.blinds.ante : ""}`, "level");
      }
    }
    if (game.handNumber > 0) {
      game.buttonSeat = nextActiveSeat(game, game.buttonSeat);
    }
    game.handNumber++;
    game.phase = "hand";
    game.street = "preflop";
    game.community = [];
    game.handResult = null;
    game.showdownHands = {};
    game.over = null;
    game.careerHandCounted = false;
    game.careerGameCounted = false;
    game.raisesThisStreet = 0;
    game.limpCountThisStreet = 0;
    game.handAggressorSeat = null;
    game.inHandCount = active.length;
    game.deck = shuffle(makeDeck());

    for (const p of game.players) {
      p.holeCards = []; p.inHand = false; p.folded = false; p.allIn = false; p.bet = 0; p.contributed = 0;
      p.hasActed = false; p.actedAtBet = 0; p.showCards = false; p.lastAction = null; p.speech = null;
      p.vpipThisHand = false; p.pfrThisHand = false;
    }
    for (const p of active) {
      p.inHand = true; p.handStartStack = p.stack;
      readOf(game, p.seat).hands++;
    }
    // Deal two cards to each player.
    for (let round = 0; round < 2; round++) {
      for (const p of active) p.holeCards.push(game.deck.pop());
    }
    const headsUp = active.length === 2;
    const sbSeat = headsUp ? game.buttonSeat : nextActiveSeat(game, game.buttonSeat);
    const bbSeat = nextActiveSeat(game, sbSeat);
    game.sbSeat = sbSeat; game.bbSeat = bbSeat;
    game.currentBet = game.blinds.bb;
    game.minRaise = game.blinds.bb;

    logEvent(game, `Hand #${game.handNumber} — blinds $${game.blinds.sb}/$${game.blinds.bb}${game.blinds.ante ? " · ante $" + game.blinds.ante : ""}`, "hand", { hand: game.handNumber });
    logEvent(game, `Dealer button: ${game.players[game.buttonSeat].name}${headsUp ? " (small blind)" : ""}`, "info");
    const postBlind = (seat, amount, label) => {
      const p = game.players[seat];
      const paid = Math.min(amount, p.stack);
      p.stack -= paid; p.bet += paid; p.contributed += paid;
      if (p.stack === 0) p.allIn = true;
      p.lastAction = { type: "post", label, amount: paid, street: "preflop" };
      if (paid > 0) logEvent(game, `${p.name} ${subjVerb(p, "posts", "post")} ${label} $${paid}${p.allIn ? " (all-in)" : ""}`, "blind", { seat });
    };
    if (game.blinds.ante > 0) {
      for (const p of active) {
        const paid = Math.min(game.blinds.ante, p.stack);
        p.stack -= paid; p.contributed += paid;
        if (p.stack === 0) p.allIn = true;
      }
      logEvent(game, `Everyone antes $${game.blinds.ante}`, "blind");
    }
    postBlind(sbSeat, game.blinds.sb, "SB");
    postBlind(bbSeat, game.blinds.bb, "BB");
    game.actingSeat = null;
    let next = getNextActor(game, bbSeat);
    if (next == null) {
      finishBettingRound(game);
    } else {
      game.actingSeat = next;
      game.phase = "hand";
    }
    game.updatedAt = Date.now();
    return true;
  }

  function commitChips(p, amount) {
    const paid = Math.min(Math.max(0, amount), p.stack);
    p.stack -= paid; p.bet += paid; p.contributed += paid;
    if (p.stack === 0) p.allIn = true;
    return paid;
  }
  function applyAction(game, seat, action) {
    if (!game || game.phase !== "hand" || game.actingSeat !== seat) return { ok: false, error: "Not your turn" };
    const me = game.players[seat];
    if (!me || !me.inHand || me.folded || me.allIn) return { ok: false, error: "Invalid player" };
    const legal = getLegalActions(game, seat);
    const P = me.isHuman ? null : (PROFILES[me.strategyId] || PROFILES.tag);
    const type = action && action.type;
    const raisesBefore = game.raisesThisStreet;
    let event = "action";
    let quipEvent = "call";
    if (type === "fold") {
      if (legal.toCall === 0) return { ok: false, error: "Cannot fold when checking is free" };
      me.folded = true; me.hasActed = true; me.actedAtBet = game.currentBet;
      me.lastAction = { type: "fold", street: game.street };
      logEvent(game, `${me.name} ${subjVerb(me, "folds", "fold")}`, "fold", { seat });
      quipEvent = "fold";
    } else if (type === "check") {
      if (legal.toCall > 0) return { ok: false, error: "Cannot check facing a bet" };
      me.hasActed = true; me.actedAtBet = game.currentBet;
      me.lastAction = { type: "check", street: game.street };
      logEvent(game, `${me.name} ${subjVerb(me, "checks", "check")}`, "check", { seat });
      if (game.raisesThisStreet === 0) game.limpCountThisStreet++;
      quipEvent = "check";
    } else if (type === "call") {
      if (legal.toCall <= 0) return { ok: false, error: "Nothing to call" };
      const paid = commitChips(me, legal.toCall);
      me.hasActed = true; me.actedAtBet = game.currentBet;
      const isAllIn = me.allIn;
      me.lastAction = { type: isAllIn ? "allin" : "call", amount: paid, street: game.street };
      if (game.raisesThisStreet === 0) game.limpCountThisStreet++;
      const callAllIn = isAllIn ? (isYouSubject(me) ? " and are all-in" : " and is all-in") : "";
      logEvent(game, `${me.name} ${subjVerb(me, "calls", "call")} $${paid}${callAllIn}`, isAllIn ? "allin" : "call", { seat, amount: paid });
      quipEvent = isAllIn ? "allin" : "call";
    } else if (type === "raise") {
      if (!legal.canRaise) return { ok: false, error: "Raising is not available" };
      let target = Math.floor(Number(action.amount));
      if (!Number.isFinite(target)) return { ok: false, error: "Invalid raise amount" };
      if (target > legal.maxRaiseTo) return { ok: false, error: "Raise exceeds your stack" };
      if (target < legal.minRaiseTo) return { ok: false, error: `Minimum raise is $${legal.minRaiseTo}` };
      target = Math.max(target, game.currentBet + 1);
      const add = target - me.bet;
      if (add <= 0 || add > me.stack) return { ok: false, error: "Invalid raise amount" };
      const prevBet = game.currentBet;
      const bb = game.blinds.bb || 1;
      const isBet = prevBet === 0;
      commitChips(me, add);
      const raiseInc = target - prevBet;
      const completesShortBet = prevBet < bb && target >= bb;
      const fullRaise = raiseInc >= (game.minRaise || bb) || completesShortBet;
      game.currentBet = target;
      if (fullRaise) game.minRaise = completesShortBet ? Math.max(raiseInc, target) : raiseInc;
      game.handAggressorSeat = seat;
      game.raisesThisStreet++;
      game.limpCountThisStreet = 0;
      me.hasActed = true;
      me.actedAtBet = target;
      const isAllIn = me.allIn;
      if (fullRaise) {
        for (const p of game.players) {
          if (p.seat === seat) continue;
          if (p.inHand && !p.folded && !p.allIn && p.stack > 0) p.hasActed = false;
        }
      }
      me.lastAction = { type: isAllIn ? "allin" : (isBet ? "bet" : "raise"), amount: target, street: game.street };
      let text;
      if (isAllIn) text = isBet ? `${me.name} ${subjVerb(me, "bets", "bet")} all-in for $${target}` : `${me.name} ${subjVerb(me, "raises", "raise")} all-in to $${target}`;
      else if (isBet) text = `${me.name} ${subjVerb(me, "bets", "bet")} $${target}`;
      else text = `${me.name} ${subjVerb(me, "raises", "raise")} to $${target}`;
      if (!fullRaise) text += " (short all-in)";
      logEvent(game, text, isAllIn ? "allin" : (isBet ? "bet" : "raise"), { seat, amount: target });
      quipEvent = isAllIn ? "allin" : "raise";
    } else {
      return { ok: false, error: "Unknown action" };
    }
    recordActionRead(game, me, type, legal, raisesBefore);
    if (me.speech && game.config.tableTalk && !me.isHuman) me.speech = null;
    if (P && game.config.tableTalk && Math.random() < 0.24) {
      const q = sampleQuip(P, quipEvent, seat);
      if (q) me.speech = { text: q, hand: game.handNumber, street: game.street };
    }
    game.updatedAt = Date.now();
    const next = getNextActor(game, seat);
    if (next == null) {
      finishBettingRound(game);
    } else {
      game.actingSeat = next;
    }
    return { ok: true, next: game.actingSeat, phase: game.phase };
  }

  function dealStreetCards(game, count) {
    const cards = [];
    for (let i = 0; i < count; i++) cards.push(game.deck.pop());
    game.community = game.community.concat(cards);
    return cards;
  }
  function advanceStreet(game) {
    const idx = STREETS.indexOf(game.street);
    if (idx >= 3) { settleShowdown(game); return; }
    game.street = STREETS[idx + 1];
    let dealt;
    if (game.street === "flop") dealt = dealStreetCards(game, 3);
    else dealt = dealStreetCards(game, 1);
    for (const p of game.players) {
      if (p.inHand) { p.bet = 0; p.hasActed = false; p.actedAtBet = 0; p.lastAction = null; p.speech = null; }
    }
    game.currentBet = 0; game.minRaise = game.blinds.bb; game.raisesThisStreet = 0; game.limpCountThisStreet = 0;
    logEvent(game, `${STREET_LABELS[game.street]}: ${dealt.map(cardLabel).join(" ")}`, "street", { cards: dealt });
    const next = getNextActor(game, game.buttonSeat);
    if (next == null) finishBettingRound(game);
    else { game.actingSeat = next; game.phase = "hand"; }
  }
  function finishBettingRound(game) {
    game.actingSeat = null;
    const contenders = livePlayers(game);
    if (contenders.length <= 1) {
      settleFold(game, contenders[0] ? contenders[0].seat : null);
      return;
    }
    if (game.street === "river") { settleShowdown(game); return; }
    const able = contenders.filter((p) => !p.allIn && p.stack > 0);
    if (able.length <= 1) {
      // No further betting is possible. Run out the board with showdown.
      beginRunout(game);
      return;
    }
    advanceStreet(game);
  }
  function beginRunout(game) {
    game.phase = "runout";
    game.actingSeat = null;
    game.currentBet = 0; game.raisesThisStreet = 0;
    for (const p of livePlayers(game)) {
      p.showCards = true; p.lastAction = null; p.bet = 0; p.hasActed = true; p.speech = null;
    }
    logEvent(game, "All-in — running out the board", "info");
  }
  function dealRunoutStep(game) {
    if (game.phase !== "runout") return { done: true };
    if (game.community.length >= 5) {
      settleShowdown(game);
      return { done: true };
    }
    const street = game.community.length === 0 ? "flop" : (game.community.length === 3 ? "turn" : "river");
    game.street = street;
    const dealt = dealStreetCards(game, street === "flop" ? 3 : 1);
    logEvent(game, `${STREET_LABELS[street]}: ${dealt.map(cardLabel).join(" ")}`, "street", { cards: dealt });
    return { done: false, street, cards: dealt };
  }

  // ---------- settlement ----------
  function buildPots(game) {
    const inHand = inHandPlayers(game);
    // Refund any uncalled portion of the largest wager.
    const sorted = inHand.slice().sort((a, b) => b.contributed - a.contributed);
    if (sorted.length >= 2 && sorted[0].contributed > sorted[1].contributed) {
      const excess = sorted[0].contributed - sorted[1].contributed;
      sorted[0].contributed -= excess;
      sorted[0].stack += excess;
    }
    const levels = Array.from(new Set(inHand.map((p) => p.contributed).filter((c) => c > 0))).sort((a, b) => a - b);
    const raw = [];
    let prev = 0;
    for (const level of levels) {
      let amount = 0;
      for (const p of inHand) if (p.contributed >= level) amount += level - prev;
      const eligible = inHand.filter((p) => !p.folded && p.contributed >= level).map((p) => p.seat).sort((a, b) => a - b);
      if (amount > 0) {
        if (!eligible.length && raw.length) raw[raw.length - 1].amount += amount;
        else if (eligible.length) {
          const key = eligible.join(",");
          const last = raw[raw.length - 1];
          if (last && last.key === key) last.amount += amount;
          else raw.push({ amount, eligible, key });
        }
      }
      prev = level;
    }
    return raw.map((p) => ({ amount: p.amount, eligible: p.eligible }));
  }
  function buttonOrder(game, seats) {
    // Odd chips go to the first eligible player left of the button (the button is last).
    const n = game.players.length;
    const dist = (seat) => {
      const d = (seat - game.buttonSeat + n) % n;
      return d === 0 ? n : d;
    };
    return seats.slice().sort((a, b) => dist(a) - dist(b));
  }
  function formatChips(n) { return "$" + Number(n || 0).toLocaleString("en-US"); }
  function finalizeHand(game, result) {
    game.handResult = result;
    game.phase = "settled";
    game.actingSeat = null;
    // Stats and per-hand deltas
    const deltas = [];
    for (const p of game.players) {
      if (!p.inHand) continue;
      const delta = p.stack - p.handStartStack;
      p.net = (p.net || 0) + delta;
      deltas.push({ seat: p.seat, name: p.name, isHuman: p.isHuman, delta });
      const won = result.awards[p.seat] || 0;
      const st = p.stats || (p.stats = freshStats());
      st.handsPlayed++;
      st.net += delta;
      if (p.folded) st.folds++;
      if (won > 0) {
        st.handsWon++; st.potsWon++; st.biggestPot = Math.max(st.biggestPot, won);
      }
      if (result.type === "showdown" && !p.folded) {
        st.showdowns++;
        if (won > 0) st.showdownWins++;
        const rd = readOf(game, p.seat);
        rd.showdowns++;
        if (won > 0) rd.showdownWins++;
      }
    }
    result.deltas = deltas;
    result.handNumber = game.handNumber;
    result.humanDelta = deltas.find((d) => d.isHuman)?.delta || 0;
    // Cash game auto-rebuy for busted players.
    const rebuys = [];
    if (game.mode === "cash" && game.config.autoRebuy) {
      for (const p of game.players) {
        if (p.inHand && p.stack === 0) {
          p.stack += game.config.startingStack;
          p.rebuyCount = (p.rebuyCount || 0) + 1;
          rebuys.push({ seat: p.seat, name: p.name, amount: game.config.startingStack });
          logEvent(game, `${p.name} ${subjVerb(p, "rebuys", "rebuy")} for ${formatChips(game.config.startingStack)}`, "info", { seat: p.seat });
        }
      }
    }
    result.rebuys = rebuys;
    // Eliminations (tournaments, or cash without rebuy).
    const canRebuy = game.mode === "cash" && game.config.autoRebuy;
    let over = null;
    if (!canRebuy) {
      const activeNow = game.players.filter((p) => !p.eliminated);
      const busted = activeNow.filter((p) => p.stack === 0);
      const activeBefore = activeNow.length;
      if (busted.length) {
        busted.sort((a, b) => (a.handStartStack - b.handStartStack) || (a.seat - b.seat));
        for (let i = 0; i < busted.length; ) {
          let j = i + 1;
          while (j < busted.length && busted[j].handStartStack === busted[i].handStartStack) j++;
          // Players who bust on the same hand with equal starting stacks share the best of the places they occupy.
          const place = game.mode === "tournament" ? activeBefore - (j - 1) : null;
          for (let k = i; k < j; k++) {
            const p = busted[k];
            p.eliminated = true;
            p.eliminatedHand = game.handNumber;
            p.finishPlace = place;
            const elimText = game.mode === "tournament"
              ? `${p.name} ${subjVerb(p, "is", "are")} eliminated in ${ordinal(p.finishPlace)} place`
              : `${p.name} ${subjVerb(p, "is", "are")} out of chips`;
            logEvent(game, elimText, "elim", { seat: p.seat });
          }
          i = j;
        }
      }
      const remaining = game.players.filter((p) => !p.eliminated);
      const human = game.players[0];
      if (human.eliminated) {
        over = { reason: "eliminated", humanWon: false, winnerSeat: remaining.length === 1 ? remaining[0].seat : null, finishPlace: human.finishPlace, totalPlayers: game.players.length };
      } else if (remaining.length === 1) {
        over = { reason: "champion", humanWon: remaining[0].isHuman, winnerSeat: remaining[0].seat, finishPlace: human.finishPlace || 1, totalPlayers: game.players.length };
      }
    }
    game.over = over;
    result.over = over;
    // History summary
    const summary = result.lines.join(" ");
    game.history.push({
      handNumber: game.handNumber, type: result.type, pot: result.totalPot,
      summary, humanDelta: result.humanDelta, winners: result.winners.map((w) => game.players[w].name),
      deltas: deltas.map((d) => { const p = game.players[d.seat]; return { name: d.name, emoji: p.emoji, isHuman: d.isHuman, delta: d.delta }; }),
    });
    if (game.history.length > 40) game.history.shift();
    // Clear transient bubbles, keep final actions visible.
    for (const p of game.players) if (p.inHand) { p.hasActed = false; p.actedAtBet = 0; }
    game.updatedAt = Date.now();
  }
  function ordinal(n) {
    if (!n) return "";
    const s = ["th", "st", "nd", "rd"], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }
  function isYouSubject(p) {
    return !!p && String(p.name || "").trim().toLowerCase() === "you";
  }
  function subjVerb(p, thirdPerson, secondPerson) {
    return isYouSubject(p) ? secondPerson : thirdPerson;
  }
  function settleFold(game, winnerSeat) {
    const contenders = livePlayers(game);
    const winner = winnerSeat != null ? game.players[winnerSeat] : contenders[0];
    const pot = totalContributions(game);
    const awards = {};
    if (winner) { winner.stack += pot; awards[winner.seat] = pot; }
    const winnerArr = winner ? [winner.seat] : [];
    const lines = winner ? [`${winner.isHuman ? "You win" : winner.name + " wins"} ${formatChips(pot)} — everyone folded.`] : ["Hand voided."];
    if (winner) logEvent(game, `${winner.name} ${subjVerb(winner, "wins", "win")} ${formatChips(pot)} (everyone folded)`, "win", { seat: winner.seat, amount: pot });
    finalizeHand(game, { type: "fold", totalPot: pot, awards, winners: winnerArr, pots: [{ amount: pot, eligible: winnerArr, winners: winnerArr }], lines, folded: true });
  }
  function settleShowdown(game) {
    if (game.phase === "settled") return;
    game.phase = "settled";
    const contenders = livePlayers(game);
    for (const p of contenders) p.showCards = true;
    const pots = buildPots(game);
    const scores = {};
    game.showdownHands = {};
    for (const p of contenders) {
      const full = p.holeCards.concat(game.community);
      const evald = evaluateHand(full);
      scores[p.seat] = evald;
      game.showdownHands[p.seat] = evald;
    }
    const awards = {};
    const potResults = [];
    for (const pot of pots) {
      let best = -1;
      for (const s of pot.eligible) best = Math.max(best, scores[s].score);
      const winSeats = buttonOrder(game, pot.eligible.filter((s) => scores[s].score === best));
      const share = Math.floor(pot.amount / winSeats.length);
      let remainder = pot.amount - share * winSeats.length;
      const potAward = {};
      for (const s of winSeats) {
        let amt = share;
        if (remainder > 0) { amt++; remainder--; }
        awards[s] = (awards[s] || 0) + amt;
        potAward[s] = amt;
        game.players[s].stack += amt;
      }
      potResults.push({ amount: pot.amount, eligible: pot.eligible, winners: winSeats, awards: potAward, handName: describeScore(best) });
    }
    const totalPot = pots.reduce((a, p) => a + p.amount, 0);
    const winnerSet = Array.from(new Set(potResults.flatMap((p) => p.winners)));
    const lines = [];
    potResults.forEach((pr, idx) => {
      const isMain = idx === 0;
      for (const s of pr.winners) {
        const p = game.players[s];
        const amt = pr.awards[s];
        const prefix = isMain ? "" : "Side pot: ";
        const line = `${prefix}${p.isHuman ? "You win" : p.name + " wins"} ${formatChips(amt)} with ${pr.handName}`;
        lines.push(line + ".");
        logEvent(game, line, "win", { seat: s, amount: amt });
      }
    });
    finalizeHand(game, { type: "showdown", totalPot, awards, winners: winnerSet, pots: potResults, lines, folded: false });
  }

  // ---------- persistence helpers ----------
  function serialize(game) { return JSON.stringify({ version: 1, game }); }
  function deserialize(text) {
    if (!text) return null;
    try {
      const obj = JSON.parse(text);
      const game = obj && obj.game ? obj.game : obj;
      if (!game || !game.players || !Array.isArray(game.players) || game.players.length < 2 || !game.config) return null;
      if (!["hand", "runout", "settled", "gameover"].includes(game.phase)) return null;
      game.config = normalizeConfig(game.config);
      game.mode = game.config.mode;
      game.players.forEach((p) => {
        if (!p.stats) p.stats = freshStats();
        p.vpipThisHand = !!p.vpipThisHand;
        p.pfrThisHand = !!p.pfrThisHand;
      });
      ensureReads(game);
      if (!Array.isArray(game.log)) game.log = [];
      if (!Array.isArray(game.history)) game.history = [];
      if (!Array.isArray(game.community)) game.community = [];
      return game;
    } catch (e) { return null; }
  }

  const api = {
    SAVE_KEY, CAREER_KEY, CONFIG_KEY, SUITS, SUIT_GLYPHS, SUIT_WORDS, RANK_GLYPHS, RANK_WORDS, RANK_PLURALS,
    STREETS, STREET_LABELS, AVATARS, DIFFICULTIES, PROFILE_LIST, PROFILES, NAME_POOL, DEFAULT_CONFIG,
    makeCard, cardRank, cardSuit, cardLabel, cardsLabel, makeDeck, shuffle,
    evaluateScore, describeScore, evaluateHand, bestFive, unpackScore,
    estimateEquity, preflopStrength, computeSkill,
    normalizeConfig, createGame, startNextHand, getLegalActions, decideAI, applyAction,
    dealRunoutStep, getNextActor, livePlayers, activePlayers, inHandPlayers, totalContributions,
    nextActiveSeat, isInPosition, formatChips, serialize, deserialize, ordinal, freshStats, logEvent,
    _test: { buildPots, settleShowdown, settleFold, freshRead, ensureReads, readOf, readMetrics, opponentReadSummary, profileAdapt },
  };
  global.PokerEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
