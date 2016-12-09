/* eslint-env browser */
/* global ce, io */
"use strict";

//Live reloading is not working today. >:(
io().on('dev-reload', ce.bound(location, 'reload'));