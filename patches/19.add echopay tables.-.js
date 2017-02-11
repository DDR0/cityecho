/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";

action = ()=>(Promise.resolve(`
`)).then(()=>psExec(`
	ALTER TABLE listing_primary_info DROP qbo_customer_id;
`)).then(()=>psExec(`
	ALTER TABLE accounts 
		DROP legal_name,
		DROP qbo_vendor_id, 
		DROP qbo_sub_customer_id,
		DROP FOREIGN KEY fk_preferred_payment_method_id_1,
		DROP preferred_payment_method_id;
`)).then(()=>psExec(`
	DROP TABLE IF EXISTS
		payment_parts,
		payment_methods,
		payments,
		deposit_direct,
		deposit_chequing,
		draft_changes,
		draft_verifiers,
		drafts;
`));