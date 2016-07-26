/* eslint-env node, es6 */
/* global action:true, conf, sqlStatementLogging, dbId, sql, scrypt, scryptParams, log, dump, con, psExec, psQuery, psFunc, assertTruthy, assertFinite */
//Turns out the scraper was inserting latitude in the longitude parameter, and vice versa. Flip them so x is negative and y is positive for Vancouver-area coordinates.

"use strict";
action = ()=>psExec(`
	select id, st_x(location) as x, st_y(location) as y 
	from listing_primary_info 
	where location is not null
`).then(rows=>Promise.race( rows.map(row=>psExec(`
	update listing_primary_info 
	set location = st_geomFromText('point(${parseFloat(row.y)} ${parseFloat(row.x)})')
	where id = :id
`, row)) ));