#!/bin/bash
set -eu
set -o pipefail

echo -e "\x1b[94mThis interactive script will get a *new* SSH key for CityEcho. It appears in this blue, and supercedes letsencrypt-nosudo which appears in white. \x1b[39m"


echo -e "\x1b[94mUpdating https://github.com/diafygi/letsencrypt-nosudo…\x1b[39m"

if [ ! -d letsencrypt-nosudo ]; then
	git clone https://github.com/diafygi/letsencrypt-nosudo
	cd letsencrypt-nosudo
else
	cd letsencrypt-nosudo
	git pull
fi

echo -e "\x1b[94m"
read -p "Ensure any changes from Git to diafygi/letsencrypt-nosudo are legit, then press «enter» to continue."
echo -e "\x1b[39m"
cd "../"

read -p "When prompted, run the commands in letsencrypt-nosudo-files/. Press «enter» to continue."

rm -rf letsencrypt-nosudo-files
mkdir letsencrypt-nosudo-files
cd letsencrypt-nosudo-files

	openssl genrsa 4096 > ce-key
	openssl rsa -in ce-key -pubout > ce-key.pub
	openssl genrsa 4096 > domain.key
	
	openssl req -new -sha256 -key domain.key -subj "/CN=cityecho.ca" > domain.ca.csr #This diverges from the readme, we have two domains we need to sign.
	openssl req -new -sha256 -key domain.key -subj "/CN=cityecho.in" > domain.in.csr
	
	ln -s ce-key user.key
	
	echo -e "\x1b[94m\n\n\n(KEY 1/2) LINKED USER.KEY TO CE-KEY, YOUR PRIVATE KEY. (YOU MAY RUN THE PROMPTED COMMANDS UNMODIFIED.)\x1b[39m"
	echo -e "\x1b[94mSTEP 4: PLACE THE RESPONSE PAYLOAD (THE CONTENTS OF r.wfile.write(…)) IN ssl-certificate-acme-challenge-response.txt ON THE SERVER. I.E.; DON'T ACTUALLY RUN THE PYTHON COMMAND.\x1b[39m"
	python ../letsencrypt-nosudo/sign_csr.py --email robertsdavidddr@gmail.com --public-key ce-key.pub domain.ca.csr > signed.ca.crt
	mv domain.key domain.ca.key
	rm user.key
	
	cp signed.ca.crt signed.ca.chained.crt
	cat ../intermediate.txt >> signed.ca.chained.crt
	
	#ce.in is currently not SSL-enabled
	# echo -e "\x1b[94m\n\n\n(KEY 2/2) LINKED USER.KEY TO CE-KEY, YOUR PRIVATE KEY. (YOU MAY RUN THE PROMPTED COMMANDS UNMODIFIED.)\x1b[39m"
	# echo -e "\x1b[94mSTEP 4: PLACE THE RESPONSE PAYLOAD (THE CONTENTS OF r.wfile.write(…)) IN ssl-certificate-acme-challenge-response.txt ON THE SERVER. I.E.; DON'T ACTUALLY RUN THE PYTHON COMMAND.\x1b[39m"
	# python ../letsencrypt-nosudo/sign_csr.py --email robertsdavidddr@gmail.com --public-key ce-key.pub domain.in.csr > signed.in.crt
	# mv domain.key domain.in.key
	# rm user.key
	
cd "../"

cp letsencrypt-nosudo-files/domain.*.key .
cp letsencrypt-nosudo-files/signed.*.chained.crt .

echo -e "\x1b[94m"
read -p "Press «enter» to upload keys to ce1."
echo -e "\x1b[39m"

cd "../"
echo -n "sending ssl keys to ce1…"
rsync --checksum --ignore-times --update \
	ssl/domain.*.key ssl/signed.*.chained.crt \
	ce1:~/cityecho/ssl/
ssh ce1 sudo service nginx reload
echo " done"
echo

#Not needed any more, since we can't terminate at the ELB any more because of websockets. But still good to know.
#echo -e "\x1b[94mFor AWS ELB, your private key is domain.*.key.\x1b[39m"
#echo -e "\x1b[94mFor AWS ELB, your public key certificate is signed.*.crt.\x1b[39m"
#echo -e "\x1b[94mFor AWS ELB, the certificate chain is intermediate.txt.\x1b[39m"
#eval $EDITOR domain.*.key signed.*.crt intermediate.txt