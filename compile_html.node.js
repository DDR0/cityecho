#!/usr/bin/nodejs
/* eslint-env node, es6 */
//Compile static HTML pages as js template strings. (Ignores Microsoft-generated files.)
//Takes one arg specifying if to compile for release, which is roughly yes or exactly no.

const fs = require('fs');

//helper functions for the html files
const file = (name, params)=>eval('`'+fs.readFileSync(`./static_source/${name}`)+'`');
const isRelease = process.argv[2] !== 'no';

const contents = fs.readFileSync('/dev/stdin', 'utf8');
const firstLine = contents.indexOf('\n') > -1 ? contents.slice(0, contents.indexOf('\n')) : contents;
const isMicrosoft = !!(1+firstLine.indexOf('urn:schemas-microsoft-com:vml'));

var output = isMicrosoft 
	? contents 
	: eval('`'+contents+'`');

fs.writeSync(fs.openSync('/dev/stdout', 'w'), output);