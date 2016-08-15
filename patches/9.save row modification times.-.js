/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
"use strict";
action = ()=>Promise.all([
	psExec(`alter table accounts                      drop modification_date;`),
	psExec(`alter table listing_primary_info          drop modification_date;`),
	psExec(`alter table listing_pictures              drop modification_date;`),
	psExec(`alter table listing_desc                  drop modification_date;`),
	psExec(`alter table listing_address               drop modification_date;`),
	psExec(`alter table listing_amenities             drop modification_date;`),
	psExec(`alter table listing_lease_terms           drop modification_date;`),
	psExec(`alter table listing_house_rules           drop modification_date;`),
	psExec(`alter table listing_application_documents drop modification_date;`),
	psExec(`alter table property_searches             drop modification_date;`),
	psExec(`alter table rent_o_pedia_emails           drop modification_date;`),
]);