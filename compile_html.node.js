#!/usr/bin/nodejs
/* eslint-env node, es6 */
//Compile static HTML pages as js template strings. (Ignores Microsoft-generated files.)
//Takes one arg specifying if to compile for release, which is roughly yes or exactly no.

const fs = require('fs');



const isRelease = process.argv[2] !== 'no';

//helper functions for the html files
const file = (name, params) => (params||{}).raw
	? fs.readFileSync(`./static_source/${name}`)
	: eval('`'+fs.readFileSync(`./static_source/${name}`)+'`');
	


const contents = fs.readFileSync('/dev/stdin', 'utf8');

const firstLine = contents.indexOf('\n') > -1 ? contents.slice(0, contents.indexOf('\n')) : contents;
const isMicrosoft = !!(1+firstLine.indexOf('urn:schemas-microsoft-com:vml'));

var output = isMicrosoft 
	? contents 
	: eval('`'+contents+'`');



fs.writeSync(fs.openSync('/dev/stdout', 'w'), output);