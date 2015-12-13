/* jshint node: true, smarttabs: true, esversion: 6 */
// Expose the database to the web app.

"use strict";

const http = require('http');
const url = require('url');

const srv = http.createServer((req, res)=>{
	res.writeHead(200, { 'Content-Type': 'text/plain', }),
	res.write('hello');
	res.end();
	console.log('wrote hello');
});

srv.listen(8003);