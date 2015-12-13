/* jshint node: true, smarttabs: true, esversion: 6 */
// (re)set up test db

// useful commands:
// cat databasery.node.js | nodejs -i
// cat package.json | pygmentize -l javascript

"use strict";
const dbName = 'CityEcho';

const sql = require('mysql2');
const con = sql.createConnection({ 
	database: dbName, 
	multipleStatements: true, //Does not work. If it did: This is OK here because we don't accept user input - there is no room for injection attacks.
	user: 'root', //TODO: Set up proper, permissions-constrained user.
	password:'y m-F55ktLJ6d8HIJV3035ByxnO5QI',
});


const sqlStatementLogging = false; //Print out each statement as it's queued to run.

// Promise sql execution: Given a query and optional params, return a promise for an executed sql query.
// This works around the issue of having to manually check query success in each callback. Probably,
//   during normal use, this wouldn't be an issue because you'd perform one query to get the results you need.
const psExec = (query, params)=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && console.log('sql executing', query, 'with', params);
		con.execute(query, params, (e,val)=>e ? reject(e) : resolve(val) );
	});
};

const psFunc = func=>{
	return new Promise((resolve, reject)=>{
		sqlStatementLogging && console.log(`sql ${func}`);
		con[func]((e,val)=>e ? reject(e) : resolve(val) );
	});
};

const dump = n=>{ console.log(n); return n; };

psFunc('ping')
.then(()=>console.log('Working…'))
.then(()=>psExec(`set global sql_mode = 'NO_ZERO_IN_DATE,STRICT_ALL_TABLES'`))
.then(()=>psExec(`drop table if exists listings,searches,accounts`))

.then(()=>psExec(`
	create table accounts (
		account_id serial, 
		name varchar(255),
		email varchar(511),
		creation_date timestamp not null default current_timestamp,
		primary key(account_id)
	)
`))
.then(()=>psExec(`
	insert into accounts 
		(name, email)
	values 
		('Joe Spalding','jbs@apartments.ca'),
		('Jennifer','Jenny@van.betterapt.com'),
		('Jane','jd@gmail.com')
`))

.then(()=>psExec(`
	create table listings (
		listing_id serial, 
		owner_user_id bigint unsigned not null,
		title varchar(255),
		lat decimal(8,6) not null, #±90°
		lng decimal(9,6) not null, #±180°
		primary key(listing_id),
		foreign key(owner_user_id) references accounts(account_id)
	)
`))
.then(()=>psExec(`
	insert into listings 
		(owner_user_id, title,         lat,                 lng)
	values 
		('1',           'Salmon',      49.2827 + -0.004713, -123.1207 + -0.0001285),
		('2',           'Bear',        49.2827 + -0.004148, -123.1207 + -0.0049398),
		('2',           'Moose',       49.2827 + -0.003559, -123.1207 + -0.0022896),
		('1',           'Trout',       49.2827 +  0.001442, -123.1207 + -0.0048989),
		('1',           'Carp',        49.2827 + -0.001945, -123.1207 +  0.0049987),
		('2',           'Apartment A', 49.2827 +  0.000776, -123.1207 +  0.0011003),
		('2',           'Apartment B', 49.2827 + -0.002265, -123.1207 +  0.0029616),
		('2',           'Apartment C', 49.2827 +  0.000521, -123.1207 + -0.0038432),
		('2',           'Apartment D', 49.2827 +  0.003066, -123.1207 + -0.0019210)
`))

.then(()=>psExec(`
	create table searches (
		search_id serial, 
		owner_user_id bigint unsigned not null,
		name varchar(255),
		primary key(search_id),
		foreign key(owner_user_id) references accounts(account_id) on delete cascade
	)
`))
.then(()=>psExec(`
	insert into searches 
		(owner_user_id, name)
	values 
		('1',           'search1'),
		('2',           'searchA'),
		('2',           'searchB')
`))

.then((res)=>{
	console.log(`Reset ${dbName}.`);
	process.exit(0);
})
.catch(e=>{
	console.error(e.stack.split('\n'));
	process.exit(1);
});