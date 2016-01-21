#Turn off some implicit behaviour for simplicity.
.SUFFIXES:
.SECONDARY:

LESS = $(wildcard static_source/styles/*.less)
CSS = $(patsubst static_source/%.less,static/%.css,$(LESS))
static/styles/%.css: static_source/styles/%.less static_source/styles/base.less static_source/styles/header.less
	lessc $< $@

#This doesn't create links, possibly a bad interaction with Dropbox?
#HTML = $(patsubst static_source/%,static/%,$(wildcard static_source/*.html))
#static/%.html: static_source/%.html
#	ln -s ../$< $@

#This... breaks things.
#JS = static/scripts
#static/scripts: static_source/scripts
#	ln -s ../$< $@
	
all: $(CSS)

#Watch files, running make when needed
watch:
	make
	ls $(LESS) | entr make &
	
	#Shell Magic™. On EXIT of make (ctrl-c), read the process groups of all spawned jobs (any line ending with &) and call kill to stop those process groups. (Only some shells seem to do this.)
	trap 'jobs -p | xargs kill' EXIT
	sleep infinity
	
clean:
	rm -f static/styles/*.css