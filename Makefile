#Turn off some implicit behaviour for simplicity.
.SUFFIXES:
.SECONDARY:

LESS = $(wildcard static_source/styles/*.less)
CSS = $(LESS:.less=.css)

%.css: %.less
	lessc $< $@
	cp $@ static/styles/
	
all: $(CSS)

#Watch files, running make when needed
watch:
	trap 'jobs -p | xargs kill' EXIT #Shell Magic™. On EXIT of make (ctrl-c), read the process groups of all spawned jobs (any line ending with &) and call kill to stop those process groups.
	make
	ls $(LESS) | entr make &
	sleep infinity
	
clean:
	rm -f static_source/styles/*.css