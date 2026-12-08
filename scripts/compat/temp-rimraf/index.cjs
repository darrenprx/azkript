"use strict";

const { rm, rmSync } = require("node:fs");

// temp 0.9.4 passes literal file and directory paths to both rimraf APIs.
function removalOptions({ maxBusyTries }) {
  return { recursive: true, force: true, maxRetries: maxBusyTries };
}

function remove(filename, options, callback) {
  rm(filename, removalOptions(options), callback);
}

remove.sync = (filename, options) => rmSync(filename, removalOptions(options));
module.exports = remove;
