/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */

"use strict";
action = () => !conf.developmentMode ? Promise.resolve() : psExec(`
	UPDATE accounts SET name="Jœnnifer" WHERE id="jsdw4916bmlobakdet3s";
`);