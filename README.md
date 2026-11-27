# Sorntex LINE Assistant (Thai)

Answers customer questions on the LINE Official Account of บริษัท ศรเท็กซ์ จำกัด, in Thai, using the facts in `knowledge.json`
(taken from https://sorntex.com/th). Price, stock, order and complaint questions alert your team.

1. Copy `.env.example` to `.env` and fill in your LINE and Anthropic keys.
2. `npm install` then `npm start`.
3. Host it on a public HTTPS address and set the LINE webhook URL to `https://YOUR-ADDRESS/webhook`.
4. To add facts the website lacks (prices, minimum order, payment, hours), add them to `knowledge.json` and redeploy.

Finding STAFF_LINE_USER_ID: message the bot from your own LINE, then look in the server logs for `[MSG] user=U...`.
