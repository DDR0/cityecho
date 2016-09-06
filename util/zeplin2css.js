#!/usr/bin/nodejs
/* eslint-env node, es6 */
//Convert from zeplin coordinates to css (vmin, vw, wh) coordinates.

"use strict";
const spawn = require('child_process').spawn;

var postfix = '';

process.stdin.setEncoding('utf8');
process.stdin.on('readable', ()=>{
	const chunk = process.stdin.read();
	
	if(!chunk) { return; }
	if(chunk[0] === 'p' && chunk[1] === ' ') { 
		return postfix = chunk.trim('\n').slice(2); 
	}
	
	const scaled = Math.round(parseFloat(chunk, 10) * 1000/1024 / 10 * 100) / 100;
	process.stdout.write(`${scaled}${postfix}\n`); //console.parseFloat(t, 10)
	
	const xclip = spawn('xclip', ['-selection', 'clipboard']);
	xclip.stdin.end(`${scaled}${postfix}`, 'utf8');
});