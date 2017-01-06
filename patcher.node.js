#!/usr/bin/nodejs
/* eslint-env node, es6 */

/* Note: Before deleting a variable in the prelude below, make sure no patch file references it -
especialy 0.reset-database.+.js. That patch was originally referred to as databasery.node.js, but
then renamed to reset-database.node.js where it was grown for a period of several months. It was
also my first time using MySQL, so things were a bit of a mess. Since the mess worked, it was never
really refactored much either. reset-database, when run, would drop all the tables from the cityEcho
database and then recreate them with some hard-coded test data. In June 2016, reset-database.node.js
was split into three files; 0.reset-database.±.js and patcher.node.js. */

"use strict";

const conf = require('./data-server-config.js');
const sqlStatementLogging = false; //Print out each statement as it's queued to run.

const Promise = require('bluebird'); Promise.config(conf.bluebird);

if((process.argv[2]||'').slice(0,2) === '--') { process.argv[2] = process.argv[2].slice(2); } //I keep using --seek by accident.
if(process.argv[2] === 'help' || !(1+[undefined, 'reset', 'seek', 'status', 'forget', 'run', 'no-rewind'].indexOf(process.argv[2]))) {
	console.info(`
		
Usage: patcher [[--]action [patch_number]] [--option]:

    Manipulate the CE database. Example, ./patcher seek -2 undoes the two most
recently patches. Undo patches are stored in the database, so you don't have to
actually have the files handy. The patches themselves are javascript files,
found in the patches folder. Note that they are evaluated in the global context.

    For example, after running git checkout -b branch_from_last_month, patcher
would revert any patches made since last month. Or as another example, if you
were developing a patch, running patcher after each change you made would revert
the previous patch you were working on (using the previous reversion patch), and
apply the updated patch. If you changed a patch two revisions ago, patcher would
revert and reapply both your patch and the most recent patch.

Actions:
    patcher:          Apply all available patches. Undo patches as needed 
                      if a past patch has been changed, or is no longer
                      available.
                      
    patcher seek n:   Bring the database to patch n. Negative numbers seek from
                      the last available patch. patcher seek -0 is the same as
                      just running patcher without any option.
                  
    patcher reset:    Undo all applied patches, then apply all available 
                      patches.
                      
    patcher status:   Print the status of the database in relation to the
                      patches available, and what actions will be taken.
                      
    patcher forget n: Dangerous. Remove the nth undo patch from the database.
                      Handy if an undo patch isn't working, but may cause other
                      patches to fail. Negative numbers are not permitted.
                      
    patcher run n:    Dangerous. Apply patch n, without recording that it's
                      been run. Positive numbers apply the patch, negative
                      numbers revert the patch.

Options:
    --no-rewind:      Don't revert any applied patches. Useful for preventing
                      a valuable database from being accidentally reset.

©2016 CityEcho`);
	process.exit(process.argv[2] === 'help' ? 0 : -1);
}

//Generate a random ID. In this setup script, a name may be passed to generate the same ID twice in
//a run. This lets us insert test data dependant on a specific ID without having to query the
//database for the ID first. The generated ID is deterministic across runs, so that we can reference
//external resources like pictures on s3 buckets. The ID assigned to a new name is determined by how
//many IDs have been generated so far. The IDs will start to cycle after 480 are generated. In
//contrast to the patcher, the API server generates truly random IDs which do not cycle, and cannot
//be referenced by name.
let _randStr = 'k9jkufp3q65di56uxzm0ojsdw4916bmlobakdet3s28r537gei7ntny4esxuvj4dchkcigg7xzjzmez36qeb7moy2zi12vi7'.split(''); //Loop over this random string, generating deterministic IDs so resource identifiers stay the same across DB resets.
const dbId = refKey => _dbIds[refKey] || (_dbIds[refKey] = Array.apply(null, Array(20)).map((()=>(_randStr.push(_randStr.shift()),_randStr[0]))).join(''));
const _dbIds = {};

const sql = require('mysql2');

const scrypt = require('scrypt');
const scryptParams = scrypt.paramsSync(0.1);

const log = console.log.bind(console);
const dump = dat=>(console.log(dat),dat);

const fs = Promise.promisifyAll(require('fs'));
const child_process = require('child_process');

const assertTruthy = (x,msg)=>{
	if(!x) { throw new Error(msg||'not truthy'); } 
	return x;
};
const assertFinite = (x,msg)=>{
	if(!isFinite(+x)) { throw new Error(msg||'not finite'); } 
	return +x;
};


// SETUP DB
const con = sql.createConnection(conf.db.localInstance ? { 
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

//Patch-set variables.
var action;

// CONNECT TO DB
psFunc('ping')
.then(()=>{
	if(process.argv[2] === 'forget') { 
		console.log(`Forgetting patch ${process.argv[3]} ever existed…`);
		return psExec(`
			delete from patch_version where version = :version;
		`, {
			version:process.argv[3]
		})
		.then((r)=>process.exit((-!r.affectedRows)*2));
	}
})
.then(()=>fs.readdirAsync('patches'))
.then(fileNames=>{
	if(!fileNames.length) { throw new Error('No patches found!'); }
	
	const patchesAvailable = fileNames
	.map((name)=>{
		if(name.split('.').length !== 4) { 
			console.error(name.split('.'));
			throw new Error(name + ': Bad patch name format, must be #.patch-name.±.js'); 
		}
		
		const version = name.split('.')[0]; if(!isFinite(version) || version < 0) { throw new Error(name + ': Patch version leader must be a positive integer.'); }
		const patchName = name.split('.')[1];
		const direction = name.split('.')[2]; if(direction !== '+' && direction !== '-') { throw new Error(name + ': Patch must be + or -, depending on whether it is the apply or the unapply part.'); }
		const lang = name.split('.')[3]; if(lang !== 'js') { throw new Error(name + ': Must be .js file.'); }
		const md5 = child_process.spawnSync('md5sum', [`patches/${name}`], {encoding:'utf8'}).stdout.split(' ').shift();
		return { version, name:patchName, direction, md5, file:name };
	})
	.sort((patchA, patchB) => patchA.version - patchB.version);
	
	return patchesAvailable;
})
.then(available=>
	psExec(`select * from patch_version order by version;`, {})
	.then(applied=>({ applied, available}))
)
.then(patches=>{ //Figure out which patches to apply. First, roll back to the last patch that's available and hasn't changed since it was applied. Then, roll forward using available patches.
	if(process.argv[2] === 'run') {
		const target = assertFinite(parseInt(process.argv[3]));
		const targetDir = process.argv[3][0]==='-' ? '-' : '+'; //Can't test for ± on target; -0 is parsed at 0.
		return [patches.available.filter(p=>p.direction===targetDir)[Math.abs(target)]];
	}
	
	const forwardPatchesAvailable = patches.available.filter(p=>p.direction==='+');
	
	const currentPatchVersion = Math.max(-1, Math.max.apply(0,patches.applied.map((p)=>p.version))); //in case we have no patches, start from after -1.
	
	let targetPatchVersion = +forwardPatchesAvailable.slice(-1).pop().version;
	if(process.argv[2] === 'seek') {
		const target = assertFinite(parseInt(process.argv[3]));
		targetPatchVersion = process.argv[3][0]==='-' ? targetPatchVersion+target : target;
	}
	
	const rewindPastPatch = process.argv[2] === 'reset' ? 0 : (
		patches.applied.slice(0,targetPatchVersion+1) //Only check patches up to the patch we want to apply, since future patches are about to get rewound they don't matter.
			.find((applied, index)=>applied.md5 !== (forwardPatchesAvailable[index]||{}).md5)
		|| {version:Math.min(currentPatchVersion,targetPatchVersion)+1}
	).version;
	
	//When we push to production, we shouldn't automatically reset the database because someone accidentally added some whitespace to patch 0.
	if(1+process.argv.indexOf('no-rewind', 1) || 1+process.argv.indexOf('--no-rewind', 1)) {
		if(rewindPastPatch <= currentPatchVersion) {
			console.log(`Database would have to be rewound ${currentPatchVersion-rewindPastPatch+1} version(s), past patch ${rewindPastPatch} ${patches.applied[rewindPastPatch].name}, but --no-rewind was specified. This is probably to prevent data loss as a rewound patch may drop tables or do other destructive actions. Think carefully before running patcher without the --no-rewind option.\nPatcher will now exit to prevent data loss.`);
			process.exit(-4);
		}
	}
	
	if(process.argv[2] === 'status') {
		console.log(`Database at version ${currentPatchVersion}. Patching will rewind ${currentPatchVersion-rewindPastPatch+1} to get to version ${rewindPastPatch-1} and apply ${targetPatchVersion-rewindPastPatch+1} new to get to version ${targetPatchVersion}.`);
		process.exit(0); 
	}
	
	console.log(`Database at version ${currentPatchVersion}. Rewinding ${currentPatchVersion-rewindPastPatch+1} and applying ${targetPatchVersion-rewindPastPatch+1} new.`);
	
	return patches.applied.slice(rewindPastPatch).reverse().map(
		patch=>({ version:patch.version, name:patch.name, direction:'-', routine:patch.revert})
	).concat(forwardPatchesAvailable.slice(rewindPastPatch, targetPatchVersion+1));
})
.each(patch=>new Promise((resolve, reject)=>{ //Apply patches
	console.log(`${patch.direction==='+'?'\x1b[92m':'\x1b[94m'}${patch.direction}${patch.version} ${patch.name}.\x1b[39m`);
	
	action = ()=>Promise.reject(new Error(`No action set by patch ${patch.direction}${patch.version} (${patch.name}).`));
	eval(patch.routine ? patch.routine : //sets action()
		assertTruthy(fs.readFileSync(`patches/${patch.file}`, {encoding:'utf8'}), `Could not read patches/${patch.file}`) ); 
	
	if(patch.direction === '+') { //Add by reading patch.file and note patch revert code in database - we might git checkout to a time before the patch was written, so we have to store how to undo it.
		return resolve(
			action()
			.then(()=>psExec(`
				insert into patch_version (version, md5, name, revert) values (:version, :md5, :name, :revert)
			`, { 
				version: patch.version, md5: patch.md5, name: patch.name, 
				revert: assertTruthy(fs.readFileSync(`patches/${patch.file.replace('.+.', '.-.')}`, {encoding:'utf8'}), 'could not read unpatch file'),
			}))
		);
	} else {
		return resolve(
			action()
			.then(()=>psExec(`
				delete from patch_version where version = :version;
			`, patch))
		);	
	}
}))
.then((res)=>{
	process.exit(0);
})
.catch(e=>{
	console.error(e.stack.split('\n'));
	process.exit(-3);
});