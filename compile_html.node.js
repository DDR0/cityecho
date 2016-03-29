#!/usr/bin/nodejs
/* eslint-env node, es6 */
//Compile static HTML pages.

const fs = require('fs');
const file = name=>fs.readFileSync(`./static_source/${name}`);

fs.writeSync(fs.openSync('/dev/stdout', 'w'), 
	eval('`' + fs.readFileSync('/dev/stdin') + '`'));