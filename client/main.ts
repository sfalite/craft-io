/**
 * The empty game's page: it joins the room and draws nothing. Draw the game with whatever suits it:
 * three.js, a 2D canvas, WebGL or plain HTML (llms.txt, client). Remove #empty from index.html then.
 */
import { playInWorker } from '@moddio/client/browser';

await playInWorker({ input: () => ({ unused: false }) });
