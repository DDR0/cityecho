#!/bin/bash
set -eu
set -o pipefail

echo "This interactive script will get a *new* SSH key for CityEcho."


echo "Updating https://github.com/diafygi/letsencrypt-nosudo…"

if [ ! -d letsencrypt-nosudo ]; then
	git clone https://github.com/diafygi/letsencrypt-nosudo
	cd letsencrypt-nosudo
else
	cd letsencrypt-nosudo
	git pull
fi

read -p "Ensure any changes from Git to diafygi/letsencrypt-nosudo are legit, then press «enter» to continue."
echo
cd "../"

rm -rf letsencrypt-nosudo-files
mkdir letsencrypt-nosudo-files
cd letsencrypt-nosudo-files

	openssl genrsa 4096 > ce-key
	openssl rsa -in ce-key -pubout > ce-key.pub
	openssl genrsa 4096 > domain.key
	
	openssl req -new -sha256 -key domain.key -subj "/CN=cityecho.ca" > domain.ca.csr #This diverges from the readme, we have two domains we need to sign.
	openssl req -new -sha256 -key domain.key -subj "/CN=cityecho.in" > domain.in.csr
	
	ln -s ce-key user.key
	
	#cityecho.ca is currently not SSL-enabled.
	# #ce.ca
	# echo -e "\n\n\nNow to sign the keys for the two domains, cityecho.in and cityecho.ca."
	# echo -e "(KEY 1/2) LINKED USER.KEY TO CE-KEY, YOUR PRIVATE KEY. (YOU MAY RUN THE PROMPTED COMMANDS UNMODIFIED.)"
	# echo -e "STEP 4: PLACE THE RESPONSE IN ssl-certificate-acme-challenge-response.txt (THE CONTENTS OF r.wfile.write(…)) ON THE SERVER."
	# read -p "Got that?"
	# echo
	# python ../letsencrypt-nosudo/sign_csr.py --email robertsdavidddr@gmail.com --public-key ce-key.pub domain.ca.csr > signed.ca.crt
	# cp "domain.key" "domain.ca.key"
	
	#ce.in
	echo -e "\n\n\n(KEY 2/2) LINKED USER.KEY TO CE-KEY, YOUR PRIVATE KEY. (YOU MAY RUN THE PROMPTED COMMANDS UNMODIFIED.)"
	echo -e "STEP 4: PLACE THE RESPONSE IN ssl-certificate-acme-challenge-response.txt (THE CONTENTS OF r.wfile.write(…)) ON THE SERVER."
	python ../letsencrypt-nosudo/sign_csr.py --email robertsdavidddr@gmail.com --public-key ce-key.pub domain.in.csr > signed.in.crt
	mv domain.key domain.in.key
	rm user.key
	
cd "../"
echo
echo "For AWS ELB, your private key is letsencrypt-nosudo-files/domain.*.key." #I think.
echo "For AWS ELB, your private key is letsencrypt-nosudo-files/signed.*.crt."
eval $EDITOR letsencrypt-nosudo-files/domain.*.key letsencrypt-nosudo-files/signed.*.crt