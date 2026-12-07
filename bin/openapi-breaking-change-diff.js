#!/usr/bin/env node
'use strict';

const api = require('../tools/openapi-breaking-change-diff.js');
process.exitCode = api.runCli(process.argv.slice(2));
