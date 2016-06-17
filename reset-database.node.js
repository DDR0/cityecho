#!/usr/bin/nodejs
/* eslint-env node, es6 */
// (re)set up test db

// useful commands:
// cat databasery.node.js | nodejs -i
// cat package.json | pygmentize -l javascript



"use strict";
const conf = require('./data-server-config.js');
const sqlStatementLogging = false; //Print out each statement as it's queued to run.

//Generate a hard-to-guess user ID. In this setup script, an ID may be passed to generate the same ID twice in a run.
const crypto = require('crypto');
const randomIds = false;
const numIdsGenerated = 0;
let _randStr = 'k9jkufp3q65di56uxzm0ojsdw4916bmlobakdet3s28r537gei7ntny4esxuvj4dchkcigg7xzjzmez36qeb7moy2zi12vi7'.split(''); //Loop over this random string, generating deterministic IDs so resource identifiers stay the same across DB resets.
const dbId = !randomIds ? 
	refKey => _dbIds[refKey] || (_dbIds[refKey] = Array.apply(null, Array(20)).map((()=>(_randStr.push(_randStr.shift()),_randStr[0]))).join('')) :
	refKey => _dbIds[refKey] || (_dbIds[refKey] =
		Array.from(
			new Uint32Array(new Uint8Array(crypto.randomBytes(4*3)).buffer), 
			s=>('00000'+s.toString(36)).slice(-6)
		).join('') );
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
	database: conf.db.name, 
	user: conf.db.development.user,
	password: conf.db.development.password,
	multipleStatements: true, //Works for query() but not for execute(). OK to use in this script because we don't accept untrusted user input, so we don't have to defend against injection attacks.
} : { 
	host: conf.db.remote.host,
	database: conf.db.name, 
	user: conf.db.remote.user,
	password: conf.db.remote.password,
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
	grant select, insert, update, delete on CityEcho.* to 'ce-api-writer'@'localhost';
`))



// CREATE AND POPULATE TABLES
.then(()=>psExec(`drop table if exists 
	listing_application_documents, listing_house_rules, listing_lease_terms, listing_amenities, listing_address, listing_desc, listing_pictures, listing_primary_info,
	property_searches,
	accounts
`)) //Reverse order, need to destroy tables in the order their primary keys are referenced.


//Use one call/query because it is much easier to trace errors back to their source this way.
.then(()=>psExec(`
	create table accounts (
		id char(20) not null, 
		creation_date datetime not null,
		email varchar(255) not null,
		email_verified bool not null default false,
		password binary(96), #//note: always shows up as 'scrypt' in emma
		name varchar(255),

		primary key(id),
		unique key(email)
	)
`))
.then((passwords)=>psExec(`
	insert into accounts 
		(id,       creation_date, name,        email,                           password)
	values
		('${dbId('acc0')}', :now, 'Dylan Lin', 'info+dylanlin2008@cityecho.ca', :pass1),
		('${dbId('acc1')}', :now, 'Jœnnifer',  'info+michaellee@cityecho.ca',   :pass2),
		('${dbId('acc2')}', :now, 'Dåvid',     'info+davidroberts@cityecho.ca', :pass1),
		('${dbId('acc3')}', :now, 'Katty',     'info+kattywang@cityecho.ca',    :pass1),
		('${dbId('acc4')}', :now, null,        'info+account-4@cityecho.ca',    :pass2),
		('${dbId('acc5')}', :now, null,        'info+account-5@cityecho.ca',    :pass1),
		('${dbId('acc6')}', :now, null,        'info+account-6@cityecho.ca',    :pass2)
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
		monthly_rent_currency char(5) not null default "CAD",
		location point,
		type_of_rental varchar(20), #values: apartment, condo, house, bedroom, basement suite, ground level suite, townhouse, upper level
		type_of_space varchar(20), #values: entire place, private entrance, shared entrance
		# entire_home or part_of_home is derived from the above
		available_not_taken bool,
		available_on date,
		available_until date,
		for_sale bool,
		status_change_date date,
		status_change_target varchar(50),
		management_type varchar(20),
		floor_number tinyint,
		unit_number varchar(50),
		showing_times varchar(2000), #some combo of ['weekdays', 'weeknights', 'weekends']
		pictures varchar(2000) not null default "[]",
		unlisted bool not null default false,
		
		primary key(id),
		foreign key(owner_account_id) references accounts(id)
	);
	
	create table listing_pictures (
		id char(20) not null,
		picture_id char(20) not null,
		
		foreign key(id) references listing_primary_info(id)
	);
	
	create table listing_desc (
		id char(20) not null, 
		listing_description_full text,
		square_feet mediumint unsigned,
		square_feet_breakdown varchar(2000),
		year_built smallint, #'year' only goes back to 1900
		listing_condition varchar(50),
		smart_home bool,
		green_building bool,
		near varchar(2000),
		
		foreign key(id) references listing_primary_info(id)
	);
	
	create table listing_address (
		id char(20) not null, 
		address varchar(500),
		city varchar(200),
		province varchar(200),
		postal_code varchar(50),
		
		foreign key(id) references listing_primary_info(id)
	);
	
	create table listing_amenities (
		id char(20) not null, 
		furnishings varchar(20),
		laundry varchar(20), # in suite/shared/coin-op/off site
		parking_spots tinyint unsigned,
		parking_type varchar(20),
		heating_type varchar(20),
		cooling_type varchar(20),
		kitchen_type varchar(20),
		bedrooms tinyint unsigned,
		home_office bool,
		full_bathrooms tinyint unsigned,
		half_bathrooms tinyint unsigned,
		shared_bathroom bool,
		bathtub bool,
		dishwasher bool,
		fireplace bool,
		storage bool,
		gym bool,
		pool bool,
		hot_tub bool,
		yard bool,
		patio_or_balcony bool,
		wheelchair_accessible bool,
		other_amenities varchar(2000),
		
		foreign key(id) references listing_primary_info(id)
	);
	
	create table listing_lease_terms (
		id char(20) not null,
		lease_length_months_min tinyint unsigned,
		lease_length_months_max tinyint unsigned,
		utility char(12), #'self-managed', 'included', or 'shared'
		included_in_rent varchar(2000),
		included_in_rent_other varchar(2000),
		security_deposit decimal(7,2),
		security_deposit_currency char(5) not null default "CAD",
		pet_deposit decimal(7,2),
		pet_deposit_currency char(5) not null default "CAD",
		move_in_fee decimal(7,2),
		move_in_fee_currency char(5) not null default "CAD",
		other_fees decimal(7,2),
		other_fees_currency char(5) not null default "CAD",
		other_fees_description varchar(2000),
		payment_echopay bool,
		payment_echopay_id bigint unsigned, #TODO: make the payment table this references
		payment_manual bool,
		coapply char(7), #primary/split/no (for payment)
		telecom_wifi bool,
		telecom_cable bool,
		special_discount varchar(2000),
		special_discount_expires date,
		
		foreign key(id) references listing_primary_info(id)
	);
	
	create table listing_house_rules (
		id char(20) not null,
		pets_allowed char(5), #yes/no/maybe
		smoking_allowed_inside bool,
		roommate_ok bool,
		sublease_ok bool,
		airbnb_ok bool,
		parties_ok bool,
		noise_level varchar(50),
		seniors_only bool, #65+, usually for a retirement or care home.
		
		foreign key(id) references listing_primary_info(id)
	);
	
	create table listing_application_documents (
		id char(20) not null,
		tenant_resume bool,
		id_copy bool,
		personal_references bool,
		credit_report bool,
		letter_of_employment bool,
		pay_stub bool,
		tenant_insurance bool,
		
		foreign key(id) references listing_primary_info(id)
	);
`))
.then(()=>psQuery(`
	insert into listing_primary_info
		(id,                 owner_account_id, creation_date, listing_title,                                           listing_description_summary,              monthly_rent, location,                                type_of_rental, type_of_space,      available_not_taken, for_sale, status_change_date, status_change_target, management_type)
	values
		('${dbId('lst0')}', '${dbId('acc0')}', :now, 'A \\"Brand New\\" 1 Bed Apartment Near Downtown',                'it has \\'windows\\'',                      '1200.00', st_geomFromText('point(49.27798 -123.12082)'), 'apartment', null,               true,                null,     '2015-12-18',       'available',          'professional'),
		('${dbId('lst1')}', '${dbId('acc0')}', :now, 'Well Cared Townhome close to everything',                        'it has doors',                              '2100.00', st_geomFromText('point(49.27855 -123.12563)'), 'apartment', 'entire place',     true,                true,     '2016-02-01',       'available',          'remote'),
		('${dbId('lst2')}', '${dbId('acc1')}', :now, 'Newly updated 2 Bedroom suite',                                  'it has a chimney',                           '900.00', st_geomFromText('point(49.27914 -123.12298)'), 'apartment', 'private entrance', true,                null,     '2016-03-01',       'available',          'personal'),
		('${dbId('lst3')}', '${dbId('acc2')}', :now, '6 bed / 3 bath Single Family Residence',                         'it has plumbing',                           '3000.00', st_geomFromText('point(49.28414 -123.12559)'), 'apartment', 'shared entrance',  true,                null,     '2016-04-01',       'available',          null),
		('${dbId('lst4')}', '${dbId('acc0')}', :now, '<b>2 Bed</b> in Chinatown',                                      'it has wallpaper',                          '1500.00', st_geomFromText('point(49.28075 -123.11570)'), 'apartment', null,               true,                null,     '2015-12-18',       'available',          null),
		('${dbId('lst5')}', '${dbId('acc0')}', :now, 'Enjoy this Garden view suite',                                   'it has a mural',                             '600.00', st_geomFromText('point(49.28347 -123.11959)'), 'apartment', null,               null,                null,     '2015-12-18',       'available',          'professional'),
		('${dbId('lst6')}', '${dbId('acc0')}', :now, 'Test',                                                           'it has pudding on tuesdays',                 '500.00', st_geomFromText('point(49.28043 -123.11773)'), 'apartment', 'entire place',     true,                null,     '2015-12-18',       'available',          'remote'),
		('${dbId('lst7')}', '${dbId('acc0')}', :now, 'Brand \\"new\\" townhome in Kitslano',                           'it has a nice entrance',                    '3200.00', st_geomFromText('point(49.28322 -123.12454)'), 'apartment', 'private entrance', true,                null,     '2015-12-18',       'available',          'personal'),
		('${dbId('lst8')}', '${dbId('acc0')}', :now, 'New condo in Coquitlam with great amenities and new appliances', 'it has a den',                              '1900.00', st_geomFromText('point(49.28576 -123.12262)'), 'apartment', 'shared entrance',  false,               null,     '2015-01-01',       'available',          null),
		('${dbId('lst9')}', '${dbId('acc0')}', :now, 'Fully furnished basement suite with washer and dryer',           'it has 7.1 surround sound capable theater',  '952.73', st_geomFromText('point(49.27998 -123.12382)'), 'apartment', null,               true,                null,     '2015-12-18',       'available',          null);
	
	insert into listing_pictures
		(id,                   picture_id)
	values
		('zi12vi7k9jkufp3q65di', '6gbooa2xbbmdu8quxg'),
		('i7ntny4esxuvj4dchkci', 'x03mz70dmnrhtilibn'),
		('hkcigg7xzjzmez36qeb7', 'auoii3repvw37i6nwo'),
		('bakdet3s28r537gei7nt', 'ktcyy2bciv23wsmr6j'),
		('56uxzm0ojsdw4916bmlo', '4kgyp4qafdm49ipwub'),
		('56uxzm0ojsdw4916bmlo', 'h1eo014452xy1qor1s'),
		('56uxzm0ojsdw4916bmlo', 'l0yfrt4parcinvx6td'),
		('37gei7ntny4esxuvj4dc', '9212fmgbvdslbwdoo0'),
		('37gei7ntny4esxuvj4dc', 'b1wlvcrpqpk1tioxrp');
	
	insert into listing_desc
		(id,                listing_description_full,                                   square_feet, year_built, listing_condition, near)
	values
		('${dbId('lst0')}', 'long story: it /really/ has windows…',                             600, 2015,       null,              '["school", "shopping", "transit"]'),
		('${dbId('lst1')}', 'long story: it /really/ has doors…',                              1300, 2010,       null,              '["school", "shopping", "transit"]'),
		('${dbId('lst2')}', 'long story: it /really/ has a chimney…',                           750, null,       null,              null),
		('${dbId('lst3')}', 'long story: it /really/ has plumbing…',                           3300, 1974,       null,              null),
		('${dbId('lst4')}', 'long story: it /really/ has wallpaper…',                          1200, 1950,       'Livable',         '["school", "shopping", "transit"]'),
		('${dbId('lst5')}', 'long story: it /really/ has a mural…',                             650, 2010,       'Decent',          '["school", "shopping", "transit"]'),
		('${dbId('lst6')}', 'long story: it /really/ has pudding on tuesdays…',                 350, null,       null,              '["school", "shopping", "transit"]'),
		('${dbId('lst7')}', 'long story: it /really/ has a nice entrance…',                    1630, 2015,       'New',             '["school", "shopping", "transit"]'),
		('${dbId('lst8')}', 'long story: it /really/ has a den…',                               910, 2014,       'New',             '["school", "shopping", "transit"]'),
		('${dbId('lst9')}', 'long story: it /really/ has 7.1 surround sound capable theater…',  550, 2009,       'Decent',          '["school", "shopping", "transit"]');
		
	insert into listing_address
		(id,                address,                                       city,          province, postal_code)
	values
		('${dbId('lst0')}', '777 Richard St., Vancouver, BC, Canada',      'Vancouver',       'BC', 'V6B0M3'),
		('${dbId('lst1')}', '9100 Garden City Rd., Richmond, BC, Canada',  'Richmond',        'BC', 'V6Y1N5'),
		('${dbId('lst2')}', '5269 5270 Dominion St., Burnaby, BC, Canada', 'Burnaby',         'BC', null),
		('${dbId('lst3')}', 'Constable, Richmond, BC, Canada',             'Richmond',        'BC', 'V7E3Y6'),
		('${dbId('lst4')}', '161 E Pender, Vancouver, BC, Canada',         'Vancouver',       'BC', 'V6A1T6'),
		('${dbId('lst5')}', '9040 Blundell, Richmond, BC, Canada',         'Richmond',        'BC', 'V6Y1K3'),
		('${dbId('lst6')}', '7840 Gilbert, Vancouver, BC, Canada',         'Vancouver',       'BC', null),
		('${dbId('lst7')}', 'West 10th, Vancouver, BC, Canada',            'Vancouver',       'BC', 'V6J2B1'),
		('${dbId('lst8')}', 'Como Lake, Coquitlam, BC, Canada',            'Coquitlam',       'BC', 'V5J0E4'),
		('${dbId('lst9')}', 'Ocean Crest , New Westminster, BC, Canada',   'New Westminster', 'BC', 'V0N3Z2');
		
	insert into listing_amenities
		(id,                furnishings,   laundry,    parking_spots, parking_type, storage, heating_type, cooling_type, kitchen_type, fireplace, dishwasher, gym, pool, hot_tub, yard, patio_or_balcony, wheelchair_accessible)
	values
		('${dbId('lst0')}', 'minimum',     'in suite', null,          null,         true,    null,         null,         null,         null,      true,      true, true, true,    null, null,             null),
		('${dbId('lst1')}', 'unfurnished', 'in suite', 1,             'street',     null,    'radiant',    null,         'basic',      true,      true,      null, null, null,    true, null,             null),
		('${dbId('lst2')}', 'partly',      'shared',   null,          null,         null,    null,         'ac',         'full',       null,      null,      null, null, null,    null, null,             true),
		('${dbId('lst3')}', 'fully',       'coin-op',  2,             'street',     null,    null,         'fan',        null,         true,      true,      null, null, null,    true, true,             null),
		('${dbId('lst4')}', 'partly',      'shared',   null,          null,         null,    null,         null,         'basic',      null,      null,      null, null, null,    null, null,             null),
		('${dbId('lst5')}', 'fully',       'off site', null,          'driveway',   null,    'radiant',    null,         'full',       null,      null,      null, null, null,    null, true,             null),
		('${dbId('lst6')}', 'partly',      'in suite', null,          null,         null,    null,         'ac',         'basic',      null,      null,      null, null, null,    null, null,             null),
		('${dbId('lst7')}', 'fully',       'coin-op',  3,             null,         true,    'baseboard',  'fan',        'full',       true,      true,      null, null, null,    null, null,             null),
		('${dbId('lst8')}', 'fully',       'coin-op',  4,             null,         null,    'central',    null,         null,         null,      null,      null, null, null,    null, null,             null),
		('${dbId('lst9')}', 'fully',       'in suite', null,          null,         null,    null,         null,         null,         null,      true,      null, null, null,    true, null,             null);
		
	insert into listing_lease_terms
		(id,                lease_length_months_min, lease_length_months_max, utility, security_deposit,  pet_deposit,  move_in_fee, payment_echopay, payment_manual, payment_echopay_id, coapply,   telecom_wifi, telecom_cable, special_discount)
	values
 		('${dbId('lst0')}', 6,                       6,                'included',     200,               null,         100.00,      null,            null,           null,               'primary', true,         true,          'Book before January 1st get half month rent free'),
		('${dbId('lst1')}', 12,                      12,               'self-managed', 200,               null,         null,        true,            true,           null,               'split',   null,         null,          null),
		('${dbId('lst2')}', null,                    null,             'shared',       279.16,            250,          null,        true,            true,           null,               'no',      true,         null,          null),
		('${dbId('lst3')}', 12,                      12,               'self-managed', 200,               250,          null,        true,            true,           null,               'split',   true,         null,          '$20 off rent if paid prior to due date'),
		('${dbId('lst4')}', 6,                       6,                'self-managed', 279.16,            null,         null,        true,            true,           null,               null,      null,         null,          null),
		('${dbId('lst5')}', 12,                      12,               'included',     null,              null,         null,        true,            true,           null,               null,      true,         null,          null),
		('${dbId('lst6')}', 12,                      12,               'shared',       200,               null,         null,        true,            true,           null,               'primary', true,         null,          null),
		('${dbId('lst7')}', 12,                      12,               'self-managed', 200,               250,          null,        false,           false,          null,               'split',   true,         true,          '$20 off rent if paid prior to due date'),
		('${dbId('lst8')}', 6,                       36,               'self-managed', 200,               null,         150.00,      true,            true,           null,               'no',      true,         true,          'Rent will increase by 3% per annum'),
		('${dbId('lst9')}', 3,                       12,               'self-managed', 200,               null,         null,        true,            true,           null,               null,      null,         null,          null);
		
	insert into listing_house_rules
		(id,           pets_allowed, smoking_allowed_inside, roommate_ok, sublease_ok, airbnb_ok, noise_level)
	values
 		('${dbId('lst0')}', 'no',    false,                  true,        true,       true,       'moderate'),
		('${dbId('lst1')}', 'no',    false,                  true,        true,       true,       'moderate'),
		('${dbId('lst2')}', 'yes',   true,                   false,       false,      false,      'sensitive'),
		('${dbId('lst3')}', 'maybe', false,                  null,        null,       null,       'moderate'),
		('${dbId('lst4')}', 'no',    false,                  null,        null,       null,       'moderate'),
		('${dbId('lst5')}', 'yes',   false,                  null,        null,       null,       null),
		('${dbId('lst6')}', null,    false,                  true,        true,       true,       'sensitive'),
		('${dbId('lst7')}', 'yes',   null,                   null,        null,       null,       'moderate'),
		('${dbId('lst8')}', 'no',    false,                  null,        null,       null,       'sensitive'),
		('${dbId('lst9')}', 'no',    false,                  null,        null,       null,       'moderate');
		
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
	create table property_searches (
		id char(20) not null, 
		owner_account_id char(20) not null,
		creation_date datetime not null,
		name varchar(255),
		start_date date,
		end_date date,
		bedrooms tinyint unsigned,
		full_bathrooms tinyint unsigned,
		half_bathrooms tinyint unsigned,
		space_house bool,
		space_apartment bool,
		space_townhouse bool,
		min_monthly_rent decimal(7,2),
		min_monthly_rent_currency char(5) not null default "CAD",
		max_monthly_rent decimal(7,2),
		max_monthly_rent_currency char(5) not null default "CAD",
		bldg_apartment bool,
		bldg_townhouse bool,
		bldg_house bool,
		unfurnished bool,
		partly_furnished bool,
		fully_furnished bool,
		near varchar(2000),
		parking_spots tinyint unsigned,
		parking_type varchar(20),
		laundry bool,
		dishwasher bool,
		yard bool,
		kitchen bool,
		fireplace bool,
		gym bool,
		pool bool,
		hot_tub bool,
		patio_or_balcony bool,
		pets_allowed bool,
		roommate_ok bool,
		smoking_allowed_inside bool,
		home_office bool,
		wheelchair_accessible bool,
		telecom_wifi bool,
		airbnb_ok bool,
		parties_ok bool,
		smart_home bool,
		green_building bool,
		professional_manager bool,
		professional_caretaker bool,
		seniors_only bool,
		lease_length_months tinyint unsigned,
		payment_mode char(7),
		self_managed_utilities varchar(50),
		all_inclusive_rent bool,
		split_rent_payment bool,
		special_discount bool,
		rent_includes_wifi bool,
		rent_includes_hot_water bool,
		rent_includes_heating bool,
		rent_includes_gas bool,
		rent_includes_electricity bool,
		
		primary key(id),
		foreign key(owner_account_id) references accounts(id) on delete cascade
	)
`))
.then(()=>psExec(`
	insert into property_searches 
		(id,                owner_account_id,  creation_date, name,      start_date, end_date, bedrooms, full_bathrooms, half_bathrooms, space_house, space_apartment, space_townhouse, min_monthly_rent, max_monthly_rent, bldg_apartment, bldg_townhouse, bldg_house, unfurnished, partly_furnished, fully_furnished, near, parking_spots, parking_type)
	values 
		('${dbId('srh0')}', '${dbId('acc0')}', :now,          'search1', :start,     :end,     1,        1,              null,           true,        true,            true,            600,              800,              true,           true,           true,       false,       true,             true,            null, null,          null),
		('${dbId('srh1')}', '${dbId('acc1')}', :now,          'searchA', :start,     :end,     1,        2,              null,           true,        true,            true,            600,              800,              true,           true,           true,       false,       true,             true,            null, null,          null),
		('${dbId('srh2')}', '${dbId('acc1')}', :now,          'searchB', :start,     :end,     null,     null,           null,           true,        true,            true,            600,              800,              true,           true,           true,       false,       true,             true,            null, null,          null)
`, {
	now: new Date(),
	start: new Date(),
	end: (function() { var d = new Date(); d.setUTCMonth(d.getUTCMonth() + 1); return d; })(),
} ))



// REPORT
.then((res)=>{
	log(`All done! Reset ${conf.db.name}.`);
	process.exit(0);
})
.catch(e=>{
	console.error(e.stack.split('\n'));
	process.exit(1);
});