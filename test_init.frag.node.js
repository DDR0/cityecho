/* eslint-env node */
/* Test sending events across servers.
	- Previous: Can't use TCP multicast to trigger events, not supported by AWS.
	- Previous: Can't use 1:1 SNS:SQS to send events; SQS only does fan-out and we want multicast.
	- Current: Can't create a secure sns Endpoint - it must be public to be subscribed.
*/

//Import stuff like the CE server for the repl, load like "
// .load test_init.frag.node.js
conf = require('./data-server-config.js');
log = require('bunyan').createLogger(conf.bunyan); log.level('debug');
url = require('url');
http = require('http');
sql = require('mysql2');
Promise = require('bluebird'); Promise.config(conf.bluebird);
jwt = require('jsonwebtoken'); //Use signedToken.encode/decode instead of jwt directly. They have some additional asserts which make it harder to mess up auth.
scrypt = require('scrypt');
fs = require('fs');
spawn = require('child_process').spawn;
querystring = require('querystring');
domain = require('domain');
crypto = require('crypto');
AWS = conf.developmentMode ? null : require('aws-sdk');
mailGenerator = new (require('mailgen'))(conf.mailgen);
QuickBooks = require('node-quickbooks');
request = require('request');
moment = require('moment');

const dump = (tag,dat)=>dat?
	(log.debug(tag,dat),dat):
	(dat=tag,log.debug(dat),dat);

const assertTruthy = (val,msg)=>{ if(val) return val; else throw new Error(msg||'falsey'); };

const newDatabaseId = ()=>Array.from(
	new Uint32Array(new Uint8Array(crypto.randomBytes(4*3)).buffer), 
	s=>('00000'+s.toString(36)).slice(-6)
).join('');




//Read in AWS configuration keys to use as env vars later for the AWS API. The AWS API looks in /var/www/.aws/ instead of /home/admin/.aws/ for config when running as a daemon.
let awsConfig = {};
if (AWS) {
	const awsConfigLines = fs.readFileSync(conf.awsConfigPath, 'utf8').split('\n');
	awsConfigLines.find(line => 
		awsConfig.AWS_SECRET_ACCESS_KEY = (/aws_secret_access_key = (.+)/.exec(line)||[])[1]);
	awsConfigLines.find(line => 
		awsConfig.AWS_ACCESS_KEY_ID = (/aws_access_key_id = (.+)/.exec(line)||[])[1]);
	awsConfigLines.find(line => 
		AWS.config.region = (/region = (.+)/.exec(line)||[])[1]);
	//log.warn(AWS.config.region, 'region');
	AWS.config.logger = log;
	AWS.config.accessKeyId = awsConfig.AWS_ACCESS_KEY_ID;
	AWS.config.secretAccessKey = awsConfig.AWS_SECRET_ACCESS_KEY;
	//AWS.config.credentials = AWS.Credentials(awsConfig.AWS_ACCESS_KEY_ID, awsConfig.AWS_SECRET_ACCESS_KEY); //refresh method not implemented
}
//log.info({awsConfig, AWS_config:AWS&&AWS.config}, 'aws config');

const ses = conf.developmentMode ? null : new AWS.SES({apiVersion: '2010-12-01'});

var parseQueryUrl = function(urlStr) {
	if(!urlStr) { throw new Error('undefined url'); }
	
	const urlObj = url.parse(urlStr);
	
	const path_parts = urlObj.pathname.split('/');
	if(path_parts[0] !== '' || path_parts[1] !== 'api' || path_parts[2] !== '0.1') {
		log.info(path_parts, 'bad api url');
		throw new Error('bad api url'); //bad accessor?
	}
	if(path_parts.length !== 4) {
		throw new Error('malformed api url'); //must have 1 or 2 parts
	}
	
	const query_parts = querystring.parse(urlObj.query);
	Object.keys(query_parts).forEach(value => {
		if(Array.isArray(query_parts[value])) { throw new Error('duplicate query string parameters'); }
	});
	
	return {
		action: path_parts[3],
		params: query_parts,
	};
};






// .load test_init.frag.node.js

//The endpoint is unreachable; this is too damn much song-and-dance for events anyway. We'll deal with replicating events across servers when we can't scale our only server any more.
const sns = Promise.promisifyAll(new AWS.SNS({apiVersion: '2010-03-31'}));
(new AWS.MetadataService()).request('/2016-09-02/meta-data/public-hostname', (err, publicHostname) => {
	if(err) return log.error('could not get public addr', err);
	const snsSubscribeParams = {
		Protocol: 'http',
		TopicArn: 'arn:aws:sns:us-west-2:666103650194:ce_internal_events',
		Endpoint: `http://${publicHostname}:${conf.secretHttpPort}/subscribe`,
	};
	log.info('snsSubscribeParams', snsSubscribeParams);
	sns.subscribeAsync(snsSubscribeParams)
		.then(a=>log.info('subscribe message', a))
		.catch(a=>log.info('subscribe error', a));
});
function respondToSnsHttpRequest(req, res) {
	log.info('rtshr', req, res);
	res.writeHead(200, {'Content-Type':'text/json'}),
	res.write(JSON.stringify('ok')),
	res.end();
}
http.createServer(respondToSnsHttpRequest).listen(conf.secretHttpPort);
log.info({url:`http://localhost:${conf.secretHttpPort}`, version:conf.version}, 'CityEcho private API Started');