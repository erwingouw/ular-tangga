'use strict';

/**
 * Root entrypoint convenience wrapper so `node server.js` works from
 * the project root as well as from `websocket/server.js`.
 */
require('./websocket/server').runCli();
