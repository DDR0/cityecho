#!/usr/bin/nodejs
/* eslint-env node, es6 */
// (re)set up test db

// useful commands:
// cat databasery.node.js | nodejs -i
// cat package.json | pygmentize -l javascript



"use strict";
const dbName = 'CityEcho';
const sqlStatementLogging = false; //Print out each statement as it's queued to run.

//Generate a hard-to-guess user ID. In this setup script, an ID may be passed to generate the same ID twice in a run.
const crypto = require('crypto');
const dbId = refKey=>_dbIds[refKey]||(_dbIds[refKey] =
	Array.from(
		new Uint32Array(new Uint8Array(crypto.randomBytes(4*3)).buffer), 
		s=>('00000'+s.toString(36)).slice(-6)
	).join('-') );
const _dbIds = {}; //Cache; filled in by dbId. This lets us insert data dependant on an ID without having to query for it. Very importantly, this method isn't used by the API server.

const sql = require('mysql2');

const scrypt = require('scrypt');
const scryptParams = scrypt.paramsSync(0.1);

const log = console.log.bind(console);
const dump = dat=>(console.log(dat),dat);



// SETUP DB
const useLocalDB = !!((process.env.CE_ENV||'').indexOf('local')+1);
log('using local database:', useLocalDB);
const con = sql.createConnection(useLocalDB ? { 
	database: dbName, 
	user: 'ce-setup-script',
	password:'cKGOaaDh69uYURp4aYsmNDbpcbxVgl',
	multipleStatements: true, //Works for query() but not for execute(). OK to use in this script because we don't accept untrusted user input, so we don't have to defend against injection attacks.
} : { 
	host: 'ce.cxv7uvqo0pde.us-west-2.rds.amazonaws.com',
	database: dbName, 
	user: 'super',
	password:'JwsvITBoH3JClaILDlzIomw8MqhfSE',
	multipleStatements: true,
});
con.config.namedPlaceholders = true;



// Promise sql execution: Given a query and optional params, return a promise for an executed sql query.
// This works around the issue of having to manually check query success in each callback. Probably,
//   during normal use, this wouldn't be an issue because you'd perform one query to get the results you need.
const psExec = (query, params)=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && log('sql executing:', query, 'with', params||{});
		con.execute({sql:query, timeout:100}, params, (e,val)=>e ? reject(e) : resolve(val) );
	});
};
const psQuery = (query, params)=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && log('sql executing:', query, 'with', params||{});
		con.query(query, params, (e,val)=>e ? reject(e) : resolve(val) );
	});
};
const psFunc = func=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && log(`sql ${func}`);
		con[func]((e,val)=>e ? reject(e) : resolve(val) );
	});
};



// CONNECT TO DB
log('Connecting…');
psFunc('ping')
.then(()=>log('Connected. Working…'))
.then(()=>psQuery(`use CityEcho`))



// CREATE USERS
.then(()=>con.execute(`drop user 'ce-api-reader'@'localhost'`, ()=>{})) //no drop user if exists in 5.5 - just swallow the error silently
.then(()=>con.execute(`drop user 'ce-api-writer'@'localhost'`, ()=>{}))
.then(()=>psExec(`create user
	'ce-api-reader'@'localhost' identified with mysql_native_password,
	'ce-api-writer'@'localhost' identified with mysql_native_password
`))
.then(()=>psQuery(`
	set password for 'ce-api-reader'@'localhost' = password('uOk7RHfYzonYnf1tuENuXKgajzJieX');
	set password for 'ce-api-writer'@'localhost' = password('hiKB-vx2SDAuN7K--s_Sl6P4QW5m7A');
`))
.then(()=>psQuery(`
	grant select on CityEcho.* to 'ce-api-reader'@'localhost';
	grant select, insert, update on CityEcho.* to 'ce-api-writer'@'localhost';
`))



// CREATE AND POPULATE TABLES
.then(()=>psExec(`drop table if exists 
	listing_application_documents, listing_house_rules, listing_lease_terms, listing_amenities, listing_address, listing_desc, listing_primary_info,
	searches,
	accounts
`)) //Reverse order, need to destroy tables in the order their primary keys are referenced.


//Use one call/query because it is much easier to trace errors back to their source this way.
.then(()=>psExec(`
	create table accounts (
		id char(20) not null, 
		creation_date datetime not null,
		email varchar(511),
		password binary(96), #//note: always shows up as 'scrypt' in emma
		name varchar(255),

		primary key(id),
		unique key(email)
	)
`))
.then((passwords)=>psExec(`
	insert into accounts 
		(id,       creation_date, name,       email,                      password)
	values 
		('${dbId('acc0')}', :now, 'Dylan Lin','dylanlin2008@gmail.com',   :pass1),
		('${dbId('acc1')}', :now, 'Jœnnifer', 'michaellee@apple.com',     :pass2),
		('${dbId('acc2')}', :now, 'Dåvid',    'Davidroberts@spacex.com',  :pass1),
		('${dbId('acc3')}', :now, 'Katty',    'Kattywang@Microsoft',      null),
		('${dbId('acc4')}', :now, null,       null,                       null),
		('${dbId('acc5')}', :now, null,       'DavidRoberts@cityecho.ca', null),
		('${dbId('acc6')}', :now, null,       null,                       null)
`, {
	now: new Date(),
	pass1: scrypt.kdfSync('ce1-test', scryptParams),
	pass2: scrypt.kdfSync('ce2-test', scryptParams),
} ))


.then(()=>psQuery(`
	create table listing_primary_info (
		id char(20) not null, 
		owner_account_id char(20) not null,
		creation_date datetime not null,
		listing_title varchar(500),
		listing_description_summary text,
		monthly_rent decimal(7,2),
		monthly_rent_currency char(3) default "CAD",
		lat decimal(8,6), #±90°
		lng decimal(9,6), #±180°
		type_of_rental varchar(30), #entire home values: condo/apartment/townhouse/house, part of home: basement suite, gls, ul, br
		# entire_home or part_of_home is derived from the above
		available_not_taken bool,
		for_sale bool,
		status_change_date date,
		status_change_target varchar(50),
		# TODO: Add pictures list, json.
		
		primary key(id),
		foreign key(owner_account_id) references accounts(id)
	);
	
	create table listing_desc (
		id char(20) not null, 
		listing_description_full text,
		square_feet mediumint unsigned,
		square_feet_breakdown varchar(2000),
		year_built smallint, #'year' only goes back to 1900
		listing_condition varchar(50),
		distances varchar(2000),
		
		foreign key(id) references listing_primary_info(id)
	);
	
	create table listing_address (
		id char(20) not null, 
		street_address_1 varchar(500),
		street_address_2 varchar(500) default "",
		city varchar(200),
		province varchar(200),
		postal_code varchar(50),
		
		foreign key(id) references listing_primary_info(id)
	);
	
	create table listing_amenities (
		id char(20) not null, 
		furnishings varchar(20),
		laundry varchar(20), # in suite/shared/coin-op/off site
		parking_garage   tinyint unsigned,
		parking_covered  tinyint unsigned,
		parking_driveway tinyint unsigned,
		parking_street   tinyint unsigned,
		storage bool,
		heating_radiant bool,
		heating_baseboard bool,
		heating_geothermal bool,
		heating_forced_air_electric bool,
		heating_forced_air_gas bool,
		heating_other varchar(200),
		air_conditioning bool,
		flooring_carpet bool,
		flooring_hardwood bool,
		flooring_other varchar(200),
		bedrooms tinyint unsigned,
		bathrooms decimal(2,1),
		shared_bathroom bool,
		bathtub bool,
		fireplace bool,
		dishwasher bool,
		gym bool,
		pool bool,
		hot_tub bool,
		private_yard bool,
		shared_yard bool,
		patio bool,
		balcony bool,
		wheelchair_accessible bool,
		others varchar(500),
		
		foreign key(id) references listing_primary_info(id)
	);
	
	create table listing_lease_terms (
		id char(20) not null,
		lease_length_months_min tinyint unsigned,
		lease_length_months_max tinyint unsigned,
		utility char(12), #'self-managed', 'included', or 'shared'
		security_deposit varchar(200),
		pet_deposit varchar(200),
		move_in_fee decimal(7,2),
		move_in_fee_currency char(3) default "CAD",
		payment_method varchar(50),
		payment_id bigint unsigned, #TODO: make the payment table this references
		telecom_wifi bool,
		telecom_cable bool,
		special_discount varchar(2000),
		
		foreign key(id) references listing_primary_info(id)
	);
	
	create table listing_house_rules (
		id char(20) not null,
		pets_allowed char(5), #yes/no/maybe
		smoking_allowed_inside bool,
		coapply char(7), #primary/split/no (for payment)
		subleasing char(5), #yes/no/maybe
		airbnb bool,
		noise_level varchar(50),
		
		foreign key(id) references listing_primary_info(id)
	);
	
	create table listing_application_documents (
		id char(20) not null,
		personal_references bool,
		id_copy bool,
		letter_of_employment bool,
		pay_stub bool,
		credit_report bool,
		
		foreign key(id) references listing_primary_info(id)
	);
`))
.then(()=>psQuery(`
	insert into listing_primary_info
		(id,                 owner_account_id, creation_date, listing_title,                                           listing_description_summary,              monthly_rent, lat,      lng,     type_of_rental, available_not_taken, for_sale, status_change_date, status_change_target)
	values
		('${dbId('lst0')}', '${dbId('acc0')}', :now, 'A \\"Brand New\\" 1 Bed Apartment Near Downtown',                'it has \\'windows\\'',                      '1200.00', 49.27798, -123.12082, 'apartment', true,                null,     '2015-12-18',       'available'),
		('${dbId('lst1')}', '${dbId('acc0')}', :now, 'Well Cared Townhome close to everything',                        'it has doors',                              '2100.00', 49.27855, -123.12563, 'apartment', true,                true,     '2016-02-01',       'available'),
		('${dbId('lst2')}', '${dbId('acc1')}', :now, 'Newly updated 2 Bedroom suite',                                  'it has a chimney',                           '900.00', 49.27914, -123.12298, 'apartment', true,                null,     '2016-03-01',       'available'),
		('${dbId('lst3')}', '${dbId('acc2')}', :now, '6 bed / 3 bath Single Family Residence',                         'it has plumbing',                           '3000.00', 49.28414, -123.12559, 'apartment', true,                null,     '2016-04-01',       'available'),
		('${dbId('lst4')}', '${dbId('acc0')}', :now, '<b>2 Bed</b> in Chinatown',                                      'it has wallpaper',                          '1500.00', 49.28075, -123.11570, 'apartment', true,                null,     '2015-12-18',       'available'),
		('${dbId('lst5')}', '${dbId('acc0')}', :now, 'Enjoy this Garden view suite',                                   'it has a mural',                             '600.00', 49.28347, -123.11959, 'apartment', null,                null,     '2015-12-18',       'available'),
		('${dbId('lst6')}', '${dbId('acc0')}', :now, 'Test',                                                           'it has pudding on tuesdays',                 '500.00', 49.28043, -123.11773, 'apartment', true,                null,     '2015-12-18',       'available'),
		('${dbId('lst7')}', '${dbId('acc0')}', :now, 'Brand \\"new\\" townhome in Kitslano',                           'it has a nice entrance',                    '3200.00', 49.28322, -123.12454, 'apartment', true,                null,     '2015-12-18',       'available'),
		('${dbId('lst8')}', '${dbId('acc0')}', :now, 'New condo in Coquitlam with great amenities and new appliances', 'it has a den',                              '1900.00', 49.28576, -123.12262, 'apartment', false,               null,     '2015-01-01',       'available'),
		('${dbId('lst9')}', '${dbId('acc0')}', :now, 'Fully furnished basement suite with washer and dryer',           'it has 7.1 surround sound capable theater',  '952.73', 49.27998, -123.12382, 'apartment', true,                null,     '2015-12-18',       'available');
		
	insert into listing_desc
		(id,                listing_description_full,                                   square_feet, year_built, listing_condition, distances)
	values
		('${dbId('lst0')}', 'long story: it /really/ has windows…',                             600, 2015,       null,              '{"school": 10, "shopping": 5,  "transit": 5}'),
		('${dbId('lst1')}', 'long story: it /really/ has doors…',                              1300, 2010,       null,              '{"school": 15, "shopping": 5,  "transit": 5}'),
		('${dbId('lst2')}', 'long story: it /really/ has a chimney…',                           750, null,       null,              null),
		('${dbId('lst3')}', 'long story: it /really/ has plumbing…',                           3300, 1974,       null,              null),
		('${dbId('lst4')}', 'long story: it /really/ has wallpaper…',                          1200, 1950,       'Livable',         '{"school": 8,  "shopping": 2,  "transit": 5}'),
		('${dbId('lst5')}', 'long story: it /really/ has a mural…',                             650, 2010,       'Decent',          '{"school": 10, "shopping": 3,  "transit": 3}'),
		('${dbId('lst6')}', 'long story: it /really/ has pudding on tuesdays…',                 350, null,       null,              '{"school": 30, "shopping": 10, "transit": 15}'),
		('${dbId('lst7')}', 'long story: it /really/ has a nice entrance…',                    1630, 2015,       'New',             '{"school": 10, "shopping": 15, "transit": 5}'),
		('${dbId('lst8')}', 'long story: it /really/ has a den…',                               910, 2014,       'New',             '{"school": 10, "shopping": 20, "transit": 10}'),
		('${dbId('lst9')}', 'long story: it /really/ has 7.1 surround sound capable theater…',  550, 2009,       'Decent',          '{"school": 15, "shopping": 15, "transit": 10}');
		
	insert into listing_address
		(id,                street_address_1,         city,          province, postal_code)
	values
		('${dbId('lst0')}', '777 Richard St.',        'Vancouver',       'BC', 'V6B0M3'),
		('${dbId('lst1')}', '9100 Garden City Rd.',   'Richmond',        'BC', 'V6Y1N5'),
		('${dbId('lst2')}', '5269 5270 Dominion St.', 'Burnaby',         'BC', null),
		('${dbId('lst3')}', 'Constable',              'Richmond',        'BC', 'V7E3Y6'),
		('${dbId('lst4')}', '161 E Pender',           'Vancouver',       'BC', 'V6A1T6'),
		('${dbId('lst5')}', '9040 Blundell',          'Richmond',        'BC', 'V6Y1K3'),
		('${dbId('lst6')}', '7840 Gilbert',           'Vancouver',       'BC', null),
		('${dbId('lst7')}', 'West 10th',              'Vancouver',       'BC', 'V6J2B1'),
		('${dbId('lst8')}', 'Como Lake',              'Coquitlam',       'BC', 'V5J0E4'),
		('${dbId('lst9')}', 'Ocean Crest ',           'New Westminster', 'BC', 'V0N3Z2');
		
	insert into listing_amenities
		(id,                furnishings,   laundry, parking_garage, parking_covered, parking_driveway, parking_street, storage, heating_radiant, heating_baseboard, heating_geothermal, heating_forced_air_electric, heating_forced_air_gas, heating_other, air_conditioning, flooring_carpet, flooring_hardwood, flooring_other, fireplace, dishwasher, gym, pool, hot_tub, private_yard, shared_yard, patio, balcony, wheelchair_accessible)
	values
		('${dbId('lst0')}', 'minimum',     'in suite', null,        1,               null,             null,           true,    true,            null,              null,               null,                        null,                   null,          null,             true,            null,              null,           null,      true,      true, true, true,    null,         null,        null,  true,    null),
		('${dbId('lst1')}', 'unfurnished', 'in suite', 2,           null,            1,                null,           null,    null,            null,              null,               null,                        null,                   null,          true,             null,            true,              null,           true,      true,      null, null, null,    true,         null,        null,  null,    null),
		('${dbId('lst2')}', 'partly',      'shared',   null,        null,            1,                null,           null,    null,            null,              null,               null,                        null,                   null,          null,             null,            null,              null,           null,      null,      null, null, null,    null,         true,        null,  null,    true),
		('${dbId('lst3')}', 'fully',       'coin-op',  2,           null,            null,             null,           null,    null,            null,              null,               null,                        null,                   null,          null,             true,            true,              null,           true,      true,      null, null, null,    true,         null,        true,  true,    null),
		('${dbId('lst4')}', 'partly',      'shared',   null,        null,            null,             1,              null,    null,            true,              null,               null,                        null,                   null,          null,             null,            null,              null,           null,      null,      null, null, null,    null,         null,        null,  true,    null),
		('${dbId('lst5')}', 'fully',       'off site', null,        null,            null,             1,              null,    null,            null,              true,               null,                        null,                   null,          null,             null,            null,              null,           null,      null,      null, null, null,    null,         null,        true,  null,    null),
		('${dbId('lst6')}', 'partly',      'in suite', null,        1,               null,             null,           null,    null,            null,              null,               null,                        null,                   null,          true,             true,            null,              null,           null,      null,      null, null, null,    null,         null,        null,  null,    null),
		('${dbId('lst7')}', 'fully',       'coin-op',  null,        null,            2,                null,           true,    null,            null,              null,               null,                        null,                   null,          null,             true,            true,              null,           true,      true,      null, null, null,    null,         true,        null,  true,    null),
		('${dbId('lst8')}', 'fully',       'coin-op',  null,        1,               null,             null,           null,    null,            null,              null,               true,                        null,                   null,          null,             null,            true,              null,           null,      null,      null, null, null,    null,         null,        null,  true,    null),
		('${dbId('lst9')}', 'fully',       'in suite', null,        null,            1,                null,           null,    null,            null,              null,               null,                        true,                   null,          null,             null,            null,              null,           null,      true,      null, null, null,    true,         null,        null,  null,    null);
		
	insert into listing_lease_terms
		(id,                lease_length_months_min, lease_length_months_max, utility, security_deposit,  pet_deposit,  move_in_fee, payment_method, payment_id, telecom_wifi, telecom_cable, special_discount)
	values
 		('${dbId('lst0')}', 6,                       6,                'included',     'half-month rent', null,              100.00, 'Credit Card',  null,       true,         true,          'Book before January 1st get half month rent free'),
		('${dbId('lst1')}', 12,                      12,               'self-managed', 'half-month rent', null,              null,   'EchoPay',      null,       null,         null,          null),
		('${dbId('lst2')}', null,                    null,             'shared',       'half-month rent', 'half-month rent', null,   'EchoPay',      null,       true,         null,          null),
		('${dbId('lst3')}', 12,                      12,               'self-managed', 'half-month rent', 'half-month rent', null,   'EchoPay',      null,       true,         null,          '$20 off rent if paid prior to due date'),
		('${dbId('lst4')}', 6,                       6,                'self-managed', 'half-month rent', null,              null,   'EchoPay',      null,       null,         null,          null),
		('${dbId('lst5')}', 12,                      12,               'included',     null,              null,              null,   'EchoPay',      null,       true,         null,          null),
		('${dbId('lst6')}', 12,                      12,               'shared',       'half-month rent', null,              null,   'EchoPay',      null,       true,         null,          null),
		('${dbId('lst7')}', 12,                      12,               'self-managed', 'half-month rent', 'half-month rent', null,   'Credit Card',  null,       true,         true,          '$20 off rent if paid prior to due date'),
		('${dbId('lst8')}', 6,                       36,               'self-managed', 'half-month rent', null,              150.00, 'EchoPay',      null,       true,         true,          'Rent will increase by 3% per annum'),
		('${dbId('lst9')}', 3,                       12,               'self-managed', 'half-month rent', null,              null,   'EchoPay',      null,       null,         null,          null);
		
	insert into listing_house_rules
		(id,           pets_allowed, smoking_allowed_inside, coapply, subleasing, airbnb, noise_level)
	values
 		('${dbId('lst0')}', 'no',    false,                'primary', 'no',       true,   'moderate'),
		('${dbId('lst1')}', 'no',    false,                'split',   'maybe',    true,   'moderate'),
		('${dbId('lst2')}', 'yes',   true,                 'no',      'no',       false,  'sensitive'),
		('${dbId('lst3')}', 'maybe', false,                'split',   'maybe',    null,   'moderate'),
		('${dbId('lst4')}', 'no',    false,                null,      'yes',      null,   'moderate'),
		('${dbId('lst5')}', 'yes',   false,                null,      null,       null,   null),
		('${dbId('lst6')}', null,    false,                'primary', 'maybe',    true,   'sensitive'),
		('${dbId('lst7')}', 'yes',   null,                 'split',   'no',       null,   'moderate'),
		('${dbId('lst8')}', 'no',    false,                'no',      'no',       null,   'sensitive'),
		('${dbId('lst9')}', 'no',    false,                null,      'no',       null,   'moderate');
		
	insert into listing_application_documents
		(id, personal_references, id_copy, letter_of_employment, pay_stub, credit_report)
	values
 		('${dbId('lst0')}', true, true,    true,                 true,     true),
		('${dbId('lst1')}', true, true,    true,                 true,     false),
		('${dbId('lst2')}', true, false,   null,                 null,     false),
		('${dbId('lst3')}', true, true,    null,                 null,     null),
		('${dbId('lst4')}', true, null,    null,                 null,     null),
		('${dbId('lst5')}', null, true,    false,                true,     null),
		('${dbId('lst6')}', true, true,    true,                 null,     true),
		('${dbId('lst7')}', true, true,    true,                 true,     true),
		('${dbId('lst8')}', true, true,    null,                 true,     null),
		('${dbId('lst9')}', true, true,    true,                 true,     true);
`, {now:new Date()} ))


.then(()=>psExec(`
	create table searches (
		id char(20) not null, 
		owner_account_id char(20) not null,
		creation_date datetime not null,
		name varchar(255),
		primary key(id),
		foreign key(owner_account_id) references accounts(id) on delete cascade
	)
`))
.then(()=>psExec(`
	insert into searches 
		(id,                 owner_account_id, creation_date, name)
	values 
		('${dbId('srh0')}', '${dbId('acc0')}', :now,          'search1'),
		('${dbId('srh1')}', '${dbId('acc1')}', :now,          'searchA'),
		('${dbId('srh2')}', '${dbId('acc1')}', :now,          'searchB')
`, {now:new Date()} ))



// REPORT
.then((res)=>{
	log(`All done! Reset ${dbName}.`);
	process.exit(0);
})
.catch(e=>{
	console.error(e.stack.split('\n'));
	process.exit(1);
});