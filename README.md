# LUDO BAAZ

Online multiplayer Ludo for 2 to 4 players. Node.js, Express and Socket.IO.

## Structure

    ludo-baaz/
      package.json
      server.js          all rules, rooms and security
      public/
        index.html       screens
        style.css        design
        game.js          drawing, input, sound, reconnect

## Run locally

Install Node.js 18 or newer, then:

    npm install
    npm start

Open http://localhost:3000. To test two players, use a normal window and a private window.
Phones on the same Wi-Fi can open http://YOUR-COMPUTER-IP:3000.

## Put it online (for phones anywhere)

1. Upload this folder to a new GitHub repository (package.json at the top level).
2. On render.com, choose New > Web Service and pick the repository.
3. Build command: `npm install`. Start command: `npm start`.
4. Open the https URL Render gives you on both phones.

Rooms live in memory, so run one instance only. A restart or a sleeping
free instance ends all matches.

## How to play

One person creates a room and shares the code or invite link. Others join.
The host (crown) starts the match.

- Roll a 6 to bring a token out.
- A 6, a capture or reaching home gives another turn.
- Three 6s in a row lose the turn.
- Start and star squares are safe. No blocking rule.
- Exact number needed to reach home.
- First player with all 4 tokens home wins.
- After 30 seconds (12 if offline) the server plays the turn automatically.

## Security

The server rolls the dice (crypto random), checks turn, room membership and
legal moves, and rate limits actions. Clients only send requests.
Chat is limited to preset emojis and messages.
