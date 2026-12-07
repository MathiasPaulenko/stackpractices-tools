#!/usr/bin/env node
'use strict';

const core = require('../tools/flatten-json-playground.js');
process.exitCode = core.runCli(process.argv.slice(2));
