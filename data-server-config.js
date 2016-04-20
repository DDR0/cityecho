/* eslint-env node, es6 */
//Config options for the cityecho API.

"use strict";

const conf = exports;
const bunyan = require('bunyan');
const scrypt = require('scrypt');

const developmentMode = !!((process.env.CE_ENV||'').indexOf('development')+1);
conf.developmentMode = developmentMode;

conf.httpPort = 8003;
conf.accessorDomainWhitelist = ['cityecho.in', 'cityecho.ca', 'localhost', '70.79.49.115', '174.6.132.180'];

conf.bunyan = {
	name: 'ce-api',
	serializers: {
		err: bunyan.stdSerializers.err,
		req: bunyan.stdSerializers.req,
	}
};

conf.bluebird = developmentMode ? {
	warnings: true,
	longStackTraces: true,
	monitoring: true,
} : {
	//bluebird defaults are fine in production
};

conf.db = {
	logQueries: false,
	localInstance: developmentMode,
	name: 'CityEcho',
	development: {
		user: 'ce-setup-script',
		password:'cKGOaaDh69uYURp4aYsmNDbpcbxVgl',
	},
	localReader: { 
		user:'ce-api-reader', 
		password:'uOk7RHfYzonYnf1tuENuXKgajzJieX' 
	},
	localWriter: { 
		user:'ce-api-writer', 
		password:'hiKB-vx2SDAuN7K--s_Sl6P4QW5m7A' 
	},
	remote: {
		user: 'super',
		password: 'JwsvITBoH3JClaILDlzIomw8MqhfSE',
		host: 'cityecho.cxv7uvqo0pde.us-west-2.rds.amazonaws.com',
	}
};

conf.jwtSecret = '6T;57U3Q4EOhLr#+:W)0oQX|SSK_N]';

conf.scrypt = {};
conf.scrypt.executionTime = 0.10;
conf.scrypt.paramsObj = scrypt.paramsSync(conf.scrypt.executionTime);

conf.awsConfigPath = '/home/admin/.aws/config';

Object.freeze(conf);