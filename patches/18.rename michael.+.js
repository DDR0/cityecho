/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
//Note: Way back when, I'd renamed Michael's account to Jœnnifer, to test if the œ worked right. Now that we have the chat, the name should match again.
"use strict";
action = () => !conf.developmentMode ? Promise.resolve() : psExec(`
	UPDATE accounts SET name="Michael" WHERE id="jsdw4916bmlobakdet3s";
`);